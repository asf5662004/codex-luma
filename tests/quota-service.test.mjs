import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createQuotaService} from '../theme/quota-service.mjs'
import {routeForm,selectRoute} from '../scripts/route-profiles.mjs'

const health={service:'cpa-quota-api',version:'1',status:'ok'}
const sample={version:'1',stale:false,pool:{total:1},accounts:[{id:'anon1',status:'available',name:'private@example.test',windows:[{type:'weekly',usedPercent:14,remainingPercent:86,forecast:{status:'normal'}}]}],token:'private'}
const config={ready:true,url:'https://proxy.test/v1',version:'test-1',key:'test-secret'}
const proxy=async()=>config
const load={source:'proxy',kind:'load'}
const json=value=>({ok:true,json:async()=>value})
function temporary(t){
  const root=mkdtempSync(join(tmpdir(),'luma-quota-'))
  t.after(()=>rmSync(root,{force:true,recursive:true}));return root
}
function recorder(requests){
  return async(url,options)=>{requests.push([url,options]);return json(url.endsWith('/health')?health:sample)}
}
test('额度复用已保存连接，先匿名探测，再读取脱敏信息，不切换对话模式',async t=>{
  const root=temporary(t),calls=[]
  writeFileSync(join(root,'models_cache.json'),JSON.stringify([{slug:'main'}]))
  selectRoute('save',routeForm(root).version,{url:config.url,key:config.key,ids:['main'],model:'main'},root)
  const before=routeForm(root),request=createQuotaService({root,windows:null,send:recorder(calls)})
  const state=await request({...load,kind:'state'})
  assert.equal(state.defaultEndpoint,'https://proxy.test/luma/v1/quota');assert.equal(calls.length,0)
  const reply=await request({...load,identity:state.identity,key:'wrong',url:'https://other.test'})
  assert.equal(reply.data.pool.available,1);assert.equal(reply.data.accounts[0].name,'账号 01')
  assert.doesNotMatch(JSON.stringify([state,reply]),/secret|private/)
  assert.deepEqual(calls.map(([url,o])=>[url,o.headers.Authorization,o.redirect]),[['https://proxy.test/luma/v1/health',undefined,'error'],[state.defaultEndpoint,'Bearer test-secret','error']])
  assert.deepEqual(routeForm(root),before)
})
test('双端只接收当前账号明确的订阅有效期，不使用凭证到期或用量重置时间',async t=>{
  const root=temporary(t),until='2031-01-31T18:15:00Z'
  for(const windows of [false,true])for(const [value,stale] of [[until,false],[until,true],[null,false],['2031-02-30T00:00:00Z',false],['2031-02-01',false]]){
    const account={...sample.accounts[0],subscriptionActiveUntil:value,expiresAt:until,id_token:{exp:123},stale}
    const data={...sample,accounts:[account]}
    const request=createQuotaService({root,proxy,windows:windows?async()=>({data}):null,send:async url=>json(url.endsWith('/health')?health:data)})
    const row=(await request(load)).data.accounts[0]
    assert.equal(row.subscriptionActiveUntil,value===until&&!stale?'2031-01-31T18:15:00.000Z':undefined)
    assert.ok(!('id_token' in row)&&!('expiresAt' in row))
  }
})
test('不兼容服务、重定向、限流与无效密钥均停止请求',async()=>{
  for(const [first,last,expected] of [[json({}),null,'unsupported'],[{status:302},null,'unavailable'],[json(health),{status:429},'limited'],[json(health),{status:401},'auth'],[json(health),json({...sample,pool:{total:2}}),'unsupported']]){
    const calls=[]
    const request=createQuotaService({proxy,send:async(url,o)=>{calls.push(o.headers);return calls.length===1?first:last}})
    assert.equal((await request(load)).code,expected);assert.deepEqual(calls[0],{});assert.equal(calls.length,last?2:1)
  }
})
test('独立地址在本机确认前不发送任何请求，授权绑定连接和目标',async t=>{
  const root=temporary(t),calls=[],form={...load,endpoint:'https://quota.test/luma'}
  let allow=false,version='v1'
  const request=createQuotaService({root,proxy:async()=>({...config,version}),send:recorder(calls),confirm:async()=>allow})
  for(const endpoint of ['http://other.test','https://x:y@other.test','https://other.test/unsafe','https://other.test/?key=test'])assert.equal((await request({...form,endpoint})).code,'invalid')
  assert.equal((await request(form)).code,'confirm');assert.equal((await request({...form,confirm:true})).code,'cancelled');assert.equal(calls.length,0)
  allow=true;assert.ok((await request({...form,confirm:true})).data);assert.ok((await request(form)).data)
  assert.equal((await request({...form,endpoint:'https://other.test'})).code,'confirm')
  version='v2';assert.equal((await request(form)).code,'confirm');assert.equal(calls.length,4)
})
test('连接变更时不发送密钥，也不向新连接返回旧结果',async()=>{
  for(const changedAt of [2,3]){
    let count=0;const calls=[]
    const request=createQuotaService({proxy:async()=>({...config,version:++count>=changedAt?'v2':'v1'}),send:recorder(calls)})
    assert.equal((await request(load)).code,'changed');assert.equal(calls.length,changedAt-1)
  }
})
test('Windows 仅向原生进程提供目标、版本及确认状态，不传入网页密钥',async()=>{
  const calls=[]
  const request=createQuotaService({windows:async form=>{calls.push(form);return form.kind==='state'?{state:{ready:true,version:'v1',url:config.url}}:{data:sample}},send:assert.fail})
  assert.ok((await request({...load,key:'private'})).data)
  assert.deepEqual(calls,[{kind:'state'},{kind:'quota',version:'v1',endpoint:'https://proxy.test/luma/v1/quota',confirm:false},{kind:'state'}])
})
test('订阅基于实际消耗预测，额度回升记录历史，切换账号时隔离样本',async t=>{
  const root=temporary(t),start=Date.UTC(2026,11,20),form={kind:'load',source:'official'}
  let now=start,usedPercent=20,identity='official-1'
  const request=createQuotaService({root,clock:()=>now,official:async()=>({identity,plan:'plus',limits:{rateLimits:{primary:{usedPercent,windowDurationMins:300,resetsAt:start/1000+14400}}}})})
  const first=(await request(form)).data.accounts[0];assert.equal(first.status,'unknown');assert.equal(first.windows[0].elapsedPercent,20)
  assert.equal(first.windows[0].forecast.status,'normal')
  assert.equal(first.windows[0].forecast.recentHourlyPercent,null)
  now+=900000;usedPercent=50
  const second=(await request(form)).data.accounts[0].windows[0]
  assert.equal(second.forecast.cycleHourlyPercent,40);assert.equal(second.forecast.recentHourlyPercent,120)
  assert.equal(second.forecast.hourlyPercent,40);assert.equal(second.forecast.estimatedHoursLeft,1.25);assert.equal(second.forecast.status,'insufficient')
  now+=900000;usedPercent=0
  const refreshed=(await request(form)).data;assert.equal(refreshed.resets.length,1);assert.equal(refreshed.accounts[0].windows[0].forecast.status,'unknown')
  assert.equal(refreshed.accounts[0].windows[0].cycleStart,now)
  identity='official-2';assert.equal((await request({...form,identity:'official-1'})).code,'changed');assert.deepEqual((await request(form)).data.resets,[])
})

test('共享账号池仅用同账号有效周期佐证回升，跨周期保留证据，未知原因不冒充回升',async t=>{
  const root=temporary(t),start=Date.UTC(2026,11,28,8,24),week=604800000
  const iso=ms=>new Date(ms).toISOString()
  const w={type:'weekly',durationSeconds:604800,resetAt:iso(start+week)}
  const r={accountId:'anon1',type:'weekly',at:iso(start+60000),reason:'recovery'}
  const payload={...sample,updatedAt:iso(start+120000),accounts:[{...sample.accounts[0],windows:[w]}],resets:[r,{...r,reason:'cycle'},{...r,reason:'other'},{...r,at:iso(start-7200000)}]}
  const request=createQuotaService({root,proxy,send:async url=>json(url.endsWith('/health')?health:payload)})
  const read=async()=> (await request(load)).data.resets
  w.stale=true;assert.equal((await read())[0].cycleStart,undefined);w.stale=false
  assert.deepEqual((await read()).map(x=>[x.reason,x.cycleStart]),[['recovery',start],['cycle',undefined],['unknown',undefined],['recovery',undefined]])
  w.resetAt=iso(start+2*week);assert.equal((await read())[0].cycleStart,start)
})

test('同一额度服务跨配置保留周期证据，旧记录仅迁移匹配的账号、周期和时间',async t=>{
  const root=temporary(t),start=Date.parse('2026-12-28T08:25:03+08:00'),week=604800000
  const at='2026-12-28T00:27:00.000Z',iso=n=>new Date(n).toISOString()
  const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const route=randomUUID(),target='https://proxy.test/luma/v1/quota'
  mkdirSync(join(root,'luma-routes',route),{recursive:true});mkdirSync(join(root,'luma-quota'))
  const old=hash(['proxy',hash([route,null]),config.url])
  const file=join(root,'luma-quota',hash(['cycle-starts',[old,target]])+'.json')
  writeFileSync(file,JSON.stringify({[hash(['anon1','weekly',at])]:start}))
  let version='new',url=config.url
  const w={type:'weekly',durationSeconds:604800,resetAt:iso(start+week+86400000)}
  const r={accountId:'anon1',type:'weekly',at,reason:'recovery'}
  const payload={...sample,updatedAt:iso(start+86400000),pool:{total:2},accounts:['anon1','anon2'].map(id=>({id,windows:[w]})),
    resets:[r,{...r,accountId:'anon2'},{...r,type:'monthly'},{...r,at:iso(start+300000)},{...r,at:iso(start+86400000)}]}
  const request=createQuotaService({root,proxy:async()=>({...config,url,version}),send:async u=>json(u.endsWith('/health')?health:payload)})
  const starts=async service=>(await service(load)).data.resets.map(x=>x.cycleStart)
  const expected=[start,undefined,undefined,undefined,start+86400000]
  url='https://other.test/v1';assert.equal((await starts(request))[0],undefined)
  url=config.url;assert.deepEqual(await starts(request),expected)
  rmSync(file);version='next';w.resetAt=iso(start+week*2)
  assert.deepEqual(await starts(request),expected)
  const windows=createQuotaService({root,windows:async form=>form.kind==='state'?{state:{...config,version:'windows'}}:{data:payload}})
  assert.deepEqual(await starts(windows),expected)
  url='https://other.test/v1';assert.equal((await starts(request))[0],undefined)
})

test('订阅提前重置后由新样本重新计算预测，正常到期仍为独立周期',async t=>{
  const root=temporary(t),start=Date.UTC(2026,11,28,8,24),hour=3600000,week=168*hour
  let now=start-hour,usedPercent=82,reset=start+24*hour
  const request=createQuotaService({root,clock:()=>now,official:async()=>({identity:'user',limits:{rateLimits:{primary:{usedPercent,windowDurationMins:10080,resetsAt:reset/1000}}}})})
  const load=async()=> (await request({kind:'load',source:'official'})).data
  await load();now=start;usedPercent=1;reset=start+week
  const fresh=await load();assert.equal(fresh.resets[0].cycleStart,start);assert.equal(fresh.accounts[0].windows[0].forecast.status,'unknown')
  now+=hour;usedPercent=3;const w=(await load()).accounts[0].windows[0]
  assert.equal(w.forecast.hourlyPercent,2);assert.equal(w.forecast.estimatedHoursLeft,48.5)
  now=reset;reset+=week;usedPercent=0;assert.equal((await load()).resets.at(-1).reason,'cycle')
})

test('历史用量仅保留近七天每日最新读数，连接隔离且忽略过期样本',async t=>{
  const root=temporary(t)
  let now=+new Date(2026,11,28,12),version='v1',stale=false,used=4
  const request=createQuotaService({root,clock:()=>now,proxy:async()=>({...config,version}),send:async url=>json(url.endsWith('/health')?health:{...sample,stale,updatedAt:new Date(now).toISOString(),accounts:[{...sample.accounts[0],windows:[{type:'weekly',usedPercent:used}]}]})})
  const read=async()=> (await request(load)).data.accounts[0].history.map(r=>r.used)
  assert.deepEqual(await read(),[4]);now+=60000;used=7;assert.deepEqual(await read(),[7])
  now+=86400000;used=9;assert.deepEqual(await read(),[9,7]);version='v2';assert.deepEqual(await read(),[9])
  version='v1';stale=true;used=10;assert.deepEqual(await read(),[9,7]);now+=6*86400000;assert.deepEqual(await read(),[9])
})

test('使用第三方展示名，匿名账号按连接区分备注，拒绝邮箱、密钥和标记',async t=>{
  const root=temporary(t)
  let version='a',displayName='',name='设计组',id='one'
  const request=createQuotaService({root,proxy:async()=>({...config,version,displayName,selectedId:'a',imports:[{id:'a',name:'云端'}]}),
    send:async url=>json(url.endsWith('/health')?health:{...sample,accounts:[{...sample.accounts[0],id,name}]})})
  const account=async()=> (await request(load)).data.accounts[0]
  const named=await account();assert.equal(named.name,'设计组');assert.equal(named.aliasId,undefined)
  name='账号 13DA2A';const first=await account();assert.equal(first.name,'云端 · 13DA2A');assert.ok(first.aliasId)
  displayName='工作连接';assert.equal((await account()).name,'工作连接 · 13DA2A');displayName=''
  assert.equal((await account()).aliasId,first.aliasId)
  id='two';assert.notEqual((await account()).aliasId,first.aliasId)
  id='one';version='b';assert.notEqual((await account()).aliasId,first.aliasId)
  for(name of ['private@example.org','sk-demo-secret','<img src=x>','https://example.org'])assert.equal((await account()).name,'云端 · 01')
  const byEmail=createQuotaService({root,proxy,send:async url=>json(url.endsWith('/health')?health:{...sample,accounts:[{...sample.accounts[0],email:'team@example.org',name:'账号 13DA2A'}]})})
  const identified=(await byEmail(load)).data.accounts[0]
  assert.equal(identified.name,'team@example.org');assert.equal(identified.aliasId,undefined)
  name=config.key;assert.equal((await request(load)).code,'unsupported')
})

test('ChatGPT 优先显示登录邮箱，缺失时回退姓名',async t=>{
  const root=temporary(t),now=Date.now()
  let name='林可',email='private@example.org'
  const request=createQuotaService({root,official:async()=>({identity:'demo',name,email,limits:{rateLimits:{primary:{usedPercent:15,windowDurationMins:300,resetsAt:now/1000+600}}}})})
  const reply=await request({kind:'load',source:'official'})
  assert.equal(reply.data.accounts[0].name,email);assert.doesNotMatch(JSON.stringify(reply),/林可/)
  email='';assert.equal((await request({kind:'load',source:'official'})).data.accounts[0].name,'林可')
  name='';assert.equal((await request({kind:'load',source:'official'})).data.accounts[0].name,'ChatGPT')
})

test('官方订阅有效期只取匹配账号的本地身份信息，缺失和错配不影响额度',async t=>{
  const root=temporary(t),account='workspace-A',now=Date.UTC(2026,11,20),until='2027-01-17T21:39:30+08:00'
  const limits={accountId:account,rateLimits:{primary:{usedPercent:25,windowDurationMins:300,resetsAt:now/1000+3600}}}
  const request=createQuotaService({root,clock:()=>now,official:async()=>({identity:'local',userId:'demo',email:'demo@example.test',limits})})
  const query=async()=>{
    const result=await request({kind:'load',source:'official'})
    assert.equal(result.data.accounts[0].windows[0].remainingPercent,75)
    assert.doesNotMatch(JSON.stringify(result),/private-claim|workspace-A|id_token/)
    return result.data.accounts[0].subscriptionActiveUntil
  }
  function write(value,workspace=account,user='demo'){
    const claims={'https://api.openai.com/auth':{chatgpt_account_id:workspace,user_id:user,chatgpt_subscription_active_until:value},extra:'private-claim'}
    const id_token='fake.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fake'
    writeFileSync(join(root,'auth.json'),JSON.stringify({auth_mode:'chatgpt',tokens:{account_id:account,id_token}}))
  }
  assert.equal(await query(),undefined)
  write(until);assert.equal(await query(),'2027-01-17T13:39:30.000Z')
  write(until,'workspace-B');assert.equal(await query(),undefined)
  write(until,account,'other');assert.equal(await query(),undefined)
  write(until);limits.accountId='other';assert.equal(await query(),undefined)
  limits.accountId=null;assert.equal(await query(),'2027-01-17T13:39:30.000Z')
  for(const value of [null,'2030-01-01','not a date','2027-02-30T00:00:00Z']){write(value);assert.equal(await query(),undefined)}
  writeFileSync(join(root,'auth.json'),'{');assert.equal(await query(),undefined)
})


test('双端仅在到点后五分钟内向已授权的额度接口传递复查时间，健康检查不带提示',async t=>{
  const root=temporary(t),now=1798500000
  for(const resetAt of [now,now-300,now+1,now-301,'invalid']){
    const valid=resetAt===now||resetAt===now-300,calls=[]
    const request=createQuotaService({root,proxy,clock:()=>now*1000,send:recorder(calls)})
    assert.ok((await request({...load,resetAt})).data)
    assert.deepEqual(calls[0][1].headers,{})
    assert.equal(calls[1][1].headers['X-Luma-Reset-At'],valid?String(resetAt):undefined)
    const win=createQuotaService({root,proxy,clock:()=>now*1000,windows:async form=>{
      assert.equal(form.resetAt,valid?resetAt:undefined);return {data:sample}
    }})
    assert.ok((await win({...load,resetAt})).data)
  }
})
