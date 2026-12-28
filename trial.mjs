import {app,owner,version,clientPid,identity} from './runtime.mjs'
import {execFileSync} from 'node:child_process'
import {createServer} from 'node:net'
import {writeFileSync,appendFileSync,readFileSync} from 'node:fs'
import {setTimeout as wait} from 'node:timers/promises'
import {state,logFile,resource} from './paths.mjs'
process.chdir(state)
const cmd=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','pipe']}).trim()
function log(msg){
  console.log(msg)
  appendFileSync(logFile,new Date().toLocaleTimeString('zh-CN',{hour12:false})+'  '+msg+'\n')
}
function pid(){
  return clientPid(cmd('/bin/ps',['-axww','-o','uid=,pid=,comm=']))
}
async function quit(id,expected){
  if(!id||!expected||pid()!==id||identity(id)!==expected)throw Error('客户端进程发生变化，停止退出')
  const result=cmd('/usr/bin/osascript',['-l','JavaScript','-e','ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier('+id+').terminate'])
  if(result!=='true' && pid()) throw Error('正常退出请求未获接受')
  for(let i=0;i<60&&pid()===id;i++)await wait(500)
  if(pid())throw Error('客户端仍在运行，不强制退出')
}
async function freePort(){
  const server=createServer()
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok))
  const port=String(server.address().port)
  await new Promise(ok=>server.close(ok))
  return port
}
const mode=process.argv[2]
const original=pid()
if(mode==='preflight'){
  version()
  console.log('客户端',original,'临时端口分配测试',await freePort())
  process.exit(0)
}
if(!['start','return'].includes(mode))throw Error('参数不正确')
let launched,launchedIdentity,port
try{
  if(mode==='return'){
    throw Error('不支持恢复原版启动')
  }else{
    const release=version()
    const {migrateRoutes}=await import('./scripts/route-profiles.mjs')
    migrateRoutes()
    if(original){
      let attached=false
      try {
        const bound=owner(readFileSync('.port','utf8').trim())
        attached=bound===original
        if(!attached)log('主进程 '+original+' 与监听进程 '+bound+' 不匹配')
      }catch(e){log('连接检查失败。'+e.message)}
      if(!attached)throw Error('普通客户端仍在运行。为避免中断任务，请保存工作并完全退出后再打开「启动增强」。')
      const routing=await import('./scripts/dev-route.mjs')
      if(routing.protectedMode()&&!routing.activeRoute(original))
        throw Error('无法确认当前客户端的主对话模式。请保存任务并完全退出客户端，再启动 Luma。')
      console.log(cmd(process.execPath,[resource('session.mjs'),'on','--launcher']))
      process.exit(0)
    }
    const routing=await import('./scripts/dev-route.mjs')
    const route=routing.protectedMode()?routing:null
    const extra=route?await route.desktopLaunchOptions():[]
    port=await freePort()
    writeFileSync('.port',port,{mode:0o600})
    log('客户端 '+release+'，增强启动，回环端口 '+port)
    cmd('/usr/bin/open',['-na',app,...extra,'--args','--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port])
    let ready=false
    for(let i=0;i<30;i++){
      await wait(1000)
      if(!launched){
        launched=pid()
        if(launched)launchedIdentity=identity(launched)
      }
      if(!launched)continue
      if(pid()!==launched||!launchedIdentity||identity(launched)!==launchedIdentity)throw Error('启动的客户端已退出')
      try{ready=owner(port)===launched}catch{continue}
      if(ready)break
    }
    if(!ready)throw Error('未能确认调试进程')
    let confirmedRoute
    if(route){
      for(let i=0;i<20&&!route.activeRoute(launched);i++)await wait(500)
      const running=route.runningRoute(launched)
      const expected=extra.find(arg=>arg.startsWith('LUMA_ROUTE_ID='))?.split('=')[1]
      if(!running||running.id!==expected)throw Error('未确认本次启动选择的主对话模式，停止启动')
      confirmedRoute=running.id
    }
    log(cmd(process.execPath,[resource('session.mjs'),'on','--launcher']))
    if(confirmedRoute){
      const {markLoaded}=await import('./scripts/route-profiles.mjs')
      markLoaded(confirmedRoute)
    }
    log('请打开已有最终回复的对话。完全退出客户端即可结束增强会话。')
  }
}catch(e){
  log('未完成。'+(e.stderr?.trim()||e.message))
  process.exitCode=1
  try{
    if(launched && pid()===launched && cmd('/bin/ps',['-p',launched,'-o','args=']).split(/\s+/).includes('--remote-debugging-port='+port)){
      await quit(launched,launchedIdentity)
      log('启动失败，未回退到普通模式')
    }else if(launched&&!pid()){log('客户端已退出，未重新拉起')}
    else log('没有强制退出。若仍处于调试状态，请完全退出后正常打开客户端。')
  }catch{log('自动恢复未确认，请完全退出后正常打开客户端。')}
}

