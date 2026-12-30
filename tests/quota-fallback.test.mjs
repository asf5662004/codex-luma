import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,appendFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createQuotaService} from '../theme/quota-service.mjs'
import {quotaForecast} from '../theme/quota-forecast.mjs'
const hour=3600000,now=+new Date(2026,11,30,12),iso=t=>new Date(t).toISOString()
const load={source:'proxy',kind:'load'}
function fixture(t,win){
  const root=mkdtempSync(join(tmpdir(),'luma-fallback-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  const config={ready:true,version:'one',url:'https://demo.invalid/v1',key:'demo-secret'}
  const w={type:'weekly',usedPercent:25,remainingPercent:75,durationSeconds:604800,resetAt:iso(now+150*hour)}
  const payload={version:'1',stale:false,updatedAt:iso(now),pool:{total:1},accounts:[{id:'a',plan:'Pro',status:'available',windows:[w]}]}
  const f={root,config,w,payload,time:now,provider:win?'luma_windows':'cliproxyapi'}
  const send=async(url,options)=>{
    if(url.endsWith('health')){
      assert.deepEqual(options.headers,{})
      if(f.status)return {status:f.status}
      return {ok:true,json:async()=>({service:'cpa-quota-api',version:'1',status:'ok'})}
    }
    assert.ok(!f.status);return {ok:true,json:async()=>payload}
  }
  const windows=async req=>req.kind==='state'?{state:config}:f.status?{code:({404:'missing',405:'missing',429:'limited'})[f.status]||'unavailable'}:{data:payload}
  f.start=()=>createQuotaService({root,clock:()=>f.time,...(win?{windows}:{proxy:async()=>config,send})})
  return f
}
for(const win of [false,true]){
 const name=win?'Windows':'macOS'
 test(name+' 基础额度本机采样、清除、隔离及升级保护',async t=>{
  const f=fixture(t,win),request=f.start()
  const first=await request(load),window=first.data.accounts[0].windows[0]
  assert.equal(first.data.mode,'local');assert.equal(first.data.accounts[0].history.length,1)
  assert.equal(quotaForecast(window,now,Date.parse(window.resetAt)).risk,'insufficient')
  const clear={source:'proxy',kind:'clear',identity:first.identity,token:first.data.historyToken,confirm:true}
  f.config.version='two';assert.equal((await request(clear)).code,'changed');f.config.version='one'
  assert.equal((await request(clear)).updated,true);assert.equal((await request(clear)).code,'changed')
  assert.deepEqual((await request(load)).data.accounts[0].history,[])
  f.time+=60000;f.payload.updatedAt=iso(f.time)
  assert.equal((await request(load)).data.accounts[0].history.length,1)
  f.payload.predictionVersion=1
  const upgraded=(await request(load)).data
  assert.equal(upgraded.mode,'server');assert.equal(upgraded.historyToken,undefined);assert.equal(upgraded.accounts[0].windows[0].stats,undefined)
  f.status=404;assert.equal((await f.start()(load)).code,'unavailable')
  f.status=0;assert.equal((await request(load)).data.mode,'server')
 })
 test(name+' 临时故障不创建本地统计',async t=>{
  const f=fixture(t,win),request=f.start()
  for(const status of [503,429,401]){f.status=status;assert.ok((await request(load)).error)}
  assert.equal(existsSync(join(f.root,'luma','quota.sqlite')),false)
 })
 test(name+' 无额度接口按连接、日期与模型去重，只接受运行期间可归属的桌面轮次',async t=>{
  const f=fixture(t,win),request=f.start();f.status=404
  const route={since:now-24*hour,id:'one',provider:f.provider},form={...load,route:()=>route}
  const dir=join(f.root,'sessions/2026/12/30');mkdirSync(dir,{recursive:true})
  const file=join(dir,'rollout-demo-11111111-2222-3333-4444-555555555555.jsonl')
  function turn(turn_id,time,model,provider=f.provider,originator='codex_desktop',modern=false){
    const event=(type,payload)=>JSON.stringify({type,payload,timestamp:iso(time)})+'\n'
    const emit=(type,fields)=>event('event_msg',{type,turn_id,...fields})
    const usage={input_tokens:120,output_tokens:24,reasoning_output_tokens:4}
    const count=emit('token_count',{info:{last_token_usage:usage,total_token_usage:{...usage,input_tokens:time}}})
    const record=event('token_usage_record',{turn_id,response_id:'response',usage})
    return event('session_meta',{originator,model_provider:provider})+emit('task_started')+event('turn_context',{turn_id,model})+(modern?'':count+count)+record+record+emit('task_complete')
  }
  writeFileSync(file,turn('a',now-1000,'model-a')+turn('b',now-16*hour,'model-b',f.provider,'codex_desktop',true)+turn('old',now-25*hour,'old')+turn('cli',now-3000,'cli',f.provider,'cli')+turn('other',now-4000,'other','openai'))
  writeFileSync(file.replace('.jsonl','_2.jsonl'),turn('a',now-1000,'model-a'))
  const first=await request(form),data=first.data
  assert.deepEqual(data.tokens.windows,{1:{input:120,output:24},3:{input:120,output:24},5:{input:120,output:24},168:{input:240,output:48}})
  assert.equal(data.mode,'tokens');assert.equal(data.tokens.days.length,2)
  assert.deepEqual(data.tokens.models,[{model:'model-a',input:120,output:24},{model:'model-b',input:120,output:24}]);assert.deepEqual(data.accounts,[])
  assert.deepEqual((await request(form)).data.tokens,data.tokens)
  f.config.version='two';assert.deepEqual((await request(form)).data.tokens.days,[]);f.config.version='one'
  assert.equal((await request({...load,kind:'clear',identity:first.identity,token:data.historyToken,confirm:true})).updated,true)
  assert.deepEqual((await f.start()(form)).data.tokens.days,[])
  f.time+=5000;appendFileSync(file,turn('new',now+4000,'model-c'));f.status=405
  assert.equal((await request(form)).data.tokens.models[0].model,'model-c')
  assert.equal(existsSync(join(f.root,'luma-performance-v1.json')),false)
 })
}
