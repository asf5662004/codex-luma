import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs'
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
test('SQLite 迁移幂等、旧日末读数不参与训练，重复补录及清除隔离',t=>{
  const root=rootFor(t),scope=['v1','https://local.test'],legacy=hash(['usage-days',scope])+'.json'
  mkdirSync(join(root,'luma-quota'));writeFileSync(join(root,'luma-quota',legacy),JSON.stringify([{id:hash('one'),at:now-day,type:'weekly',used:78}]))
  const d=data(weekly(100,50)),a=d.accounts[0],w=a.windows[0]
  storeUsage(root,scope,d,now);assert.equal(a.history[1].amount,null);assert.equal(w.stats.days,0)
  const history=Array.from({length:385},(_,i)=>({accountId:'one',type:'weekly',durationSeconds:604800,at:iso(now-(384-i)*hour/4),resetAt:w.resetAt,usedPercent:2+i/8}))
  for(let j=0;j<2;j++)storeUsage(root,scope,d,now,{remote:[{account:'one',requestedAt:now,sync:{},history}]})
  assert.equal(w.stats.days,3);assert.equal(w.stats.average,12);assert.equal(a.history[1].valid,true)
  const db=new DatabaseSync(join(root,'luma','quota.sqlite'));t.after(()=>db.close())
  const count=name=>db.prepare(`SELECT count(*) n FROM quota_${name}`).get().n
  assert.equal(count('samples'),385);assert.equal(count('forecasts'),1)
  storeUsage(root,'other',data(weekly()),now);assert.equal(count('samples'),386)
  assert.ok(storeUsage(root,scope,d,now,{action:'clear'}).cleared);assert.equal(count('samples'),1)
  storeUsage(root,scope,d,now);assert.equal(d.historyPaused,true);assert.equal(a.history.length,0)
  assert.equal(storeUsage(root,scope,d,now,{remote:[{account:'one',requestedAt:now,sync:{},history}]}),null)
  assert.doesNotMatch(readFileSync(join(root,'luma','quota.sqlite')).toString(),/https:\/\/local.test/)
})
for(const platform of ['mac','windows'])test(platform+' 按当前授权补录，不跨账号，不在历史请求附带重置头',async t=>{
  const root=rootFor(t),calls=[],config={ready:true,version:'a',url:'https://service.test/v1',key:'dummy-secret'},w=weekly(80,40)
  const reply=kind=>kind==='health'?{version:'1',service:'cpa-quota-api',status:'ok'}:kind==='quota'?data(w):{version:'1',stale:false,[kind]:kind==='history'?['one','two'].map(accountId=>({accountId,type:w.type,durationSeconds:w.durationSeconds,resetAt:w.resetAt,usedPercent:30,at:iso(now-day)})):[]}
  const send=async(url,options)=>{const u=new URL(url),kind=u.pathname.split('/').at(-1);if(['history','resets'].includes(kind)){assert.equal(u.searchParams.get('accountId'),'one');assert.equal(options.headers['X-Luma-Reset-At'],undefined);calls.push(kind)}return {ok:true,json:async()=>reply(kind)}}
  const windows=async form=>{assert.ok(!JSON.stringify(form).includes(config.key));if(form.kind==='state')return {state:config};if(form.resource){assert.equal(form.account,'one');calls.push(form.resource)}return {data:reply(form.resource||'quota')}}
  const service=createQuotaService({root,clock:()=>now,...(platform==='mac'?{proxy:async()=>config,send}:{windows})})
  const request={source:'proxy',kind:'load'},first=await service(request)
  assert.equal(first.data.syncDue,true);assert.deepEqual(calls,[])
  const op={...request,identity:first.identity,kind:'history',token:first.data.historyToken}
  const next=await service(op);assert.deepEqual(calls,['history','resets']);assert.equal(next.data.accounts[0].history.length,2)
  assert.equal((await service(request)).data.syncDue,false);assert.equal((await service({...op,kind:'clear'})).code,'invalid')
  assert.equal((await service({...op,kind:'clear',confirm:true})).updated,true)
  const paused=await service(request);assert.equal(paused.data.historyPaused,true);assert.equal(paused.data.syncDue,false)
  assert.equal((await service({...op,token:paused.data.historyToken,kind:'resume',confirm:true})).updated,true)
  assert.equal((await service(request)).data.syncDue,true)
})

test('历史缺失、限流与过期授权不影响当前余额，切换配置丢弃迟到结果',async t=>{
  const root=rootFor(t),config={version:'v1',url:'https://quota.test',ready:true,key:'dummy'}
  let mode='limited',clock=now
  const send=async url=>{
    if(url.includes('/history?')){
      if(mode==='limited')return {ok:false,status:429,headers:{get:()=> '600'}}
      if(mode==='changed')config.version='v2'
      return {ok:true,json:async()=>({version:'1',stale:false,history:[]})}
    }
    return {ok:true,json:async()=>url.endsWith('/health')?{version:'1',service:'cpa-quota-api',status:'ok'}:data(weekly())}
  }
  const service=createQuotaService({root,proxy:async()=>config,clock:()=>clock,send})
  const load=()=>service({source:'proxy',kind:'load'})
  const sync=r=>service({source:'proxy',kind:'history',token:r.data.historyToken,identity:r.identity})
  const r=await sync(await load());assert.equal(r.data.accounts[0].windows[0].remainingPercent,95)
  clock+=300000;assert.equal((await load()).data.syncDue,false)
  clock+=300000;mode='changed';assert.equal((await sync(await load())).code,'changed')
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

test('单次历史满 5000 条仅计算可用日期，跨套餐不带入原有历史',async t=>{
  const root=rootFor(t),w=weekly(100,45),config={ready:true,url:'https://quota.test',version:'id',key:'dummy'}
  let plan='Plus'
  const history=Array.from({length:5000},(_,i)=>({accountId:'one',at:iso(now-i*60000),type:w.type,usedPercent:45-i/200,resetAt:w.resetAt,durationSeconds:w.durationSeconds}))
  const send=async url=>{const d=data(w);d.accounts[0].plan=plan
    return {ok:true,json:async()=>url.endsWith('/health')?{service:'cpa-quota-api',version:'1',status:'ok'}:url.includes('/history?')?{version:'1',stale:false,history}:d}}
  const service=createQuotaService({root,clock:()=>now,proxy:async()=>config,send})
  const load=()=>service({source:'proxy',kind:'load'}),r=await load()
  const sync=await service({source:'proxy',kind:'history',identity:r.identity,token:r.data.historyToken})
  const stats=sync.data.accounts[0].windows[0].stats
  assert.equal(stats.truncated,true);assert.ok(stats.days>0&&stats.days<4)
  plan='Pro';const next=await load();assert.equal(next.data.accounts[0].windows[0].stats.days,0)
})
