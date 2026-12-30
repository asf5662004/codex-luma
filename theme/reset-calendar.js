// Merge on the client so cached history never leaves the device. Legacy IDs used rNNN/bNNN.
function mergeCalendar(previous,result){
  const key=r=>r.url?.match(/\/status\/(\d+)/)?.[1]||r.id
  const records=new Map()
  for(const r of [...(previous?.history||[]),...result.history]){
    if(!Number.isFinite(r.at)||r.at<=0)continue
    const announcement=records.get(key(r))?.announcement
    records.set(key(r),announcement?{...r,announcement}:{...r})
  }
  const history=[],gaps=[]
  let last=0
  for(const r of [...records.values()].sort((a,b)=>a.at-b.at)){
    if(!r.banked){
      // Multiple confirmations within the same six-hour wave count once.
      if(last&&r.at-last<21600000)continue
      if(last)gaps.push((r.at-last)/86400000)
      last=r.at
    }
    history.push(r)
  }
  gaps.sort((a,b)=>a-b)
  const n=gaps.length
  const stats={last,total:last?n+1:0,average:n?(gaps.reduce((a,b)=>a+b,0)/n).toFixed(1):null,
    median:n?((gaps[Math.floor((n-1)/2)]+gaps[Math.floor(n/2)])/2).toFixed(1):null}
  const pending=new Map()
  const current=new Map(result.plans.map(r=>[key(r),r]))
  const candidates=new Map((previous?.plans||[]).map(r=>[key(r),r]))
  for(const [id,r] of current)candidates.set(id,r)
  for(const [id,r] of candidates){
    if(records.has(id))continue
    if(!r.banked&&r.matchStart){
      const done=history.find(h=>!h.banked&&h.at>r.posted&&h.at>=r.matchStart&&h.at<r.matchEnd)
      if(done){done.announcement=r;continue}
    }
    if(!r.banked&&r.posted<=last&&(r.matchEnd||r.end||r.at||0)<=last)continue
    if(result.warning||current.has(id))pending.set(id,r)
  }
  const plans=[...pending.values()].sort((a,b)=>(a.at||Infinity)-(b.at||Infinity))
  return {...result,scheduleVersion:2,history:history.reverse(),plans,stats,synced:Date.now(),direct:true}
}

function mountResetCalendar(page,signal){
  const cacheKey='luma-reset-calendar-v1'
  const $=s=>page.querySelector(s)
  const pad=n=>String(n).padStart(2,'0')
  const dateKey=t=>{const d=new Date(t);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
  const display=t=>dateKey(t)+' '+new Date(t).toTimeString().slice(0,5)
  function compactDate(t,relative=false,dateOnly=false){
    const d=new Date(t),now=new Date(Date.now()),tomorrow=new Date(now)
    tomorrow.setDate(now.getDate()+1)
    const date=relative&&dateKey(d)===dateKey(now)?'今天':relative&&dateKey(d)===dateKey(tomorrow)?'明天':
      (d.getFullYear()===now.getFullYear()?'':d.getFullYear()+' 年 ')+(d.getMonth()+1)+' 月 '+d.getDate()+' 日'
    return dateOnly?date:date+' '+display(t).slice(-5)
  }
  const duration=ms=>{
    const m=Math.max(0,Math.floor(ms/60000))
    return (m>=1440?Math.floor(m/1440)+' 天 ':'')+Math.floor(m/60)%24+' 小时 '+pad(m%60)+' 分钟'
  }
  const node=(tag,value,cls)=>{
    const el=document.createElement(tag)
    if(value!=null)el.textContent=value
    if(cls)el.className=cls
    return el
  }
  const today=()=>{const d=new Date(Date.now());return new Date(d.getFullYear(),d.getMonth(),1)}
  let month=today(),selected='',filter='all',data,send,timer,timeout,inflight,active=false,attempt=0,drawnDay=''
  page.innerHTML=`
    <section id="quota-view"></section>
    <div class="rc-row" id="rc-head"><strong>全局重置</strong>${panelHelp('reset-help','全局重置与日历','')}<small id="rc-time"></small><button class="link" id="rc-refresh">刷新</button></div>
    <div id="rc-status" role="status"></div>
    <div id="rc-body" hidden>
      <div id="rc-plans"></div>
      <div data-fold id="rc-overview">
        <div class="fold-title"><span>上次重置</span><span id="rc-last"></span></div>
        <div id="rc-elapsed"></div><div id="rc-stats"></div>
      </div>
    </div>
    <div id="rc-calendar">
      <label hidden>订阅账号<select id="rc-account"></select></label>
      <div class="rc-row rc-month"><strong></strong><div><button aria-label="上个月">‹</button><button aria-label="今天"><strong></strong></button><button aria-label="下个月">›</button></div></div>
      <div id="rc-grid" role="group" aria-label="重置日历"></div>
      <div class="rc-legend" hidden></div><div id="rc-selection" aria-live="polite"></div>
      <div data-fold class="rc-history">
        <div class="fold-title"><span><strong>重置记录</strong></span><span id="rc-total"></span></div>
        <div class="rc-row"><div><button data-kind="all">全部</button><button data-kind="subscription">订阅</button><button data-kind="reset">全局</button><button data-kind="banked">备用</button></div></div>
        <button class="link" id="rc-clear" hidden></button><div id="rc-list"></div>
        <p>公告来源 <a href="https://codex-reset.com/" target="_blank" rel="noopener noreferrer">codex-reset.com ↗</a></p>
      </div>
    </div>`
  page.querySelectorAll('[data-fold]').forEach(mountFold)
  const history=$('.rc-history')
  const quota=mountQuota(page,signal,{node,display,duration,onChange(){
    const open=[...page.querySelectorAll('#rc-list [data-fold][open]')].map(el=>el.dataset.event)
    quota.filter($('#rc-account'));drawGrid();drawList()
    for(const item of page.querySelectorAll('#rc-list [data-fold]'))if(open.includes(item.dataset.event))item.open=true
  }})
  setMessage($('#reset-help'),'usage.calendarHelp')
  setMessage($('.rc-month>strong'),'usage.calendar')
  $('#q-meta').after($('#rc-account').parentElement)
  history.querySelector('.fold-title').after($('#rc-head'),$('#rc-body'))
  $('#rc-calendar').after(history)
  history.hidden=true
  page.sourceChanged=()=>{selected='';filter='all';history.open=false}
  const deadline=r=>r.dateOnly?null:r.end||r.at
  const waiting=r=>deadline(r)&&deadline(r)<=Date.now()
  function postLink(r,showAuthor=false){
    const match=/^https:\/\/(?:x|twitter)\.com\/(thsottiaux|OpenAIDevs)\/status\/(\d+)(?:[?#].*)?$/.exec(r.url)
    if(!match||(r.pending&&match[2]!==String(r.id)))return null
    const link=setMessage(node('a'),showAuthor?'usage.planSource':'usage.originalPost',{author:match[1]})
    return Object.assign(link,{href:r.url,target:'_blank',rel:'noopener noreferrer'})
  }
  function detail(r,card=false){
    const item=node('div'),summary=node('div',null,'fold-title'),body=node('div',null,'rc-copy')
    item.dataset.event=r.id
    const label=r.banked?'◇ 备用额度':r.pending?'◷ 全局重置预告':'● 全局重置'
    if(card){
      item.className='rc-card';item.dataset.id=r.id
      summary.append(node('span'),node('b',null,'rc-count'))
      const when=r.dateOnly?dateKey:display
      if(r.at)body.append(node('div','预计 '+when(r.at)+(r.end?' 至 '+when(r.end):' '+(r.qualifier||''))+(r.banked?'发放备用额度':'重置')))
      body.append(node('small','个人订阅额度是否恢复，以上方账号为准。'))
    }else summary.append(node('span',r.pending?'公告详情':display(r.at)),node('span',label,r.banked?'':r.pending?'rc-plan':'rc-done'))
    for(const e of r.recoveries||[]){
      const recovery=node('div',' · '+e.period+' · '+display(e.at)+' 检测到额度回升')
      const name=node('span',e.name);name.translate=false;recovery.prepend(name);body.append(recovery)
      body.append(node('small','新周期开始时间 '+display(e.cycleStart)+'，与全局重置时间接近，可能相关。'))
    }
    const author=r.author==='thsottiaux'?'Tibo':r.author
    body.append(node('small',[author,r.scope,'公告 '+display(r.posted)].filter(Boolean).join(' · ')))
    if(!r.pending&&r.basis!=='公告')body.append(node('small',r.basis+'时间 '+display(r.at)))
    let english=page.closest('[lang]')?.lang==='en'
    const quote=node('div',english&&r.en?r.en:r.zh||r.en)
    quote.translate=false
    body.append(quote)
    if(r.zh&&r.en&&r.en!==r.zh){
      const toggle=node('button',english?'查看中文':'查看英文','link')
      toggle.onclick=()=>{
        english=!english
        quote.textContent=english?r.en:r.zh
        toggle.textContent=english?'查看中文':'查看英文'
      }
      body.append(toggle)
    }
    const link=postLink(r)
    if(link)body.append(link)
    if(r.conflict)body.append(setMessage(node('small'),'usage.planConflict'))
    if(r.announcement){
      const prior=postLink(r.announcement,true)
      if(prior){
        const note=setMessage(node('small'),'usage.relatedPlan',{time:display(r.announcement.posted)})
        note.append(prior);body.append(note)
      }
    }
    item.append(summary,body)
    mountFold(item)
    return item
  }
  function calendarEvents(){
    const history=(data?.history||[]).map(r=>({...r,recoveries:[]})),events=[]
    for(const e of quota.events()){
      // An independent cycle, a future estimate or a same-day coincidence is not evidence.
      const match=e.reason==='recovery'&&history.find(r=>!r.banked&&!r.pending&&
        e.at>=r.at&&e.at-r.at<=3600000&&e.cycleStart>=r.at&&e.cycleStart-r.at<=3600000)
      if(match)match.recoveries.push(e)
      else events.push(e)
    }
    return [...history,...events]
  }
  function eventKind(r){
    return r.expiry?'expiry':r.subscription?'sub':r.banked?'bank':r.pending?'plan':'done'
  }
  window.addEventListener('luma-language',()=>{if(active)drawGrid()},{signal})
  const eventDay=r=>r.at&&dateKey(r.pending&&r.end||r.at)
  function drawGrid(){
    const y=month.getFullYear(),m=month.getMonth(),grid=$('#rc-grid')
    $('.rc-month button strong').textContent=`${y} 年 ${m+1} 月`
    grid.replaceChildren(...Array.from('一二三四五六日',s=>node('span',s)))
    const dates=new Map()
    for(const r of [...(data?.plans||[]),...calendarEvents()]){
      const key=eventDay(r)
      if(!key)continue
      if(!dates.has(key))dates.set(key,[])
      dates.get(key).push(r)
    }
    const hasExpiry=[...dates.values()].some(rows=>rows.some(r=>r.expiry))
    const labels={sub:hasExpiry?formatMessage('usage.sub'):'订阅',expiry:formatMessage('usage.expiry'),done:'全局重置',plan:'预告',wait:'待确认',bank:'备用'}
    const types=new Set()
    drawnDay=dateKey(Date.now())
    for(let i=1;i<=new Date(y,m+1,0).getDate();i++){
      const key=dateKey(new Date(y,m,i)),rows=dates.get(key)||[],button=node('button',i)
      if(i===1)button.style.gridColumnStart=(month.getDay()+6)%7+1
      if(key===drawnDay)button.setAttribute('aria-current','date')
      button.disabled=!rows.length
      button.setAttribute('aria-label',key+'，'+rows.length+' 条记录')
      button.setAttribute('aria-pressed',String(key===selected))
      if(rows.length){
        const kinds=new Set(rows.map(r=>r.pending&&waiting(r)?'wait':eventKind(r)))
        if(kinds.has('done'))kinds.delete('sub')
        const dots=node('small')
        dots.setAttribute('aria-hidden','true')
        for(const k of kinds){types.add(k);dots.append(node('i',null,'rc-'+k))}
        button.className='rc-'+(kinds.has('wait')?'wait':kinds.values().next().value)
        button.title=[...kinds].map(k=>translateLuma(labels[k])).join(lumaLocale==='en'?', ':'、')
        button.setAttribute('aria-description',button.title)
        button.append(dots)
        button.onclick=()=>{
          selected=selected===key?'':key;filter='all';drawGrid();drawList()
          history.open=false
          grid.querySelectorAll('button')[i-1]?.focus({preventScroll:true})
          if(selected)$('#rc-selection').scrollIntoView({block:'nearest'})
        }
      }
      grid.append(button)
    }
    const legend=$('.rc-legend')
    legend.hidden=!types.size
    legend.replaceChildren(...Object.keys(labels).filter(k=>types.has(k)).map(k=>node('span',labels[k],'rc-'+k)))
  }
  function showDay(){
    const target=$('#rc-selection')
    target.replaceChildren()
    if(!selected)return
    const events=[...calendarEvents(),...(data?.plans||[])].filter(r=>eventDay(r)===selected)
    for(const r of events.sort((a,b)=>a.at-b.at)){
      const kind=eventKind(r)
      const card=node('div',null,'rc-day rc-'+kind),head=node('div',null,'rc-row')
      const stamp=t=>r.dateOnly?dateKey(t):display(t).slice(5).replace('-','/')
      head.append(setMessage(node('b'),'usage.'+kind),node('span',stamp(r.at)+(r.end?' – '+stamp(r.end):r.qualifier||'')))
      const note=node('div'),until=deadline(r)-Date.now()
      const time=()=>translateLuma(duration(until))
      if(r.expiry){
        note.translate=false;note.textContent=[r.name,r.plan].filter(Boolean).join(' · ')
      }else if(r.subscription&&r.future)setMessage(note,'usage.future',()=>({period:translateLuma(r.period),time:time()}))
      else if(r.subscription)setMessage(note,'usage.'+(['cycle','recovery'].includes(r.reason)?r.reason:'unknown'))
      else if(r.pending&&deadline(r)&&until>0)setMessage(note,'usage.pending',()=>({time:time()}))
      else if(r.pending)setMessage(note,waiting(r)?'usage.wait':'usage.notice')
      else if(!r.banked)setMessage(note,'usage.confirmed')
      if(r.subscription&&!r.expiry&&r.name){
        const name=node('span',r.name+' · ');name.translate=false;note.prepend(name)
      }
      if(r.pending){
        const link=postLink(r,true)
        if(link){
          const source=node('div',null,'rc-source')
          source.append(link)
          if(r.posted)source.append(setMessage(node('span'),'usage.planPosted',{time:display(r.posted)}))
          if(r.en){
            const excerpt=node('div',r.en)
            excerpt.translate=false
            source.append(excerpt)
          }
          if(r.end)source.append(setMessage(node('div'),'usage.planWindow'))
          note.append(source)
        }
      }
      card.append(head,note);target.append(card)
    }
  }
  function drawList(){
    showDay()
    for(const b of page.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===filter))
    $('#rc-clear').hidden=!selected
    setMessage($('#rc-clear'),'usage.clearDate',{date:selected})
    const events=calendarEvents()
    const rows=[...events,...(selected?data?.plans||[]:[])].filter(r=>
      (!selected||eventDay(r)===selected)&&
      (filter==='all'||filter==='subscription'&&r.recoveries?.length||filter===(r.subscription?'subscription':r.banked?'banked':'reset')))
    rows.sort((a,b)=>a.future&&b.future?a.at-b.at:b.at-a.at)
    const kind=filter==='all'?'':$('[data-kind][aria-pressed=true]').textContent
    const scope=[selected,kind].filter(Boolean).join(' · ')
    history.hidden=$('#rc-calendar').hidden=!data&&!events.length
    $('#rc-total').textContent=!rows.length&&!scope?(data?.warning?'记录待确认':'暂无重置记录'):
      (scope||'共')+(selected&&!kind?' · ':' ')+rows.length+' 条'
    const list=$('#rc-list')
    list.replaceChildren(...rows.map(r=>{
      if(!r.subscription)return detail(r)
      const item=node('div',null,'rc-sub-event')
      if(r.expiry){
        const label=node('span',[r.name,r.plan].filter(Boolean).join(' · '),'rc-expiry')
        label.translate=false
        item.append(label,setMessage(node('div'),'usage.termEnd',{date:display(r.at)}))
        return item
      }
      const caption=node('span',' · '+r.period,'rc-sub'),name=node('span','◆ '+r.name)
      name.translate=false;caption.prepend(name)
      item.append(caption,node('div',display(r.at)+(r.future?' 预计周期重置':r.reason==='cycle'?' 检测到周期更新':r.reason==='recovery'?' 检测到额度回升':' 订阅变动，原因待确认')))
      return item
    }))
    if(!rows.length)list.append(node('p','该条件下暂无记录'))
    if(selected)for(const item of list.children)if(item.hasAttribute('data-fold'))item.open=true
  }
  function draw(){
    const open=new Set([...page.querySelectorAll('[data-fold][data-event][open]')].map(el=>el.dataset.event))
    quota.global(data)
    $('#rc-body').hidden=false
    const plans=$('#rc-plans')
    plans.replaceChildren()
    $('#rc-overview').hidden=!data.stats.last
    if(!data.plans.some(r=>!r.banked))plans.append(node('div',data.warning?'预告数据不完整，请重试':'暂无新预告','rc-empty'))
    for(const r of data.plans)plans.append(detail(r,true))
    const s=data.stats
    $('#rc-stats').replaceChildren(...[['全局重置',s.total+' 次'],['平均间隔',s.average?s.average+' 天':'—'],['中位间隔',s.median?s.median+' 天':'—']].map(([title,v])=>{
      const cell=node('div');cell.append(node('strong',v),node('span',title));return cell
    }))
    drawGrid();drawList();updateClock()
    for(const item of page.querySelectorAll('[data-fold][data-event]'))if(open.has(item.dataset.event))item.open=true
  }
  function updateClock(){
    $('#rc-last').textContent=data.stats.last?compactDate(data.stats.last):''
    $('#rc-elapsed').textContent=data.stats.last?'距今 '+duration(Date.now()-data.stats.last):''
    let redraw=drawnDay!==dateKey(Date.now())
    page.querySelectorAll('.rc-count').forEach((el,i)=>{
      const r=data.plans[i],end=deadline(r),due=!!waiting(r)
      if(el.classList.contains('rc-wait')!==due)redraw=true
      el.classList.toggle('rc-wait',due)
      const when=r.end||r.at
      const title=when?(r.banked?'备用额度 ':'预计')+compactDate(when,true,r.dateOnly)+(r.end&&!r.dateOnly?' 前':r.qualifier?' '+r.qualifier:''):
        (r.banked?'备用额度发放时间待定':'全局重置时间待定')
      el.previousElementSibling.textContent=title
      el.textContent=!end?'已预告':due?'已到预计时间，等待确认':'还剩 '+duration(end-Date.now()).replace('分钟','分')
    })
    if(redraw)drawGrid()
    if(selected)showDay()
  }
  function status(message='',error=false){
    const el=$('#rc-status')
    if(!message&&data?.warning)message=data.warning
    el.classList.toggle('rc-wait',error||!!data?.warning)
    const time=$('#rc-time')
    if(data&&!message)setMessage(time,'usage.synced',{clock:display(data.synced).slice(-5)})
    else time.textContent=''
    time.title=data?display(data.synced):''
    el.textContent=[message,data&&message&&(error?'缓存于 ':'同步于 ')+display(data.synced)].filter(Boolean).join(' · ')
    el.title=[data?.updated&&'时间线更新于 '+display(data.updated),data?.feedAt&&'帖子采集于 '+display(data.feedAt)].filter(Boolean).join(' · ')
    $('#rc-refresh').disabled=!!inflight
    $('#rc-refresh').textContent=error?'重试':'刷新'
  }
  function refresh(){
    if(inflight||retryTimer||(!active&&!quota.hasReadings()))return
    if(!send){status('本地助手未连接',true);return}
    attempt=Date.now();inflight=crypto.randomUUID();status(data?'更新中…':'正在获取重置记录…')
    const id=inflight
    timeout=setTimeout(()=>page.receive(id,null),15000)
    try{send(id)}catch{page.receive(id,null)}
  }
  page.receive=(id,result)=>{
    if(id!==inflight||signal.aborted)return
    clearTimeout(timeout);inflight=null
    if(!result){
      if(data){data.warning='更新失败，请重试';if(active)draw()}
      status('更新失败，请重试',true);return
    }
    if(data?.direct&&data.updated&&result.updated&&data.updated>result.updated){
      result={...result,history:[],updated:data.updated,warning:'历史来源数据较旧，已保留缓存'}
    }
    data=mergeCalendar(data,result)
    try{localStorage.setItem(cacheKey,JSON.stringify(data))}catch{}
    status();if(active)draw();else quota.global(data)
  }
  function tick(){
    quota.tick()
    if(!active&&(document.hidden||!quota.hasReadings()||!send))return
    if(active&&data)updateClock()
    const near=data?.plans.some(r=>deadline(r)&&Math.abs(deadline(r)-Date.now())<=3600000)
    if(Date.now()-Math.max(attempt,data?.direct?data.synced:0)>=(near?60000:300000))refresh()
  }
  let retryTimer
  page.connect=fn=>{
    send=fn
    if(retryTimer){clearTimeout(retryTimer);retryTimer=null;refresh()}
    else if(active)tick()
  }
  $('#rc-refresh').onclick=()=>{
    if(send)return refresh()
    // The desktop bridge attaches asynchronously after the panel mounts.
    status('正在重新检查本地助手…')
    $('#rc-refresh').disabled=true
    retryTimer=setTimeout(()=>{
      retryTimer=null
      status('连接仍不可用，请检查 Luma 助手是否运行。',true)
    },4000)
  }
  $('#rc-clear').onclick=()=>{selected='';drawGrid();drawList()}
  page.querySelectorAll('.rc-month button').forEach((b,i)=>b.onclick=()=>{
    month=i===1?today():new Date(month.getFullYear(),month.getMonth()+i-1,1)
    selected='';drawGrid();drawList()
  })
  for(const b of page.querySelectorAll('[data-kind]'))b.onclick=()=>{filter=b.dataset.kind;drawList()}
  try{
    const saved=JSON.parse(localStorage.getItem(cacheKey))
    if(saved?.stats&&Array.isArray(saved.history)&&Array.isArray(saved.plans)&&saved.synced<=Date.now()){
      data=saved
      if(saved.scheduleVersion!==2){
        // Keep confirmed history, but never feed unchecked legacy deadlines to quota forecasts.
        data={...saved,plans:[],direct:false}
      }
    }
  }catch{}
  if(data)quota.global(data)
  timer=setInterval(tick,10000)
  signal.addEventListener('abort',()=>{clearInterval(timer);clearTimeout(timeout);clearTimeout(retryTimer);active=false},{once:true})
  return visible=>{
    if(active===visible)return
    active=visible;clearInterval(timer);quota.visible(visible)
    if(!active){
      timer=setInterval(tick,10000)
      $('#rc-selection').replaceChildren();clearTimeout(retryTimer);retryTimer=null
      $('#rc-overview').open=false;history.open=false;selected='';filter='all';return
    }
    if(data)draw();else{drawGrid();drawList()}
    status(inflight?'更新中…':'');tick();timer=setInterval(tick,10000)
  }
}
