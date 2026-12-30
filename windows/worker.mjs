import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {copyFileSync,renameSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepare,launchSettings} from './route.mjs'
import {createServer} from 'node:net'
import {createInterface} from 'node:readline'
import {setTimeout as wait} from 'node:timers/promises'
import {discover,expectClient,owner,verify,activate,windowVisible,confirmServer} from './runtime.mjs'
import {probe,verifySurface} from './surface.mjs'
import {connect} from './connection.mjs'
import {ensureVisual,removeVisual} from './theme/bridge.mjs'
import {monitorUsage} from './theme/usage.mjs'

if(process.argv[2]==='--desktop-state'){try{const {exe,pids,hidden,windowless}=discover({windows:true});writeFileSync(1,JSON.stringify({exe,pids,hidden,windowless}))}catch{process.exitCode=1}process.exit(process.exitCode??0)}
if(process.argv[2]==='--desktop'){try{writeFileSync(1,JSON.stringify(discover().exe))}catch{process.exitCode=1}process.exit(process.exitCode??0)}
if(process.argv[2]==='--voice'){await import('./voice.mjs');await new Promise(()=>{})}
if(/^--account-(read|login|logout)$/.test(process.argv[2])){await (await import('./account.mjs')).run(process.argv[2].slice(10));process.exit(process.exitCode??0)}
const reader=readFileSync(new URL('reader.js',import.meta.url),'utf8')
const local=process.env.LOCALAPPDATA
const profileDir=join(local??'', 'Codex Luma Preview07')
if(process.argv[2]==='--prepare'&&process.platform==='win32'){
  try{
    const request=JSON.parse(readFileSync(0,'utf8'))
    const app=discover({runtime:true})
    if(!app.running||!app.cli||app.cli!==process.env.LUMA_EXPECTED_RUNTIME)throw Error()
    if(app.exe.toLowerCase()!==process.env.LUMA_DESKTOP?.toLowerCase())throw Error()
    request.signedIn=!request.official&&process.env.LUMA_ACCOUNT_READY==='1'&&(await import('./account.mjs')).hasSession()
    writeFileSync(1,JSON.stringify(prepare(request,app.cli,profileDir)))
  }catch{process.exitCode=78}
}else if(process.argv[2]==='--self-test'){
  const row={pid:10,address:'127.0.0.1',sameUser:true,started:'1',exe:'Codex.exe'}
  verify([row],row)
  new Function('return '+reader)
  new Function('return '+readFileSync(new URL('theme/visual.js',import.meta.url),'utf8'))
  process.exit(0)
}
if(process.argv[2]==='--prepare')process.exit(process.exitCode??0)
if(process.argv[2]!=='--run'||process.platform!=='win32')process.exit(64)
let child,clientName,port,session,stopUsage,timer,refresh,closing=false
const report=text=>{if(!closing)console.log(text)}
const commands=createInterface({input:process.stdin})
commands.on('close',()=>{closing=true})
process.stdout.on('error',()=>commands.close())
class LaunchError extends Error {}
const hiddenMessage='hidden:检测到隐藏窗口。若托盘有 Codex，请从那里打开或退出。否则请重新检测。'
function code(e){
  if(/^[A-Z][A-Z0-9_]{1,30}$/.test(e.code))return e.code
  if(Number.isInteger(e.status))return '0x'+(e.status>>>0).toString(16).toUpperCase()
  return '未知错误'
}
let route
function routeReady(){
  if(!route)return true
  try{
    const pid=Number(readFileSync(join(profileDir,route.ticket+'.pid'),'utf8'))
    if(!Number.isSafeInteger(pid)||pid<=0)return false
    if(pid!==route.pid){
      if(!confirmServer(pid,route.cli,route.ticket,route.official))return false
      route.pid=pid
    }
    process.kill(pid,0)
    return true
  }catch{return false}
}
const unconfirmed=()=>route?.official?'未确认官方账号服务已加载，增强未启用。':'未确认第三方 API 已加载，增强未启用。请完全退出客户端，检查商店启动权限及模型配置。'
async function launch(id,official){
  let app
  try{
    app=discover({runtime:!!id,windows:true})
    if(!app.running&&app.windowless){
      // Allow an in-progress startup to create its first window before deciding.
      await wait(1000)
      app=discover({runtime:!!id,windows:true})
    }
  }catch(e){throw new LaunchError(e.message)}
  if(app.hidden)throw new LaunchError(hiddenMessage)
  const {exe,appId,running}=app
  if(official){
    const profile=await (await import('./account.mjs')).account('read',app.cli).catch(()=>null)
    if(!profile?.signedIn)throw new LaunchError('无法确认官方账号，请在「账号与模型」登录或选择第三方 API。未自动切换。')
  }
  if(running)throw new LaunchError(`external:${app.name} 已在运行。请保存工作，确认重启后加载增强。`)
  const server=createServer()
  try{
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    port=String(server.address().port)
  }catch(e){throw new LaunchError(`本机端口分配失败（${code(e)}），请检查系统网络限制。`)}
  finally{if(server.listening)await new Promise(resolve=>server.close(resolve))}
  if(closing)return
  function exited(){if(process.platform==='win32')report('ui:unmanaged');child=null;session?.stopPanel?.();session?.close();session=null;clearInterval(timer);timer=null;stopUsage?.();stopUsage=null;report('ready:桌面应用已退出。')}
  const args=['--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port]
  const direct=async(file,env)=>{
    const proc=spawn(file,args,{stdio:'ignore',detached:true,windowsHide:false,env})
    await once(proc,'spawn')
    proc.unref()
    proc.once('exit',exited)
    child=proc
  }
  route=null
  // Pin the encrypted connection for all server restarts of this desktop.
  const active=join(profileDir,'active.dat')
  if(id){
    const tmp=active+'.tmp'
    copyFileSync(join(profileDir,'connection.dat'),tmp)
    renameSync(tmp,active)
  }else rmSync(active,{force:true})
  if(id){
    // Store activation does not accept a per-launch environment. Never retry
    // through that path once a third-party connection was requested.
    const settings=launchSettings(id,join(import.meta.dirname,'..','CodexLuma.exe'))
    settings.env.LUMA_DESKTOP=exe
    if(!app.cli)throw new LaunchError('官方运行时未确认，已停止启动。')
    settings.env.LUMA_EXPECTED_RUNTIME=app.cli
    // Keep Local Work out of the app-server bridge and its process identity tracking.
    settings.env.CODEX_TPP_LOCAL_EXECUTOR_CLI_PATH=app.cli
    const ready=!official&&(await import('./account.mjs')).hasSession()&&
      await (await import('./theme/quota-service.mjs')).launchAccountReady(app.cli)
    settings.env.LUMA_ACCOUNT_READY=ready?'1':'0'
    if(closing)return
    route={id,official,since:Date.now(),ticket:settings.ticket,cli:app.cli}
    args.push('codex://threads/new')
    try{await direct(exe,settings.env)}catch(error){
      const alias=join(local,'Microsoft','WindowsApps','chatgpt-desktop.exe')
      try{
        if(app.name!=='ChatGPT'||!app.alias)throw error
        await direct(alias,settings.env)
      }catch(e){throw new LaunchError(`${official?"账号模式":"第三方"}启动被阻止（${code(error)} / ${code(e)}）。请检查 ChatGPT 应用执行别名，未切换启动模式。`)}
    }
  }else{
    let activationError
    try{child={pid:activate(appId,port)}}
    catch(error){
      activationError=code(error)
      if(error.code==='ETIMEDOUT')throw new LaunchError('商店激活超时，请检查桌面应用是否已经启动后再重试。')
    }
    if(child){
      const watch=setInterval(()=>{
        try{process.kill(child.pid,0)}catch(err){if(err.code==='ESRCH'){clearInterval(watch);exited()}}
      },1500)
      watch.unref()
    }else{
      try{await direct(exe,process.env)}catch(e){
        throw new LaunchError(`商店激活失败（${activationError}），直接启动失败（${code(e)}）。请用普通用户单独打开 ${app.name}，检查商店版是否正常。`)
      }
    }
  }
  if(process.platform==='win32')report('ui:managed:'+child.pid)
  clientName=app.name
  expectClient({port,exe,pid:child.pid})
}
async function restore(){
  clearInterval(timer);timer=null;stopUsage?.();stopUsage=null
  await refresh
  const c=session;session=null
  if(!c)return '当前无活动增强连接。'
  try{return await detach(c)}finally{c.close()}
}
async function detach(c){
  c.stopPanel?.()
  if(c.closed||!c.lumaMounted)return '当前无活动增强连接。'
  await c.evaluate(removeVisual)
  const result=await c.evaluate(reader+'("off")')
  c.lumaMounted=false
  return result
}
const loginMessage=()=>route?.official?'ChatGPT 账号模式停在登录页，增强未启用。请检查账号授权。':route?'第三方服务进程已启动，但仍显示登录页。未进入 Codex，增强未启用。':'原有配置启动，未加载第三方 API。当前是登录页，增强未启用。请退出桌面客户端后重新配置。'
const unknownMessage='未确认 Codex 工作区，增强未启用。'
const enabled=state=>state==='enabled'||state==='reader'
const message=state=>state==='enabled'?'enabled:已检测到 Codex 工作区，增强已启用。':
  state==='reader'?'reader:已检测到 Codex 工作区，仅阅读增强已启用。':state==='login'?loginMessage():unknownMessage
async function mount(c){
  const page=await c.evaluate(probe)
  if(page!=='codex')return page
  const state=await ensureVisual(c)
  if(state==='已检测到其他主题实例')throw Error(state)
  if(state==='等待主界面'||state==='正在载入 Codex Luma')return 'pending'
  c.lumaMounted=true
  if(state==='登录前设置')return 'login'
  if(state!=='仅阅读增强'&&!state.startsWith('Codex Luma '))return 'pending'
  const {attachPanel}=await import('./panel.mjs')
  c.quotaRoute=()=>route&&!route.official&&routeReady()?{id:route.id,provider:'luma_windows',since:route.since}:null
  await attachPanel(c,route?.id,undefined,route?.official,routeReady)
  await c.evaluate(reader+'("ensure")')
  return c.evaluate(verifySurface)
}
// Once verified, the desktop process owns the monitor, not the current chat.
function monitor(initial){
  const desktop=child
  let previous=initial,failures=0,retryAt=0,delay=3500,mounted=true
  const active=()=>!closing&&child===desktop&&timer===watch
  stopUsage=monitorUsage(()=>enabled(previous)?session:null,()=>{})
  session.refreshUsage=stopUsage.refresh
  async function check(){
    if(!routeReady())return 'unverified'
    if(!session||session.closed){
      session?.stopPanel?.();session=null
      if(Date.now()<retryAt)return 'reconnecting'
      try{
        const pid=owner(port)
        if(pid!==desktop.pid)return 'mismatch'
        const next=await connect(port,pid)
        if(!active()||!routeReady()){next.close();return 'unverified'}
        // A socket loss need not have destroyed the original document.
        next.lumaMounted=mounted
        next.refreshUsage=stopUsage.refresh
        session=next
        delay=3500;retryAt=0
      }catch(error){
        if(error.code==='OWNER_MISMATCH')return 'mismatch'
        retryAt=Date.now()+delay;delay=Math.min(delay*2,30000)
        return 'reconnecting'
      }
    }
    const c=session
    try{
      const state=await mount(c)
      if(state==='login'||state==='chatgpt')await detach(c)
      else if(!enabled(state)&&c.lumaMounted){
        // Keep the existing language lease alive without mounting on another page.
        await c.evaluate(`(()=>{document.getElementById('cp-dock')?.shadowRoot?.getElementById('provider-form')?.keepLanguage?.();return 'ok'})()`)
      }
      mounted=c.lumaMounted
      failures=0
      if(state==='login'&&route&&!route.official)return 'recovery'
      return enabled(state)?state:'waiting'
    }catch{
      if(!c.closed&&++failures<3)return 'waiting'
      c.stopPanel?.();c.close();failures=0
      return 'reconnecting'
    }
  }
  const watch=timer=setInterval(async()=>{
    if(refresh||!active())return
    refresh=check().catch(()=>'reconnecting')
    const next=await refresh
    refresh=null
    if(!active())return
    if(next==='unverified'||next==='mismatch'){
      await restore().catch(()=>{})
      if(child===desktop)report(next==='mismatch'?'无法确认调试端口归属，已停止连接。':unconfirmed())
      return
    }
    if(previous===next)return
    previous=next
    report(next==='recovery'?'recovery:当前显示登录页。请保存工作，确认重启以恢复第三方 API。':
      next==='waiting'?'waiting:返回会话后将自动恢复增强。':
      next==='reconnecting'?'reconnecting:正在核验原客户端并尝试恢复增强。':message(next))
  },3500)
}
async function start(id='',official=false){
  if(child&&id!==(route?.id??''))throw new LaunchError('连接设置已变化，请完全退出桌面应用后再启动。')
  if(session&&!session.closed){
    await refresh
    const current=await session?.evaluate(verifySurface).catch(()=>'unknown')
    if(enabled(current)&&routeReady())return message(current)
  }
  await restore()
  if(!child)await launch(id,official)
  const deadline=Date.now()+45000
  let visible=false,nextCheck=0,loginSince=0
  let reason='客户端没有及时打开主界面。'
  while(!closing&&child&&Date.now()<deadline){
    await wait(600)
    if(closing||!child)break
    if(!visible&&Date.now()>=nextCheck){
      visible=windowVisible()
      nextCheck=Date.now()+3000
      if(visible)report(`progress:${clientName} 窗口已打开，正在连接增强…`)
    }
    if(!routeReady()){reason=unconfirmed();continue}
    if(!session||session.closed){
      let pid
      try{pid=owner(port)}catch{reason='未检测到属于当前 Codex 的本机调试端口。';continue}
      try{session=await connect(port,pid)}catch{reason='端口已确认，无法连接唯一的 Codex 主窗口。';continue}
      reason='客户端没有及时打开主界面。'
    }
    try{
      const state=await mount(session)
      if(state==='login'){
        // The desktop may briefly show sign-in before the local server replies.
        if(route){
          if(!loginSince)loginSince=Date.now()
          if(Date.now()-loginSince<10000&&Date.now()+600<deadline)continue
        }
        await restore().catch(()=>{})
        return loginMessage()
      }
      loginSince=0
      if(!enabled(state)){
        reason=state==='pending'?'增强组件尚未就绪。':unknownMessage
        continue
      }
      monitor(state)
      return message(state)
    }catch{await restore().catch(()=>{});throw new LaunchError(`${clientName} 已启动，界面增强加载失败。`)}
  }
  await restore().catch(()=>{})
  if(!child)throw new LaunchError('桌面应用启动后已退出，请检查是否有其他实例。')
  if(!routeReady()){
    const stages={profile:'无法读取本次连接，或配置已变化',prepare:'无法确认商店客户端、启动参数或内置模型目录',server:'内置 Codex 服务启动失败',identity:'未确认内置 Codex 服务的进程归属'}
    let stage
    try{stage=readFileSync(join(profileDir,route.ticket+'.stage'),'utf8')}catch{}
    return Object.hasOwn(stages,stage)?stages[stage]+'，增强未启用。':unconfirmed()
  }
  return (visible||windowVisible()?`${clientName} 窗口已打开，增强未连接。`:'未确认桌面窗口。')+reason
}
function inspectDesktop(){
  try{
    const app=discover({windows:true})
    report(app.hidden?hiddenMessage:app.running?`external:${app.name} 已运行，请保存工作，确认重启后加载增强。`:`ready:已检测到 ${app.name} 桌面入口。`)
  }
  catch(e){report(e.message)}
}
try{
  inspectDesktop()
  for await(const command of commands){
    if(closing)break
    if(/^language:[a-zA-Z0-9-]+$/.test(command)){
      process.env.LUMA_UI_LANGUAGE=command.slice(9)
      if(session&&!session.closed){
        const {languageRequest}=await import('./theme/language.mjs')
        await languageRequest(session,'refresh')
      }
      continue
    }
    if(command==='inspect'){if(!child)inspectDesktop();continue}
    if(command==='refresh-account'){void session?.refreshProfile?.();continue}
    const request=/^start:([a-f0-9]{32})$/.exec(command)
    const official=/^start-chatgpt:([a-f0-9]{32})$/.exec(command)
    const native=command==='start-native'
    if(!request&&!official&&!native&&command!=='restore'){report('启动指令无效。');continue}
    try{report(official?await start(official[1],true):native?await start():request?await start(request[1]):'restored:'+await restore())}
    catch(e){report(e instanceof LaunchError?e.message:`${request||official||native?'启动增强':'恢复界面'}失败（${code(e)}）。`)}
  }
}finally{await restore().catch(()=>{})}
