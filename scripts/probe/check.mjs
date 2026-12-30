import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,appendFileSync,statSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {userInfo} from 'node:os'
import {join} from 'node:path'
import {switchOnce} from '../../startup.mjs'

function guard(){
  if(process.getuid()!==502||process.geteuid()!==502||userInfo().username!=='lumatest'||
     process.env.HOME!=='/Users/lumatest'||statSync('/dev/console').uid!==502)throw Error('wrong-user')
}
guard()
const root=import.meta.dirname
const result='/Users/lumatest/Public/Luma-probe-'+Date.now()+'.log'
writeFileSync(result,'',{flag:'wx',mode:0o644})
function log(line){console.log(line);appendFileSync(result,new Date().toISOString()+' '+line+'\n')}
let stage='预检'
function step(name){stage=name;log(name)}
const candidate=join(root,'Codex Luma.app')
const engine=candidate+'/Contents/Resources/engine'
const {version,owner,identity,clientPid}=await import(engine+'/runtime.mjs')
const {connect}=await import(engine+'/connection.mjs')
const run=(file,args,timeout=10000)=>execFileSync(file,args,{timeout,encoding:'utf8',stdio:'pipe'}).trim()
function pid(){
  guard()
  return clientPid(run('/bin/ps',['-axww','-o','uid=,pid=,comm=']))
}
async function main(){
  step('测试账号 UID 502，客户端 '+version())
  const existing=pid()
  if(existing){
    step('等待已有实例退出。请在 Luma Test 的 Codex 中保存工作并按 Command + Q，脚本将在退出后自动继续，最多等待 3 分钟。')
    const deadline=Date.now()+180000
    while(pid()===existing&&Date.now()<deadline)await wait(1000)
    if(pid()){
      process.exitCode=2
      return log('未执行切换：等待超时或出现其他实例。')
    }
    await wait(1000)
    if(pid())throw Error('conflict')
  }
  run('/usr/bin/codesign',['--verify','--deep','--strict',candidate])
  const pre=run(candidate+'/Contents/MacOS/CodexLuma',['--preflight'])
  if(!pre.includes('客户端 undefined')||pid())throw Error('preflight')
  step('跨用户过滤通过，等待系统启动事件')
  const first=run(join(root,'probe-launch'),[],30000)
  const stamp=identity(first)
  function sameInstance(){
    return !!stamp&&pid()===first&&identity(first)===stamp
  }
  if(!sameInstance())throw Error('identity')
  step('系统事件与普通启动匹配，PID '+first)
  const mode=process.argv[2]==='ask'?'ask':'auto'
  const status=await switchOnce({mode,instances:1,ownedLaunch:true},{
    sameInstance,empty:()=>!pid(),
    confirm:()=>run('/usr/bin/osascript',['-e','button returned of (display dialog "仅重启刚启动的测试实例并加载增强？" buttons {"保持原版","加载增强"} default button 1)'],60000)==='加载增强',
    async quit(){
      step('请求正常退出受控测试实例')
      if(!sameInstance())throw Error('identity')
      const ok=run('/usr/bin/osascript',['-l','JavaScript','-e','ObjC.import("AppKit");const a=$.NSRunningApplication.runningApplicationWithProcessIdentifier('+first+'); if(ObjC.unwrap(a.bundleIdentifier)!=="com.openai.codex" || ObjC.unwrap(a.bundleURL.path)!=="/Applications/ChatGPT.app")throw Error();a.terminate'])
      if(ok!=='true')throw Error('declined')
      for(let i=0;i<60&&pid()===first;i++)await wait(250)
      if(pid())throw Error('conflict')
    },
    start(){
      step('调用安装版增强启动流程')
      if(pid())throw Error('conflict')
      run(process.execPath,[engine+'/trial.mjs','start'],55000)
    }
  })
  if(status!=='started')return log('停止切换：'+status)
  const second=pid(),secondStamp=identity(second)
  const port=readFileSync('/Users/lumatest/Library/Application Support/Codex Luma/.port','utf8').trim()
  step('验证增强进程和端口归属')
  function verify(){
    if(!secondStamp||second!==pid()||identity(second)!==secondStamp||owner(port)!==second)throw Error('identity')
  }
  verify()
  step('增强进程已确认 PID '+second+'，等待主窗口')
  const until=Date.now()+45000
  let current=''
  while(Date.now()<until){
    verify()
    let connection
    try{
      connection=await connect(port,second)
      verify()
      const state=await connection.evaluate(`document.querySelector('#cp-dock')?.shadowRoot?.querySelector('#prism')?'ready':document.querySelector('#root main[data-app-shell-main-surface]')?'shell':'pending'`)
      if(state==='ready')return log('通过：主窗口已加载 Luma 设置控件。测试实例保留，请自行按 Command + Q 退出。')
      if(current!==state)step(state==='shell'?'已连接主界面，等待增强控件':'已连接，等待客户端主界面')
      current=state
    }catch(e){
      if(['wrong-user','identity'].includes(e.message))throw e
      if(current!=='disconnected')step('等待唯一可连接主窗口')
      current='disconnected'
    }finally{connection?.close()}
    await wait(1200)
  }
  process.exitCode=2
  log('未确认增强控件。保留测试窗口，请记录当前画面。')
}
process.on('exit',code=>log('进程结束 '+code+'，最后阶段 '+stage))
main().catch(e=>{log('停止于 '+stage+'，错误 '+(e.code||e.name));process.exitCode=1})
