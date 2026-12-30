import {mkdirSync,openSync,closeSync,constants,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {quotaForecast} from './quota-forecast.mjs'

const hour=3600000,day=24*hour
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const midnight=(at,offset=0)=>{const d=new Date(at);return +new Date(d.getFullYear(),d.getMonth(),d.getDate()+offset)}
const percent=x=>Number.isFinite(x)&&x>=0&&x<=100
const schema=`
CREATE TABLE IF NOT EXISTS quota_samples(scope TEXT,series TEXT,at INTEGER,used REAL,reset INTEGER,source TEXT,PRIMARY KEY(series,at));
CREATE TABLE IF NOT EXISTS quota_resets(scope TEXT,series TEXT,at INTEGER,reason TEXT,PRIMARY KEY(series,at));
CREATE TABLE IF NOT EXISTS quota_hourly(scope TEXT,series TEXT,at INTEGER,amount REAL,coverage INTEGER,PRIMARY KEY(series,at));
CREATE TABLE IF NOT EXISTS quota_daily(scope TEXT,series TEXT,at INTEGER,stamp INTEGER,used REAL,amount REAL,coverage INTEGER,resets INTEGER,valid INTEGER,zone TEXT,PRIMARY KEY(series,zone,at));
CREATE TABLE IF NOT EXISTS quota_forecasts(scope TEXT,series TEXT,at INTEGER,target INTEGER,version INTEGER,inputs TEXT,result TEXT,actual TEXT,PRIMARY KEY(series,at,target,version));
CREATE TABLE IF NOT EXISTS quota_sync_state(scope TEXT,key TEXT,value TEXT,PRIMARY KEY(scope,key));
PRAGMA user_version=1;`
function transaction(root,fn){
  const dir=join(root,'luma'),file=join(dir,'quota.sqlite')
  mkdirSync(dir,{recursive:true,mode:0o700})
  closeSync(openSync(file,constants.O_CREAT|constants.O_RDWR|(constants.O_NOFOLLOW||0),0o600))
  const {DatabaseSync}=process.getBuiltinModule('node:sqlite'),db=new DatabaseSync(file)
  try{
    db.exec('PRAGMA busy_timeout=500; PRAGMA secure_delete=ON; BEGIN IMMEDIATE')
    const version=db.prepare('PRAGMA user_version').get().user_version
    if(version>1)throw Error('Newer quota database')
    if(!version)db.exec(schema)
    const result=fn(db);db.exec('COMMIT');return result
  }finally{db.close()}
}
const get=(db,scope,key)=>JSON.parse(db.prepare('SELECT value FROM quota_sync_state WHERE scope=? AND key=?').get(scope,key)?.value??'null')
const put=(db,scope,key,value)=>db.prepare('INSERT OR REPLACE INTO quota_sync_state VALUES(?,?,?)').run(scope,key,JSON.stringify(value))
const oldPath=(root,file)=>join(root,'luma-quota',file)
// The old official cache contains baselines and local recovery events, never credentials.
export function quotaState(root,scope,file,value,key='cycle'){
  return transaction(root,db=>{
    const id=hash(scope)
    if(value!==undefined){put(db,id,key,value);return}
    const saved=get(db,id,key)
    if(saved||get(db,id,'cleared'))return saved
    try{return JSON.parse(readFileSync(oldPath(root,file),'utf8'))}catch{return null}
  })
}

// A countdown converted to an absolute timestamp can drift between samples.
export const sameReset=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=60000

export function oldCycle(prev,at,used,reset,duration){
  const age=at-(prev.reset-duration)
  return prev.at<at&&reset<prev.reset-60000&&age>=0&&age<=hour&&used>prev.used
}
export function cycleOrigin(prev,at,reset,duration){
  const nominal=reset-duration
  return reset>prev.reset+60000&&nominal>=prev.at-60000&&nominal<=at&&at-nominal<=hour?nominal:null
}

// A gap contributes neither consumption nor time to the training set.
export function summarize(points,events,stamp,duration){
  const days=new Map(),hours=new Map(),segments=[]
  let start=points.at(-1).reset-duration,base=0,prev,boundary,high=0,index=0,declines=0
  function bucket(map,key){
    if(!map.has(key))map.set(key,{at:key,amount:0,coverage:0,resets:0,gap:0,end:key})
    return map.get(key)
  }
  for(const p of points){
    const d=bucket(days,midnight(p.at))
    d.used=p.used;d.stamp=p.at
    if(p.source==='legacy'||!p.reset)continue
    let event=false
    while(index<events.length&&events[index].at<=p.at){
      const e=events[index++]
      if(e.at>=(prev?.at??p.reset-duration)&&e.reason!=='unknown')event=true
    }
    const recovery=prev&&(prev.used-p.used>=2||prev.used>0&&p.used===0)
    declines=prev&&p.used<high?declines+1:0
    const changed=event||recovery||declines>=3||prev&&(prev.reset<=p.at||!sameReset(boundary,p.reset))
    if(!prev||changed)boundary=p.reset
    if(changed){
      if(event||recovery||prev&&prev.reset<=p.at)d.resets++
      if(!event&&!recovery&&prev&&prev.reset>p.at)d.conflict=true
      const origin=prev&&p.used===0?cycleOrigin(prev,p.at,p.reset,duration):null
      start=origin??p.at;base=origin===null?p.used:0;high=p.used;declines=0
    }else if(prev&&p.at-prev.at<=hour/2){
      const delta=Math.max(0,p.used-high)
      segments.push({from:prev.at,to:p.at,delta})
      for(let t=prev.at;t<p.at;){
        const h=Math.floor(t/hour)*hour,local=midnight(t),end=Math.min(p.at,h+hour,midnight(t,1))
        for(const row of [bucket(hours,h),bucket(days,local)]){
          row.amount+=delta*(end-t)/(p.at-prev.at);row.coverage+=end-t
          row.gap=Math.max(row.gap,t-row.end);row.end=end
        }
        t=end
      }
    }else if(!prev){start=p.reset-duration;base=0}
    prev=p;high=Math.max(high,p.used)
  }
  const valid=[]
  for(const d of days.values()){
    const end=midnight(d.at,1),length=end-d.at
    d.valid=!!(!d.conflict&&end<=stamp&&d.coverage>=.9*length&&Math.max(d.gap,end-d.end)<=hour)
    if(d.valid&&d.at>=midnight(stamp,-28))valid.push(d)
  }
  const recent=valid.filter(d=>d.at>=midnight(stamp,-7))
  const mean=rows=>rows.reduce((n,d)=>n+d.amount*day/d.coverage,0)/rows.length
  const average=!recent.length?null:recent.length>=3 ? .6*mean(recent)+.4*mean(valid) : mean(valid)
  function speed(end,n){
    const from=end-n*hour
    if(from<start)return null
    let total=0,time=0,count=0
    for(let i=segments.length-1;i>=0;i--){
      const s=segments[i];if(s.to<=from)break
      const span=Math.min(end,s.to)-Math.max(from,s.from)
      if(span<=0)continue
      total+=s.delta*span/(s.to-s.from);time+=span;count++
    }
    return time>=n*hour*.8&&count>=2?total*hour/time:null
  }
  const prior=points.findLast(p=>p.source!=='legacy'&&p.at<=stamp-300000&&p.at>=stamp-hour/2)
  const priorRate=prior&&speed(prior.at,1),threshold=duration===5*hour ? .25 : 1
  const confirmed=!!(priorRate>0&&(100-prior.used)/priorRate<=threshold)
  const previous=prior&&points.findLast(p=>p.source!=='legacy'&&p.at<=prior.at-300000&&p.at>=prior.at-hour/2)
  const previousRate=previous&&speed(previous.at,1)
  const wasUrgent=confirmed&&!!(previousRate>0&&(100-previous.used)/previousRate<=threshold)
  const stats={start,base,average,days:valid.length,r1:speed(stamp,1),r3:speed(stamp,3),confirmed,wasUrgent,
    remote:false}
  return {stats,days,hours}
}

function saveSummaries(db,id,series,zone,rows,from){
  const daily=db.prepare('INSERT OR REPLACE INTO quota_daily VALUES(?,?,?,?,?,?,?,?,?,?)')
  const hourly=db.prepare('INSERT OR REPLACE INTO quota_hourly VALUES(?,?,?,?,?)')
  for(const d of rows.days.values())if(d.stamp!=null&&d.at>=from)daily.run(id,series,d.at,d.stamp,d.used,d.amount,d.coverage,d.resets,+d.valid,zone)
  for(const h of rows.hours.values())if(h.at>=from)hourly.run(id,series,h.at,h.amount,h.coverage)
}
// Retain first and last per quarter hour and both sides of any discontinuity.
function compact(db,series,points,events){
  const remove=db.prepare('DELETE FROM quota_samples WHERE series=? AND at=?')
  const quarter=t=>Math.floor(t/900000)
  let next=0
  for(let i=1;i<points.length-1;i++){
    const p=points[i],a=points[i-1],b=points[i+1]
    if(quarter(a.at)!==quarter(b.at)||a.reset!==b.reset||a.reset!==p.reset||p.source==='legacy')continue
    while(next<events.length&&events[next].at<=a.at)next++
    if(events[next]?.at<=b.at||p.used<a.used||p.used>b.used)continue
    remove.run(series,p.at)
  }
}
function recordForecast(db,id,series,w,at,reset,plan){
  const target=plan>at&&plan<reset?plan:reset
  const result=quotaForecast(w,at,target)
  const inputs={...w.stats,used:w.usedPercent,remaining:w.remainingPercent,reset,window:w.type}
  // Resolve only from contemporaneous evidence, before recording the next prediction.
  const settle=db.prepare('UPDATE quota_forecasts SET actual=? WHERE series=? AND actual IS NULL AND at<? AND target>?')
  const expired=db.prepare('SELECT DISTINCT target FROM quota_forecasts WHERE series=? AND actual IS NULL AND target<=?').all(series,at)
  for(const row of expired){
    const last=db.prepare('SELECT at,used FROM quota_samples WHERE series=? AND at<? AND at>=? AND source!=? ORDER BY at DESC LIMIT 1').get(series,row.target,row.target-900000,'legacy')
    const actual=last?{observedAt:last.at,remaining:100-last.used}:'unknown'
    db.prepare('UPDATE quota_forecasts SET actual=? WHERE series=? AND target=? AND actual IS NULL').run(JSON.stringify(actual),series,row.target)
  }
  if(w.stats.start===at)settle.run('"reset"',series,at,at)
  else if(w.remainingPercent===0)settle.run(JSON.stringify({emptyAt:at}),series,at,at)
  else db.prepare(`UPDATE quota_forecasts SET actual='"changed"' WHERE series=? AND actual IS NULL AND abs(target-?)>60000 AND at<=?`).run(series,target,at)
  if(w.remainingPercent>0)db.prepare('INSERT OR IGNORE INTO quota_forecasts VALUES(?,?,?,?,1,?,?,NULL)').run(id,series,at,target,JSON.stringify(inputs),JSON.stringify(result))
}

export function storeUsage(root,scope,data,now,{plan,action}={}){
  const id=hash(scope),legacy=hash(['usage-days',scope])+'.json',zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  try{
    return transaction(root,db=>{
      if(action==='clear'){
        for(const name of ['samples','resets','daily','hourly','forecasts','sync_state'])db.prepare(`DELETE FROM quota_${name} WHERE scope=?`).run(id)
        put(db,id,'cleared',now)
        rmSync(oldPath(root,legacy),{force:true});if(typeof scope==='string')rmSync(oldPath(root,scope),{force:true})
        return {cleared:true}
      }
      const cleared=get(db,id,'cleared')||0
      if(get(db,'maintenance','day')!==midnight(now)){
        for(const [name,n] of [['samples',90],['hourly',180],['forecasts',90]])db.prepare(`DELETE FROM quota_${name} WHERE at<?`).run(now-n*day)
        put(db,'maintenance','day',midnight(now))
      }
      let old=[]
      if(!cleared){try{old=JSON.parse(readFileSync(oldPath(root,legacy),'utf8'));if(!Array.isArray(old))old=[]}catch{}}
      const insert=db.prepare(`INSERT INTO quota_samples VALUES(?,?,?,?,?,?) ON CONFLICT(series,at) DO UPDATE SET used=excluded.used,reset=excluded.reset,source=excluded.source WHERE source='legacy'`)
      const event=db.prepare('INSERT OR REPLACE INTO quota_resets VALUES(?,?,?,?)')
      for(const a of data.accounts){
        a.history=[]
        const key=hash(a.id)
        for(const w of a.windows){
          const series=hash([id,key,w.type,w.durationSeconds,a.plan]),duration=w.durationSeconds*1000
          const planKey='plan'+hash([key,w.type]),previous=get(db,id,planKey)
          const at=Date.parse(w.updatedAt||a.updatedAt||data.updatedAt),reset=Date.parse(w.resetAt)
          if(data.mode==='local'&&reset>at&&percent(w.usedPercent)){
            const last=db.prepare('SELECT at,used,reset FROM quota_samples WHERE series=? AND reset IS NOT NULL ORDER BY at DESC LIMIT 1').get(series)
            if(last&&oldCycle(last,at,w.usedPercent,reset,duration)){
              Object.assign(w,{stale:true,updatedAt:new Date(last.at).toISOString(),resetAt:new Date(last.reset).toISOString(),usedPercent:last.used,remainingPercent:100-last.used})
              continue
            }
          }
          const fresh=!data.stale&&!a.stale&&!w.stale&&at>cleared&&at<=now&&now-at<900000&&percent(w.usedPercent)
          const since=previous&&previous.series!==series?at:previous?.since||0
          if(fresh&&previous?.series!==series)put(db,id,planKey,{series,since})
          const migrate=!since&&old.length&&!get(db,id,'legacy'+series)
          if(migrate){
            for(const p of old)if(p?.id===key&&p.type===w.type&&percent(p.used)&&Number.isSafeInteger(p.at)&&p.at<=now&&p.at>=now-90*day)insert.run(id,series,p.at,p.used,null,'legacy')
            put(db,id,'legacy'+series,hash(old))
          }
          for(const r of data.resets||[]){
            const t=Date.parse(r?.at)
            if(r?.accountId===a.id&&r.type===w.type&&t<=now&&t>=since&&t>cleared&&t>=now-90*day&&['cycle','recovery'].includes(r.reason))event.run(id,series,t,r.reason)
          }
          if(fresh)insert.run(id,series,at,w.usedPercent,reset>at?reset:null,'local')
          const points=db.prepare('SELECT at,used,reset,source FROM quota_samples WHERE series=? AND at BETWEEN ? AND ? ORDER BY at').all(series,midnight(now,-29),now)
          if(points.length){
            const events=db.prepare('SELECT at,reason FROM quota_resets WHERE series=? AND at BETWEEN ? AND ? ORDER BY at').all(series,points[0].at,now)
            if(fresh)compact(db,series,points.slice(-4),events)
            const rows=summarize(points,events,at||now,duration)
            const rebuild=migrate||get(db,id,'summaryZoneV2'+series)!==zone
            saveSummaries(db,id,series,zone,rows,rebuild?0:midnight(now,-1))
            if(rebuild)put(db,id,'summaryZoneV2'+series,zone)
            if(fresh&&at===points.at(-1).at&&reset>at&&duration>0&&['weekly','five_hour'].includes(w.type)){
              w.stats=rows.stats
              if(w.cycleStart>w.stats.start&&Number.isFinite(w.forecast?.cycleHourlyPercent)){
                w.stats.start=w.cycleStart;w.stats.base=w.usedPercent-w.forecast.cycleHourlyPercent*(at-w.cycleStart)/hour
              }
              if(percent(w.remainingPercent))recordForecast(db,id,series,w,at,reset,plan)
            }
          }
          if(!w.stats&&['weekly','five_hour'].includes(w.type)&&reset>at&&duration>0)w.stats={invalid:true}
          const history=db.prepare('SELECT at,stamp,used,amount,coverage,resets,valid FROM quota_daily WHERE series=? AND zone=? AND at>=? ORDER BY at DESC').all(series,zone,midnight(now,-6))
          for(const d of history)a.history.push({at:d.stamp,type:w.type,used:d.used,amount:d.coverage?d.amount:null,resets:d.resets,coverage:d.coverage/(midnight(d.at,1)-d.at),valid:!!d.valid})
        }
        a.history.sort((a,b)=>b.at-a.at)
      }
      return true
    })
  }catch{
    data.historyUnavailable=true
    for(const a of data.accounts)a.history=[]
    for(const a of data.accounts)for(const w of a.windows)if(['weekly','five_hour'].includes(w.type))w.stats={unavailable:true}
    return null
  }
}

// The running route is verified by the native monitor. Never infer it from the
// selected connection alone, or assign older sessions to today's API key.
export function tokenUsage(root,scope,now,rows,clear=false){
  const id=hash(scope),calendarStart=midnight(now,-6),from=now-7*day
  return transaction(root,db=>{
    db.exec(`CREATE TABLE IF NOT EXISTS token_turns(scope TEXT,turn TEXT PRIMARY KEY,at INTEGER,model TEXT,input INTEGER,output INTEGER)`)
    db.prepare('DELETE FROM token_turns WHERE at<?').run(from)
    if(clear){
      db.prepare('DELETE FROM token_turns WHERE scope=?').run(id)
      put(db,id,'cleared',now)
      return true
    }
    const cleared=get(db,id,'cleared')||0
    const insert=db.prepare('INSERT OR IGNORE INTO token_turns VALUES(?,?,?,?,?,?)')
    for(const r of rows){
      if(!r.id||r.at<from||r.at>now||r.started<=cleared||!Number.isSafeInteger(r.input+r.output)||r.input<0||r.output<0)continue
      const model=/^[a-zA-Z0-9._:/+-]{1,100}$/.test(r.model||'')&&!/^sk-/i.test(r.model)?r.model:''
      insert.run(id,hash(r.id),r.at,model,r.input,r.output)
    }
    const days=new Map(),models=new Map(),windows=new Map()
    const add=(map,key,r)=>{
      const value=map.get(key)||{input:0,output:0}
      value.input+=r.input;value.output+=r.output;map.set(key,value)
    }
    for(const row of db.prepare('SELECT at,model,input,output FROM token_turns WHERE scope=? AND at BETWEEN ? AND ? ORDER BY at DESC').iterate(id,from,now)){
      for(const hours of [1,3,5,168])if(row.at>now-hours*hour)add(windows,hours,row)
      if(row.at>=calendarStart){add(days,midnight(row.at),row);add(models,row.model,row)}
    }
    return {windows:Object.fromEntries(windows),days:Array.from(days,([at,v])=>({at,...v})),models:Array.from(models,([model,v])=>({model,...v}))}
  })
}
