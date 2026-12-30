// Only the local desktop manager has access to the loaded thread. Never replay the DOM.
const predictionPrompt='根据本会话预测用户最可能输入的下一条消息。用用户口吻和语言，只输出一句简短具体的纯文本，尽量在 30 字内。优先延续用户明确提过的后续步骤。若刚完成一部分，结合回复中具体未解决的问题、待验证项或方案取舍，预测一个自然的追问。需要用户决定时可以追问依据或影响，不代替用户批准操作。不要重复已完成任务、虚构需求、扩大授权、输出敏感信息或调用工具。用户明确停止、任务已全部结束或没有明确下一步时只输出 NONE。'
function predictionText(value){
  const text=typeof value==='string'?value.trim():''
  if(!text||text.length>100||/^(?:NONE\b|null\b|无建议|建议[:：]|[-*#>`/]|\d+[.)、])|[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|sk-|Bearer\s|password|api[_ -]?key|token\s*[:=]|密钥|密码/i.test(text))return ''
  if(/^(?:好|同意|确认|批准|按推荐|直接执行|继续执行|yes\b|go ahead\b)|发布|部署|推送|git push/i.test(text))return ''
  if(/^可以/.test(text)&&!/^可以(?:先)?(?:检查|列出|说明|解释|对比|比较|分析|展示|举例|核对|看看).*(?:吗|么|[?？])$/.test(text))return ''
  return text
}
const predictionLifetime=86400000
function predictionCache(){
  const name='local.luma.predictions.v1'
  function write(rows){
    const memory=rows.slice(-100)
    try{if(memory.length)localStorage.setItem(name,JSON.stringify(memory));else localStorage.removeItem(name);return true}catch{return false}
  }
  function read(){
    let rows
    try{rows=JSON.parse(localStorage.getItem(name)||'[]')}catch{return []}
    if(!Array.isArray(rows))return []
    const live=rows.filter(valid)
    if(rows.length!==live.length)write(live)
    return live
  }
  function valid(row){return row&&typeof row.key==='string'&&row.until>Date.now()&&row.until<=Date.now()+predictionLifetime}
  function get(key){return read().find(row=>row.key===key)}
  function has(slot){return read().some(row=>row.slot===slot)}
  function put(entry){return write([...read().filter(row=>row.slot!==entry.slot),entry])}
  function forget(slot){
    const rows=read(),row=rows.find(item=>item.slot===slot)
    if(row?.text){delete row.text;row.state='dismissed';write(rows)}
  }
  return {get,has,put,forget,clear:()=>write([]),prune:read}
}
function mountPredictions({signal,snapshot,prefs,status,errorStatus,activeThread=()=>snapshot()?.thread}){
  let proxy=false,job,unavailable=false
  let connection,check,scope,host='',model='',override='',enabled=false
  const cache=predictionCache(),messages=new Map(),saved=new Map()
  const identity=()=>{
    const account=typeof titleShell==='function'?titleShell().account:'local'
    return account?JSON.stringify(override?[account,host,model,override]:[account,host,model]):''
  }
  const slot=id=>JSON.stringify([scope,id])
  const recordKey=(id,turn,meta)=>JSON.stringify([scope,id,turn,meta.modelProvider,meta.latestModel])
  function eligible(meta,turn){
    return meta?.threadSource==='user'&&!meta.ephemeral&&!meta.sideConversation&&meta.latestTurnId===turn&&/^(?:cliproxyapi|luma_cliproxyapi|luma_session_*|luma_windows)$/.test(meta.modelProvider)
  }
  cache.prune()
  const cleanup=setInterval(()=>{cache.prune();refresh()},3600000)
  signal.addEventListener('abort',()=>clearInterval(cleanup),{once:true})
  const measure=document.createElement('canvas').getContext('2d')
  function fits(editor,text){
    const style=getComputedStyle(editor)
    measure.font=style.font||`${style.fontSize} ${style.fontFamily}`
    return measure.measureText(text).width+4<=editor.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
  }
  function report(message,id=job?.id){
    if(id&&message!==undefined){
      if(message)messages.set(id,message);else messages.delete(id)
      if(messages.size>32)messages.delete(messages.keys().next().value)
    }
    const next=!proxy||!prefs.apiPrediction?'':unavailable?'客户端连接不可用，已暂停预测。':
      messages.get(activeThread())||'已开启，等待本会话下次回复完成。'
    if(status.textContent!==(typeof translateLuma==='function'?translateLuma(next):next)){
      status.textContent=next
      if(errorStatus){
        const error=unavailable||/失败|超时|未同步|不匹配/.test(next)
        errorStatus.textContent=error?next:'';status.hidden=error
      }
    }
  }
  function cancel(reason=''){
    if(!job)return
    const old=job
    job=null
    clearTimeout(old.timer)
    old.draft.editor.removeAttribute('data-luma-prediction')
    old.request?.[Symbol.dispose]?.()
    if(old.record&&!old.text&&cache.get(old.record.key)?.state==='pending')cache.put({...old.record,state:reason||'dismissed'})
    report(reason,old.id)
  }
  // Keep only finished suggestions, never editor nodes, drafts or request handles.
  function detach(){
    if(job?.text){
      saved.set(job.id,{key:job.key,text:job.text,record:job.record})
      if(saved.size>100)saved.delete(saved.keys().next().value)
    }
    cancel()
  }
  function reset(){stopCheck();saved.clear();cancel();messages.clear()}
  function empty(draft=snapshot()){
    if(signal.aborted||!proxy||prefs.apiPrediction!==true||document.hidden)return
    if(!draft||draft.text||draft.formatted||!draft.editor.offsetWidth)return
    const box=draft.editor.closest('[data-composer-surface-variant]')
    if(box.querySelector('[data-cumberbatch]'))return
    return draft
  }
  function display(editor,text){
    // Only the composer's own popup competes with the suggestion. Sidebar previews
    // can be portaled to document.body and must not consume a completed turn.
    const box=editor.closest('[data-composer-surface-variant]')
    const popup=box.querySelector('[aria-expanded=true],[aria-activedescendant]:not([aria-activedescendant=""])')||
      [...box.querySelectorAll('[role=dialog],[role=menu],[role=listbox]')].some(n=>n.getClientRects().length)
    if(popup||!fits(editor,text)){
      editor.removeAttribute('data-luma-prediction')
      report(popup?'本轮预测已就绪。':'预测消息超出输入框宽度，本轮未显示。')
      return
    }
    if(editor.dataset.lumaPrediction!==text)editor.dataset.lumaPrediction=text
    report('预测消息已显示。按 Tab 键即可接受。')
  }
  // A view change only schedules a check. A recent completed turn must be verified
  // by the local manager before a missing suggestion can incur a model request.
  function stopCheck(){clearTimeout(check?.timer);clearTimeout(check?.deadline);check=null}
  function onRoute(id){
    if(typeof titleShell!=='function')return true
    const path=titleShell().router?.state?.location?.pathname
    return path==='/local/'+id||path==='/local/'+id+'/'
  }
  function schedule(){
    if(!connection||!scope||job||!proxy||document.hidden){stopCheck();return}
    const draft=empty()
    const id=draft?.thread,turn=draft?.turn
    if(!id||!turn){stopCheck();return}
    if(!onRoute(id)){stopCheck();return}
    const key=JSON.stringify([scope,id,turn,prefs.catchUp])
    if(check?.key===key&&check.editor===draft.editor&&check.route===draft.route)return
    stopCheck()
    const task=check={key,editor:draft.editor,route:draft.route}
    if(!prefs.catchUp&&!cache.has(slot(id)))return
    const live=()=>check===task&&!signal.aborted&&sameDraft(draft,empty())&&scope===identity()&&onRoute(id)
    const finish=message=>{clearTimeout(task.deadline);clearTimeout(task.timer);task.done=true;if(message)report(message,id)}
    const retry=()=>{if(live()&&!task.done)task.timer=setTimeout(probe,400)}
    async function probe(){
      if(!live()||task.done)return
      try{
        const meta=await connection.getCachedConversationMetadata(id)
        if(!live()||task.done)return
        if(!meta||meta.historyAttached===false||meta.latestTurnId!==turn)return retry()
        if(!eligible(meta,turn))return finish('本轮跳过，会话类型、模型来源或轮次不匹配。')
        const entry=cache.get(recordKey(id,turn,meta))
        if(!entry&&!prefs.catchUp)return finish()
        if(entry&&!entry.text)return finish(entry.state==='pending'||entry.state==='dismissed'?'本轮已处理，不重复请求。':entry.state)
        const {response}=await connection.listThreadTurns(id,{itemsView:'notLoaded',sortDirection:'desc',limit:1,requestOptions:{priority:'background'}})
        if(!live()||task.done)return
        const last=response?.data?.[0]
        if(!last||last.id!==turn)return retry()
        if(last.status!=='completed')return finish()
        const at=last.completedAt*1000
        if(!Number.isFinite(at)||at>Date.now()+60000||at<=Date.now()-predictionLifetime)return finish('回复已过期或时间未知，未补算。')
        finish()
        if(entry||prefs.catchUp)await completed(connection,id,last,true)
      }catch{retry()}
    }
    task.timer=setTimeout(probe,800)
    task.deadline=setTimeout(()=>{if(check===task&&!task.done)finish('会话上下文未同步，本轮未补算。')},10800)
  }
  function refresh(){
    if(!prefs.apiPrediction){
      if(enabled){reset();cache.clear();enabled=false}
      return report()
    }
    enabled=true
    const next=identity()
    if(scope!==next){reset();scope=next}
    if(job?.record?.until<=Date.now()||job?.recovery&&!prefs.catchUp&&!job.text&&job.record)cancel()
    if(job||(saved.size&&saved.has(activeThread()))){
      const current=snapshot(),draft=empty(current)
      if(job){
        const valid=job.waiting?draft&&draft.editor===job.draft.editor&&draft.route===job.draft.route&&(!draft.thread||draft.thread===job.id):sameDraft(draft,job.draft)
        if(!valid)detach()
        else if(job.text)return display(draft.editor,job.text)
      }
      const id=current?.thread,entry=saved.get(id)
      if(!job&&entry&&current.turn){
        if(current.text||current.formatted||entry.record.until<=Date.now()){saved.delete(id);cache.forget(slot(id))}
        else if(draft&&entry.key===id+'/'+draft.turn&&cache.get(entry.record.key)?.text===entry.text){
          saved.delete(id)
          job={...entry,id,draft}
          return display(draft.editor,entry.text)
        }
      }
    }
    schedule()
    report()
  }
  async function completed(manager,id,turn,recovery=false){
    if(!id||!turn?.id||turn.status!=='completed')return
    if(!proxy||prefs.apiPrediction!==true||signal.aborted)return
    const key=id+'/'+turn.id
    if(scope!==identity())refresh()
    if(job?.key===key)return
    if(!scope)return
    const draft=empty()
    if(!draft){
      if(activeThread()===id)report(document.hidden?'本轮跳过，回复完成时窗口不可见。':'本轮跳过，输入框有内容、附件或其他交互。',id)
      return
    }
    if(draft.thread&&draft.thread!==id||job&&draft.turn!==turn.id)return
    stopCheck();detach()
    saved.delete(id)
    const current=job={key,draft,id,recovery}
    // Completion can precede the final row being mounted. Only wait in this same editor.
    if(draft.thread!==id||draft.turn!==turn.id){
      current.waiting=true
      let attempts=0
      function checkRow(){
        if(job!==current)return
        const next=empty()
        if(next?.editor!==draft.editor||next.route!==draft.route||next.thread&&next.thread!==id)return cancel()
        if(next.thread===id&&next.turn===turn.id){
          cancel()
          return completed(manager,id,turn)
        }
        if(++attempts>=20)return cancel('本轮跳过，回复与输入框未同步。')
        current.timer=setTimeout(checkRow,100)
      }
      current.timer=setTimeout(checkRow,100)
      return
    }
    try{
      const meta=await manager.getCachedConversationMetadata(id)
      refresh()
      if(job!==current)return
      if(!eligible(meta,turn.id)||meta.historyAttached===false)return cancel('本轮跳过，会话类型、模型来源或轮次不匹配。')
      const until=Math.min(Date.now(),turn.completedAt?turn.completedAt*1000:Date.now())+predictionLifetime
      if(until<=Date.now())return cancel('回复已过期或时间未知，未补算。')
      const record={slot:slot(id),key:recordKey(id,turn.id,meta),until,state:'pending'}
      function claim(){
        if(job!==current)return false
        if(identity()!==scope||!sameDraft(draft,empty())||recovery&&!onRoute(id)){cancel();return false}
        const entry=cache.get(record.key)
        if(entry){
          const text=predictionText(entry.text)
          if(text){current.record=entry;current.text=text;display(draft.editor,text)}
          else cancel(entry.state==='dismissed'||entry.state==='pending'?'本轮已处理，不重复请求。':entry.state)
          return false
        }
        if(recovery&&!prefs.catchUp){cancel();return false}
        if(!cache.put(record)){cancel('本地缓存写入失败，已跳过预测。');return false}
        current.record=record
        return true
      }
      const claimed=connection&&navigator.locks?await navigator.locks.request('luma-predictions',claim):claim()
      if(!claimed||job!==current)return
      if(identity()!==scope||!sameDraft(draft,empty())||recovery&&(!onRoute(id)||!prefs.catchUp))return cancel()
      report('正在预测下一条消息…')
      current.timer=setTimeout(()=>{if(job===current)cancel('预测超时，本轮已跳过。')},30000)
      current.request=manager.sendRequest('thread/sample',{threadId:id,expectedTurnId:turn.id,prompt:predictionPrompt,...(override?{model:override}:{}),disableMcp:true,interruptOnCancel:true},{priority:'background',timeoutMs:30000})
      const result=await current.request
      if(job!==current)return
      clearTimeout(current.timer)
      current.request=null
      refresh()
      if(job!==current)return
      if(result?.sourceTurnId!==turn.id)return cancel('本轮跳过，模型返回的轮次不匹配。')
      if(typeof result.text!=='string'||!result.text.trim())return cancel('模型没有返回预测消息。')
      if(/^NONE\b/i.test(result.text.trim()))return cancel('模型未能预测你的下一条消息。')
      const text=predictionText(result.text)
      if(!text)return cancel('预测消息未通过格式或安全检查。')
      if(cache.get(record.key)?.state!=='pending')return cancel()
      cache.put({...record,text,state:'ready'})
      current.text=text
      display(draft.editor,text)
    }catch{if(job===current)cancel('本轮预测失败，请检查客户端和模型连接。')}
  }
  window.addEventListener('keydown',event=>{
    if(!job?.text||event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||event.repeat||!['Tab','Escape'].includes(event.key))return
    const current=job,{draft,text}=current
    if(!draft.editor.contains(event.target)||!event.isTrusted)return
    refresh()
    if(job!==current||draft.editor.dataset.lumaPrediction!==text)return
    cache.forget(slot(current.id));cancel()
    if(event.key==='Tab'&&!writeDraft(draft,text))return
    event.preventDefault();event.stopImmediatePropagation()
  },{capture:true,signal})
  for(const type of ['beforeinput','compositionstart','input','paste','drop'])document.addEventListener(type,event=>{
    if(!event.target.closest?.('main [data-composer-surface-variant] .ProseMirror'))return
    const id=activeThread()
    if(prefs.apiPrediction&&proxy&&id&&(job?.id===id||check||saved.has(id))){cache.forget(slot(id));stopCheck()}
    saved.delete(id)
    if(job?.draft.editor.contains(event.target)){
      if(id&&id!==job.id)detach()
      else cancel()
    }
  },{capture:true,signal})
  window.addEventListener('resize',refresh,{signal})
  for(const type of ['popstate','hashchange','visibilitychange'])window.addEventListener(type,refresh,{signal,capture:true})
  signal.addEventListener('abort',reset,{once:true})
  return {refresh,cancel,completed,
    started(id){
      if(activeThread()===id)stopCheck()
      if(proxy&&prefs.apiPrediction)cache.forget(slot(id))
      saved.delete(id)
      if(job?.id===id)cancel();else report('',id)
    },
    connected(ready,manager){connection=ready?manager:null;status.dataset.connected=String(ready);unavailable=!ready;if(!ready)reset();refresh()},
    mode(active,nextHost='',nextModel='',nextOverride=''){
      if(proxy===active&&host===nextHost&&model===nextModel&&override===nextOverride)return
      proxy=active;host=nextHost;model=nextModel;override=nextOverride;reset();refresh()
    }}
}
