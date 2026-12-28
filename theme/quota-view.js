// The page only receives anonymized subscription data. Keys stay in the local helper.
function mountQuota(page,signal,{node,display,duration,onChange}){
  const $=s=>page.querySelector(s),region=$('#quota-view')
  const storage='luma-quota-source'
  const read=k=>{try{return localStorage.getItem(k)||''}catch{return ''}}
  const remember=(k,v)=>{try{if(v)localStorage.setItem(k,v);else localStorage.removeItem(k)}catch{}}
  const sourceLabel={proxy:'共享账号池',official:'我的订阅'}
  const accountLabels={available:'可用',abnormal:'异常',disabled:'已停用',unknown:'状态未知',exhausted:'额度耗尽'}
  const labels={ample:'用量充足',normal:'用量正常',fast:'用量偏快',insufficient:'额度可能不足',exhausted:'额度已耗尽',unknown:'暂无法预测'}
  const typeLabel=t=>({five_hour:'5 小时',weekly:'每周',monthly:'每月'}[t]||(/^period_\d+$/.test(t)?Number(t.slice(7))/3600+' 小时':'其他周期'))
  const pct=n=>Number.isFinite(n)?Number(n.toFixed(2))+'%':'—'
  const now=()=>Date.now(),hour=3600000
  const row=(left,right,cls='')=>{
    const el=node('div',null,'rc-row '+cls)
    el.append(node('span',left),node('b',right));return el
  }
  let source=read(storage)==='official'?'official':'proxy',identity='',endpoint='',current,selected='',active=false,send,job,timer,attempt=0,blocked=false,stale=false,plan,confirmed=null,checkRecovery=false,recheck=false
  region.innerHTML=`<div class="q-sources" role="group" aria-label="额度来源"><button data-source="proxy"></button><button data-source="official">ChatGPT</button></div>
    <div class="rc-row" id="q-meta"><strong id="quota-title"></strong>${panelHelp('quota-help','额度来源与用量','切换额度来源不会改变主对话模式。实色表示已用额度，竖线表示周期已过时间。预测按当前消耗速度估算。')}<small id="quota-time"></small><div><button class="link" id="quota-config" aria-expanded="false" aria-controls="quota-settings">设置</button><button class="link" id="quota-refresh">刷新</button></div></div>
    <div id="quota-settings" hidden>
    <div id="quota-proxy"><label for="quota-endpoint">独立查询地址（可选）</label><input id="quota-endpoint" type="url" placeholder="留空使用当前第三方连接" autocomplete="off" spellcheck="false">
    <p>独立地址会收到已保存的 API Key，请只填写可信地址。</p></div>
    <button id="quota-apply">连接并保存</button></div>
    <div id="quota-status" role="status"></div><div id="q-empty" hidden><strong></strong><p></p><button class="primary"></button></div><div id="quota-results"></div>`
  const status=$('#quota-status'),results=$('#quota-results'),settings=$('#quota-settings'),input=$('#quota-endpoint')
  const empty=$('#q-empty'),sources=[...region.querySelectorAll('[data-source]')]
  setMessage(sources[0],'usage.api')
  function chooseSource(next){
    if(next===source)return
    clearTimeout(timer);job=null;identity='';endpoint='';blocked=false
    source=next;remember(storage,next);viewSettings(false);clear();title()
    page.sourceChanged?.();page.updateRing?.(null);request('state')
  }
  for(const button of sources)button.onclick=()=>chooseSource(button.dataset.source)
  page.accountChanged=signedIn=>{
    if(typeof signedIn!=='boolean')return
    if(page.signedIn===signedIn)return
    page.signedIn=signedIn
    if(source==='official'&&!signedIn)page.updateRing?.(null)
    if(active&&source==='official'&&(!signedIn||!empty.hidden)){
      clearTimeout(timer);job=null;clear();identity='';page.updateRing?.(null);request('state')
    }
  }
  function report(message,warn=false,updated=0){
    empty.hidden=true
    const time=$('#quota-time')
    if(updated)setMessage(time,'usage.updated',{clock:display(updated).slice(-5)})
    else time.textContent=''
    time.title=updated?display(updated):''
    status.textContent=message;status.classList.toggle('rc-wait',warn)
    $('#quota-refresh').disabled=!!job||!send;$('#quota-apply').disabled=!!job||!send
    $('#quota-refresh').textContent=warn?'重试':'刷新'
  }
  function viewSettings(open){
    settings.hidden=!open;$('#quota-config').setAttribute('aria-expanded',String(open))
    if(open){input.value=endpoint;input.focus()}
  }
  $('#quota-config').onclick=()=>source==='official'?page.openAccount?.(false):viewSettings(settings.hidden)
  const history=node('div',null,'q-history')
  history.append(setMessage(node('div',null,'fold-title'),'usage.history'),setMessage(node('small'),'usage.record'),node('div'))
  mountFold(history);history.hidden=true;page.append(history)
  function renderHistory(accounts){
    const list=history.lastChild;list.replaceChildren()
    for(const a of accounts){
      if(selected&&a.id!==selected||!a.history?.length)continue
      if(accounts.length>1)list.append(node('strong',a.name))
      for(const r of a.history){
        const item=row(display(r.at).slice(5),'')
        setMessage(item.lastChild,'usage.snapshot',()=>({period:translateLuma(typeLabel(r.type)),percent:pct(r.used)}))
        list.append(item)
      }
    }
    history.hidden=!list.childElementCount
    if(history.hidden)history.open=false
  }
  function title(){
    $('#quota-title').translate=true;$('#quota-title').textContent=sourceLabel[source]
    for(const b of sources)b.setAttribute('aria-pressed',String(b.dataset.source===source))
  }
  title()
  const compactDuration=ms=>ms>=24*hour?Math.floor(ms/(24*hour))+' 天 '+Math.floor(ms/hour)%24+' 小时':duration(ms)
  function outlook(account,w){
    const reset=Date.parse(w.resetAt),left=reset-now(),usedAt=Date.parse(w.updatedAt||account.updatedAt||current.updatedAt)
    const outdated=stale||current.stale||account.stale||w.stale||left<=0||now()-usedAt>15*60000
    const f=w.forecast||{},used=w.usedPercent,elapsed=w.elapsedPercent,remaining=w.remainingPercent
    const result={reset,left,outdated,risk:'unknown'}
    if(outdated)return result
    if(remaining===0||f.status==='exhausted')return {...result,risk:'exhausted'}
    if(!Number.isFinite(remaining)||!(left>0)||!Object.hasOwn(labels,f.status)||f.status==='unknown')return result
    const estimate=Number.isFinite(f.estimatedHoursLeft)?(Number.isFinite(usedAt)?usedAt:now())+hour*f.estimatedHoursLeft:null
    // Personal subscriptions already account for local refill history. Pool rates use a shorter sample.
    if(source!=='proxy')return {...result,risk:f.status,projected:f.projectedUsedPercent,exhaust:estimate,rate:f.hourlyPercent}
    if(!Number.isFinite(used)||!(elapsed>0&&elapsed<100)||!(w.durationSeconds>0))return result
    const projected=100*used/elapsed
    const risk=projected<80?'ample':projected<=100?'normal':projected<=125?'fast':'insufficient'
    const rate=projected*3600/w.durationSeconds
    const exhaust=projected>100?reset-w.durationSeconds*1000*(1-elapsed/used):null
    const recent=estimate&&estimate<reset&&(!exhaust||estimate<exhaust-60000)?estimate:null
    return {...result,risk,projected,exhaust,rate,recent}
  }
  function drawWindow(account,w,open){
    const box=node('div',null,'q-window'),f=w.forecast||{},remaining=w.remainingPercent
    const {reset,left,outdated,risk,projected,exhaust,rate,recent}=outlook(account,w)
    const predict=risk!=='unknown'&&risk!=='exhausted'
    const early=exhaust&&exhaust<reset
    box.dataset.risk=risk
    const heading=node('div',null,'rc-row q-heading')
    heading.append(node('span',typeLabel(w.type)),node('span',outdated?'数据已过期，暂停预测':labels[risk],'q-verdict'))
    const metric=node('div',null,'q-metric')
    metric.append(node('span','剩余 '),node('strong',pct(remaining)))
    heading.append(metric);box.append(heading)
    const used=w.usedPercent,elapsed=w.elapsedPercent
    if(Number.isFinite(used)){
      const bar=node('div',null,'q-track'),fill=node('div')
      fill.style.width=used+'%';bar.append(fill)
      bar.setAttribute('role','progressbar');bar.setAttribute('aria-label',typeLabel(w.type)+'已用额度');bar.setAttribute('aria-valuenow',String(used))
      if(Number.isFinite(elapsed)){
        const mark=node('i');mark.style.left=elapsed+'%';bar.append(mark)
        bar.setAttribute('aria-valuetext','已用 '+pct(used)+'，周期已过 '+pct(elapsed))
      }
      const scale=row('已用 '+pct(used),Number.isFinite(elapsed)?'周期已过 '+pct(elapsed):'','q-scale')
      const legend=node('div',null,'q-events'),span=w.durationSeconds*1000
      const stamp=t=>display(t).slice(5).replace('-','/')
      function mark(time,kind,label){
        if(!(span>0&&time>now()&&time<reset&&time>=reset-span)||outdated)return
        const point=node('span',null,kind)
        point.style.left=(100*(1-(reset-time)/span))+'%'
        point.title=label
        bar.append(point)
        legend.append(node('span',label,kind))
        bar.setAttribute('aria-valuetext',(bar.getAttribute('aria-valuetext')||'已用 '+pct(used))+'，'+label)
      }
      if(plan)mark(plan.end||plan.at,'q-plan','全局重置预告 '+stamp(plan.at)+(plan.end?'–'+stamp(plan.end):plan.qualifier||''))
      const depletion=recent||exhaust
      if(depletion)mark(depletion,'q-depletion',(recent?'按近期速度耗尽 ':'预计耗尽 ')+stamp(depletion))
      if(legend.childElementCount)bar.classList.add('q-marked')
      box.append(bar,scale)
      if(legend.childElementCount)box.append(legend)
    }
    const pool=source==='proxy'
    const interval=ms=>()=>({time:translateLuma(compactDuration(ms))})
    if(early||predict){
      const message=node('div',null,'q-outlook')
      if(early&&exhaust<=now())setMessage(message,'usage.empty')
      else if(early)setMessage(message,pool?'usage.poolEarly':'usage.early',interval(reset-exhaust))
      else if(Number.isFinite(projected)&&projected<=100)setMessage(message,pool?'usage.poolRemaining':'usage.remaining',{percent:pct(100-projected)})
      else if(projected>100||risk==='fast'||risk==='insufficient')setMessage(message,pool?'usage.poolShort':'usage.short')
      else setMessage(message,pool?'usage.poolEnough':'usage.enough')
      box.append(message)
    }
    if(reset){
      const when=left>31*24*hour||left<0?display(reset):display(reset).slice(5).replace('-','/')
      const resetRow=row('',left>0?'':'待更新','q-reset')
      setMessage(resetRow.firstChild,'usage.reset',()=>({date:translateLuma(when)}))
      if(left>0)setMessage(resetRow.lastChild,'usage.left',interval(left))
      box.append(resetRow)
    }
    const details=node('div',null,'q-details')
    const summary=node('div',null,'fold-title')
    const outlookText=box.querySelector('.q-outlook')||heading.querySelector('.q-verdict')
    const resetRow=box.querySelector('.q-reset')
    summary.append(outlookText)
    if(resetRow)summary.append(resetRow)
    details.append(summary)
    for(const extra of box.querySelectorAll('.q-scale,.q-events'))if(!recent||extra.classList.contains('q-scale'))details.append(extra)
    if(resetRow)details.append(resetRow.lastChild)
    heading.querySelector('.q-verdict')?.remove()
    mountFold(details)
    details.dataset.key=account.id+':'+w.type;details.open=open.has(details.dataset.key)
    if(Number.isFinite(used)&&Number.isFinite(elapsed))details.append(node('p','色条表示已用额度，竖线表示周期已过时间。'))
    if(predict){
      const short=w.durationSeconds<=86400,unit=short?'小时':'天',limit=short?f.recommendedHourlyPercent:f.recommendedDailyPercent
      const factor=short?1:24
      if(Number.isFinite(rate))details.append(row((source==='proxy'?'本周期':'')+'平均每'+unit+'消耗 ',pct(rate*factor)))
      if(source==='proxy'&&Number.isFinite(f.hourlyPercent))details.append(row('近期每'+unit+'消耗 ',pct(f.hourlyPercent*factor)))
      if(Number.isFinite(limit))details.append(row('建议每'+unit+'不超过 ',pct(limit)))
      if(early)details.append(row('预计耗尽时间 ',display(exhaust)))
      if(recent)details.append(row('按近期速度耗尽 ',display(recent)))
    }
    const shared=source==='proxy'?'用量包含所有共享成员。'+(current.accounts.length>1?'平均剩余按同套餐、同周期分别计算。':''):''
    if(shared||predict)details.append(node('p',shared+(predict?(source==='proxy'?'主预测按本周期平均消耗速度估算。':'预测按当前消耗速度估算。'):'')))
    box.append(details)
    return box
  }
  function render(){
    const focused=page.getRootNode().activeElement?.closest?.('#quota-results .fold-title')?.parentElement.dataset.key
    title()
    if(!current){renderHistory([]);results.replaceChildren();onChange();return}
    const accounts=current.accounts,p=current.pool,open=new Set([...results.querySelectorAll('[data-fold][open]')].map(d=>d.dataset.key))
    if(!accounts.some(a=>a.id===selected))selected=''
    renderHistory(accounts)
    const first=!results.querySelector('.q-account>[data-fold]')
    const readings=accounts.filter(a=>!selected||a.id===selected).flatMap(a=>(a.windows||[])
      .filter(w=>!outlook(a,w).outdated&&Number.isFinite(w.remainingPercent))
      .map(w=>({type:typeLabel(w.type),left:w.remainingPercent,reset:Date.parse(w.resetAt)})))
    readings.sort((a,b)=>a.left-b.left)
    page.updateRing?.(readings[0]?.left??null,readings.length?()=>readings.slice(0,3).map(r=>
      translateLuma(r.type)+' · '+pct(r.left)+(Number.isFinite(r.reset)?' · '+formatMessage('usage.reset',{date:display(r.reset).slice(5)}):'')).join('\n'):null)
    results.replaceChildren()
    if(source==='proxy'&&accounts.length>1&&!selected){
      const overview=node('div',null,'q-overview')
      overview.append(row('共 '+p.total+' 个账号',p.available+' 可用 · '+p.exhausted+' 耗尽 · '+p.abnormal+' 异常'))
      const risks=accounts.filter(a=>!a.stale&&a.status==='available'&&a.windows.some(w=>['fast','insufficient'].includes(outlook(a,w).risk))).length
      if(p.unknown||p.disabled)overview.append(node('p',`${p.unknown||0} 状态未知 · ${p.disabled||0} 已停用`))
      if(!stale&&risks)overview.append(node('div',`${risks} 个可用账号可能在周期重置前耗尽`,'rc-wait'))
      for(const g of p.groups||[])overview.append(row([g.plan,typeLabel(g.type),g.count+' 个账号'].join(' · '),'平均剩余 '+pct(g.remainingPercent)))
      results.append(overview)
    }
    if(source==='proxy'&&!stale&&Date.parse(p.nextRecoveryAt)>now())results.append(node('p','最近预计恢复 '+display(Date.parse(p.nextRecoveryAt))))
    if(!accounts.length)results.append(node('p','没有可查看的订阅账号。'))
    for(const [i,a] of accounts.entries()){
      if(selected&&a.id!==selected)continue
      const windows=a.windows||[],line=node('div',null,'q-account')
      const name=source==='official'?'ChatGPT':a.name.replace(/^账号\s*/,'')
      const caption=[a.plan,name].filter(Boolean).join(' · ')
      const state=stale||current.stale||a.stale?'缓存':accountLabels[a.status]||'状态未知'
      if((accounts.length===1||selected)&&windows.length){
        if(state!=='可用'&&state!=='缓存'&&!(state==='额度耗尽'&&windows.some(w=>w.remainingPercent===0)))line.append(node('div','账号'+state,'rc-wait'))
        const label=$('#quota-title')
        if(source==='official'){label.textContent=caption;label.translate=false}
        else setMessage(label,'usage.pool',{name})
        line.append(...windows.map(w=>drawWindow(a,w,open)))
      }else{
        const item=node('div'),head=node('div',null,'fold-title')
        item.append(head)
        mountFold(item)
        item.dataset.key=a.id;item.open=first?i===0:open.has(a.id)
        const title=node('span',caption);title.translate=false
        head.append(title,node('span',state,state==='可用'?'':'rc-wait'))
        item.append(...windows.map(w=>drawWindow(a,w,open)))
        if(!windows.length)item.append(node('p','暂无可用的周期额度数据。'))
        line.append(item)
        if(windows.length)line.append(node('div',windows.map(w=>typeLabel(w.type)+'剩余 '+pct(w.remainingPercent)).join('　'),'q-brief'))
      }
      results.append(line)
    }
    if(focused)[...results.querySelectorAll('[data-fold]')].find(d=>d.dataset.key===focused)?.querySelector('.fold-title')?.focus({preventScroll:true})
    onChange()
  }
  function clear(){current=null;selected='';stale=false;checkRecovery=false;recheck=false;render()}
  function request(kind,confirm=false){
    if(!active||!send||job)return
    attempt=now();const id=crypto.randomUUID()
    job={kind,id,confirm};report(kind==='state'?'正在检查额度来源…':'正在查询额度…')
    timer=setTimeout(()=>page.receiveQuota(id,{code:'timeout',error:'查询超时，请重试。'}),confirm?90000:35000)
    try{send({id,kind,source,endpoint,identity,confirm})}catch{page.receiveQuota(id,{code:'unavailable',error:'本地助手未连接。'})}
  }
  const endpointKey=()=>storage+'-endpoint-'+identity
  page.receiveQuota=(id,reply)=>{
    if(!active||signal.aborted||job?.id!==id)return
    clearTimeout(timer);const {kind,confirm}=job;job=null
    if(reply?.code==='changed'||(identity&&reply?.identity&&reply.identity!==identity&&kind==='load')){
      clear();identity='';endpoint='';request('state');return
    }
    if(reply?.error||!reply?.identity){
      recheck=false
      if(confirm){source=read(storage)==='official'?'official':'proxy';identity='';endpoint='';title()}
      blocked=confirm||['auth','confirm','signed_out','unconfigured','invalid','unsupported','forbidden'].includes(reply?.code)
      if(blocked||kind==='state')clear()
      else if(current){stale=true;render()}
      const stamp=Date.parse(current?.updatedAt)
      report((reply?.error||'暂时无法查询额度。')+(current?(stamp?' · 缓存于 '+display(stamp):' 正在显示缓存。'):''),true)
      if(blocked||!current)page.updateRing?.(null)
      if(reply?.code==='signed_out'||reply?.code==='unconfigured'){
        const login=reply.code==='signed_out'
        empty.hidden=false;status.textContent=''
        setMessage(empty.querySelector('strong'),login?'usage.signedOut':'usage.configure')
        empty.querySelector('p').hidden=!login
        setMessage(empty.querySelector('p'),'usage.hint')
        const button=empty.querySelector('button')
        setMessage(button,login?'usage.login':'usage.configure')
        button.onclick=e=>{if(e.isTrusted)page.openAccount?.(login)}
      }
      return
    }
    if(kind==='state'){
      recheck=false
      if(identity!==reply.identity)clear()
      identity=reply.identity;endpoint=source==='proxy'?read(endpointKey()):''
      input.placeholder=reply.defaultEndpoint||'留空使用当前第三方连接'
      if(!settings.hidden&&!input.value&&page.getRootNode().activeElement!==input)input.value=endpoint
      request('load');return
    }
    identity=reply.identity
    const d=reply.data
    if(!d?.pool||!Array.isArray(d.accounts)){clear();page.updateRing?.(null);report('额度响应不完整。',true);return}
    if(confirm){remember(storage,source);if(source==='proxy')remember(endpointKey(),endpoint);viewSettings(false)}
    if(recheck){recheck=false;request('load');return}
    let recovery=''
    if(checkRecovery&&current&&!stale&&!d.stale){
      const recovered=d.accounts.filter(a=>!a.stale&&a.windows.some(w=>{
        if(w.stale)return false
        const before=current.accounts.find(x=>x.id===a.id&&!x.stale)?.windows.find(x=>x.type===w.type&&!x.stale)?.remainingPercent
        return Number.isFinite(before)&&Number.isFinite(w.remainingPercent)&&w.remainingPercent>before
      })).length
      recovery=recovered?recovered+' 个账号额度回升':'暂未检测到额度回升'
    }
    page.quotaMinute=Math.floor(now()/60000)
    current=d;stale=!!d.stale;blocked=false;checkRecovery=false
    const updated=Date.parse(d.updatedAt),warning=stale?'缓存已过期':d.partial?'部分账号数据已过期':''
    if(warning)report([warning,updated&&display(updated),recovery].filter(Boolean).join(' · '),true)
    else report(recovery,false,updated)
    render()
  }
  $('#quota-apply').onclick=()=>{
    if(job)return
    if(source!=='proxy')return
    const addr=input.value.trim()
    if(addr!==endpoint)clear()
    endpoint=addr;blocked=false;title();request('load',true)
  }
  $('#quota-refresh').onclick=()=>{blocked=false;request(identity?'load':'state')}
  page.connectQuota=fn=>{send=fn;if(active&&!attempt)request('state')}
  function visible(value){
    active=value;clearTimeout(timer);job=null;attempt=0;blocked=false
    if(!active){empty.hidden=true;viewSettings(false);clear();identity='';endpoint='';return}
    const preferred=read(storage)
    source=['official','proxy'].includes(preferred)?preferred:page.defaultSource||'proxy'
    if(page.signedIn===false&&page.defaultSource==='proxy')source='proxy'
    title()
    if(send)request('state');else report('额度来源尚未就绪。')
  }
  signal.addEventListener('abort',()=>visible(false),{once:true})
  return {visible,tick(){
    if(!active||job||blocked)return
    if(current&&page.quotaMinute!==Math.floor(now()/60000)){page.quotaMinute=Math.floor(now()/60000);render()}
    const near=current?.accounts.some(a=>a.windows.some(w=>Math.abs(Date.parse(w.resetAt)-now())<=hour))
    if(now()-attempt>=(near?60000:300000))request('state')
  },global(data){
    const last=data.stats.last,oldPlan=plan
    plan=data.plans.find(r=>!r.banked&&!r.dateOnly&&r.at&&(r.end||r.at)>now())
    const updated=Date.parse(current?.updatedAt)
    const changed=last>0&&last>(confirmed||0)&&(confirmed!==null||updated<last||job?.kind==='load'&&last>=attempt)
    confirmed=last
    if(changed&&!blocked&&(current||job?.kind==='load')){
      checkRecovery=true
      if(job)recheck=true
      else request('load')
    }
    if(current&&plan!==oldPlan)render()
  },events(){
    if(!current)return []
    const events=[]
    for(const a of current.accounts){
      if(selected&&selected!==a.id)continue
      const name=source==='proxy'?a.name:'我的订阅'
      for(const w of a.windows){
        const at=Date.parse(w.resetAt)
        if(w.durationSeconds>=86400&&at>now()&&!w.stale&&!a.stale&&!stale)events.push({at,name,subscription:true,period:typeLabel(w.type),future:true})
      }
      for(const r of current.resets||[]){
        if(r.accountId!==a.id||!Date.parse(r.at))continue
        const long=['weekly','monthly'].includes(r.type)||(/^period_\d+$/.test(r.type)&&Number(r.type.slice(7))>=86400)
        if(long)events.push({at:Date.parse(r.at),name,subscription:true,reason:r.reason,cycleStart:r.cycleStart,period:typeLabel(r.type)})
      }
    }
    return events
  },filter(select){
    const accounts=current?.accounts||[]
    select.parentElement.hidden=accounts.length<2
    select.replaceChildren(new Option('全部账号',''),...accounts.map(a=>new Option(a.name,a.id)))
    select.value=selected;select.onchange=()=>{selected=select.value;page.sourceChanged?.();render()}
  }}
}
