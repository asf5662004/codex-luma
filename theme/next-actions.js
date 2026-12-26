// Only sample visible user bubbles and final replies, never the transcript of tool calls.
function suggestionText(node,limit){
  if(!node)return ''
  const clone=node.cloneNode(true)
  clone.querySelectorAll('pre,code,blockquote,button,[hidden],[aria-hidden=true],[data-code-block],[data-attachment-id],[data-file-chip],img,svg').forEach(n=>n.remove())
  return clone.textContent.trim().replace(/(?:sk-|Bearer\s+)[\w.-]{8,}|(?:password|api[_-]?key|token|密钥|密码)\s*[:=：]\s*\S+/gi,'[已隐藏]').slice(-limit)
}
function suggestionTurn(main){
  const visible=selector=>[...main.querySelectorAll(selector)].filter(n=>n.getClientRects().length)
  const rows=visible('[data-response-update-thread][data-response-update-turn]'),row=rows.at(-1)
  if(!row)return null
  const {responseUpdateThread:thread,responseUpdateTurn:turn}=row.dataset
  const transcript=visible('[data-turn-transcript]').at(-1)
  const live=transcript?.dataset.turnTranscript==='live'
  if(live&&!transcript.contains(row)&&!row.contains(transcript))return null
  const userSelector='[data-user-message-bubble],[data-conversation-role=user],[data-markdown-text-tone=user-message]'
  const user=visible(userSelector).at(-1)
  if(user&&row.compareDocumentPosition(user)&Node.DOCUMENT_POSITION_FOLLOW&&!row.contains(user))return null
  const busy=visible('[data-testid="stop-button"],button[aria-label^="停止生成"],button[aria-label="停止"],button[aria-label="Stop"],button[aria-label^="Stop generating"]').length>0
  const id=thread+'/'+turn
  if(live||busy)return {id,running:true}
  if(!isFinalResponse(row))return null
  return {id,thread,read(historyCount){
    const turns=new Map()
    for(const r of rows){
      if(r.dataset.responseUpdateThread!==thread||!isFinalResponse(r))continue
      const box=r.closest('[data-content-search-turn-key]')
      const question=box?.querySelector(userSelector)||(!historyCount&&!box&&r===row?user:null)
      const answer=(r.closest('[data-local-conversation-final-assistant]')||r).querySelector('[data-markdown-text-style="assistant-message"]')
      if(answer)turns.set(r.dataset.responseUpdateTurn,{question,answer})
    }
    if(!turns.has(turn))return null
    if(historyCount){
      const history=[]
      for(const {question,answer} of [...turns.values()].slice(-historyCount)){
        const q=suggestionText(question,6001),a=suggestionText(answer,6001)
        if(!q||!a)return null
        history.push({role:'user',text:q},{role:'assistant',text:a})
      }
      return history
    }
    const context=[...turns.values()].slice(-3).map(({question,answer})=>({question:suggestionText(question,1200),answer:suggestionText(answer,2400)}))
    return context.at(-1).answer?JSON.stringify(context):null
  }}
}

function mountSuggestions({page,prefs,save,changed,signal,ideas,snapshot,apply,send}){
  const picker=page.querySelector('#suggest-model'),toggle=page.querySelector('#aiSuggest'),status=page.querySelector('#suggest-status')
  const area=ideas.parentElement,fold=area.querySelector('#more-ideas')
  // In-memory only. Remounting the theme must not charge for a turn twice.
  const cache=window[Symbol.for('local.luma.suggestionTurns')]??=new Map()
  let target,observed,job,shown,activeModel,enabled,approvedHost
  function hide(){
    area.hidden=true
    if(shown){ideas.replaceChildren();shown=null}
  }
  function stop(){
    if(job){clearTimeout(job.timer);send({kind:'cancel',id:job.id});job=null;status.textContent=''}
    observed=null;hide()
  }
  const needsConsent=state=>state?.runningMode==='chatgpt'||state?.mainMode==='chatgpt'
  function choose(){
    if(toggle.checked&&needsConsent(target)&&approvedHost!==target.url){
      if(!confirm('开启后，最近最多三轮对话的提问和最终回复片段将自动发送至 '+target.url+' 生成建议，由第三方计费。是否允许？')){toggle.checked=false}
      else approvedHost=target.url
    }
    status.textContent=''
    toggle.disabled=!picker.value
    if(toggle.disabled)toggle.checked=false
    changed()
  }
  function commit(next){
    if(!target?.ready||!picker.value)return
    next.suggestionModel={url:target.url,model:picker.value}
    next.aiSuggest=toggle.checked
    if(toggle.checked&&approvedHost===target.url)next.approvedHost=approvedHost
  }
  picker.onchange=choose
  toggle.onchange=choose
  function configure(state){
    if(target?.version!==state.version||target?.url!==state.url||!state.ready)stop()
    target=state;approvedHost=prefs.approvedHost
    const ids=state.ready?state.ids:[],saved=prefs.suggestionModel
    const model=saved?.url===state.url?saved.model:ids.includes('deepseek-flash')?'deepseek-flash':state.model
    picker.replaceChildren(...ids.map(id=>new Option(id,id)))
    if(!ids.includes(model))picker.prepend(new Option(ids.length?'请重新选择模型':'暂无可用模型',''))
    picker.value=ids.includes(model)?model:''
    picker.disabled=!ids.length
    toggle.disabled=!picker.value
    toggle.checked=!!(prefs.aiSuggest&&saved?.url===state.url&&picker.value)
    status.textContent=ids.length?'':'请先在「账号与模型」中保存可用配置。'
    if(toggle.checked&&needsConsent(state)&&prefs.approvedHost!==state.url){
      toggle.checked=false
      status.textContent='账号模式下自动建议已暂停。重新开启并确认后，才会将对话片段发送至第三方。'
    }
    if(activeModel!==picker.value||enabled!==toggle.checked)stop()
    activeModel=picker.value;enabled=toggle.checked
  }
  function expand(){
    area.classList.toggle('expanded',!!prefs.expanded)
    fold.textContent=prefs.expanded?'收起 ⌃':'另 3 条 ﹀'
    fold.setAttribute('aria-expanded',String(!!prefs.expanded))
  }
  fold.onclick=()=>{prefs.expanded=!prefs.expanded;expand();save()}
  expand()
  function refresh(editor,connected){
    if(!editor||!connected||!enabled||!target||document.hidden)return stop()
    const item=suggestionTurn(editor.closest('main'))
    if(job&&job.turn!==item?.id)stop()
    if(!item)return hide()
    if(item.running){observed=item.id;return hide()}
    const draft=snapshot()
    if(!draft||draft.text)return hide()
    if(observed===item.id&&!cache.has(item.id)){
      const text=item.read()
      if(!text)return hide()
      const id=crypto.randomUUID()
      cache.set(item.id,null)
      if(cache.size>64)cache.delete(cache.keys().next().value)
      status.textContent='正在生成建议…'
      job={id,turn:item.id,timer:setTimeout(()=>{stop();status.textContent='建议请求超时'},55000)}
      send({id,kind:'suggest',model:activeModel,version:target.version,text})
    }
    const record=cache.get(item.id)
    if(!record||record.url!==target.url||record.model!==activeModel)return hide()
    if(shown===item.id)return
    hide();shown=item.id
    record.suggestions.forEach((text,index)=>{
      const b=document.createElement('button'),label=document.createElement('span')
      b.type='button';label.textContent=index?'0'+(index+1):'★ 推荐'
      b.append(label,text)
      b.onclick=()=>{
        const latest=suggestionTurn(editor.closest('main'))
        if(shown===item.id&&latest?.id===item.id&&!latest.running)apply(draft,text,false)
      }
      ideas.append(b)
    })
    area.hidden=false
  }
  function receive(id,result){
    if(!job||job.id!==id)return false
    clearTimeout(job.timer)
    if(result.suggestions)cache.set(job.turn,{url:target.url,model:activeModel,suggestions:result.suggestions})
    status.textContent=result.error||'';job=null
    return true
  }
  signal.addEventListener('abort',stop,{once:true})
  return {configure,refresh,receive,commit}
}
