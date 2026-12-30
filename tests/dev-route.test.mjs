import test from 'node:test'
import assert from 'node:assert/strict'
import {routed,devPanel} from '../scripts/dev-route.mjs'
import {bindUpgrade} from '../theme/bridge.mjs'
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const legacyRoute=(pid,table)=>routed(pid,table,script.match(/^base='([^']+)'/m)[1])
const script=readFileSync(new URL('./fixtures/legacy-route.zsh',import.meta.url),'utf8')
function run(key,params=[],auth=null){
 const dir=mkdtempSync(join(tmpdir(),'luma-test-'))
 try{
  writeFileSync(join(dir,'cliproxyapi.key'),key)
  if(auth!==null)writeFileSync(join(dir,'auth.json'),typeof auth==='string'?auth:JSON.stringify(auth))
  writeFileSync(join(dir,'wrapper'),script.replace('cli='+cli,'cli=/bin/echo'))
  return spawnSync('/bin/zsh',['-f',join(dir,'wrapper'),'app-server',...params],{env:{CODEX_HOME:dir},encoding:'utf8'})
 }finally{rmSync(dir,{recursive:true,force:true})}
}
test('DEV 默认路由、内置提供商拒绝地址与密钥隔离',()=>{
 const result=run('sample-key')
 assert.equal(result.status,0)
 assert.ok(!result.stdout.includes('sample-key'))
 assert.match(result.stdout,/model_provider="luma_cliproxyapi"/)
 assert.match(result.stdout,/model_providers\.luma_cliproxyapi=\{/)
 assert.match(result.stdout,/requires_openai_auth=false,env_key="LUMA_CLIPROXY_KEY"/)
 assert.match(result.stdout,/experimental_realtime_ws_base_url="http:\/\/127.0.0.1:0/)
 const table='11 10 helper\n12 11 '+cli+' '+result.stdout
 assert.ok(legacyRoute(10,table))
 assert.ok(!legacyRoute(9,table))
 assert.ok(!legacyRoute(10,table+'13 10 '+cli+' app-server'))
 assert.ok(!legacyRoute(10,table.replace('openai_base_url','unused')))

 const authed=run('sample-key',[],{auth_mode:'chatgpt',tokens:{access_token:'sample-token'}})
 assert.equal(authed.status,0)
 assert.match(authed.stdout,/requires_openai_auth=true,env_key="LUMA_CLIPROXY_KEY"/)
 assert.ok(legacyRoute(10,'11 10 helper\n12 11 '+cli+' '+authed.stdout))
})
test('空密钥和路由覆盖不得启动',()=>{
 assert.notEqual(run('').status,0)
 assert.notEqual(run('sample',['-c','model_provider="openai"']).status,0)
})
test('面板只接受绑定的固定账号操作',async()=>{
 const c={send:async()=>{}},events=[]
 await bindUpgrade(c,()=>{},undefined,op=>events.push(op))
 const {name,token}=c.upgradeBinding
 for(const kind of ['login','logout','preset','check','unknown','login/other','save'])c.onBinding({name,payload:token+'/provider/'+JSON.stringify({kind,id:1})})
 c.onBinding({name,payload:token+'/provider/'+JSON.stringify({kind:'list',mode:'proxy',url:'https://example.org',model:'a',key:'',id:2})})
 c.onBinding({name,payload:'fake/login'})
 assert.deepEqual(events,['login','logout','list'])
})
test('devPanel paint 返回字符串',async()=>{
 let captured=''
 const c={closed:false,upgradeBinding:{name:'b',token:'t'},evaluate:async code=>{captured=code;return 'waiting'}}
 const panel=devPanel(process.pid,()=>c)
 await panel.paint()
 assert.match(captured,/return 'waiting'/)
 assert.match(captured,/return 'ready'/)
 assert.match(captured,/form\?\.renderAccount\?\.\(/)
 assert.match(captured,/matched:!!report\.matched/)
 assert.doesNotMatch(captured,/#dev-account/)
})

test('托管代理按账号状态启动，未登录使用代理密钥，不改账号和持久配置',async t=>{
 const home=mkdtempSync(join(tmpdir(),'luma-managed-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const {applyMode}=await import('../scripts/providers.mjs')
 applyMode(home,{mode:'proxy',endpoint:'https://example.org/v1',key:'fixture-only',ids:['test'],model:'test'})
 const source=readFileSync(join(home,'config.toml'),'utf8')
 const wrapper=readFileSync(new URL('../scripts/managed-codex',import.meta.url),'utf8')
 writeFileSync(join(home,'voice-relay.mjs'),readFileSync('scripts/voice-relay.mjs'))
 writeFileSync(join(home,'wrapper'),wrapper.replace(cli,'/bin/echo'))
 for(const signed of [false,true]){
   if(signed)writeFileSync(join(home,'auth.json'),JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:'test-token'}}))
   const probe=spawnSync(process.execPath,['--input-type=module','-e',
     "import {launchOptions,protectedMode} from './scripts/dev-route.mjs';if(!protectedMode())process.exit(1);console.log(JSON.stringify(launchOptions()))"],
     {env:{CODEX_HOME:home},encoding:'utf8'})
   assert.equal(probe.status,0,probe.stderr)
   const options=JSON.parse(probe.stdout)
   assert.ok(options.some(v=>v.endsWith('/managed-codex')))
   assert.ok(options.includes('CODEX_TPP_LOCAL_EXECUTOR_CLI_PATH='+cli))
   assert.equal(spawnSync('/bin/zsh',['-f',join(home,'wrapper'),'-c','forced_login_method="chatgpt"','app-server'],{env:{CODEX_HOME:home}}).status,64)
   const result=spawnSync('/bin/zsh',['-f',join(home,'wrapper'),'app-server'],
     {env:{CODEX_HOME:home,LUMA_ACCOUNT_READY:'1',LUMA_PROXY_CHATGPT_AUTH:String(!signed)},encoding:'utf8'})
   assert.equal(result.status,0)
   for(const provider of ['cliproxyapi','luma_cliproxyapi']){
     assert.ok(result.stdout.includes('model_providers.'+provider+'.requires_openai_auth='+signed))
     assert.ok(result.stdout.includes('model_providers.'+provider+'.env_key="LUMA_CLIPROXY_KEY"'))
   }
   assert.match(result.stdout,/model_provider="cliproxyapi"/)
   assert.match(result.stdout,signed?/experimental_realtime_ws_base_url="http:\/\/127\.0\.0\.1:[1-9]\d+\/v1"/:/experimental_realtime_ws_base_url="http:\/\/127\.0\.0\.1:0\/v1"/)
   assert.ok(result.stdout.includes('openai_base_url="file:///dev/null"'))
   assert.doesNotMatch(result.stdout+probe.stdout,/fixture-only|test-token/)
   assert.equal(readFileSync(join(home,'config.toml'),'utf8'),source)
 }
})

test('第三方 API 允许桌面端功能参数，固定代理密钥认证并拒绝覆盖',t=>{
 const root=mkdtempSync(join(tmpdir(),'luma-company-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 writeFileSync(join(root,'luma-provider.json'),JSON.stringify({endpoint:'https://company.invalid/v1'}))
 const wrapper=join(root,'wrapper')
 writeFileSync(wrapper,readFileSync('scripts/managed-codex','utf8').replace(cli,'/bin/echo'))
 writeFileSync(join(root,'model-catalog.json'),'[]')
 writeFileSync(join(root,'cliproxyapi.key'),'fixture-only')
 const run=(...args)=>spawnSync('/bin/zsh',['-f',wrapper,...args],{env:{CODEX_HOME:root,OPENAI_API_KEY:'personal'},encoding:'utf8'})
 const result=run('-c','features.code_mode_host=true','app-server','--analytics-default-enabled','-c','features.statsig_gates=true',
   '-c','features.secret_auth_storage=true','-c','plugins.codex-app-tools@openai-bundled.mcp_servers.codex_app.enabled=true',
   '--plugin-mcp-launch-cwd','unified-computer-use@openai-bundled','cua_repl',root)
 assert.match(result.stdout,/plugins\.codex-app-tools@openai-bundled\.mcp_servers\.codex_app\.enabled=true/)
 assert.equal(result.status,0,result.stderr)
 assert.ok(result.stdout.includes('cliproxyapi.base_url="https://company.invalid/v1"'))
 assert.ok(result.stdout.includes('cliproxyapi.requires_openai_auth=false'))
 assert.doesNotMatch(result.stdout,/personal|fixture-only/)
 for(const args of [['-c','plugins.foo.mcp_servers.test.base_url=true'],['-c','features.foo=model_provider=true'],['-c','model_provider="openai"'],['--profile=official'],['--config=openai_base_url=x']])assert.equal(run(...args).status,64)
 rmSync(join(root,'cliproxyapi.key'))
 assert.equal(run('app-server').status,78)
})

test('连接测试区分超时、网络、鉴权、余额、限流和格式错误，不重试或透出原文',async()=>{
 const {probeConnection}=await import('../scripts/provider-settings.mjs')
 const cases=[
  [new DOMException('private','TimeoutError'),/45 秒/],[new TypeError('private'),/网络连接失败/],
  [new Response('private',{status:401}),/密钥.*401/],[new Response('{}',{status:403}),/权限.*403/],
  [Response.json({error:{code:'insufficient_quota'}},{status:429}),/额度不足.*429/],
  [new Response('{}',{status:429}),/请求受限.*429/],[new Response('private'),/JSON/],
  [Response.json({status:'incomplete',output_text:'partial'}),/完整有效/]
 ]
 for(const [response,pattern] of cases){
  let calls=0
  await assert.rejects(probeConnection('https://example.invalid','private','test',async()=>{
    calls++;if(response instanceof Error)throw response;return response
  }),e=>pattern.test(e.message)&&!e.message.includes('private'))
  assert.equal(calls,1)
 }
})
