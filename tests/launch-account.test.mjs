import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,readFileSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {launchAccountReady} from '../theme/quota-service.mjs'
import {selectRoute,routeForm} from '../scripts/route-profiles.mjs'

function fixture(t,cleanup){
  const dir=mkdtempSync(join(tmpdir(),'luma-identity-'))
  t.after(async()=>{
    await cleanup?.()
    rmSync(dir,{force:true,recursive:true,maxRetries:3})
  })
  return dir
}
test('第三方启动仅接受客户端确认的 ChatGPT 账号，拒绝空账号、API Key、异常和超时',{skip:process.platform==='win32'},async t=>{
  const root=fixture(t),cli=join(root,'mock')
  for(const [response,ready] of [[{result:{account:{type:'chatgpt',email:'user@example.invalid'}}},true],
    [{result:{account:null}},false],[{result:{account:{type:'apiKey'}}},false],[{error:{code:-32603}},false]]){
    writeFileSync(cli,`#!/bin/sh
read init
echo '{"id":1,"result":{}}'
read done
read request
printf '%s' "$request" | grep -q '"refreshToken":false' || exit 1
echo '${JSON.stringify({id:2,...response})}'
`,{mode:0o700})
    assert.equal(await launchAccountReady(cli,root),ready)
  }
  writeFileSync(cli,'#!/bin/sh\nexec sleep 10\n')
  assert.equal(await launchAccountReady(cli,root,100),false)
})
const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
test('隔离 macOS 启动，残留账号不阻止第三方会话，保留账号与配置',{skip:!existsSync(cli),timeout:15000},async t=>{
  let p
  const root=fixture(t,async()=>{
    if(p&&p.exitCode===null&&p.signalCode===null)await new Promise(done=>{p.once('close',done);p.kill('SIGKILL')})
  }),auth=JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:'fixture'}})
  const env={HOME:root,CODEX_HOME:root,PATH:process.env.PATH,HTTPS_PROXY:'http://127.0.0.1:1',HTTP_PROXY:'http://127.0.0.1:1'}
  writeFileSync(join(root,'auth.json'),auth)
  const config='model_reasoning_effort="medium"\n'
  writeFileSync(join(root,'config.toml'),config)
  const route=selectRoute('save',routeForm(root).version,{url:'https://example.invalid/v1',key:'fixture',model:'private',ids:['private']},root)
  const opts=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',`import {desktopLaunchOptions} from './scripts/dev-route.mjs';console.log(JSON.stringify(await desktopLaunchOptions()))`],{env}))
  assert.ok(opts.includes('LUMA_ACCOUNT_READY=0'))
  for(let i=1;i<opts.length;i+=2){const [key,value]=opts[i].split('=');env[key]=value}
  p=spawn(resolve('scripts/managed-codex'),['app-server','--stdio'],{env,cwd:root})
  p.stderr.resume()
  const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  async function rpc(id,method,params){
    p.stdin.write(JSON.stringify({id,method,params})+'\n')
    for(;;){const {value,done}=await lines.next();assert.ok(!done);const msg=JSON.parse(value);if(msg.id===id){assert.ok(!msg.error);return msg.result}}
  }
  await rpc(1,'initialize',{clientInfo:{name:'test',version:'1'}})
  assert.equal((await rpc(2,'account/read',{refreshToken:false})).requiresOpenaiAuth,false)
  const thread=await rpc(3,'thread/start',{cwd:root,ephemeral:true})
  assert.equal(thread.modelProvider,route.provider);assert.equal(thread.model,'private')
  assert.equal(readFileSync(join(root,'auth.json'),'utf8'),auth)
  assert.equal(readFileSync(join(root,'config.toml'),'utf8'),config)
})
