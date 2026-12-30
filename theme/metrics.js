// Per-turn footer. All response text stays inside the Codex page.
function isFinalResponse(n){
  return n.dataset.finalResponse==='true'||!!n.closest?.('[data-local-conversation-final-assistant="true"]')
}
function attachMetrics(opt,signal){
  const key=Symbol.for('local.reader.usage'),records=new Map()
  const selector='[data-response-update-thread][data-response-update-turn]'
  const enabled=()=>opt.enabled&&(opt.statSpeed||opt.statFirst||opt.statOutput||opt.statTime)
  const stamp='local-reader-usage-since'
  const since=Number(localStorage.getItem(stamp))||Date.now()
  localStorage.setItem(stamp,String(since))
  const nodes=()=>[...document.querySelectorAll('main '+selector)]
  const idOf=n=>n.dataset.responseUpdateThread
  const turnOf=n=>n.dataset.responseUpdateTurn
  const rowKey=n=>idOf(n)+'/'+turnOf(n)
  const format=n=>n.toLocaleString('en-US')
  const quantity=(n,exact=false)=>{
    if(n<1_000_000)return format(n)+' tok'
    const short=(n/1_000_000).toFixed(2)+' Mtok'
    return exact?short+'（'+format(n)+' tok）':short
  }
  const time=n=>(n/1000).toFixed(2)+' s'
  const duration=ms=>{
    const seconds=Math.round(ms/1000)
    return Math.floor(seconds/60)+'分'+String(seconds%60).padStart(2,'0')+'秒'
  }
  const tip=document.createElement('div')
  tip.id='cp-usage-tip'
  tip.popover='manual'
  tip.setAttribute('role','tooltip')
  document.body.append(tip)
  let owner
  function hide(){if(tip.matches(':popover-open'))tip.hidePopover();owner=null}
  function show(el){
    if(!opt.statDetails||!el.dataset.detail)return
    if(owner===el)return
    owner=el
    tip.textContent=el.dataset.detail
    tip.showPopover()
    const r=el.getBoundingClientRect()
    tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,r.right-tip.offsetWidth))+'px'
    tip.style.top=Math.max(8,r.top>tip.offsetHeight+10?r.top-tip.offsetHeight-6:r.bottom+6)+'px'
  }
  document.addEventListener('scroll',hide,{signal,capture:true,passive:true})
  window.addEventListener('resize',hide,{signal})
  document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()},{signal})
  function put(parent,label,details){
    if(typeof translateLuma==='function'){label=translateLuma(label);details=translateLuma(details)}
    let el=parent.querySelector(':scope > .cp-usage')
    if(!label){el?.remove();return}
    if(!el){
      el=document.createElement('span')
      el.className='cp-usage'
      el.dataset.markdownCopy='exclude'
      el.addEventListener('mouseenter',()=>show(el))
      el.addEventListener('mouseleave',hide)
      el.addEventListener('focus',()=>show(el))
      el.addEventListener('blur',hide)
      parent.append(el)
    }
    if(el.textContent!==label)el.textContent=label
    // The page observer watches aria-label. Even a same-value write schedules another refresh.
    const detail=opt.statDetails?details:''
    if(el.dataset.detail!==detail){
      if(owner===el)hide()
      el.dataset.detail=detail
    }
    const tabIndex=detail?0:-1
    if(el.tabIndex!==tabIndex)el.tabIndex=tabIndex
    if(el.getAttribute('aria-label')!==(detail||label))el.setAttribute('aria-label',detail||label)
    return el
  }
  function footer(row,m){
    const label=[],more=[]
    const partial=m.partial,body=!m.decodeMs&&!partial&&m.bodyRate&&m.answers?.[0]
    const tokens=body?.tokens??partial?.tokens??m.decodeTokens??m.output
    const ms=body?.ms??partial?.ms??m.decodeMs
    const approximate=body?body.estimated:partial||m.approximate
    const speed=ms>0&&tokens>0?(approximate?'≈ ':'')+(tokens*1000/ms).toFixed(1)+' tok/s':'—'
    const rate=formatMessage(body?'perf.bodyRate':'perf.footer',{speed})
    if(opt.statSpeed)label.push(rate)
    more.push(rate)
    if(body){
      more.push(formatMessage('perf.bodyOnly',{tokens:format(tokens),time:(ms/1000).toFixed(3)}))
      if(m.calls&&m.output)more.push(formatMessage('perf.bodyCoverage',{total:m.calls}))
      if(body.estimated)more.push(formatMessage('perf.bodyEstimate'))
    }else if(ms){
      more.push(formatMessage(partial?'perf.partialRate':'perf.fullRate'))
      more.push(formatMessage('perf.timing',{time:(m.approximate?'≈ ':'')+(ms/1000).toFixed(3)}))
      if(m.approximate)more.push(formatMessage(m.reconstructed?'perf.reconstructed':'perf.estimated'))
      if(tokens<m.output)more.push(formatMessage('perf.included',{tokens:format(tokens)}))
    }else more.push(formatMessage(m.filtered?'perf.filtered':'perf.missing'))
    if(!body&&ms&&m.calls&&m.output){
      const valid=partial?.calls??m.decodeCalls??m.calls
      const coverage=100*tokens/m.output
      more.push(formatMessage('perf.coverage',{valid,total:m.calls,percent:coverage.toFixed(1)}))
    }
    if(m.first!=null){
      if(opt.statFirst)label.push('首字 '+time(m.first))
      more.push('首字时间　'+time(m.first))
    }
    if(m.output!=null){
      if(opt.statOutput)label.push('整轮输出 '+quantity(m.output))
      more.push('累计输入　'+quantity(m.input,true),'整轮输出　'+quantity(m.output,true),'其中推理　'+quantity(m.reason,true),'调用记录　'+m.calls+' 次（含重复上下文）')
    }
    if(m.ms!=null){
      if(opt.statTime)label.push('总耗时 '+duration(m.ms))
      more.push('整轮耗时　'+duration(m.ms))
    }
    return put(row,label.join('　·　'),more.join('\n'))
  }
  function render(){
    const keep=new Set()
    // Finish layout reads before inserting footers, and skip uncached turns on navigation.
    const refs=enabled()?nodes():[]
    const last=refs.at(-1)
    // A newly mounted final reply can arrive without a desktop notification.
    if(wake&&last&&isFinalResponse(last)&&!records.has(rowKey(last)))refresh(idOf(last),turnOf(last))
    const visible=refs.filter(n=>{
      const m=records.get(rowKey(n))
      return m&&(opt.statHistory||m.at>=since)&&isFinalResponse(n)&&n.clientWidth
    })
    for(const n of visible){
      const row=n.querySelector('.turn-action-controls')
      if(row)keep.add(footer(row,records.get(rowKey(n))))
    }
    for(const el of document.querySelectorAll('.cp-usage'))if(!keep.has(el))el.remove()
    if(owner&&(!owner.isConnected||!opt.statDetails))hide()
  }
  window.addEventListener('luma-language',render,{signal})
  let wake,latest
  const retries=[]
  function cancelRetries(){
    for(const timer of retries)clearTimeout(timer)
    retries.length=0
  }
  const missing=k=>!records.has(k)||records.get(k).retry
  window.addEventListener('message',({source,data})=>{
    if(source!==window||data?.type!=='mcp-notification'||data.hostId!=='local'||data.method!=='turn/completed')return
    const {threadId,turn}=data.params??{}
    if(turn?.status==='completed'&&!turn.error&&nodes().some(n=>idOf(n)===threadId))refresh(threadId,turn.id)
  },{signal})
  function refresh(threadId,turnId){
    if(!wake||!enabled()||document.hidden||!threadId||!turnId)return
    const key=threadId+'/'+turnId
    if(latest?.key===key||!missing(key))return
    cancelRetries()
    latest={key,id:threadId,turn:turnId}
    wake()
    for(const ms of [100,250,500])retries.push(setTimeout(()=>{
      if(enabled()&&!document.hidden&&missing(key)&&nodes().some(n=>idOf(n)===threadId))wake()
    },ms))
  }
  window[key]={
    connect(fn){const first=!wake;wake=fn;if(first)render()},
    request(fast=false){
      if(!enabled()||document.hidden)return null
      // A completion notification can precede the final DOM marker. Cache the
      // result now, but let render() wait for the matching final response.
      if(fast){
        if(!latest||!missing(latest.key)||!nodes().some(n=>rowKey(n)===latest.key))return null
        return {id:latest.id,turns:[latest.turn]}
      }
      const refs=nodes().filter(n=>missing(rowKey(n))&&isFinalResponse(n)&&n.clientWidth)
      if(!refs.length)return null
      const id=idOf(refs.at(-1))
      return {id,turns:[...new Set(refs.filter(n=>idOf(n)===id).map(turnOf))].reverse()}
    },
    receive(id,rows){
      for(const r of rows)records.set(id+'/'+r.id,r)
      if(latest&&!missing(latest.key))cancelRetries()
      render()
    }
  }
  attachLiveSpeed(opt,signal)
  signal.addEventListener('abort',()=>{
    cancelRetries();hide();tip.remove();delete window[key]
    document.querySelectorAll('.cp-usage').forEach(el=>el.remove())
  },{once:true})
  return render
}

// Sample rendered text locally. Only the completed footer uses recorded token counts.
function createLiveRate(){
  let previous='',last=0,total=0,points=[]
  return (text,now)=>{
    if(!text||!previous||now-last>=1500||!text.startsWith(previous)){
      points=[]
      total=0
      last=now
    }else if(text.length>previous.length){
      for(const char of text.slice(previous.length))total+=char.codePointAt(0)<128 ? .25 : 1
      last=now
    }
    previous=text
    points.push({at:now,total})
    while(points.length>1&&points[1].at<=now-3000)points.shift()
    const first=points[0],ms=now-first.at
    return ms>=500&&total>first.total?(total-first.total)*1000/ms:null
  }
}

function attachLiveSpeed(opt,signal){
  const stopSelector='button[aria-label^="停止生成"],button[aria-label="停止"],button[aria-label="Stop"],button[aria-label^="Stop generating"],[data-testid="stop-button"]'
  const badge=document.createElement('span')
  badge.className='cp-live-speed'
  badge.dataset.markdownCopy='exclude'
  if(typeof watchLanguage==='function')watchLanguage(badge,signal)
  badge.title='按最近 3 秒新增的可见正文估算，完成后以页脚统计为准'
  let scope,turn,rate,painted,item,phase,phaseAt
  function reset(){
    scope=null
    badge.remove()
  }
  function tick(){
    if(!opt.enabled||!opt.statLive||document.hidden)return reset()
    const stop=[...document.querySelectorAll('main [data-composer-surface-variant] :is('+stopSelector+')')].find(b=>b.offsetWidth)
    const thread=stop?.closest('.thread-scroll-container')
    const live=thread&&[...thread.querySelectorAll('[data-turn-transcript="live"]')].at(-1)
    if(!live){
      if(!scope)return
      scope=null
      badge.classList.remove('active')
      if(!badge.getAnimations().length)badge.remove()
      return
    }
    const now=performance.now()
    const key=live.closest('[data-content-search-turn-key]')?.dataset.contentSearchTurnKey||live
    if(thread!==scope||turn!==key){
      reset()
      scope=thread
      turn=key
      painted=-Infinity
      item=phase=null
      rate=createLiveRate()
    }
    const response=live.querySelector('[data-turn-response]')
    const host=[...live.querySelectorAll('[data-response-update-host]:not([data-completed-response-item])')].at(-1)||response
    const body=host?.querySelector('[data-markdown-text-style="assistant-message"]')
    const id=host?.dataset.responseUpdateItem||host?.dataset.transcriptKey||host
    if(item!==id){item=id;rate=createLiveRate()}
    const text=body?.textContent||''
    const speed=rate(text,now)
    const running=response?.dataset.transcriptKey?.startsWith('activity-commands')
    const state=text?'等待输出':running?'执行中':'思考中'
    if(phase!==state){phase=state;phaseAt=now}
    // Keep the label outside Markdown so it never enters the sample or copied text.
    if(body){
      if(body.nextElementSibling!==badge)body.after(badge)
    }else if(badge.parentElement!==live)live.append(badge)
    badge.classList.add('active')
    if(now-painted<490&&badge.isConnected)return
    painted=now
    const seconds=Math.floor((now-phaseAt)/1000)
    const label=speed?'≈ '+speed.toFixed(1)+' tok/s':text?state:state+' '+seconds+'s'
    if(badge.textContent!==label)badge.textContent=label
  }
  badge.addEventListener('transitionend',()=>{if(!scope)badge.remove()})
  const timer=setInterval(tick,250)
  document.addEventListener('visibilitychange',tick,{signal})
  signal.addEventListener('abort',()=>{clearInterval(timer);reset()},{once:true})
  tick()
}
