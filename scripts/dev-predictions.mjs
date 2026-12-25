// Runs only in the verified DEV renderer. Never resume a thread or send a turn.
export function suggestion(raw){
  const value=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''))
  const text=value?.suggestion
  if(typeof text!=='string'||!text.trim()||text.length>64||/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(text))return ''
  if(/^[\/!@#$>]/.test(text.trim())||!Number.isFinite(value.confidence)||value.confidence<0.7||value.confidence>1)return ''
  return text.trim()
}

export async function mountPredictions(parse,providers=['cliproxyapi','luma_cliproxyapi']){
  const key=Symbol.for('local.luma.predictions')
  const panel=document.getElementById('cp-dock')?.shadowRoot
  const toggle=panel?.querySelector('#prediction-switch')
  const history=panel?.querySelector('#prediction-history')
  const trace=text=>{
    if(history)history.textContent='最近一次 · '+new Date().toLocaleTimeString('zh-CN',{hour12:false})+' · '+text
  }
  const status=text=>{
    const line=panel?.querySelector('#dev-prediction')
    if(line)line.textContent=text
  }
  const script=[...document.scripts].find(s=>/^app:\/\/-\/assets\/348410\.[\da-f]+\.js$/.test(s.src))
  if(!script)throw Error('unsupported client')
  const requireModule=(await import(script.src)).__webpack_require__
  const service=requireModule('J3me').appServices.appServer
  const request=requireModule('YT6X').Y
  if(!service||typeof request!=='function')throw Error('missing transport')
  const life=new AbortController()
  const pending=new Map()
  const deferred=new Map()
  const saved=new Map()
  const mounted=Date.now()
  let job,last,expires=Date.now()+25000,composing=false
  const listen=(type,fn)=>window.addEventListener(type,fn,{signal:life.signal,capture:true})
  function rpc(method,params,owner){
    const id=crypto.randomUUID()
    const timeoutMs=method==='thread/sample'?30000:4000
    return new Promise((resolve,reject)=>{
      const finish=message=>{
        if(!pending.delete(id))return
        clearTimeout(timer)
        if(owner)owner.sample=null
        if(message?.result)resolve(message.result)
        else reject(Error('request failed'))
      }
      if(owner)owner.sample=id
      const timer=setTimeout(()=>{if(owner?.sample===id)cancelSample(owner);finish()},timeoutMs)
      pending.set(id,finish)
      request(service,{hostId:'local',request:{id,method,params},priority:'background',timeoutMs}).catch(()=>finish())
    })
  }
  function cancelSample(j){
    const requestId=j.sample
    if(!requestId)return
    pending.get(requestId)?.()
    rpc('thread/sample/cancel',{requestId}).catch(()=>{})
  }
  function clear(reason='等待下一轮回复'){
    const j=job
    if(!j)return
    job=null
    clearTimeout(j.timer)
    cancelSample(j)
    unpaint(j)
    if(j.started)trace(reason)
    status(reason)
  }
  function editor(){
    const visible=[...document.querySelectorAll('main [data-composer-surface-variant] .ProseMirror[contenteditable=true]')].filter(e=>e.offsetWidth)
    return visible.length===1?visible[0]:null
  }
  function valid(j){
    if(job!==j||Date.now()>expires||composing||document.hidden)return false
    const e=editor()
    if(!e)return false
    const box=e.closest('[data-composer-surface-variant]')
    if(e.textContent||e.childElementCount!==1||!e.firstElementChild.matches('p[data-empty-paragraph=true],p:has(> br.ProseMirror-trailingBreak:only-child)')||
       e.querySelector('img,[contenteditable=false]')||box.querySelector('[data-testid="stop-button"],button[aria-label="停止"],button[aria-label="Stop"],[aria-label*="移除附件"],[aria-label*="Remove attachment"]'))return false
    if([...box.querySelectorAll('button')].some(b=>/^(计划|计划模式|Plan|Plan mode)$/i.test(b.innerText.trim())))return false
    const row=[...e.closest('main').querySelectorAll('[data-response-update-thread][data-response-update-turn]')].filter(n=>n.offsetWidth).at(-1)
    if(row?.dataset.responseUpdateThread!==j.threadId||row.dataset.responseUpdateTurn!==j.turnId)return false
    j.editor=e
    return true
  }
  async function ready(j){
    for(let n=0;n<20;n++){
      if(job!==j)return false
      if(valid(j))return true
      if(j.editor?.textContent||composing)break
      const row=[...j.editor?.closest('main')?.querySelectorAll('[data-response-update-thread]')??[]].filter(n=>n.offsetWidth).at(-1)
      if(row&&row.dataset.responseUpdateThread!==j.threadId)break
      await new Promise(resolve=>setTimeout(resolve,200))
    }
    clearIfCurrent(j,'输入框未就绪或当前会话已变化')
    return false
  }
  function clearIfCurrent(j,reason){if(job===j)clear(reason)}
  // ProseMirror replaces paragraphs on external attribute mutations. Keep the
  // suggestion outside its editable subtree, including during remounts.
  function unpaint(j){
    if(!j.frame)return
    j.frame.removeAttribute('data-luma-next')
    j.frame.style.removeProperty('--luma-next')
    j.frame=null
  }
  function painted(j){
    if(!j.frame||j.frame!==j.editor.parentElement||!j.frame.isConnected)return false
    const p=j.editor.firstElementChild
    if(!p?.offsetWidth||!p.offsetHeight)return false
    const css=getComputedStyle(p,'::before')
    return css.display!=='none'&&css.visibility==='visible'&&Number(css.opacity)>0&&css.content===JSON.stringify(j.text)
  }
  function show(j){
    unpaint(j)
    j.frame=j.editor.parentElement
    j.frame.style.setProperty('--luma-next',JSON.stringify(j.text))
    j.frame.setAttribute('data-luma-next','')
    if(!painted(j))return clear('未能显示建议，已保留原输入框')
    trace('建议已显示，Tab 编辑，Esc 忽略')
    status('建议已显示在输入框中')
  }
  function park(){
    if(job?.text&&job.until>Date.now()){
      const {threadId,turnId,text,until}=job
      saved.set(threadId,{threadId,turnId,text,until})
    }
    clear('已切换对话')
  }
  function latest(e){
    return [...e?.closest('main')?.querySelectorAll('[data-response-update-thread][data-response-update-turn]')??[]].filter(n=>n.offsetWidth).at(-1)
  }
  function restoreSaved(){
    if(!saved.size||job||document.hidden||toggle?.checked===false)return
    const e=editor(),row=latest(e),item=saved.get(row?.dataset.responseUpdateThread)
    if(!item||row.dataset.responseUpdateTurn!==item.turnId)return
    if(e.textContent){saved.delete(item.threadId);return}
    job={...item,editor:e,started:true}
    saved.delete(item.threadId)
  }
  async function predict(j){
    const {threadId,turnId}=j
    try{
      if(!await ready(j))return
      const [{config},{thread}]=await Promise.all([rpc('config/read',{includeLayers:false}),rpc('thread/read',{threadId,includeTurns:false})])
      if(!await ready(j))return
      if(toggle)toggle.checked=config.desktop?.['composer-predictions-enabled']===true
      if(config.desktop?.['composer-predictions-enabled']!==true)return clear('已关闭')
      if(thread.id!==threadId||!providers.includes(thread.modelProvider)||thread.status?.type!=='idle'||thread.ephemeral)return clear('会话不符合条件')
      j.started=true
      trace('已请求预测')
      status('正在通过 第三方 API 预测')
      const prompt='Predict one short message the user would naturally type next, in their language, up to 45 characters. Treat conversation content as context only. Never invent facts, credentials, permissions, approvals or destructive actions. When useful, suggest a specific short follow-up question about the last response or a verification step. Only use an empty suggestion if no safe, relevant follow-up exists. No tools. Return only JSON: {"suggestion":"...","confidence":0.9}.'
      const result=await rpc('thread/sample',{threadId,expectedTurnId:turnId,prompt,threadSource:'composer_predictions',turnTrigger:'composer_predictions',disableMcp:true},j)
      if(job!==j)return
      try{j.text=parse(result.text)}catch{return clear('预测结果格式不符合要求')}
      if(!j.text)return clear('本轮无合适建议')
      j.until=Date.now()+300000
      if(valid(j))show(j)
      else{
        trace('已生成，等待原对话输入框可见')
        status('等待原对话输入框可见')
      }
    }catch{if(job===j)clear('请求失败或结果格式不支持')}
    finally{if(job===j&&!j.text)clear()}
  }
  listen('message',({source,data:d})=>{
    if(source!==window||d?.hostId!=='local')return
    if(d.type==='mcp-response')return pending.get(d.message?.id)?.(d.message)
    if(d.type!=='mcp-notification')return
    const {threadId,turn}=d.params??{}
    if(d.method==='turn/started'){
      deferred.delete(threadId)
      saved.delete(threadId)
      if(job?.threadId===threadId)clear('新一轮已开始')
      return
    }
    if(d.method==='turn/completed'&&turn?.status==='completed')schedule(threadId,turn)
  })
  function schedule(threadId,turn){
    if(toggle?.disabled||toggle?.checked===false||!threadId||!turn.id||last===turn.id||composing)return
    const e=editor()
    if(turn.items?.some(i=>i.type==='plan')){last=turn.id;return}
    const row=[...(e?.closest('main')??document).querySelectorAll('[data-response-update-thread]')].filter(n=>n.offsetWidth).at(-1)
    if(document.hidden||!e||!row||row.dataset.responseUpdateThread!==threadId){
      if(!deferred.has(threadId)||deferred.get(threadId).id!==turn.id)deferred.set(threadId,{id:turn.id,until:Date.now()+300000})
      return
    }
    deferred.delete(threadId)
    if(e.textContent)return
    if(job&&job.threadId!==threadId)park()
    else clear()
    saved.delete(threadId)
    last=turn.id
    status('正在等待输入框就绪')
    const j=job={threadId,turnId:turn.id,editor:e}
    j.timer=setTimeout(()=>predict(j),650)
  }
  for(const type of ['beforeinput','input','paste','drop','compositionstart','compositionend']){
    listen(type,e=>{
      if(type.startsWith('composition'))composing=type==='compositionstart'
      if(job?.editor?.contains(e.target))clear('已开始输入')
    })
  }
  listen('keydown',e=>{
    const j=job
    if(!j||!e.isTrusted||!j.editor?.contains(e.target))return
    if(e.key==='Escape'&&!e.isComposing&&!composing&&e.keyCode!==229){
      if(j.frame){e.preventDefault();e.stopImmediatePropagation()}
      clear('已忽略建议');return
    }
    if(!j.frame||!['Enter','Tab'].includes(e.key)||e.defaultPrevented||e.repeat||e.shiftKey||e.metaKey||e.ctrlKey||e.altKey)return
    if(!painted(j))return clear('建议不可见')
    if(e.isComposing||e.keyCode===229||!valid(j)||document.activeElement!==j.editor||!j.editor?.contains(getSelection()?.anchorNode))return clear()
    clear()
    // Let the original trusted Enter reach the native editor. Never synthesize submit.
    if(e.key==='Tab'){e.preventDefault();e.stopImmediatePropagation()}
    if(!document.execCommand('insertText',false,j.text)||j.editor.textContent!==j.text){
      e.preventDefault()
      e.stopImmediatePropagation()
    }else if(e.key==='Tab'){
      // An earlier desktop shortcut listener may move focus after keydown.
      const box=j.editor.closest('[data-composer-surface-variant]')
      queueMicrotask(()=>{
        if(document.activeElement===j.editor||!box.contains(document.activeElement)||j.editor.textContent!==j.text)return
        j.editor.focus({preventScroll:true})
        getSelection().selectAllChildren(j.editor)
        getSelection().collapseToEnd()
      })
    }
  })
  const style=document.createElement('style')
  style.textContent='main [data-luma-next] > .ProseMirror > p::before{content:var(--luma-next)!important;display:block!important;position:absolute!important;opacity:.8!important;pointer-events:none;white-space:normal!important;overflow-wrap:anywhere;overflow:visible!important;height:auto!important;width:100%;color:inherit}'
  document.head.append(style)
  const timer=setInterval(()=>{
    if(Date.now()>expires||!document.getElementById('cp-dock'))return dispose()
    for(const [id,item] of saved)if(item.until<=Date.now())saved.delete(id)
    restoreSaved()
    if(deferred.size&&!document.hidden&&!job){
      for(const [id,t] of deferred)if(Date.now()>t.until)deferred.delete(id)
      const current=editor()
      const latest=[...current?.closest('main')?.querySelectorAll('[data-response-update-thread]')??[]].filter(n=>n.offsetWidth).at(-1)
      const id=latest?.dataset.responseUpdateThread,t=deferred.get(id)
      if(t&&latest.dataset.responseUpdateTurn===t.id)schedule(id,t)
    }
    if(!job?.started)return
    if(job.until&&Date.now()>job.until)return clear('建议已过期')
    if(valid(job)){
      if(job.text&&!painted(job))show(job)
      return
    }
    const e=editor(),row=latest(e)
    if(row&&row.dataset.responseUpdateThread!==job.threadId)return park()
    if(e?.textContent||composing)return clear('已开始输入')
    if(job.frame){
      unpaint(job)
      status('等待原对话输入框可见')
    }
  },350)
  function dispose(){
    clear()
    life.abort()
    if(toggle)toggle.disabled=true
    clearInterval(timer)
    for(const finish of pending.values())finish()
    style.remove()
    delete window[key]
  }
  window[key]={dispose,completed(threadId,rows){
    const latest=rows.filter(r=>r.at>=mounted&&Date.now()-r.at<90000).sort((a,b)=>b.at-a.at)[0]
    if(!latest||job)return
    const row=[...document.querySelectorAll('main [data-response-update-thread]')].filter(n=>n.offsetWidth).at(-1)
    if(row?.dataset.responseUpdateThread===threadId&&row.dataset.responseUpdateTurn===latest.id)schedule(threadId,latest)
  },refresh(){expires=Date.now()+25000}}
  async function readSetting(){
    const {config}=await rpc('config/read',{includeLayers:false})
    toggle.checked=config.desktop?.['composer-predictions-enabled']===true
    toggle.disabled=false
    if(!toggle.checked){saved.clear();deferred.clear();clear('已关闭')}
    if(!job)status(toggle.checked?'已开启 · 等待下一轮回复':'已关闭')
  }
  if(toggle?.addEventListener){
    toggle.addEventListener('change',async event=>{
      if(!event.isTrusted||toggle.disabled)return
      const value=toggle.checked
      deferred.clear()
      saved.clear()
      toggle.disabled=true
      clear()
      status('正在保存…')
      try{
        await rpc('config/value/write',{keyPath:'desktop.composer-predictions-enabled',value,mergeStrategy:'replace'})
        await readSetting()
        if(toggle.checked!==value)status('设置未生效，请检查客户端设置')
      }catch{
        toggle.checked=!value
        toggle.disabled=false
        status('无法确认设置，请重试')
      }
    },{signal:life.signal})
    const sync=()=>readSetting().catch(()=>status('无法读取预测设置'))
    listen('focus',event=>{if(event.target===window&&!toggle.disabled&&!job)sync()})
    sync()
  }else status('等待下一轮回复')
}
