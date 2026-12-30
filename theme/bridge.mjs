// Codex Luma integration, 2026-12-15. GPL-3.0-only.
import {languageRequest,preference,systemLanguage} from './language.mjs'
import {sendCalendar} from './reset-calendar.mjs'
import {installed} from '../paths.mjs'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
// A still-open desktop can retain a different build with the same product version.
let visual
function visualBundle(){
  if(visual)return visual
  const payload=readFileSync(new URL('./visual.js',import.meta.url),'utf8')
  const revision=createHash('sha256').update(payload).digest('hex')
  const status=`(()=>{
  const dock=document.getElementById('cp-dock')
  const current=dock?.dataset.lumaVisual==='${revision}'
  if(!document.querySelector('#root main[data-app-shell-main-surface]')){
    if(!document.querySelector('#root')?.firstElementChild)return '等待主界面'
    return current && dock?.dataset.setup && dock.shadowRoot?.querySelector('#provider-form')?'登录前设置':'mount'
  }
  if(dock?.dataset.setup)return 'mount'
  const world=document.getElementById('cp-world')
  if(world && !world.dataset.readerPrism) return '已检测到其他主题实例'
  if(!current || !world || !document.getElementById('cp-dock')?.shadowRoot?.querySelector('#prism') ||
      !document.getElementById('cp-styles')?.sheet || !document.getElementById('cp-options')) return 'mount'
  return world.hidden?'仅阅读增强':'Codex Luma '+document.documentElement.dataset.cpPrism
})()`
  return visual={payload,revision,status}
}
export const removeVisual=`(()=>{window[Symbol.for('local.luma.quotaGuard')]?.dispose();window[Symbol.for('local.luma.predictions')]?.dispose();window[Symbol.for('local.reader.prism.dispose')]?.();return '已移除 Codex Luma'})()`
export async function ensureVisual(connection){
  const {payload,revision,status}=visualBundle()
  const state=await connection.evaluate(status)
  if(state!=='mount')return state
  return connection.evaluate(`(async()=>{
    const pending=Symbol.for('local.reader.prism.pending')
    if(window[pending])return '正在载入 Codex Luma'
    window[pending]=true
    try {
      ${removeVisual};
      const lumaLanguage=${JSON.stringify({mode:preference(),system:await systemLanguage()})}
      const lumaDevelopment=${!installed}
      await (${payload});
      const dock=document.getElementById('cp-dock')
      if(dock)dock.dataset.lumaVisual='${revision}'
      const result=${status}
      if(result==='mount')throw Error('Codex Luma 样式或设置面板未就绪')
      return result
    }catch(e){${removeVisual};throw e}finally{delete window[pending]}
  })()`)
}

const pendingQuota=new WeakMap()
export async function sendQuota(connection,form){
  const {id,kind,source,endpoint='',identity='',confirm}=form||{}
  if(typeof id!=='string'||!/^[-a-f0-9]{36}$/.test(id)||!['state','load','clear'].includes(kind)||!['official','proxy'].includes(source)||
     typeof endpoint!=='string'||endpoint.length>2048||typeof identity!=='string'||identity.length>64)return
  const binding=connection.onBinding
  let reply={code:'unavailable',error:'本地助手繁忙，请稍后重试。'}
  const count=pendingQuota.get(connection)||0
  if(count<2){
    pendingQuota.set(connection,count+1)
    try{
      const {quotaRequest}=await import('./quota-service.mjs')
      reply=await quotaRequest({kind,source,endpoint,identity,confirm:confirm===true,resetAt:form.resetAt,token:form.token,plan:form.plan,route:connection.quotaRoute})
    }catch{}finally{pendingQuota.set(connection,pendingQuota.get(connection)-1)}
  }
  if(!connection.closed&&binding===connection.onBinding)await connection.evaluate(`(()=>{document.getElementById('cp-dock')?.shadowRoot?.getElementById('reset-calendar')?.receiveQuota?.(${JSON.stringify(id)},${JSON.stringify(reply)});return 'ok'})()`).catch(()=>{})
}

// Only whitelisted actions and proxy form fields are accepted. Never log binding payloads.
export async function bindUpgrade(connection,notify,settings,account,checkUpdate){
  const name='lumaUpgrade'+crypto.randomUUID().replaceAll('-','')
  const token=crypto.randomUUID()
  await connection.send('Runtime.addBinding',{name})
  const {assistantService}=await import('../scripts/assistant-model.mjs')
  const assistant=assistantService()
  connection.onBinding=event=>{
    if(event.name!==name)return
    if(event.payload===token+'/usage')return connection.refreshUsage?.()
    if(typeof event.payload==='string'&&event.payload.startsWith(token+'/language/'))return languageRequest(connection,event.payload.slice(token.length+10))
    if(typeof event.payload==='string'&&event.payload.length<8192&&event.payload.startsWith(token+'/quota/')){
      try{return sendQuota(connection,JSON.parse(event.payload.slice(token.length+7)))}catch{return}
    }
    if(typeof event.payload==='string'&&event.payload.startsWith(token+'/calendar/'))return sendCalendar(connection,event.payload.slice(token.length+10))
    if(typeof event.payload==='string'&&event.payload.startsWith(token+'/assistant/')&&event.payload.length<260000){
      let form
      try{form=JSON.parse(event.payload.slice(token.length+11))}catch{return}
      if(!form||!['test','optimize','role','project','cancel'].includes(form.kind)||!/^[-a-f0-9]{36}$/.test(form.id))return
      const id=form.id
      assistant(form).then(result=>{
        if(connection.closed||form.kind==='cancel')return
        return connection.evaluate(`(()=>{document.getElementById('cp-dock')?.shadowRoot?.querySelector('#writing')?.receive?.(${JSON.stringify(id)},${JSON.stringify(result)});return 'ok'})()`)
      }).catch(()=>{})
      return
    }
    if(event.payload===token)notify()
    if(checkUpdate&&event.payload===token+'/check-update')checkUpdate()
    if(account&&typeof event.payload==='string'&&event.payload.startsWith(token+'/provider/')&&event.payload.length<8192){
      let form
      try{form=JSON.parse(event.payload.slice(token.length+10))}catch{return}
      if(!form||!['login','logout','list','save','copy','reveal','reload','restore','adopt','chatgpt','proxy','probe','diagnose','diagnoseTest'].includes(form.kind)||!Number.isSafeInteger(form.id))return
      const {kind,id,mode,url,key,model}=form
      if(['list','save','probe'].includes(kind)&&(mode!=='proxy'||![url,key,model].every(v=>typeof v==='string')))return
      if(['copy','reveal'].includes(kind)&&(typeof url!=='string'||typeof key!=='string'))return
      if(['save','restore','adopt','chatgpt','proxy','probe','diagnoseTest'].includes(kind)&&typeof form.version!=='string')return
      account(kind,{id,mode,url,key,model,displayName:typeof form.displayName==='string'?form.displayName:undefined,importId:typeof form.importId==='string'?form.importId:undefined,version:form.version,restart:form.restart===true})
    }
    if(settings&&event.payload===token+'/settings')settings()
  }
  connection.upgradeBinding={name,token,settings:!!settings}
}
export function showUpgrade(connection,message,busy,update=null){
  const available=!!update?.available
  const version=typeof update?.version==='string'?update.version:''
  const notesUrl=typeof update?.notesUrl==='string'&&/^https:\/\/github\.com\/asf5662004\/codex-luma\/releases\/tag\/v\d+\.\d+\.\d+$/.test(update.notesUrl)?update.notesUrl:''
  const checking=!!update?.checking
  return connection.evaluate(`(()=>{
    const root=document.getElementById('cp-dock')?.shadowRoot
    const button=root?.querySelector('#upgrade')
    if(!button)return 'waiting'
    button.hidden=${!busy&&!available}
    button.disabled=${!!busy}
    button.textContent=${JSON.stringify(busy?'升级中…':(version?'升级 '+version:'升级'))}
    const status=root.querySelector('#upgrade-status')
    if(status){
      status.textContent=''
      const text=${JSON.stringify(message||(available&&version?'发现新版本 '+version:''))}
      if(text)status.append(document.createTextNode(text))
      if(${available}&&${JSON.stringify(notesUrl)}){
        const link=document.createElement('a')
        link.href=${JSON.stringify(notesUrl)}
        link.target='_blank'
        link.rel='noopener noreferrer'
        link.textContent='查看更新内容 ↗'
        status.append(link)
      }
    }
    for(const entry of [root.querySelector('#prism'),document.getElementById('cp-header-entry')]){
      entry?.toggleAttribute?.('data-update',${available})
    }
    const request=window[${JSON.stringify(connection.upgradeBinding?.name)}]
    const token=${JSON.stringify(connection.upgradeBinding?.token)}
    if(typeof request==='function')root.querySelector('#reset-calendar')?.connectQuota?.(form=>request(token+'/quota/'+JSON.stringify(form)))
    if(typeof request==='function')root.querySelector('#reset-calendar')?.connect?.(id=>request(token+'/calendar/'+id))
    if(typeof request==='function')window[Symbol.for('local.reader.usage')]?.connect?.(()=>request(token+'/usage'))
    if(typeof request==='function')root.host?.connectLanguage?.(value=>request(token+'/language/'+value))
    const writing=root.querySelector('#writing')
    if(typeof request==='function')writing?.connectAssistant?.(form=>request(token+'/assistant/'+JSON.stringify(form)))
    const checkBtn=root.querySelector('#check-update')
    if(checkBtn){
      checkBtn.disabled=${!!(busy||checking)}
      checkBtn.textContent=${JSON.stringify(checking?'检查中…':'检查更新')}
      checkBtn.onclick=event=>{
        if(!event.isTrusted||checkBtn.disabled)return
        if(typeof request!=='function'){
          if(status)status.textContent='请重新启动增强后重试'
          return
        }
        checkBtn.disabled=true
        checkBtn.textContent='检查中…'
        request(token+'/check-update')
      }
    }
    const group=root.querySelector('#startup-group')
    if(group){
      group.hidden=!${!!connection.upgradeBinding?.settings}||typeof request!=='function'
      group.querySelector('#startup').onclick=event=>{
        if(event.isTrusted&&!group.hidden)request(token+'/settings')
      }
    }
    button.onclick=event=>{
      if(!event.isTrusted||button.disabled)return
      if(typeof request!=='function'){
        if(status)status.textContent='请重新启动增强后重试'
        return
      }
      button.disabled=true
      if(status)status.textContent='正在检查正式版本…'
      request(token)
    }
    return 'ready'
  })()`)
}
