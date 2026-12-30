// Only local native receipts can promote an in-memory proposal. No transcript lookup.
function sameRoleText(a,b){
  if(a===b)return true
  const plain=s=>typeof s==='string'&&/^[\p{L}\p{N} ，。！？,.?!]+$/u.test(s)
  return plain(a)&&plain(b)&&a.trim()===b.trim()
}
function roleProposal(input,p,manual,stored){
  const permanent=/(?:今后|以后|接下来都|后续都|从现在起|永久|from now on|henceforth|for all future)\s*[^。！？\n]{0,40}(?:角色|身份|担任|扮演|作为|你是|专家|工程师|架构师|设计师|分析师|产品经理|act as|role|you are)/i.test(input)
  if(/(?:不要|禁止|不许|不用|无需|不必|不想|别|不能|never|do not|don.t)\s*(?:清除|删除|忘记|forget)/i.test(input))return null
  if(/(?:以后不要设定角色|今后不再使用角色)|(?:清除|忘记|删除)(?:本会话|当前|之前|原有|已保存的)*角色(?:记忆|设定)?|forget (?:the |your )?(?:saved )?role/i.test(input)&&p?.roleAction==='clear'&&Object.keys(p).length===1)return ''
  if(/这次|本次|临时|仅此|不要角色|无需角色|this time|temporar|without a role/i.test(input)||stored&&!permanent)return null
  if(!stored&&manual)return manual
  if(p?.roleAction!=='set'||Object.keys(p).some(k=>!['role','roleAction'].includes(k)))return null
  const role=typeof p.role==='string'?p.role.trim():''
  return role&&role.length<=240&&!/[\r\n`<>]|https?:|sk-|token\s*[:=]|password\s*[:=]/i.test(role)?role:null
}
function roleReceipts(commit,now=Date.now){
  const attempts=new Map(),ttl=600000
  const id=s=>typeof s==='string'&&s.trim()===s&&s.length>0
  function prune(){for(const [key,a] of attempts)if(a.until<=now())attempts.delete(key)}
  function submit(candidate,message,thread,clientThreadId){
    prune()
    if(!candidate||candidate.clientThreadId&&candidate.clientThreadId!==clientThreadId||!id(candidate.account)||!id(message)||attempts.has(message)||candidate.thread!==thread||!thread&&!id(clientThreadId))return false
    // Drop the editor, transcript and all draft text at the point of handoff.
    const {account,revision,role,scope,document}=candidate
    attempts.set(message,{candidate:{account,revision,role,scope,document:document&&new WeakRef(document)},clientThreadId,thread,until:now()+ttl})
    return true
  }
  function update(message,thread,turn,kind){
    prune()
    const a=attempts.get(message)
    if(!a||a.failed)return
    if(!id(thread)||a.thread&&thread!==a.thread||a.observed&&a.observed!==thread||kind!=='mapped'&&(!id(turn)||a.turn&&a.turn!==turn))return attempts.delete(message)
    a.observed=thread
    if(kind==='mapped')a.thread=thread
    else {a.turn=turn;a[kind]=true}
    if(!a.thread||!a.native||!a.item||!a.completed)return
    attempts.delete(message)
    const {account,revision,role,scope}=a.candidate
    commit({account,revision,role,scope,thread,turnId:a.turn,clientUserMessageId:message})
  }
  function event({method,params:{threadId,turnId,item,turn}}){
    if(method==='item/completed'&&item?.type==='userMessage')update(item.clientId,threadId,turnId,'item')
    if(method!=='turn/completed'||!id(turn?.id))return
    for(const [message,a] of attempts){
      if(a.observed!==threadId||a.turn!==turn.id)continue
      if(turn.status==='completed'&&!turn.error)update(message,threadId,turn.id,'completed')
      else if(turn.status==='failed'){a.failed=true;a.until=now()+ttl}
      else attempts.delete(message)
    }
  }
  return {submit,update,event,prune,reset:()=>attempts.clear(),
    retry(previous,message,thread,revision){
      prune()
      const a=attempts.get(previous)
      if(!a?.failed||a.thread!==thread||a.candidate.document?.deref()!==revision||!revision||previous===message)return false
      attempts.delete(previous)
      return submit({...a.candidate,document:revision,thread},message,thread)
    }}
}
// Desktop composer sends getComputerUseAppMentions from its actual editor-submit
// branch. Require the same synchronous native caller, not just a click or Enter.
function roleSubmitFrame(stack){
  const frames=stack.split('\n').slice(2)
  if(!/app:\/\/-\/assets\/(?:async\/)?647747\.[a-f0-9]+\.js:\d+:\d+/.test(frames[0])||frames.length<3)return ''
  return [frames[0].replace(/:\d+\)?$/,''),...frames.slice(1,4)].join('\n')
}
function roleEditor(editor){
  for(let el=editor;el;el=el.parentElement){
    const fiber=el[Object.keys(el).find(k=>k.startsWith('__reactFiber'))]
    for(let f=fiber;f;f=f.return){
      const c=f.memoizedProps?.composerController
      if(c?.view?.dom===editor&&typeof c.getComputerUseAppMentions==='function')return c
    }
    if(fiber)break
  }
}
function observeRoleSubmissions(receipts,signal,identity,unavailable){
  let tracker,armed,reading,releaseEditor,connected=false,pendingSelector
  // A local follow-up can already have a native pending message before start()
  // resumes across an await. Only accept the object belonging to this editor scope.
  function pendingId(editor,thread){
    if(!thread||!pendingSelector)return
    for(let el=editor;el;el=el.parentElement){
      const fiber=el[Object.keys(el).find(k=>k.startsWith('__reactFiber'))]
      for(let f=fiber;f;f=f.return){
        const scope=f.memoizedProps?.value
        if(typeof scope?.get!=='function'||typeof scope.resolve!=='function')continue
        if(scope.value?.routeConversationId!==thread)continue
        const pending=scope.get(pendingSelector,thread)
        if(pending?.message?.id&&pending.message.id===pending.clientUserMessageId&&!pending.turnId)return pending.clientUserMessageId
      }
      if(fiber)break
    }
  }
  function draftScope(editor){
    for(let el=editor;el;el=el.parentElement){
      const fiber=el[Object.keys(el).find(k=>k.startsWith('__reactFiber'))]
      for(let f=fiber;f;f=f.return){
        const scope=f.memoizedProps?.value
        if(typeof scope?.get==='function'&&typeof scope.resolve==='function'&&scope.value?.clientThreadId)return scope.value
      }
      if(fiber)break
    }
  }
  const dispose=[]
  function wrap(object,name,inspect){
    const original=object[name],descriptor=Object.getOwnPropertyDescriptor(object,name)
    if(typeof original!=='function')throw Error('Unsupported composer')
    function observed(...args){
      try{inspect(args,roleSubmitFrame(new Error().stack))}catch{}
      return Reflect.apply(original,this,args)
    }
    object[name]=observed
    if(object[name]!==observed)throw Error('Unsupported observer')
    return ()=>{if(object[name]===observed){if(descriptor)Object.defineProperty(object,name,descriptor);else delete object[name]}}
  }
  function clear(){armed=null;reading=null;releaseEditor?.();releaseEditor=null}
  function detach(){clear();for(const undo of dispose.splice(0))undo();tracker=null;receipts.reset()}
  function attach(load){
    detach()
    try{
      tracker=load('QInz').j
      try{pendingSelector=load('rfeW').w}catch{pendingSelector=null}
      dispose.push(wrap(tracker,'start',([message,kind,thread,clientThreadId],frame)=>{
        if(!reading||!frame||frame!==reading.frame)return
        if(reading.message&&reading.message!==message){clear();return unavailable()}
        const candidate=reading.candidate
        clear()
        if(candidate.account!==identity()||kind!==(candidate.thread?'existing_thread':'new_thread')||
          !receipts.submit(candidate,message,thread??'',clientThreadId))unavailable()
      }))
      dispose.push(wrap(tracker,'bindConversation',([message,thread])=>receipts.update(message,thread,null,'mapped')))
      dispose.push(wrap(tracker,'markTurnStarted',([message,thread,turn])=>receipts.update(message,thread,turn,'native')))
    }catch{detach()}
  }
  function arm(draft,candidate){
    clear()
    if(!candidate)return
    try{
      const owner=roleEditor(draft.editor),doc=owner?.view.state.doc
      if(!tracker||!connected||!doc||!candidate.account)return unavailable()
      armed={...candidate,document:doc,editor:draft.editor,text:draft.text,until:Date.now()+600000}
      const origin=draftScope(draft.editor)
      if(!candidate.thread&&origin?.clientThreadId)armed.clientThreadId=origin.clientThreadId
      const before=pendingId(draft.editor,candidate.thread)
      releaseEditor=wrap(owner,'getComputerUseAppMentions',(_,frame)=>{
        if(!armed||!frame||owner.view.state.doc!==armed.document||armed.account!==identity()||Date.now()>=armed.until)return
        const currentScope=draftScope(draft.editor)
        if(!armed.valid()||origin?.clientThreadId!==currentScope?.clientThreadId||origin?.routeConversationId!==currentScope?.routeConversationId){clear();return unavailable()}
        const current=composerSnapshot(armed.editor)
        if(!current||current.formatted||current.text!==armed.text)return
        const message=pendingId(armed.editor,armed.thread)
        const token=reading={frame,candidate:armed,message:message!==before?message:null}
        queueMicrotask(()=>{
          if(reading!==token)return
          clear()
          if(!token.message||identity()!==candidate.account||!receipts.submit(token.candidate,token.message,candidate.thread))unavailable()
        })
      })
    }catch{clear();unavailable()}
  }
  function edited(draft){
    if(!armed||reading)return
    if(!draft||draft.editor!==armed.editor||!sameRoleText(armed.text,draft.text))return clear()
    const owner=roleEditor(draft.editor)
    if(!owner)return clear()
    armed.document=owner.view.state.doc;armed.text=draft.text
  }
  const timer=setInterval(()=>{receipts.prune();if(armed&&armed.until<=Date.now())clear()},30000)
  signal.addEventListener('abort',()=>{clearInterval(timer);detach()},{once:true})
  return {arm,clear,edited,attach,event:receipts.event,reset(){clear();receipts.reset()},connected(value){connected=value;if(!value)detach()}}
}
