// Per-turn footer. All response text stays inside the Codex page.
function attachMetrics(opt,signal){
  const key=Symbol.for('local.reader.usage'),records=new Map(),samples=new WeakMap()
  const selector='[data-response-update-thread][data-response-update-turn]'
  const enabled=()=>opt.enabled&&(opt.statSpeed||opt.statFirst||opt.statOutput||opt.statTime)
  const stamp='local-reader-usage-since'
  const since=Number(localStorage.getItem(stamp))||Date.now()
  localStorage.setItem(stamp,String(since))
  const nodes=()=>[...document.querySelectorAll('main '+selector)].filter(n=>n.clientWidth)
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
    if(owner===el&&el.dataset.detail!==details)hide()
    el.dataset.detail=opt.statDetails?details:''
    el.tabIndex=el.dataset.detail?0:-1
    el.setAttribute('aria-label',el.dataset.detail||label)
    return el
  }
  function footer(row,m,item){
    const label=[],more=[]
    const a=m.answers?.find(v=>v.item===item)
    if(a){
      const speed=(a.tokens*1000/a.ms).toFixed(1)+' tok/s'
      if(opt.statSpeed)label.push('正文 '+speed)
      more.push('正文速度　'+speed,'正文　'+quantity(a.tokens,true)+' · '+(a.ms/1000).toFixed(3)+' 秒')
    }else if(opt.statSpeed)more.push('缺少正文计时记录，未计算速度')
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
    if(a)more.push('仅计最终正文，排除此前工具调用和等待。')
    return put(row,label.join('　·　'),more.join('\n'))
  }
  function live(n){
    const text=n.querySelector('[data-markdown-text-style=assistant-message]')?.textContent
    if(!text)return
    const now=performance.now()
    let s=samples.get(n)
    if(!s||s.id!==rowKey(n)||text.length<s.length||now-s.last>1200){
      s={start:text.length,at:now,id:rowKey(n),last:now,length:text.length}
      samples.set(n,s)
    }
    if(s.length!==text.length){
      const delta=text.slice(s.start),ascii=delta.match(/[\x00-\x7f]/g)?.length||0
      s.speed=(delta.length-ascii+ascii/4)*1000/Math.max(1,now-s.at)
      s.length=text.length;s.last=now
    }
    if(now-s.last>1600||now-s.at<350||!s.speed)return
    return put(n,'生成中　≈ '+s.speed.toFixed(1)+' tok/s','按本段可见文字增量估算，完成后用最终正文记录核算。')
  }
  function render(){
    const keep=new Set()
    if(enabled())for(const n of nodes()){
      const row=n.querySelector('.turn-action-controls')
      const m=records.get(rowKey(n))
      if(row&&n.dataset.finalResponse==='true'&&m&&(opt.statHistory||m.at>=since))keep.add(footer(row,m,n.dataset.responseUpdateItem))
      else if(opt.statSpeed&&!n.hasAttribute('data-completed-response-item')&&n.closest('[data-turn-transcript="live"]'))keep.add(live(n))
    }
    for(const el of document.querySelectorAll('.cp-usage'))if(!keep.has(el))el.remove()
    if(owner&&(!owner.isConnected||!opt.statDetails))hide()
  }
  window[key]={
    request(){
      if(!enabled()||document.hidden)return null
      const refs=nodes().filter(n=>n.dataset.finalResponse==='true'&&!records.has(rowKey(n)))
      if(!refs.length)return null
      const id=idOf(refs.at(-1))
      return {id,turns:[...new Set(refs.filter(n=>idOf(n)===id).map(turnOf))].reverse()}
    },
    receive(id,rows){
      for(const r of rows)records.set(id+'/'+r.id,r)
      render()
    }
  }
  const timer=setInterval(()=>{if(!document.hidden&&opt.enabled&&opt.statSpeed&&document.querySelector('[data-turn-transcript="live"]'))render()},220)
  signal.addEventListener('abort',()=>{
    clearInterval(timer);hide();tip.remove();delete window[key]
    document.querySelectorAll('.cp-usage').forEach(el=>el.remove())
  },{once:true})
  return render
}
