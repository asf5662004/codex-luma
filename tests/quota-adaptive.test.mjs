import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {quotaForecast} from '../theme/quota-forecast.mjs'
import {summarize,storeUsage} from '../theme/quota-store.mjs'
import {createQuotaService} from '../theme/quota-service.mjs'
const hour=3600000,day=24*hour,now=+new Date(2026,11,30,12),iso=t=>new Date(t).toISOString()
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const rootFor=t=>{const dir=mkdtempSync(join(tmpdir(),'luma-adaptive-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));return dir}
const weekly=(age=194/60,used=5,stats={})=>({type:'weekly',durationSeconds:604800,resetAt:iso(now+(168-age)*hour),usedPercent:used,remainingPercent:100-used,stats:{start:now-age*hour,base:0,days:14,average:12,...stats}})
const predict=(w,h)=>quotaForecast(w,now,h?now+hour*h:Date.parse(w.resetAt))
const data=w=>({updatedAt:iso(now),accounts:[{id:'one',plan:'test',windows:[w]}],resets:[],stale:false,pool:{total:1},version:'1'})
const point=(minutes,used,reset=now+day)=>({at:now+minutes*60000,used,reset,source:'local'})

test('截图回放，历史不足先给预算，历史充足按真实时刻加权',()=>{
  const r=predict(weekly());assert.equal(r.weight,.9);assert.equal(r.risk,'fast')
  assert.equal((r.combined*24).toFixed(2),'14.51');assert.equal(Math.round((Date.parse(weekly().resetAt)-r.exhaust)/60000),459)
  for(const days of [0,1,2]){
    const x=predict(weekly(194/60,5,{days}));assert.equal(x.observing,true);assert.equal(x.limit.toFixed(2),'13.84');assert.equal(x.exhaust,undefined)
  }
  for(const [age,w] of [[1,.9],[6,.8],[12,.7],[24,.5],[48,.3],[96,.1]])assert.equal(predict(weekly(age)).weight,w)
  assert.equal(predict(weekly(6,5,{days:1})).weight,.4)
})
test('准确边界、短周期与紧急状态互不改变折算均速',()=>{
  const w=weekly(48,60,{days:0,average:null,base:40})
  assert.equal(predict(w).risk,'insufficient');assert.equal(predict(w,72).projected,90)
  assert.equal(predict(weekly(48,20,{base:0,average:10}),144).risk,'ample')
  assert.equal(predict(weekly(48,40,{base:16,average:12}),120).risk,'normal')
  const short={...weekly(1/3,10),durationSeconds:18000,type:'five_hour'}
  assert.equal(predict(short,4).observing,true);assert.equal(predict(short,4).limit,22.5)
  const r=predict(weekly(2,96,{r1:8,days:0}),10);assert.equal(r.urgent,now+hour/2);assert.equal(r.risk,'insufficient')
  assert.equal(predict(weekly(2,92,{r1:12,days:0}),10).urgent,null)
  assert.equal(predict(weekly(2,92,{r1:12,days:0,confirmed:true}),10).risk,'insufficient')
  assert.equal(predict(weekly(1,100)).risk,'exhausted')
  assert.equal(predict(weekly(48,0,{average:0})).exhaust,null)
})
test('同日恢复两次累计 17，轻微回退不重复计数，长空档不当作零',()=>{
  const summarizeDay=values=>[...summarize(values.map((v,i)=>point((i-values.length+1)*10,v)),[],now,7*day).days.values()][0]
  const row=summarizeDay([10,18,0,6,0,3]);assert.equal(row.amount,17);assert.equal(row.resets,2)
  assert.equal(summarizeDay([20,19,20]).amount,0)
  const incomplete=summarize([point(-120,1),point(0,3)],[],now,7*day)
  assert.equal(incomplete.stats.average,null);assert.equal(incomplete.stats.r1,null)
  const series=Array.from({length:13},(_,i)=>point((i-12)*15,40+i))
  const {stats}=summarize(series,[],now,7*day);assert.equal(stats.r1,4);assert.equal(stats.r3,4)
  assert.equal(summarize(series,[{at:now-hour/2,reason:'recovery'}],now,7*day).stats.r1,null)
})
test('官方历史迁移幂等，旧日末读数不参与训练，清除隔离',t=>{
  const root=rootFor(t),scope='official',legacy=hash(['usage-days',scope])+'.json'
  mkdirSync(join(root,'luma-quota'));writeFileSync(join(root,'luma-quota',legacy),JSON.stringify([{id:hash('one'),at:now-day,type:'weekly',used:78}]))
  const d=data(weekly(100,50)),a=d.accounts[0],w=a.windows[0]
  storeUsage(root,scope,d,now);storeUsage(root,scope,d,now);assert.equal(a.history[1].amount,null);assert.equal(w.stats.days,0)
  const db=new DatabaseSync(join(root,'luma','quota.sqlite'));t.after(()=>db.close())
  const count=name=>db.prepare(`SELECT count(*) n FROM quota_${name}`).get().n
  assert.equal(count('samples'),2);assert.equal(count('forecasts'),1)
  storeUsage(root,'other',data(weekly()),now);assert.equal(count('samples'),3)
  assert.ok(storeUsage(root,scope,d,now,{action:'clear'}).cleared);assert.equal(count('samples'),1)
  storeUsage(root,scope,d,now);assert.equal(a.history.length,0)
})
test('新版结构或损坏数据库不被覆盖，保留预算但不做历史预测',t=>{
  const root=rootFor(t);mkdirSync(join(root,'luma'))
  const file=join(root,'luma','quota.sqlite'),db=new DatabaseSync(file)
  db.exec('PRAGMA user_version=22');db.close()
  const d=data(weekly()),before=readFileSync(file)
  assert.equal(storeUsage(root,'test',d,now),null);assert.deepEqual(readFileSync(file),before)
  const r=predict(d.accounts[0].windows[0]);assert.equal(r.observing,true);assert.equal(r.limit.toFixed(2),'13.84')
})
test('按原始预测回放，排除未决周期并统计初期误报及漏报',async()=>{
  const {evaluateQuota}=await import('../scripts/quota-replay.mjs')
  const rows=['normal','empty','unknown'].map(series=>({series,at:now,target:now+165*hour,
    inputs:JSON.stringify({start:now-3*hour,base:0,used:5,remaining:95,window:'weekly'}),
    result:JSON.stringify(predict(weekly(3,5,{days:0}))),actual:JSON.stringify(series==='empty'?{emptyAt:now+day}:series==='normal'?{remaining:31}:'unknown')}))
  const [old,next]=evaluateQuota(rows)
  assert.equal(old.falseRed,1);assert.equal(next.falseRed,0);assert.equal(next.missed,1);assert.equal(next.excluded,1);assert.equal(next.earlyFalseRate,null)
})

test('周额度允许一分钟内的时间波动，真实回升、到期和超限变更仍分段',()=>{
  const reset=now+162*hour
  const points=Array.from({length:25},(_,i)=>point((i-24)*15,i/2,reset+[0,1000,4000,60000][i%4]))
  const statsOf=(list,events=[])=>summarize(list,events,now,7*day).stats
  const stats=statsOf(points)
  assert.equal(stats.start,now-6*hour);assert.equal(stats.r1,2);assert.equal(stats.r3,2)
  assert.equal(predict(weekly(6,12,stats)).observing,false)
  for(const last of [point(0,12,reset+60001),point(0,2,reset+1000)])assert.equal(statsOf([...points.slice(0,-1),last]).start,now)
  assert.equal(statsOf(points,[{at:now,reason:'cycle'}]).start,now)
  assert.equal(statsOf([point(-5,3,now),point(0,4,now+1000)]).start,now)
})
for(const platform of ['mac','windows'])test(platform+' 已确认统一服务后拒绝静默降级，设备不写历史',async t=>{
  const root=rootFor(t),config={ready:true,version:'a',url:'https://service.test/v1',key:'dummy-secret'}
  const w=weekly(3,5),payload=data(w),a=payload.accounts[0]
  w.updatedAt=iso(now);w.forecast={status:'ample',hourlyPercent:10};payload.predictionVersion=1
  w.prediction={risk:'normal',observing:false,target:now/1000+3600,plan:{at:now/1000+3600},calendarAvailable:true,
    projected:92,limit:95,confidence:'medium',stats:{start:(now-hour*3)/1000,days:7,r1:1,r3:2,token:'secret'}}
  a.daily=[{type:'weekly',at:now/1000,used:5,amount:2,coverage:.7,resets:1,valid:false,token:'secret'}]
  const calls=[]
  const send=async url=>{calls.push(url);return {ok:true,json:async()=>url.endsWith('/health')?{version:'1',service:'cpa-quota-api',status:'ok'}:payload}}
  const windows=async form=>{if(form.kind==='state')return {state:config};calls.push(form.endpoint);return {data:payload}}
  const service=createQuotaService({root,clock:()=>now,...(platform==='mac'?{proxy:async()=>config,send}:{windows})})
  const load=async()=> (await service({source:'proxy',kind:'load',plan:now+5000})).data
  const d=await load(),account=d.accounts[0],view=account.windows[0]
  assert.equal(view.prediction.risk,'normal');assert.equal(view.prediction.target,now+hour);assert.equal(view.prediction.stats.r3,2)
  assert.equal(account.history[0].amount,2);assert.equal(view.stats,undefined);assert.doesNotMatch(JSON.stringify(d),/secret|historyToken|syncDue/)
  w.prediction.target=0;assert.equal((await load()).accounts[0].windows[0].prediction,null)
  delete payload.predictionVersion
  assert.equal((await service({source:'proxy',kind:'load'})).code,'unavailable')
  for(const kind of ['history','resume','clear'])assert.equal((await service({kind,source:'proxy',confirm:true})).code,'invalid')
  assert.ok(calls.every(url=>/\/(health|quota)$/.test(url)));assert.equal(existsSync(join(root,'luma','quota.sqlite')),false)
})

test('官方周额度忽略旧窗口回跳，按新窗口边界计时，同窗口再次恢复仍单独记录',async t=>{
  const root=rootFor(t),form={kind:'load',source:'official'}
  let at,usedPercent,resetsAt
  const request=createQuotaService({root,clock:()=>at,official:async()=>({identity:'test',limits:{rateLimits:{primary:{usedPercent,windowDurationMins:10080,resetsAt}}}})})
  async function read(minutes,used,days=7){
    at=now+minutes*60000;usedPercent=used;resetsAt=(now+days*day)/1000
    return request(form)
  }
  await read(-4,46,6)
  assert.equal((await read(18,0)).data.accounts[0].windows[0].cycleStart,now)
  assert.equal((await read(20,46,6)).code,'unavailable')
  const fresh=(await read(25,2)).data
  assert.equal(fresh.resets.length,1);assert.equal(fresh.accounts[0].windows[0].stats.start,now)
  const next=(await read(30,0)).data
  assert.equal(next.resets.length,2);assert.equal(next.accounts[0].windows[0].stats.start,now+30*60000)
})
