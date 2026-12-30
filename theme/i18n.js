// Named messages keep values separate from the translated sentence. Legacy controls use source keys.
const lumaMessages=new WeakMap()
function formatMessage(id,values={},locale=lumaLocale){
  const template=(locale==='en'?lumaStrings:lumaChinese)[id]
  if(!template)throw Error('Missing message: '+id)
  return template.replace(/\{(\w+)\}/g,(_,name)=>{
    if(!Object.hasOwn(values,name))throw Error('Missing '+id+'.'+name)
    return String(values[name])
  })
}
function setMessage(element,id,values={}){
  const render=()=>formatMessage(id,typeof values==='function'?values(lumaLocale):values)
  element.textContent=render()
  lumaMessages.set(element.firstChild,render)
  return element
}
let lumaLocale='zh-CN'
const languageAttributes=['title','aria-label','aria-valuetext','placeholder']
const englishTabs={appearance:'Theme',workspace:'Workspace',account:'Accounts',assistant:'AI Tools',calendar:'Usage'}
const weekdays=['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const optLabels=new Map(Object.entries(lumaChinese).filter(([id])=>id.startsWith('opt.')).map(([id,zh])=>[zh,id]))
function translateLuma(text){
  if(lumaLocale!=='en'||!text||!/[\u4e00-\u9fff]/.test(text))return text
  const lookup=key=>Object.hasOwn(lumaStrings,key)?lumaStrings[key]:key
  const key=text.trim()
  if(optLabels.has(key))return text.replace(key,()=>formatMessage(optLabels.get(key)))
  if(Object.hasOwn(lumaStrings,key))return text.replace(key,()=>lookup(key))
  if(key.startsWith('切换后主对话将发送至 '))return text.replace(/^切换后主对话将发送至 (.*)，使用 (.*)，由第三方计费。(.*)$/,(_,url,model,tail)=>`Main chat will use ${model} at ${url}. Provider charges apply. ${translateLuma(tail.trim())}`)
  if(key.includes('。')&&key.indexOf('。')<key.length-1)return key.split(/(?<=。)/).map(part=>translateLuma(part.trim())).join(' ')
  if(key.startsWith('当前主对话：第三方 API'))return text.replace('当前主对话：第三方 API','Main chat uses a third-party API').replace('，未使用 ChatGPT 账号额度。',' without using your ChatGPT quota.')
  if(key.endsWith('说明'))return lookup(key.slice(0,-2))+' help'
  if(key.startsWith('是否保存「'))return 'Save changes to '+lookup(key.slice(5,key.indexOf('」')))+'?'
  if(key.startsWith('删除模板「'))return 'Delete “'+key.slice(5,key.indexOf('」'))+'” and its changes?'
  if(key.includes(' · 曾用名 '))return text.replace(' · 曾用名 ',' · Previously ')
  if(key.includes(' 替换当前第三方 API 设置？'))return text.replace(/^使用 (.*) 的 (.*) 替换当前第三方 API 设置？(.*)$/,(_,url,model,impact)=>`Replace API settings with ${url} (${model})? ${lookup(impact)}`)
  return text.replace(/检查更新失败（HTTP (\d+)）/g,'Update check failed (HTTP $1)')
    .replace(/发现新版本 /g,'Update available ').replace(/已是最新版本 /g,'Up to date ')
    .replace(/当前默认 API：/g,'Current API: ').replace(/；下次启动：/g,'. Next launch: ')
    .replace(/(\d+)分(\d+)秒/g,'$1m $2s').replace(/次（含重复上下文）/g,'requests (includes repeated context)')
    .replace(/最近 (\d+) 轮/g,(_,n)=>`Last ${n} turn${n==='1'?'':'s'}`)
    .replace(/(\d+) 年 (\d+) 月( (\d+) 日)?/g,(_,y,m,s,d)=>new Date(+y,m-1,+(d||1)).toLocaleDateString('en-US',{month:'short',year:'numeric',day:d?'numeric':undefined}))
    .replace(/(\d+) 月 (\d+) 日/g,(_,m,d)=>new Date(2000,m-1,+d).toLocaleDateString('en-US',{month:'short',day:'numeric'}))
    .replace(/已完成 (\d+) 轮 · 第 (\d+) 轮评估/g,'Completed: $1 · Next check: turn $2')
    .replace(/正在评估第 (\d+) 轮/g,'Checking turn $1').replace(/第 (\d+) 轮/g,'Turn $1 ')
    .replace(/(\d+) 个可用账号可能在周期重置前耗尽/g,'$1 active accounts may run out before reset')
    .replace(/(\d+) (个账号|条记录|条|次)/g,(_,n,unit)=>n+' '+({'个账号':'account','条记录':'record','条':'item','次':'time'})[unit]+(n==='1'?'':'s'))
    .replace(/(\d+) 个模型/g,(_,n)=>n+' model'+(n==='1'?'':'s'))
    .replace(/(\d+) (小时|天|分钟|分|秒)/g,(_,n,u)=>n+({'小时':'h','天':'d','分钟':'m','分':'m','秒':'s'})[u])
    .replace(/(\d+h)(额度|剩余|已用额度)/g,(_,duration,what)=>duration+' '+lookup(what))
    .replace(/(每周|每月|小时|其他周期)(额度|剩余|已用额度)/g,(_,period,what)=>lookup(period)+' '+lookup(what))
    .replace(/(本周期)?(平均每|近期每|建议每)(小时|天)(消耗|不超过)/g,(_,cycle,type,unit)=>lookup(type)+(unit==='天'?'day':'hour')+(type==='建议每'?' (max)':''))
    .replace(/[^\s　·]+/g,part=>lookup(part))
    .replace(/[\u4e00-\u9fff]+/g,lookup).replaceAll('，',', ').replaceAll('。','. ')
}
function lumaConfirm(message){return window.confirm(translateLuma(message))}
function watchLanguage(root,signal){
  const original=new WeakMap()
  function update(node,attribute){
    const element=attribute?node:node.parentElement
    if(!element||element.closest('style,pre,[translate=no]')||(!attribute&&element.closest('textarea')))return
    if(element.matches('#title-results button')&&attribute)return
    if(element.matches('#modes option')&&Number(element.value)>=8)return
    if(element.matches('option[value]')&&element.value&&element.closest('#provider-model,#imported-route,#rc-account,#model'))return
    if(attribute==='title'&&element.matches('#provider-model,#model,#provider'))return
    if(!attribute&&lumaMessages.has(node)){
      const next=lumaMessages.get(node)()
      if(node.data!==next)node.data=next
      return
    }
    const current=attribute?node.getAttribute(attribute):node.data
    if(current==null||(!original.has(node)&&!/[\u4e00-\u9fff]/.test(current)))return
    const records=original.get(node)||new Map(),prior=records.get(attribute)
    const source=prior?.value===current?prior.source:current
    let value=translateLuma(source)
    if(lumaLocale==='en'&&!attribute){
      if(element.dataset.tab)value=englishTabs[element.dataset.tab]
      if(element.matches('#rc-grid > span'))value=weekdays['一二三四五六日'.indexOf(source)]||source
    }
    if(value===current)return
    records.set(attribute,{value,source});original.set(node,records)
    if(attribute)node.setAttribute(attribute,value);else node.data=value
  }
  function scan(node){
    if(node.nodeType===Node.TEXT_NODE)return update(node)
    if(node.nodeType===Node.ELEMENT_NODE)for(const attr of languageAttributes)if(node.hasAttribute(attr))update(node,attr)
    for(const child of node.childNodes)scan(child)
  }
  const observer=new MutationObserver(changes=>{
    for(const change of changes){
      if(change.type==='attributes')update(change.target,change.attributeName)
      else if(change.type==='characterData')update(change.target)
      else for(const child of change.addedNodes)scan(child)
    }
  })
  observer.observe(root,{childList:true,subtree:true,characterData:true,attributeFilter:languageAttributes})
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
  window.addEventListener('luma-language',()=>scan(root),{signal})
  scan(root)
}
function mountLanguage(host,root,inline,signal){
  const select=root.getElementById('language'),drawer=root.getElementById('drawer'),error=root.getElementById('language-error')
  let state=typeof lumaLanguage==='undefined'?{mode:'system',system:navigator.language.startsWith('zh')?'zh-CN':'en'}:lumaLanguage
  let send,lastCheck=0
  function paint({mode,system,ok=true}){
    const locale=mode==='system'?system:mode
    select.value=mode
    select.options[0].textContent=locale==='en'?`System (${system==='en'?'English':'简体中文'})`:`跟随系统（${system==='en'?'English':'简体中文'}）`
    error.hidden=ok
    error.textContent=ok?'':'语言设置保存失败，已恢复原值。'
    if(drawer.lang===locale)return
    drawer.lang=host.lang=lumaLocale=locale
    const content=root.getElementById('content'),scroll=content.scrollTop
    for(const tab of root.querySelectorAll('nav button')){
      if(locale==='en')tab.title=({appearance:'Appearance',workspace:'Workspace',account:'Accounts & Models',assistant:'AI Assistant',calendar:'Usage & Resets'})[tab.dataset.tab]
      else tab.removeAttribute('title')
    }
    window.dispatchEvent(new Event('luma-language'))
    content.scrollTop=scroll
  }
  watchLanguage(root,signal);watchLanguage(inline,signal)
  host.applyLanguage=next=>{state=next;paint(next)}
  host.connectLanguage=fn=>{send=fn;select.disabled=false}
  select.disabled=true
  select.onchange=()=>{
    if(!send)return
    const mode=select.value
    paint({...state,mode,ok:true});send(mode)
  }
  function refresh(){
    if(!send||document.hidden||Date.now()-lastCheck<1000)return
    lastCheck=Date.now();send('refresh')
  }
  window.addEventListener('languagechange',refresh,{signal})
  window.addEventListener('focus',refresh,{signal})
  document.addEventListener('visibilitychange',refresh,{signal})
  const timer=setInterval(()=>{if(select.value==='system')refresh()},30000)
  signal.addEventListener('abort',()=>clearInterval(timer),{once:true})
  paint(state)
}
