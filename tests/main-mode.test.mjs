import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {routeForm,routeKey,selectRoute,markLoaded} from '../scripts/route-profiles.mjs'
import {runningRoute,routeLabel} from '../scripts/dev-route.mjs'
import {assistantService} from '../scripts/assistant-model.mjs'
const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
function fixture(t){
  let server
  const root=mkdtempSync(join(tmpdir(),'luma-modes-'))
  t.after(async()=>{
    if(server&&server.exitCode===null&&server.signalCode===null){
      await new Promise(resolve=>{server.once('close',resolve);server.kill('SIGKILL')})
    }
    rmSync(root,{recursive:true,force:true})
  })
  const config='model_provider="custom"\nmodel="private"\nmodel_catalog_json="/missing"\nopenai_base_url="https://example.invalid"\n[model_providers.custom]\nname="custom"\nbase_url="https://example.invalid"\nwire_api="responses"\n'
  const auth=JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:'fixture'}})
  writeFileSync(join(root,'config.toml'),config)
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"private"}]')
  const state=()=>routeForm(root),set=(kind,options)=>selectRoute(kind,state().version,options,root)
  return {root,config,auth,state,set,track:p=>server=p}
}
test('切换不覆盖配置与凭据，账号主对话使用独立辅助模型，失败可恢复',async t=>{
  const {root,config,auth,state,set}=fixture(t)
  assert.throws(()=>set('chatgpt'),/登录/)
  assert.throws(()=>set('proxy'),/保存/)
  const form={url:'https://example.invalid/v1',key:'fixture',model:'private',ids:['private']}
  const first=set('save',form),prior=state()
  writeFileSync(join(root,'auth.json'),auth)
  set('chatgpt');assert.equal(state().mainMode,'chatgpt');assert.equal(state().previousMode,'proxy')
  assert.equal(state().selectedId,first.id);assert.equal(routeKey(form.url,root),'fixture')
  assert.match(routeLabel(first,state()),/等待重启/)
  assert.throws(()=>selectRoute('proxy',prior.version,{},root),/配置已变化/)
  assert.throws(()=>set('launch'),/模式已变化/)
  markLoaded('chatgpt',root);assert.equal(state().previousMode,null)
  const saved=set('save',{...form,key:'updated'});assert.equal(state().mainMode,'chatgpt')
  const handle=assistantService(root,async(url,req)=>{
    assert.equal(req.headers.Authorization,'Bearer updated');return {ok:true,json:async()=>({output_text:'改写结果'})}
  })
  assert.deepEqual(await handle({kind:'optimize',version:state().version,model:'private',text:'草稿',template:'改写'}),{text:'改写结果'})
  set('proxy');assert.equal(state().previousMode,'chatgpt');assert.equal(set('launch').id,saved.id)
  markLoaded(saved.id,root);assert.equal(state().previousMode,null)
  assert.equal(readFileSync(join(root,'config.toml'),'utf8'),config);assert.equal(readFileSync(join(root,'auth.json'),'utf8'),auth)
})
test('隔离真实 app-server，覆盖第三方供应商、模型目录与地址，限制 ChatGPT 登录',{skip:!existsSync(cli),timeout:15000},async t=>{
  const {root,auth,config,set,track}=fixture(t)
  const wrapper=resolve('scripts/managed-codex'),env={HOME:root,CODEX_HOME:root,PATH:process.env.PATH,LUMA_ROUTE_ID:'chatgpt',OPENAI_API_KEY:'fake',OPENAI_BASE_URL:'https://example.invalid',HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1'}
  assert.equal(spawnSync(wrapper,['app-server','--stdio'],{env}).status,78)
  writeFileSync(join(root,'auth.json'),auth);set('chatgpt')
  const launch=spawnSync(process.execPath,['--input-type=module','-e',
    `import {desktopLaunchOptions} from './scripts/dev-route.mjs';console.log(JSON.stringify(await desktopLaunchOptions()))`],{env,encoding:'utf8'})
  assert.equal(launch.status,0,launch.stderr)
  const options=JSON.parse(launch.stdout)
  assert.ok(options.includes('CODEX_CLI_PATH='+wrapper))
  assert.ok(options.includes('LUMA_ROUTE_ID=chatgpt'))
  const executor=options.find(v=>v.startsWith('CODEX_TPP_LOCAL_EXECUTOR_CLI_PATH='))?.split('=')[1]
  assert.equal(executor,cli)
  const help=spawnSync(executor,['-c','forced_login_method="chatgpt"','exec-server','--help'],{cwd:root,env,encoding:'utf8'})
  assert.equal(help.status,0,help.stderr)
  assert.match(help.stdout,/--environment-id/)
  const p=track(spawn(wrapper,['app-server','--stdio'],{cwd:root,env}))
  const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  let id=0
  async function rpc(method,params){
    p.stdin.write(JSON.stringify({id:++id,method,params})+'\n')
    for(;;){const {value,done}=await lines.next();assert.ok(!done);const msg=JSON.parse(value);if(msg.id===id){assert.ok(!msg.error,JSON.stringify(msg.error));return msg.result}}
  }
  await rpc('initialize',{clientInfo:{name:'test',version:'1'},capabilities:{experimentalApi:true}})
  assert.equal(runningRoute(p.pid)?.id,'chatgpt')
  const {config:c}=await rpc('config/read',{includeLayers:false})
  assert.equal(c.model_provider,'openai');assert.equal(c.forced_login_method,'chatgpt');assert.match(c.openai_base_url,/^https:\/\/chatgpt\.com\//)
  assert.match(c.model_catalog_json,/official-models/)
  const thread=await rpc('thread/start',{cwd:root,ephemeral:true})
  assert.equal(thread.modelProvider,'openai');assert.notEqual(thread.model,'private')
  assert.equal(readFileSync(join(root,'config.toml'),'utf8'),config);assert.equal(readFileSync(join(root,'auth.json'),'utf8'),auth)
})

test('桌面服务下的测试进程不改变运行模式，同级服务冲突仍提示未确认',()=>{
  const flags=' -c model_provider="openai" -c forced_login_method="chatgpt" -c openai_base_url="https://chatgpt.com/backend-api/codex" -c chatgpt_base_url="https://chatgpt.com/backend-api/" app-server'
  const tree='10 1 Desktop\n11 10 Helper\n12 11 '+cli+flags+'\n13 12 node\n14 13 '+cli+' app-server'
  assert.equal(runningRoute(10,tree)?.id,'chatgpt')
  assert.equal(runningRoute(10,tree+'\n15 11 '+cli+' app-server'),null)
})
