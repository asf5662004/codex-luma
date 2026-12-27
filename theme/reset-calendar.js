// Merge on the client so cached history never leaves the device. Legacy IDs used rNNN/bNNN.
function mergeCalendar(previous,result){
  const key=r=>r.url?.match(/\/status\/(\d+)/)?.[1]||r.id
  const records=new Map()
  for(const r of [...(previous?.history||[]),...result.history]){
    if(Number.isFinite(r.at)&&r.at>0)records.set(key(r),r)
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
  for(const r of [...(result.warning?previous?.plans||[]:[]),...result.plans]){
    if(records.has(key(r))||(!r.banked&&r.posted<=last&&(r.end||r.at||0)<=last))continue
    pending.set(key(r),r)
  }
  const plans=[...pending.values()].sort((a,b)=>(a.at||Infinity)-(b.at||Infinity))
  return {...result,history:history.reverse(),plans,stats,synced:Date.now(),direct:true}
}

function mountResetCalendar(page,signal){
  const cacheKey='luma-reset-calendar-v1'
  const $=s=>page.querySelector(s)
  const pad=n=>String(n).padStart(2,'0')
  const dateKey=t=>{const d=new Date(t);return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
  const display=t=>dateKey(t)+' '+new Date(t).toTimeString().slice(0,5)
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
  const today=()=>new Date(new Date().getFullYear(),new Date().getMonth(),1)
  let month=today(),selected='',filter='all',data,send,timer,timeout,inflight,active=false,attempt=0,drawnDay=''
  page.innerHTML=`
    <section id="quota-view"></section>
    <div class="rc-row"><strong>Codex 全局重置</strong><button class="link" id="rc-refresh">刷新</button></div>
    <p id="rc-scope">全局重置是额外安排。个人订阅额度是否恢复，以上方账号数据为准。</p>
    <div id="rc-status" role="status"></div>
    <div id="rc-body" hidden>
      <div id="rc-plans"></div>
      <div class="rc-row"><span>最近一次全局重置</span><strong id="rc-last"></strong></div>
      <div id="rc-elapsed"></div><div id="rc-stats"></div>
    </div>
    <div id="rc-calendar">
      <strong>重置日历</strong>
      <label hidden>订阅账号<select id="rc-account"></select></label>
      <div class="rc-row rc-month"><strong></strong><div><button aria-label="上个月">‹</button><button>今天</button><button aria-label="下个月">›</button></div></div>
      <div id="rc-grid"></div>
      <div class="rc-legend"><span class="rc-sub">◆ 订阅</span><span class="rc-done">● 全局重置</span><span class="rc-plan">◷ 预告</span><span class="rc-wait">◷ 待确认</span><span>◇ 备用</span></div>
      <div class="rc-row rc-history"><strong>重置记录</strong><div><button data-kind="all">全部</button><button data-kind="subscription">订阅</button><button data-kind="reset">全局</button><button data-kind="banked">备用</button></div></div>
      <button class="link" id="rc-clear" hidden></button><div id="rc-list"></div>
    </div>
    <p>日历仅标记一天及以上的订阅周期。全局公告来自 <a href="https://codex-reset.com/" target="_blank" rel="noopener noreferrer">codex-reset.com ↗</a>，按本地时间显示。中文为本地摘要，详情可查看英文。全局记录不代表个人额度已到账。备用额度不计入统计。</p>`
  const quota=mountQuota(page,signal,{node,display,duration,onChange(){
    const open=[...page.querySelectorAll('#rc-list details[open]')].map(el=>el.dataset.event)
    quota.filter($('#rc-account'));drawGrid();drawList()
    for(const item of page.querySelectorAll('#rc-list details'))if(open.includes(item.dataset.event))item.open=true
  }})
  const deadline=r=>r.dateOnly?null:r.end||r.at
  const waiting=r=>deadline(r)&&deadline(r)<=Date.now()
  function detail(r){
    const item=node('details'),summary=node('summary'),body=node('div',null,'rc-copy')
    item.dataset.event=r.id
    const label=r.banked?'◇ 备用额度':r.pending?'◷ 全局重置预告':'● 全局重置'
    summary.append(node('span',r.pending?'公告详情':display(r.at)),node('span',label,r.banked?'':r.pending?'rc-plan':'rc-done'))
    const author=r.author==='thsottiaux'?'Tibo':r.author
    body.append(node('small',[author,r.scope,'公告 '+display(r.posted)].filter(Boolean).join(' · ')))
    if(!r.pending&&r.basis!=='公告')body.append(node('small',r.basis+'时间 '+display(r.at)))
    const quote=node('div',r.zh||r.en)
    body.append(quote)
    if(r.zh&&r.en&&r.en!==r.zh){
      const toggle=node('button','查看英文','link')
      toggle.onclick=()=>{
        const english=toggle.textContent==='查看英文'
        quote.textContent=english?r.en:r.zh
        toggle.textContent=english?'查看中文':'查看英文'
      }
      body.append(toggle)
    }
    if(/^https:\/\/(x|twitter)\.com\/\w+\/status\/\d+([?#].*)?$/.test(r.url)){
      const link=node('a','查看原帖 ↗')
      Object.assign(link,{href:r.url,target:'_blank',rel:'noopener noreferrer'})
      body.append(link)
    }
    item.append(summary,body)
    return item
  }
  function drawGrid(){
    const y=month.getFullYear(),m=month.getMonth(),grid=$('#rc-grid')
    $('.rc-month strong').textContent=`${y} 年 ${m+1} 月`
    grid.replaceChildren(...Array.from('一二三四五六日',s=>node('span',s)))
    const dates=new Map()
    for(const r of [...(data?.plans||[]),...(data?.history||[]),...quota.events()]){
      if(!r.at)continue
      const cursor=new Date(Math.max(r.at,month.getTime()))
      cursor.setHours(0,0,0,0)
      while(cursor.getFullYear()===y&&cursor.getMonth()===m&&cursor<=(r.end||r.at)){
        const key=dateKey(cursor)
        if(!dates.has(key))dates.set(key,[])
        dates.get(key).push(r)
        cursor.setDate(cursor.getDate()+1)
      }
    }
    drawnDay=dateKey(Date.now())
    for(let i=1;i<=new Date(y,m+1,0).getDate();i++){
      const key=dateKey(new Date(y,m,i)),rows=dates.get(key)||[],button=node('button',i)
      if(i===1)button.style.gridColumnStart=(month.getDay()+6)%7+1
      if(key===drawnDay)button.setAttribute('aria-current','date')
      button.disabled=!rows.length
      button.setAttribute('aria-label',key+'，'+rows.length+' 条记录')
      button.setAttribute('aria-pressed',String(key===selected))
      if(rows.length){
        const plan=rows.find(r=>r.pending)
        const sub=rows.some(r=>r.subscription)
        button.className=rows.every(r=>r.subscription)?'rc-sub':plan?waiting(plan)?'rc-wait':'rc-plan':rows.some(r=>!r.banked)?'rc-done':'rc-bank'
        button.append(node('small',rows.length>1?(sub?'◆':'')+rows.length:sub?'◆':plan?'◷':button.className==='rc-bank'?'◇':'●'))
        button.onclick=()=>{
          selected=selected===key?'':key;filter='all';drawGrid();drawList()
          const target=plan&&selected&&!sub?[...$('#rc-plans').children].find(el=>el.dataset.id===plan.id):$('.rc-history')
          target?.scrollIntoView({block:'start'})
        }
      }
      grid.append(button)
    }
  }
  function drawList(){
    for(const b of page.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind===filter))
    $('#rc-clear').hidden=!selected
    $('#rc-clear').textContent=selected+'  × 清除日期'
    const rows=[...(data?.history||[]),...quota.events(),...(selected?data?.plans||[]:[])].filter(r=>
      (!selected||dateKey(r.at)===selected||(r.end&&dateKey(r.at)<=selected&&dateKey(r.end)>=selected))&&
      (filter==='all'||filter===(r.subscription?'subscription':r.banked?'banked':'reset')))
    rows.sort((a,b)=>a.future&&b.future?a.at-b.at:b.at-a.at)
    const list=$('#rc-list')
    list.replaceChildren(...rows.map(r=>{
      if(!r.subscription)return detail(r)
      const item=node('div',null,'rc-sub-event')
      item.append(node('span','◆ '+r.name+' · '+r.period,'rc-sub'),node('div',display(r.at)+(r.future?' 预计周期重置':r.cycle?' 检测到周期更新':' 检测到额度回升')))
      return item
    }))
    if(!rows.length)list.append(node('p','该条件下暂无记录'))
    if(selected)for(const item of list.children)if(item.tagName==='DETAILS')item.open=true
  }
  function draw(){
    const open=new Set([...page.querySelectorAll('details[open]')].map(el=>el.dataset.event))
    quota.global(data)
    $('#rc-body').hidden=false
    const plans=$('#rc-plans')
    plans.replaceChildren()
    if(!data.plans.some(r=>!r.banked))plans.append(node('div',data.warning?'预告数据不完整，请重试':'暂未查到新的全局重置预告','rc-empty'))
    for(const r of data.plans){
      const card=node('div',null,'rc-card'),when=r.dateOnly?dateKey:display
      card.dataset.id=r.id
      const range=r.end?' 至 '+when(r.end)+' ':' '+(r.qualifier||'')
      const action=r.banked?'发放备用额度':'重置'
      const title=r.at?'预计 '+when(r.at)+range+action:r.banked?'备用额度发放时间待定':'全局重置时间待定'
      card.append(node('strong',title),
        node('div',null,'rc-count'),node('div',r.zh||r.en,'rc-excerpt'),detail(r))
      plans.append(card)
    }
    const s=data.stats
    $('#rc-last').textContent=s.last?display(s.last):'暂无记录'
    $('#rc-stats').replaceChildren(...[['全局重置',s.total+' 次'],['平均间隔',s.average?s.average+' 天':'—'],['中位间隔',s.median?s.median+' 天':'—']].map(([title,v])=>{
      const cell=node('div');cell.append(node('strong',v),node('span',title));return cell
    }))
    drawGrid();drawList();updateClock()
    for(const item of page.querySelectorAll('details[data-event]'))if(open.has(item.dataset.event))item.open=true
  }
  function updateClock(){
    $('#rc-elapsed').textContent=data.stats.last?'距今 '+duration(Date.now()-data.stats.last):''
    let redraw=drawnDay!==dateKey(Date.now())
    page.querySelectorAll('.rc-count').forEach((el,i)=>{
      const r=data.plans[i],end=deadline(r),due=!!waiting(r)
      if(el.classList.contains('rc-wait')!==due)redraw=true
      el.classList.toggle('rc-wait',due)
      el.textContent=!end?'已预告':due?'已到预计时间，等待确认':(r.banked?'备用额度发放倒计时 ':'全局重置倒计时 ')+duration(end-Date.now())
    })
    if(redraw)drawGrid()
  }
  function status(message='',error=false){
    const el=$('#rc-status')
    if(!message&&data?.warning)message=data.warning
    el.classList.toggle('rc-wait',error||!!data?.warning)
    el.textContent=[message,data&&(error?'缓存于 ':'同步于 ')+display(data.synced)].filter(Boolean).join(' · ')
    el.title=[data?.updated&&'时间线更新于 '+display(data.updated),data?.feedAt&&'帖子采集于 '+display(data.feedAt)].filter(Boolean).join(' · ')
    $('#rc-refresh').disabled=!!inflight
  }
  function refresh(){
    if(!active||inflight)return
    if(!send){status('等待连接本地助手',true);return}
    attempt=Date.now();inflight=crypto.randomUUID();status('更新中…')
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
    status();if(active)draw()
  }
  function tick(){
    quota.tick()
    if(data)updateClock()
    const near=data?.plans.some(r=>deadline(r)&&Math.abs(deadline(r)-Date.now())<=3600000)
    if(Date.now()-Math.max(attempt,data?.direct?data.synced:0)>=(near?60000:300000))refresh()
  }
  page.connect=fn=>{send=fn;if(active)tick()}
  $('#rc-refresh').onclick=refresh
  $('#rc-clear').onclick=()=>{selected='';drawGrid();drawList()}
  page.querySelectorAll('.rc-month button').forEach((b,i)=>b.onclick=()=>{
    month=i===1?today():new Date(month.getFullYear(),month.getMonth()+i-1,1)
    selected='';drawGrid();drawList()
  })
  for(const b of page.querySelectorAll('[data-kind]'))b.onclick=()=>{filter=b.dataset.kind;drawList()}
  signal.addEventListener('abort',()=>{clearInterval(timer);clearTimeout(timeout);active=false},{once:true})
  return visible=>{
    if(active===visible)return
    active=visible;clearInterval(timer);quota.visible(visible)
    if(!active)return
    if(!data){
      try{
        const saved=JSON.parse(localStorage.getItem(cacheKey))
        if(saved?.stats&&Array.isArray(saved.history)&&Array.isArray(saved.plans)&&saved.synced<=Date.now())data=saved
      }catch{}
    }
    if(data)draw();else{drawGrid();drawList()}
    attempt=0;status(inflight?'更新中…':'');tick();timer=setInterval(tick,10000)
  }
}
