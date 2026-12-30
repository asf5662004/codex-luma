import {execFileSync} from 'node:child_process'
import {accessSync,constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {routeForm as settings,revision,selectRoute,chatGPTAccount,chatGPTProfile} from './route-profiles.mjs'
import {runDiagnostic} from './diagnostics.mjs'
import {configure} from './provider-settings.mjs'
import {installed,resource} from '../paths.mjs'
import {mountQuotaGuard,sanitizeRateLimit} from './quota-guard.mjs'
import {threadProvider} from '../theme/usage.mjs'
import {inspectSkydive} from './skydive.mjs'

const home=process.env.CODEX_HOME||join(homedir(),'.codex')
export function protectedMode(){
  const state=settings()
  if(state.mainMode==='chatgpt')return true
  if(state.blocked||state.managed&&!state.ready)throw Error(state.issue||'无法确认已绑定的第三方 API，请检查配置。')
  return state.ready
}
const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
export async function desktopLaunchOptions(){
  const options=launchOptions()
  if(!options.includes('LUMA_ROUTE_ID=chatgpt')){
    const {launchAccountReady}=await import('../theme/quota-service.mjs')
    const ready=chatGPTAccount()&&await launchAccountReady(cli,home)
    options.push('--env','LUMA_ACCOUNT_READY='+Number(ready))
  }
  return options
}
export function launchOptions(){
  const state=settings()
  if(state.mainMode==='chatgpt'&&!state.chatGPT)throw Error('请先登录 ChatGPT 账号')
  const selected=state.mainMode==='chatgpt'?{id:'chatgpt'}:selectRoute('launch',state.version)
  const wrapper=resource('scripts/managed-codex')
  accessSync(wrapper,constants.X_OK)
  // Local Work uses exec-server with its own login and sandbox flags, outside the app-server route.
  return ['--env','CODEX_CLI_PATH='+wrapper,'--env','CODEX_APP_SERVER_FORCE_CLI=1',
    '--env','CODEX_TPP_LOCAL_EXECUTOR_CLI_PATH='+cli,'--env','LUMA_ROUTE_ID='+selected.id,'--env','CODEX_HOME='+home]
}
export function routed(pid,table,endpoint='',managed=false){
  const rows=table.trim().split('\n').map(line=>line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
  const descendants=new Set([String(pid)])
  for(let n=0;n<4;n++)for(const [,id,parent] of rows)if(descendants.has(parent))descendants.add(id)
  const servers=rows.filter(([,id,,args])=>descendants.has(id)&&args.startsWith(cli+' ')&&/\sapp-server(\s|$)/.test(args))
  return servers.length>0&&servers.every(([,,,args])=>args.match(/\bmodel_provider=/g)?.length===1&&
    (managed?args.includes('model_provider="cliproxyapi"')&&(
      args.includes('model_providers.cliproxyapi.base_url="'+endpoint+'"')&&args.includes('model_providers.cliproxyapi.env_key="LUMA_CLIPROXY_KEY"')&&
      args.includes('model_providers.cliproxyapi.requires_openai_auth='+chatGPTAccount())):args.includes('model_provider="luma_cliproxyapi"')&&
    args.includes('env_key="LUMA_CLIPROXY_KEY"')&&
    args.includes('base_url="'+endpoint+'"'))&&args.match(/\bopenai_base_url=/g)?.length===1&&args.includes('openai_base_url="file:///dev/null"'))
}
export function runningRoute(pid,table){
  table??=execFileSync('/bin/ps',['-axww','-o','pid=,ppid=,args='],{encoding:'utf8',maxBuffer:16*1024*1024})
  const rows=table.trim().split('\n').map(line=>line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
  // A tool run by app-server may launch a separate CLI for tests. Stop at the
  // first app-server on each branch of the Desktop process tree.
  const byParent=new Map(),servers=[]
  for(const row of rows){
    if(!byParent.has(row[2]))byParent.set(row[2],[])
    byParent.get(row[2]).push(row)
  }
  const queue=rows.filter(row=>row[1]===String(pid))
  if(!queue.length)queue.push(...(byParent.get(String(pid))||[]))
  for(const row of queue){
    if(row[3].startsWith(cli+' ')&&/\sapp-server(?:\s|$)/.test(row[3]))servers.push(row)
    else queue.push(...(byParent.get(row[1])||[]))
  }
  if(!servers.length)return null
  const official=['model_provider="openai"','forced_login_method="chatgpt"','openai_base_url="https://chatgpt.com/backend-api/codex"','chatgpt_base_url="https://chatgpt.com/backend-api/"']
  if(servers.every(([,,,args])=>official.every(flag=>(' '+args+' ').includes(' -c '+flag+' ')&&args.split(flag.split('=')[0]+'=').length===2)))return {id:'chatgpt'}
  const id=servers[0][3].match(/\/luma-routes\/([a-f0-9-]{36})\/model-catalog\.json"/)?.[1]
  if(!id)return null
  let route
  try{route=revision(id)}catch{return null}
  const required=['model_provider="'+route.provider+'"','model="'+route.model+'"','model_catalog_json="'+route.dir+'/model-catalog.json"',
    'model_providers.'+route.provider+'.base_url="'+route.url+'"','model_providers.'+route.provider+'.env_key="LUMA_ROUTE_KEY_'+route.id.replaceAll('-','_')+'"','openai_base_url="file:///dev/null"']
  return servers.every(([,,,args])=>required.every(flag=>(' '+args+' ').includes(' -c '+flag+' ')))?route:null
}
export function activeRoute(pid){return !!runningRoute(pid)}
export function routeLabel(current,next){
  const label=r=>r.url+' · '+r.model
  if(next.mainMode==='chatgpt'){
    if(current?.id==='chatgpt')return next.chatGPT?'当前主对话使用 ChatGPT 账号':'ChatGPT 账号需要重新登录'
    return (current?'当前默认 API：'+label(current):'当前主对话未确认')+' · 等待重启后使用 ChatGPT 账号'
  }
  if(current?.id==='chatgpt')return '当前主对话使用 ChatGPT 账号 · 等待重启后使用 '+label(next)
  if(!next.ready&&!next.managed)return current?'已解除绑定，下次启动使用原有 Codex 配置':'当前使用 Codex 原有配置'
  const now=current?'当前默认 API：'+label(current):'当前默认 API 尚未确认'
  if(next.issue&&!next.ready)return now+'；'+next.issue
  if(next.ready&&current?.id!==next.selectedId){
    if(current&&label(current)===label(next))return now+'；配置已更新，重启后生效'
    return now+'；下次启动：'+label(next)
  }
  return now
}
export function devPanel(pid,current){
  let pending=false,failedProbe,workspace,workspaceRevision=0
  async function paint(){
    const c=current()
    if(!c||c.closed||!c.upgradeBinding)return
    const {name,token}=c.upgradeBinding
    const running=runningRoute(pid)
    const state=settings(home,running?.id)
    const profile=chatGPTProfile(home,next=>{
      if(workspace!==next){workspace=next;workspaceRevision++}
    })
    const signedIn=profile.signedIn
    const verified=!!running&&running.id!=='chatgpt'
    state.runningMode=running?.id==='chatgpt'?'chatgpt':verified?'proxy':'unknown'
    const waiting=state.mainMode==='chatgpt'?running?.id!=='chatgpt':state.mainMode==='proxy'&&state.selectedId!==running?.id
    const probe=failedProbe
    let recovered=null
    if(verified&&probe?.id===running.id){
      const ids=JSON.parse(await c.evaluate(`JSON.stringify(document.getElementById('cp-dock')?.shadowRoot?.querySelector('#provider-form')?.takeCompleted?.()??[])`))
      if(probe===failedProbe&&ids.some(id=>{
        const provider=threadProvider(id)
        return provider===running.provider||running.provider==='cliproxyapi'&&provider==='luma_cliproxyapi'
      })){
        recovered=probe.error
        failedProbe=null
      }
    }
    const failed=verified&&failedProbe?.id===running.id
    const badge=failed?'连接异常':waiting?'等待重启':verified?'第三方 API':running?.id==='chatgpt'?(signedIn?'ChatGPT':'需登录'):'未确认'
    const route=routeLabel(running,state)
    const runningHost=verified&&URL.canParse(running.url)?new URL(running.url).host:''
    const initial=await c.evaluate(`String(document.getElementById('cp-dock')?.shadowRoot?.querySelector('#provider-form')?.binding!==${JSON.stringify(name)})`)
    const data=initial==='true'?state:null
    await c.evaluate(`(async()=>{
      const root=document.getElementById('cp-dock')?.shadowRoot
      if(!root?.querySelector('#account-card'))return 'waiting'
      const setup=!!root.host.dataset.setup
      const report=setup?{}:(${inspectSkydive})(window.__STATSIG__)
      const form=root.querySelector('#provider-form')
      if(form.binding!==${JSON.stringify(name)}&&${!!data}){
        form.binding=${JSON.stringify(name)}
        form.connect(${JSON.stringify(data)},payload=>window[${JSON.stringify(name)}](${JSON.stringify(token+'/provider/')}+JSON.stringify(payload)))
      }
      form?.probeState?.(${JSON.stringify(failed?probe.seq:null)},${JSON.stringify(recovered)})
      form?.renderAccount?.({
        error:${!!profile.error},displayName:${JSON.stringify(state.displayName)},ready:${!!state.ready},
        signedIn:${signedIn},workspaceRevision:${workspaceRevision},version:${JSON.stringify(state.version||null)},
        email:${JSON.stringify(profile.email)},
        name:${JSON.stringify(profile.name)},
        plan:${JSON.stringify(profile.plan)},
        matched:!!report.matched,
        mainMode:${JSON.stringify(state.mainMode||'')},
        savedHost:${JSON.stringify(URL.canParse(state.url)?new URL(state.url).host:'')},
        runningDisplayName:${JSON.stringify(state.runningDisplayName)},
        pending:${waiting},runningHost:${JSON.stringify(runningHost)},runningModel:${JSON.stringify(verified?running.model:'')},
        runningMode:${JSON.stringify(state.runningMode||'unknown')},
        model:${JSON.stringify(state.model||'')}
      })
      form.showRoute(${JSON.stringify(failed?'error':waiting?'waiting':state.runningMode)},${JSON.stringify(badge)},${JSON.stringify(route)},
        ${JSON.stringify({displayName:state.displayName,url:state.url,model:state.model,mainMode:state.mainMode,pending:waiting})})
      if(setup)return 'ready'
      root.querySelector('#dev-gate').textContent='Skydive 页面开关 · '+(report.status==='无法判断'?'待确认':report.value?'已开启':'已关闭')
      const quotaKey=Symbol.for('local.luma.quotaGuard')
      if(!${verified})window[quotaKey]?.dispose()
      else if(window[quotaKey])window[quotaKey].refresh()
      else try{(${mountQuotaGuard})(${sanitizeRateLimit})}catch{}
      return 'ready'
    })()`)
  }
  function openLauncher(flag){
    const app=installed?resource('../../..'):join(homedir(),'Applications','Codex Luma DEV.app')
    execFileSync('/usr/bin/open',['-n',app,'--args',flag],{stdio:'ignore'})
  }
  async function action(kind,form){
    const c=current()
    if(!c||c.closed)return
    const reply=result=>c.evaluate(`(()=>{
      const ui=document.getElementById('cp-dock')?.shadowRoot?.querySelector('#provider-form')
      ui?.receive(${form.id},${JSON.stringify(result)})
      return 'ready'
    })()`).catch(()=>{})
    if(pending)return reply({error:'上次操作尚未完成，请重试'})
    pending=true
    const tested=kind==='probe'?settings():null
    const testId=tested&&tested.version===form.version&&!form.key&&form.url===tested.url&&form.model===tested.model?tested.selectedId:null
    try{
      if(kind==='diagnose'||kind==='diagnoseTest'){
        const snapshot=()=>{
          const running=runningRoute(pid)
          return {saved:settings(home,running?.id),running}
        }
        await reply(await runDiagnostic({...form,kind},home,snapshot,()=>{
          const {url,model}=settings()
          return configure('probe',{version:form.version,mode:'proxy',url,model,key:''})
        }))
      }else if(kind==='login'){
        openLauncher(form.restart?'--login':'--login-later')
        await reply({notice:'请在 Luma 窗口查看设备码并完成授权。'})
      }else if(kind==='logout'){
        execFileSync('/usr/bin/open',[resource('scripts/dev-'+kind+'.command')],{stdio:'ignore'})
        await reply({notice:'请在终端完成账号操作，然后重启客户端'})
      }else{
        const result=await configure(kind,form)
        if(testId)failedProbe=null
        if(result.saved){
          if(result.unchanged)form.restart=false
          const route=runningRoute(pid)
          result.state={...settings(),runningMode:route?.id==='chatgpt'?'chatgpt':route?'proxy':'unknown'}
          if(!result.unchanged&&result.state.mainMode==='chatgpt'&&kind!=='chatgpt'){
            form.restart=false;result.notice='辅助 API 已保存，主对话模式设置未变。'
          }
        }
        if(['save','restore','adopt','chatgpt','proxy'].includes(kind)&&result.saved&&form.restart){
          try{
            openLauncher('--restart-saved='+pid)
            result.notice='已保存，正在检查任务状态。选择稍后则下次启动生效。'
          }catch{result.notice='已保存，无法打开 Luma，请手动重启。'}
        }
        await reply(result)
      }
    }catch(e){
      const error=/^[一-龥]/.test(e.message)?e.message.slice(0,75):'操作失败，请检查地址、网络或本机配置'
      if(testId)failedProbe={id:testId,seq:form.id,error}
      await reply({error})
    }finally{pending=false}
    await paint().catch(()=>{})
  }
  return {paint,action}
}
