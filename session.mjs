import {monitorUsage} from './theme/usage.mjs'
import {upgrade} from './upgrade.mjs'
import {checkForUpdate} from './scripts/update-check.mjs'
import {ensureVisual,bindUpgrade,showUpgrade} from './theme/bridge.mjs'
import {readFileSync,writeFileSync,unlinkSync,appendFileSync,watch} from 'node:fs'
import {spawn,execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {state,logFile,resource,installed} from './paths.mjs'
import {owner,identity,version} from './runtime.mjs'
import {connect} from './connection.mjs'
import {DISCOVERY_BACKOFF,nextDiscoveryDelayMs,discoveryLogIntervalMs} from './vendor/backoff.mjs'
process.chdir(state)
const read=f=>readFileSync(f,'utf8').trim()
const stateFile='.watch'
function current(){
  let state
  try{state=JSON.parse(read(stateFile))}catch{return null}
  return state.worker && identity(state.pid)===state.worker ? state : null
}
function report(message){
  appendFileSync(logFile,new Date().toLocaleTimeString('zh-CN',{hour12:false})+'  '+message+'\n')
}
async function stop(){
  const state=current()
  if(!state)return
  unlinkSync(stateFile)
  for(let i=0;i<100;i++){
    if(identity(state.pid)!==state.worker)return
    await wait(100)
  }
  throw Error('监测器未退出，暂停未确认')
}
async function monitor(port,appPid,start){
  const worker=identity(process.pid)
  if(!worker||!start||identity(appPid)!==start)throw Error('进程已变化')
  const token=JSON.stringify({pid:process.pid,worker,appPid,start,port})
  writeFileSync(stateFile,token,{flag:'wx',mode:0o600})
  const active=()=>{try{return read(stateFile)===token&&read('.port')===port}catch{return false}}
  let session,timer,resume,dirty=false,stopped=false
  const {devPanel,runningRoute}=await import('./scripts/dev-route.mjs')
  const dev=devPanel(appPid,()=>session),since=Date.now()
  function wake(){
    dirty=true
    if(resume)resume()
  }
  const currentVersion=JSON.parse(read(resource('package.json'))).version
  let updating=false,notice='',pendingUpgrade,updateCheckInFlight=false
  let updateInfo={available:false,version:null,notesUrl:null,checking:false}
  function progress(text){
    notice=text
    if(session&&!session.closed)showUpgrade(session,notice,updating,updateInfo).catch(wake)
  }
  async function runUpdateCheck(manual=false){
    if(updateCheckInFlight||updating||stopped||!active())return
    updateCheckInFlight=true
    if(manual){
      updateInfo={...updateInfo,checking:true}
      progress('正在检查更新…')
    }
    try{
      const result=await checkForUpdate(currentVersion)
      updateInfo={available:!!result.available,version:result.version??null,notesUrl:result.notesUrl??null,checking:false}
      if(result.available){
        notice=''
      }else if(manual){
        notice=result.error||(result.checked?'已是最新版本 · v'+currentVersion:'')
      }
    }catch{
      updateInfo={...updateInfo,checking:false}
      if(manual)notice='无法连接 GitHub，请检查网络后重试'
    }finally{
      updateCheckInFlight=false
      if(session&&!session.closed)showUpgrade(session,notice,updating,updateInfo).catch(wake)
    }
  }
  const initialUpdateTimer=setTimeout(()=>{runUpdateCheck(false)},5000)
  const periodicUpdateTimer=setInterval(()=>{runUpdateCheck(false)},6*60*60*1000)
  async function requestUpgrade(){
    if(updating||stopped||!active())return
    updating=true
    progress('正在检查正式版本…')
    try{notice=await upgrade(progress)}
    catch{notice='升级异常，请检查安装目录'}
    finally{updating=false;progress(notice)}
  }
  let settingsTask
  function settings(){
    if(settingsTask||stopped||updating||!active())return
    settingsTask=spawn('/usr/bin/open',['-n','-W',resource('../../..'),'--args','--settings'],{stdio:'ignore'})
    settingsTask.once('error',()=>progress('无法打开启动设置'))
    settingsTask.once('close',code=>{
      settingsTask=null
      if(code)progress('无法打开启动设置')
    })
  }
  const listener=watch('.',(_,name)=>{if(!name||name===stateFile||name==='.port')wake()})
  const finish=()=>{stopped=true;wake()}
  process.once('SIGTERM',finish)
  process.once('SIGINT',finish)
  let gap=DISCOVERY_BACKOFF.initialMs,outage=0,logged=0,previous=''
  const stopUsage=monitorUsage(()=>session,report)
  const code=read(resource('reader.js'))+'("ensure")'
  try{
    report('自动恢复监测已启动，绑定客户端进程 '+appPid)
    process.send?.('ready')
    process.disconnect?.()
    while(!stopped&&active()&&identity(appPid)===start){
      dirty=false
      let delay=10000
      try{
        if(!session||session.closed){
          if(owner(port)!==appPid)break
          session=await connect(port,appPid)
          session.wake=wake
          session.refreshUsage=stopUsage.refresh
          session.quotaRoute=()=>{
            const route=runningRoute(appPid)
            return route?.provider?{id:route.id,provider:route.provider,since}:null
          }
          try{
            await bindUpgrade(session,()=>{
              if(!updating)pendingUpgrade=requestUpgrade()
            },installed?settings:undefined,dev?.action,()=>{runUpdateCheck(true)})
          }catch{report('升级按钮连接失败，阅读增强继续运行')}
          try{await session.send('Page.enable')}catch{/* 旧版客户端仍可定时检查 */}
        }
        if(!active()||stopped)break
        let result=await session.evaluate(code)
        try{
          result+=' · '+await ensureVisual(session)
          await showUpgrade(session,notice,updating,updateInfo)
          await dev?.paint()
        }catch(error){
          result+=' · 主题未加载 '+error.message.slice(0,100)
        }
        if(result!==previous||outage||result.startsWith('已启用重点增强'))report('自动恢复 · '+result)
        previous=result
        if(result.startsWith('等待'))delay=3000
        gap=DISCOVERY_BACKOFF.initialMs
        outage=0
      }catch(e){
        if(session){session.wake=null;session.close();session=null}
        const now=Date.now()
        if(!outage)outage=now
        if(now-logged>=discoveryLogIntervalMs(gap)){
          report('等待恢复 · '+e.message.slice(0,120))
          logged=now
        }
        delay=gap
        gap=nextDiscoveryDelayMs(gap,now-outage)
      }
      if(!dirty&&!stopped&&active())await new Promise(resolve=>{
        resume=()=>{clearTimeout(timer);resume=null;resolve()}
        timer=setTimeout(resume,delay)
      })
    }
  }finally{
    clearTimeout(initialUpdateTimer)
    clearInterval(periodicUpdateTimer)
    stopUsage()
    listener.close()
    session?.close()
    await pendingUpgrade
    try{if(read(stateFile)===token)unlinkSync(stateFile)}catch{}
    report('监测已停止，未重新启动客户端')
  }
}
async function start(port,launcher){
  version()
  const appPid=owner(port),start=identity(appPid)
  const old=current()
  if(old?.appPid===appPid&&old.start===start&&old.port===port)return '本次会话已开启自动恢复'
  if(old)await stop()
  else try{unlinkSync(stateFile)}catch(e){if(e.code!=='ENOENT')throw e}
  const child=spawn(process.execPath,[resource('session.mjs'),'watch',port,appPid,start],{detached:true,stdio:['ignore','ignore','ignore','ipc']})
  await new Promise((ok,no)=>{
    child.once('error',no)
    child.once('exit',()=>no(Error('监测器启动失败，请检查已有会话')))
    child.once('message',msg=>msg==='ready'?ok():no(Error(String(msg))))
  })
  child.unref()
  if(launcher)console.log(`LUMA_SESSION=${appPid},${child.pid}`)
  return '已开启本次会话自动恢复'
}
try{
  const [action,...args]=process.argv.slice(2)
  if(action==='watch'){await monitor(...args);process.exit(0)}
  else if(action==='off'){
    await stop()
    console.log('已停止自动恢复')
    console.log(execFileSync(process.execPath,[resource('control.mjs'),'off'],{encoding:'utf8'}).trim())
  }else if(action==='check'){
    console.log(current()?'自动恢复监测运行中':'自动恢复监测未运行')
    console.log(execFileSync(process.execPath,[resource('control.mjs'),'check'],{encoding:'utf8'}).trim())
  }else if(action==='on')console.log(await start(read('.port'),args[0]==='--launcher'))
  else throw Error('未知会话操作')
}catch(e){
  const reason=e.code==='ENOENT'?'尚无增强会话，请先运行「启动增强」':e.stderr?.trim()||e.message
  if(process.connected)process.send(reason)
  else console.error(reason)
  process.exitCode=1
}
