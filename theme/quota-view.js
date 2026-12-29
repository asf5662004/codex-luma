// Only display fields reach the panel. Keys stay in the local helper.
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
  // Only sanitized readings live here. Each source owns its request, timeout and view state.
  function fresh(source){return {source,identity:'',endpoint:'',selected:'',attempt:0,scroll:0,confirmed:null}}
  const cache={proxy:fresh('proxy'),official:fresh('official')}
  let source=read(storage)==='official'?'official':'proxy',state=cache[source],active=false,send,plan,resetTimer
  region.innerHTML=`<div class="q-sources" role="group" aria-label="额度来源"><button data-source="proxy"></button><button data-source="official">ChatGPT</button></div>
    <div class="rc-row" id="q-meta"><strong id="quota-title"></strong>${panelHelp('quota-help','额度来源与用量','')}<small id="quota-time"></small><div><button class="link" id="quota-config" aria-expanded="false" aria-controls="quota-settings">设置</button><button class="link" id="quota-refresh">刷新</button></div></div>
    <div id="quota-settings" hidden>
    <div id="q-alias" hidden><label for="q-alias-input"></label><div><input id="q-alias-input" type="text" maxlength="254" autocomplete="off" spellcheck="false"><button type="button"></button></div><small role="status"></small></div>
    <div id="quota-proxy"><label for="quota-endpoint">独立查询地址（可选）</label><input id="quota-endpoint" type="url" placeholder="留空使用当前第三方连接" autocomplete="off" spellcheck="false">
    <p>独立地址会收到已保存的 API Key，请只填写可信地址。</p></div>
    <button id="quota-apply">连接并保存</button></div>
    <div id="quota-status" role="status"></div><div id="q-empty" hidden><strong></strong><p></p><button class="primary"></button></div><div id="quota-results"></div>`
  const status=$('#quota-status'),results=$('#quota-results'),settings=$('#quota-settings'),input=$('#quota-endpoint')
  const empty=$('#q-empty'),sources=[...region.querySelectorAll('[data-source]')]
  setMessage(sources[0],'usage.api')
  setMessage($('#quota-help'),'usage.help')
  const alias=$('#q-alias'),aliasInput=$('#q-alias-input'),aliasStatus=alias.querySelector('small')
  setMessage(alias.querySelector('label'),'usage.alias')
  setMessage(alias.querySelector('button'),'usage.saveAlias')
  const aliasKey=a=>a?.aliasId?storage+'-alias-'+a.aliasId:''
  function accountName(a){
    if(source==='official')return a.name||'ChatGPT'
    return (aliasKey(a)&&read(aliasKey(a)))||a.name.replace(/^账号\s*(?=(?:\d+|[A-F0-9]{6})$)/,'')
  }
  function planLabel(value){
    if(!value||/^unknown$/i.test(value))return ''
    if(/^pro[-_ ]?(20x|200)$/i.test(value))return 'Pro 200'
    if(/^pro[-_ ]?(5x|100)$/i.test(value))return 'Pro 100'
    return /^pro$/i.test(value)?'Pro':value
  }
  function accountTitle(label,a){
    const name=node('span',accountName(a)),tier=planLabel(a.plan)
    name.translate=false;label.translate=true;label.replaceChildren(name)
    if(tier)label.append(setMessage(node('span',null,'q-account-plan'),'usage.accountPlan',{plan:tier}))
    return label
  }
  function aliasAccount(){
    const accounts=state.current?.accounts||[]
    return source==='proxy'&&(accounts.length===1?accounts[0]:accounts.find(a=>a.id===state.selected))
  }
  let editingKey=''
  function syncAlias(){
    const key=settings.hidden?'':aliasKey(aliasAccount())
    alias.hidden=!key
    if(key===editingKey)return
    editingKey=key;aliasInput.value=key?read(key):'';aliasStatus.textContent=''
  }
  aliasInput.oninput=()=>{aliasStatus.textContent=''}
  alias.querySelector('button').onclick=()=>{
    if(!editingKey||editingKey!==aliasKey(aliasAccount()))return
    const value=aliasInput.value.trim()
    if(/^(sk[-_]|bearer |eyJ)|[A-Za-z0-9_-]{24,}/i.test(value)){setMessage(aliasStatus,'usage.aliasInvalid');return}
    remember(editingKey,value)
    if(read(editingKey)!==value){setMessage(aliasStatus,'usage.aliasFailed');return}
    aliasInput.value=value;render();setMessage(aliasStatus,value?'usage.aliasSaved':'usage.aliasCleared')
  }
  function saveView(){
    state.scroll=page.scrollTop
    state.historyOpen=history.open
    if(results.childElementCount)state.open=openKeys()
  }
  function preferredSource(){
    const preferred=read(storage)
    return ['official','proxy'].includes(preferred)?preferred:page.defaultSource||'proxy'
  }
  function selectSource(next){
    source=next;state=cache[source];state.background=true
  }
  function activate(next){
    selectSource(next);viewSettings(false)
    results.replaceChildren();input.value=''
    page.sourceChanged?.();render();history.open=!!state.historyOpen&&!history.hidden
    showStatus();tick();page.scrollTop=state.scroll
  }
  for(const button of sources)button.onclick=()=>{
    const next=button.dataset.source
    if(next===source)return
    saveView();remember(storage,next);activate(next)
  }
  function invalidate(key){
    const old=cache[key]
    clearTimeout(old.job?.timer)
    cache[key]=fresh(key)
    if(source!==key)return
    state=cache[key];page.updateRing?.(null)
    if(active)activate(key)
  }
  let version,profile
  page.connectionChanged=next=>{
    if(version!==next){version=next;invalidate('proxy')}
  }
  page.accountChanged=(signedIn,revision)=>{
    if(page.signedIn===signedIn&&profile===revision)return
    page.signedIn=signedIn;profile=revision;invalidate('official')
  }
  function report(message,warn=false,updated=0){
    const {job}=state
    page.refreshing?.(!!job)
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
    syncAlias()
    if(open){input.value=state.endpoint;input.focus()}
  }
  $('#quota-config').onclick=()=>source==='official'?page.openAccount?.(false):viewSettings(settings.hidden)
  const history=node('div',null,'q-history')
  history.append(setMessage(node('div',null,'fold-title'),'usage.history'),setMessage(node('small'),'usage.record'),node('div'))
  mountFold(history);history.hidden=true;page.append(history)
  function renderHistory(accounts){
    const {selected}=state
    const list=history.lastChild;list.replaceChildren()
    for(const a of accounts){
      if(selected&&a.id!==selected||!a.history?.length)continue
      if(accounts.length>1){const name=node('strong',accountName(a));name.translate=false;list.append(name)}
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
  page.setProviderName=name=>{
    const button=sources[0]
    button.translate=!name
    button.title=name||''
    if(name)button.textContent=name
    else setMessage(button,'usage.api')
  }
  title()
  const compactDuration=ms=>ms>=24*hour?Math.floor(ms/(24*hour))+' 天 '+Math.floor(ms/hour)%24+' 小时':duration(ms)
  function outlook(account,w){
    const {current,stale}=state
    const reset=Date.parse(w.resetAt),left=reset-now(),usedAt=Date.parse(w.updatedAt||account.updatedAt||current.updatedAt)
    const outdated=stale||current.stale||account.stale||w.stale||left<=0||now()-usedAt>=15*60000
    const f=w.forecast||{},used=w.usedPercent,elapsed=w.elapsedPercent,remaining=w.remainingPercent
    const result={reset,left,outdated,risk:'unknown'}
    if(outdated)return result
    if(remaining===0||f.status==='exhausted')return {...result,risk:'exhausted'}
    if(!Number.isFinite(remaining)||!(left>0)||!Object.hasOwn(labels,f.status)||f.status==='unknown')return result
    if(!Number.isFinite(used)||!(elapsed>0&&elapsed<100)||!(w.durationSeconds>0))return result
    // A measured cycle can start at a refill, later than the nominal window start.
    const measured=Number.isFinite(f.cycleHourlyPercent)
    const rate=measured?f.cycleHourlyPercent:used*100/elapsed*3600/w.durationSeconds
    const stamp=Number.isFinite(usedAt)?usedAt:now()
    const projected=measured?used+(reset-stamp)/hour*rate:100*used/elapsed
    const risk=projected<80?'ample':projected<=100?'normal':projected<=125?'fast':'insufficient'
    const exhaust=projected>100&&rate>0?(measured?stamp+hour*remaining/rate:reset-w.durationSeconds*1000*(1-elapsed/used)):null
    const recentRate=measured?f.recentHourlyPercent:f.hourlyPercent
    const hours=measured?(recentRate>0?remaining/recentRate:null):f.estimatedHoursLeft
    const estimate=Number.isFinite(hours)?stamp+hour*hours:null
    const recent=estimate&&estimate<reset&&(!exhaust||estimate<exhaust-60000)?estimate:null
    return {...result,risk,projected,exhaust,rate,recent,recentRate}
  }
  function drawWindow(account,w,open){
    const box=node('div',null,'q-window'),f=w.forecast||{},remaining=w.remainingPercent
    const {reset,left,outdated,risk,projected,exhaust,rate,recent,recentRate}=outlook(account,w)
    const predict=risk!=='unknown'&&risk!=='exhausted'
    const early=exhaust&&exhaust<reset
    box.dataset.risk=risk
    const heading=node('div',null,'rc-row q-heading')
    heading.append(node('span',typeLabel(w.type)),node('span',outdated?'数据已过期，暂停预测':labels[risk],'q-verdict'))
    const metric=node('div',null,'q-metric')
    metric.append(node('span','剩余 '),node('strong',pct(remaining)))
    heading.append(metric);box.append(heading)
    const details=node('div',null,'q-details'),summary=node('div',null,'fold-title')
    details.append(summary)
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
      box.append(bar)
      details.append(scale)
      if(legend.childElementCount)details.append(legend)
    }
    const interval=ms=>()=>({time:translateLuma(compactDuration(ms))})
    if(early||predict){
      const message=node('div',null,'q-outlook')
      if(early&&exhaust<=now())setMessage(message,'usage.empty')
      else if(early)setMessage(message,'usage.early',interval(reset-exhaust))
      else if(Number.isFinite(projected)&&projected<=100)setMessage(message,'usage.remaining',{percent:pct(100-projected)})
      else if(projected>100||risk==='fast'||risk==='insufficient')setMessage(message,'usage.short')
      else setMessage(message,'usage.enough')
      box.append(message)
    }
    if(reset){
      const when=left>31*24*hour||left<0?display(reset):display(reset).slice(5).replace('-','/')
      const resetRow=row('',left>0?'':'待更新','q-reset')
      setMessage(resetRow.firstChild,'usage.reset',()=>({date:translateLuma(when)}))
      if(left>0)setMessage(resetRow.lastChild,'usage.left',interval(left))
      box.append(resetRow)
    }
    const outlookText=box.querySelector('.q-outlook')||heading.querySelector('.q-verdict')
    const resetRow=box.querySelector('.q-reset')
    summary.append(outlookText)
    if(resetRow)summary.append(resetRow)
    if(resetRow)details.append(resetRow.lastChild)
    heading.querySelector('.q-verdict')?.remove()
    mountFold(details)
    details.dataset.key=account.id+':'+w.type;details.open=open.has(details.dataset.key)
    if(Number.isFinite(used)&&Number.isFinite(elapsed))details.append(node('p','色条表示已用额度，竖线表示周期已过时间。'))
    if(predict){
      const short=w.durationSeconds<=86400,unit=short?'小时':'天',limit=short?f.recommendedHourlyPercent:f.recommendedDailyPercent
      const factor=short?1:24
      details.append(row('本周期平均每'+unit+'消耗 ',pct(rate*factor)))
      details.append(row('近期每'+unit+'消耗 ',pct(Number.isFinite(recentRate)?recentRate*factor:null)))
      details.append(row('建议每'+unit+'不超过 ',pct(limit)))
      if(early&&(recent||exhaust<=now()))details.append(row('预计耗尽时间 ',display(exhaust)))
    }
    if(predict)details.append(node('p','主预测按本周期平均消耗速度估算。'))
    box.append(details)
    return box
  }
  const openKeys=()=>new Set([...results.querySelectorAll('[data-fold][open]')].map(d=>d.dataset.key))
  function render(){
    const {current}=state
    clearTimeout(resetTimer)
    state.minute=Math.floor(now()/60000)
    const stale=state.stale=!!current&&(current.stale||now()-(Date.parse(current.updatedAt)||state.received)>=15*60000)

    if(!current){
      page.updateRing?.(null)
      if(active){title();syncAlias();renderHistory([]);results.replaceChildren();onChange()}
      return
    }
    const accounts=current.accounts,p=current.pool
    const nextReset=Math.min(...accounts.flatMap(a=>a.windows.map(w=>Date.parse(w.resetAt))).filter(at=>at>now()))
    if(!accounts.some(a=>a.id===state.selected))state.selected=''
    const {selected}=state
    // A cached reading is useful only while its original quota window is still open.
    const readings=accounts.filter(a=>!selected||a.id===selected).flatMap(a=>a.windows.flatMap(w=>{
      const reset=Date.parse(w.resetAt),updated=Date.parse(w.updatedAt||a.updatedAt||current.updatedAt)
      const cached=state.failed||outlook(a,w).outdated
      if(!Number.isFinite(w.remainingPercent)||reset<=now()||(cached&&!(reset>now())))return []
      return [{type:typeLabel(w.type),left:w.remainingPercent,reset,updated,cached:!!cached}]
    }))
    readings.sort((a,b)=>a.cached-b.cached||a.left-b.left)
    const balance=readings[0],freshUntil=(Date.parse(current.updatedAt)||state.received)+900000
    const deadline=Math.min(nextReset,...readings.filter(r=>!r.cached).map(r=>Math.min(freshUntil,(r.updated||state.received)+900000)))
    if(deadline-now()<=hour)resetTimer=setTimeout(()=>{render();if(active)showStatus();tick()},Math.max(0,deadline-now()))
    page.updateRing?.(balance?.left??null,balance&&!balance.cached?()=>readings.filter(r=>!r.cached).slice(0,3).map(r=>
      translateLuma(r.type)+' · '+pct(r.left)+(Number.isFinite(r.reset)?' · '+formatMessage('usage.reset',{date:display(r.reset).slice(5)}):'')).join('\n'):null,
      balance?.cached?{failed:state.failed,updated:Number.isFinite(balance.updated)?display(balance.updated):'—'}:null)
    if(!active)return
    const focused=page.getRootNode().activeElement?.closest?.('#quota-results .fold-title')?.parentElement.dataset.key
    title()
    const open=results.childElementCount?openKeys():state.open||new Set()
    syncAlias();renderHistory(accounts)
    const first=!results.querySelector('.q-account>[data-fold]')&&!state.open
    results.replaceChildren()
    if(accounts.length>1&&!selected){
      const overview=node('div',null,'q-overview')
      overview.append(row('共 '+p.total+' 个账号',p.available+' 可用 · '+p.exhausted+' 耗尽 · '+p.abnormal+' 异常'))
      const risks=accounts.filter(a=>!a.stale&&a.status==='available'&&a.windows.some(w=>['fast','insufficient'].includes(outlook(a,w).risk))).length
      if(p.unknown||p.disabled)overview.append(node('p',`${p.unknown||0} 状态未知 · ${p.disabled||0} 已停用`))
      if(!stale&&risks)overview.append(node('div',`${risks} 个可用账号可能在周期重置前耗尽`,'rc-wait'))
      for(const g of p.groups||[])overview.append(row([planLabel(g.plan)||'—',typeLabel(g.type),g.count+' 个账号'].join(' · '),'平均剩余 '+pct(g.remainingPercent)))
      results.append(overview)
    }
    if(accounts.length>1&&!selected&&!stale&&Date.parse(p.nextRecoveryAt)>now())results.append(node('p','最近预计恢复 '+display(Date.parse(p.nextRecoveryAt))))
    if(!accounts.length)results.append(node('p','没有可查看的订阅账号。'))
    for(const [i,a] of accounts.entries()){
      if(selected&&a.id!==selected)continue
      const windows=[...a.windows].sort((x,y)=>(x.durationSeconds||Infinity)-(y.durationSeconds||Infinity)),line=node('div',null,'q-account')
      const state=stale||current.stale||a.stale?'缓存':accountLabels[a.status]||'状态未知'
      if((accounts.length===1||selected)&&windows.length){
        if(state!=='可用'&&state!=='缓存'&&!(state==='额度耗尽'&&windows.some(w=>w.remainingPercent===0)))line.append(node('div','账号'+state,'rc-wait'))
        accountTitle($('#quota-title'),a)
        line.append(...windows.map(w=>drawWindow(a,w,open)))
      }else{
        const item=node('div'),head=node('div',null,'fold-title')
        item.append(head)
        mountFold(item)
        item.dataset.key=a.id;item.open=first?i===0:open.has(a.id)
        const title=accountTitle(node('span'),a)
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
  function showStatus(){
    const {current,job,error,code,recovery,stale}=state
    input.placeholder=state.placeholder||'留空使用当前第三方连接'
    const updated=Date.parse(current?.updatedAt)
    const warning=stale?'缓存已过期':current?.partial?'部分账号数据已过期':''
    const loading=job?.kind==='state'?'正在检查额度来源…':'正在查询额度…'
    report(error||warning||recovery||(!current?(job?loading:'额度来源尚未就绪。'):''),!!(error||warning),updated)
    if(code==='signed_out'||code==='unconfigured'){
      const login=code==='signed_out'
      empty.hidden=false;status.textContent=''
      setMessage(empty.querySelector('strong'),login?'usage.signedOut':'usage.configure')
      empty.querySelector('p').hidden=!login
      setMessage(empty.querySelector('p'),'usage.hint')
      const button=empty.querySelector('button')
      setMessage(button,login?'usage.login':'usage.configure')
      button.onclick=e=>{if(e.isTrusted)page.openAccount?.(login)}
    }
  }
  function request(s,confirm=false){
    if(signal.aborted||(!active&&!s.background)||s!==state||!send||s.job||s.blocked)return
    const {source,identity,endpoint}=s,kind=identity?'load':'state',id=crypto.randomUUID()
    s.attempt=now();s.error=s.code=s.recovery=''
    const timer=setTimeout(()=>page.receiveQuota(id,{code:'timeout',error:'查询超时，请重试。'}),confirm?90000:35000)
    s.job={kind,id,confirm,timer};if(active)showStatus()
    try{send({id,kind,source,endpoint,identity,confirm})}catch{page.receiveQuota(id,{code:'unavailable',error:'本地助手未连接。'})}
  }
  const endpointKey=s=>storage+'-endpoint-'+s.identity
  page.receiveQuota=(id,reply)=>{
    const s=Object.values(cache).find(item=>item.job?.id===id)
    if(!s||signal.aborted)return
    const {kind,confirm,timer}=s.job;clearTimeout(timer);s.job=null
    if(reply?.code==='changed'||(s.identity&&reply?.identity&&reply.identity!==s.identity))return invalidate(s.source)
    if(reply?.error||!reply?.identity){
      const blocked=confirm||['auth','confirm','signed_out','unconfigured','invalid','unsupported','forbidden'].includes(reply?.code)
      if(blocked){
        s.current=null;s.selected='';s.open=null;s.historyOpen=false;s.checkRecovery=false;s.scroll=0
        if(!reply?.identity){s.identity='';s.endpoint=''}
        if(active&&s===state)results.replaceChildren()
      }
      s.blocked=blocked;s.recheck=false;s.code=reply?.code;s.error=reply?.error||'暂时无法查询额度。'
    }else if(kind==='state'){
      s.identity=reply.identity;s.endpoint=s.source==='proxy'?read(endpointKey(s)):''
      s.placeholder=reply.defaultEndpoint;s.attempt=0
      if(active&&s===state&&!settings.hidden){
        if(confirm){s.endpoint=input.value.trim();return request(s,true)}
        if(!input.value&&page.getRootNode().activeElement!==input)input.value=s.endpoint
      }
      return request(s)
    }else{
      const d=reply.data
      if(!d?.pool||!Array.isArray(d.accounts))s.error='额度响应不完整。'
      else{
        if(confirm){remember(endpointKey(s),s.endpoint);if(active&&s===state)viewSettings(false)}
        if(s.recheck){s.recheck=false;s.attempt=0;return request(s)}
        if(s.checkRecovery&&s.current&&!s.stale&&!d.stale){
          const recovered=d.accounts.filter(a=>!a.stale&&a.windows.some(w=>{
            if(w.stale)return false
            const before=s.current.accounts.find(x=>x.id===a.id&&!x.stale)?.windows.find(x=>x.type===w.type&&!x.stale)?.remainingPercent
            return Number.isFinite(before)&&Number.isFinite(w.remainingPercent)&&w.remainingPercent>before
          })).length
          s.recovery=recovered?recovered+' 个账号额度回升':'暂未检测到额度回升'
        }
        s.current=d;s.received=now();s.checkRecovery=false
      }
    }
    s.failed=!!s.error
    if(s===state){render();if(active)showStatus()}
  }
  $('#quota-apply').onclick=()=>{
    if(state.job||source!=='proxy')return
    const addr=input.value.trim()
    if(!state.identity){state.blocked=false;request(state,true);return}
    if(addr!==state.endpoint){state.current=null;state.selected='';state.open=null;render()}
    state.endpoint=addr;state.blocked=false;request(state,true)
  }
  $('#quota-refresh').onclick=()=>{state.blocked=false;request(state)}
  // Account state and the desktop bridge may arrive in either order.
  page.startQuota=defaultSource=>{
    page.defaultSource=defaultSource
    if(active||signal.aborted)return
    const next=preferredSource()
    if(source===next&&state.background)return
    if(source!==next)page.updateRing?.(null)
    selectSource(next);tick()
  }
  page.connectQuota=fn=>{send=fn;tick()}
  function visible(value){
    active=value
    if(!active){
      saveView();viewSettings(false);title();results.replaceChildren();renderHistory([]);page.refreshing?.(false);return
    }
    activate(preferredSource())
  }
  signal.addEventListener('abort',()=>{
    active=false;clearTimeout(resetTimer)
    for(const s of Object.values(cache))clearTimeout(s.job?.timer)
  },{once:true})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!active)tick()},{signal})
  function tick(){
    if(signal.aborted||(!active&&(!state.background||document.hidden)))return
    const {current,attempt,job,blocked}=state,time=now()
    const resets=current?.accounts.flatMap(a=>a.windows.map(w=>Date.parse(w.resetAt)))||[]
    const due=resets.some(at=>at>attempt&&at<=time)
    const near=resets.some(at=>Math.abs(at-time)<=hour)
    if(current&&(state.minute!==Math.floor(time/60000)||due||(!state.stale&&time-(Date.parse(current.updatedAt)||state.received)>=900000))){render();if(active)showStatus()}
    if(job||blocked)return
    if(!attempt||due||time-attempt>=(near?60000:300000))request(state)
  }
  return {visible,tick,global(data){
    const oldPlan=plan,last=data.stats.last
    plan=data.plans.find(r=>!r.banked&&!r.dateOnly&&r.at&&(r.end||r.at)>now())
    for(const s of Object.values(cache)){
      const changed=last>0&&last>(s.confirmed||0)&&(s.confirmed!==null||Date.parse(s.current?.updatedAt)<last||s.job?.kind==='load'&&last>=s.attempt)
      s.confirmed=last
      if(!changed||s.blocked||(!s.current&&s.job?.kind!=='load'))continue
      s.checkRecovery=true
      if(s.job)s.recheck=true
      else{s.attempt=0;request(s)}
    }
    if(state.current&&plan!==oldPlan)render()
  },events(){
    const {current,selected,stale}=state
    if(!current)return []
    const events=[]
    for(const a of current.accounts){
      if(selected&&selected!==a.id)continue
      const name=accountName(a)
      const until=Date.parse(a.subscriptionActiveUntil)
      if(Number.isFinite(until)&&!a.stale&&!stale){
        events.push({at:until,name,subscription:true,expiry:true,plan:planLabel(a.plan),future:until>now()})
      }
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
    const {current,selected}=state
    const accounts=current?.accounts||[]
    select.parentElement.hidden=accounts.length<2
    select.replaceChildren(new Option('全部账号',''),...accounts.map(a=>new Option(accountName(a),a.id)))
    select.value=selected;select.onchange=()=>{state.selected=select.value;page.sourceChanged?.();render()}
  }}
}
