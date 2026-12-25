import {execFileSync} from 'node:child_process'
import {readFileSync,accessSync,constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {routeForm as settings,revision,selectRoute} from './route-profiles.mjs'
import {configure} from './provider-settings.mjs'
import {installed,resource} from '../paths.mjs'
import {mountPredictions,suggestion} from './dev-predictions.mjs'
import {mountQuotaGuard,sanitizeRateLimit} from './quota-guard.mjs'
import {inspectSkydive} from './skydive.mjs'

const home=process.env.CODEX_HOME||join(homedir(),'.codex')
export function protectedMode(){
  if(!settings().ready)throw Error('请先配置第三方 API 地址、密钥和默认模型')
  return true
}
const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
function signedInToChatGPT(){
  try{
    const auth=JSON.parse(readFileSync(join(home,'auth.json'),'utf8'))
    return auth.auth_mode==='chatgpt'&&!!auth.tokens?.access_token
  }catch{return false}
}
export function launchOptions(){
  const selected=selectRoute('launch',settings().version)
  const wrapper=resource('scripts/managed-codex')
  accessSync(wrapper,constants.X_OK)
  return ['--env','CODEX_CLI_PATH='+wrapper,'--env','CODEX_APP_SERVER_FORCE_CLI=1','--env','LUMA_ROUTE_ID='+selected.id,'--env','CODEX_HOME='+home]
}
export function routed(pid,table,endpoint='',managed=false){
  const rows=table.trim().split('\n').map(line=>line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
  const descendants=new Set([String(pid)])
  for(let n=0;n<4;n++)for(const [,id,parent] of rows)if(descendants.has(parent))descendants.add(id)
  const servers=rows.filter(([,id,,args])=>descendants.has(id)&&args.startsWith(cli+' ')&&/\sapp-server(\s|$)/.test(args))
  return servers.length>0&&servers.every(([,,,args])=>args.match(/\bmodel_provider=/g)?.length===1&&
    (managed?args.includes('model_provider="cliproxyapi"')&&(
      args.includes('model_providers.cliproxyapi.base_url="'+endpoint+'"')&&args.includes('model_providers.cliproxyapi.env_key="LUMA_CLIPROXY_KEY"')&&
      args.includes('model_providers.cliproxyapi.requires_openai_auth='+signedInToChatGPT())):args.includes('model_provider="luma_cliproxyapi"')&&
    args.includes('env_key="LUMA_CLIPROXY_KEY"')&&
    args.includes('base_url="'+endpoint+'"'))&&args.match(/\bopenai_base_url=/g)?.length===1&&args.includes('openai_base_url="file:///dev/null"'))
}
export function runningRoute(pid,table){
  table??=execFileSync('/bin/ps',['-axww','-o','pid=,ppid=,args='],{encoding:'utf8',maxBuffer:16*1024*1024})
  const rows=table.trim().split('\n').map(line=>line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
  const children=new Set([String(pid)])
  for(let size=-1;size!==children.size;){
    size=children.size
    for(const [,id,parent] of rows)if(children.has(parent))children.add(id)
  }
  const servers=rows.filter(([,id,,args])=>children.has(id)&&args.startsWith(cli+' ')&&/\sapp-server(?:\s|$)/.test(args))
  if(!servers.length)return null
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
  const now=current?'当前默认 API：'+label(current):'当前默认 API 尚未确认'
  if(next.issue&&!next.ready)return now+'；'+next.issue
  if(next.ready&&current?.id!==next.selectedId){
    if(current&&label(current)===label(next))return now+'；配置已更新，重启后生效'
    return now+'；下次启动：'+label(next)
  }
  return now
}
export function devPanel(pid,current){
  let pending=false
  async function paint(){
    const c=current()
    if(!c||c.closed||!c.upgradeBinding)return
    const {name,token}=c.upgradeBinding
    const state=settings()
    const signedIn=signedInToChatGPT()
    const running=runningRoute(pid)
    const verified=!!running
    const route=routeLabel(running,state)
    const initial=await c.evaluate(`String(document.getElementById('cp-dock')?.shadowRoot?.querySelector('#provider-form')?.binding!==${JSON.stringify(name)})`)
    const data=initial==='true'?state:null
    await c.evaluate(`(async()=>{
      const root=document.getElementById('cp-dock')?.shadowRoot
      if(!root?.querySelector('#dev-account'))return 'waiting'
      const setup=!!root.host.dataset.setup
      const report=setup?{}:(${inspectSkydive})(window.__STATSIG__)
      const form=root.querySelector('#provider-form')
      if(form.binding!==${JSON.stringify(name)}&&${!!data}){
        form.binding=${JSON.stringify(name)}
        form.connect(${JSON.stringify(data)},payload=>window[${JSON.stringify(name)}](${JSON.stringify(token+'/provider/')}+JSON.stringify(payload)))
      }
      const account=root.querySelector('#provider-account')
      account.dataset.action=${signedIn}?'logout':'login'
      account.textContent=${signedIn}?'退出登录':'设备码登录'
      root.querySelector('#dev-account').textContent=${signedIn}?(report.matched?'ChatGPT 账号已匹配':'ChatGPT 账号待同步'):'ChatGPT 未登录'
      root.querySelector('#dev-route').textContent=${JSON.stringify(route)}
      if(setup)return 'ready'
      root.querySelector('#dev-gate').textContent='Skydive 页面开关 · '+(report.status==='无法判断'?'待确认':report.value?'已开启':'已关闭')
      const quotaKey=Symbol.for('local.luma.quotaGuard')
      if(!${verified})window[quotaKey]?.dispose()
      else if(window[quotaKey])window[quotaKey].refresh()
      else try{(${mountQuotaGuard})(${sanitizeRateLimit})}catch{}
      const key=Symbol.for('local.luma.predictions')
      if(!${verified}){
        window[key]?.dispose()
        root.querySelector('#dev-prediction').textContent='输入框预测 · 第三方 API 未确认'
      }else if(window[key])window[key].refresh()
      else try{await (${mountPredictions})(${suggestion},${JSON.stringify(running?.provider==='cliproxyapi'?['cliproxyapi','luma_cliproxyapi']:[running?.provider])})}
      catch{root.querySelector('#dev-prediction').textContent='输入框预测 · 当前版本不兼容'}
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
    try{
      if(kind==='login'){
        openLauncher(form.restart?'--login':'--login-later')
        await reply({notice:'请在 Luma 窗口查看设备码并完成授权。'})
      }else if(kind==='logout'){
        execFileSync('/usr/bin/open',[resource('scripts/dev-'+kind+'.command')],{stdio:'ignore'})
        await reply({notice:'请在终端完成账号操作，然后重启客户端'})
      }else{
        const result=await configure(kind,form)
        if(result.saved)result.state=settings()
        if(['save','restore','adopt'].includes(kind)&&result.saved&&form.restart){
          try{
            openLauncher('--restart-saved='+pid)
            result.notice='已保存，正在检查任务状态。选择稍后则下次启动生效。'
          }catch{result.notice='已保存，无法打开 Luma，请手动重启。'}
        }
        await reply(result)
      }
    }catch(e){
      await reply({error:/^[一-龥]/.test(e.message)?e.message.slice(0,75):'操作失败，请检查地址、网络或本机配置'})
    }finally{pending=false}
    await paint().catch(()=>{})
  }
  return {paint,action}
}
