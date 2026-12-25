// Codex Luma integration, 2026-12-15. GPL-3.0-only.
import {installed} from '../paths.mjs'
import {readFileSync} from 'node:fs'
const status=`(()=>{
  const dock=document.getElementById('cp-dock')
  if(!document.querySelector('#root main[data-app-shell-main-surface]')){
    if(!document.querySelector('#root')?.firstElementChild)return '等待主界面'
    return dock?.dataset.setup && dock.shadowRoot?.querySelector('#provider-form')?'登录前设置':'mount'
  }
  if(dock?.dataset.setup)return 'mount'
  const world=document.getElementById('cp-world')
  if(world && !world.dataset.readerPrism) return '已检测到其他主题实例'
  if(!world || !document.getElementById('cp-dock')?.shadowRoot?.querySelector('#prism') ||
      !document.getElementById('cp-styles')?.sheet || !document.getElementById('cp-options')) return 'mount'
  return world.hidden?'仅阅读增强':'Codex Luma '+document.documentElement.dataset.cpPrism
})()`
export const removeVisual=`(()=>{window[Symbol.for('local.luma.predictions')]?.dispose();window[Symbol.for('local.reader.prism.dispose')]?.();return '已移除 Codex Luma'})()`
export async function ensureVisual(connection){
  const state=await connection.evaluate(status)
  if(state!=='mount')return state
  const payload=readFileSync(new URL('./visual.js',import.meta.url),'utf8')
  return connection.evaluate(`(async()=>{
    const pending=Symbol.for('local.reader.prism.pending')
    if(window[pending])return '正在载入 Codex Luma'
    window[pending]=true
    try {
      ${removeVisual};
      const lumaDevelopment=${!installed}
      await (${payload});
      const result=${status}
      if(result==='mount')throw Error('Codex Luma 样式或设置面板未就绪')
      return result
    }catch(e){${removeVisual};throw e}finally{delete window[pending]}
  })()`)
}

// Only whitelisted actions and proxy form fields are accepted. Never log binding payloads.
export async function bindUpgrade(connection,notify,settings,account){
  const name='lumaUpgrade'+crypto.randomUUID().replaceAll('-','')
  const token=crypto.randomUUID()
  await connection.send('Runtime.addBinding',{name})
  connection.onBinding=event=>{
    if(event.name!==name)return
    if(event.payload===token)notify()
    if(account&&typeof event.payload==='string'&&event.payload.startsWith(token+'/provider/')&&event.payload.length<8192){
      let form
      try{form=JSON.parse(event.payload.slice(token.length+10))}catch{return}
      if(!form||!['login','logout','list','save','copy','reveal','reload','restore','adopt'].includes(form.kind)||!Number.isSafeInteger(form.id))return
      const {kind,id,mode,url,key,model}=form
      if(['list','save'].includes(kind)&&(mode!=='proxy'||![url,key,model].every(v=>typeof v==='string')))return
      if(['copy','reveal'].includes(kind)&&(typeof url!=='string'||typeof key!=='string'))return
      if(['save','restore','adopt'].includes(kind)&&typeof form.version!=='string')return
      account(kind,{id,mode,url,key,model,version:form.version,restart:form.restart===true})
    }
    if(settings&&event.payload===token+'/settings')settings()
  }
  connection.upgradeBinding={name,token,settings:!!settings}
}
export function showUpgrade(connection,message,busy){
  return connection.evaluate(`(()=>{
    const root=document.getElementById('cp-dock')?.shadowRoot
    const button=root?.querySelector('#upgrade')
    if(!button)return 'waiting'
    button.disabled=${busy}
    button.textContent=button.disabled?'升级中…':'升级'
    root.querySelector('#upgrade-status').textContent=${JSON.stringify(message)}
    const request=window[${JSON.stringify(connection.upgradeBinding?.name)}]
    const token=${JSON.stringify(connection.upgradeBinding?.token)}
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
        root.querySelector('#upgrade-status').textContent='请重新启动增强后重试'
        return
      }
      button.disabled=true
      root.querySelector('#upgrade-status').textContent='正在检查正式版本…'
      request(token)
    }
    return 'ready'
  })()`)
}
