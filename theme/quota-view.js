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
  let source=read(storage)==='official'?'official':'proxy',state=cache[source],active=false,send,plans=[],resetTimer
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
  function sampleTime(){
    const {current,selected}=state
    const times=(current?.accounts||[]).filter(a=>!selected||a.id===selected).flatMap(a=>
      a.windows.map(w=>Date.parse(w.updatedAt||a.updatedAt))).filter(Number.isFinite)
    return times.length?Math.min(...times):null
  }
  function report(message,warn=false){
    const {job}=state
    page.refreshing?.(!!job)
    empty.hidden=true
    const time=$('#quota-time')
    const sample=sampleTime(),updated=sample||Date.parse(state.current?.updatedAt)
    if(updated){
      const stamp=display(updated),clock=stamp.slice(0,10)===display(now()).slice(0,10)?stamp.slice(-5):stamp.slice(5)
      setMessage(time,sample?'usage.sampled':'usage.updated',{clock})
    }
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
  const tokenCount=r=>r?(r.input+r.output).toLocaleString():'—'
  const tokenSplit=r=>({input:r.input.toLocaleString(),output:r.output.toLocaleString()})
  function tokenHistory(list,{days,models}){
    const breakdown=(label,r)=>{
      const item=row(label,tokenCount(r));item.firstChild.translate=false
      list.append(item,setMessage(node('small'),'usage.ioTokens',tokenSplit(r)))
    }
    if(!days.length){list.append(setMessage(node('small'),'usage.noTurns'));return}
    for(const day of days)breakdown(display(day.at).slice(0,10),day)
    list.append(setMessage(node('strong'),'usage.byModel'))
    for(const model of models)breakdown(model.model||formatMessage('usage.noModel'),model)
  }
  function renderHistory(accounts){
    const {selected}=state
    const remote=source==='proxy'&&state.current?.mode!=='local'
    const tokens=state.current?.tokens
    setMessage(history.querySelector('small'),tokens?'usage.byDay':remote?'usage.serverRecord':'usage.record')
    const list=history.lastChild;list.replaceChildren()
    if(tokens)tokenHistory(list,tokens)
    for(const a of accounts){
      if(selected&&a.id!==selected||!a.history?.length)continue
      if(accounts.length>1){const name=node('strong',accountName(a));name.translate=false;list.append(name)}
      for(const r of a.history){
        const item=row(remote?new Date(r.at+8*hour).toISOString().slice(5,16).replace('T',' '):display(r.at).slice(5),'')
        setMessage(item.lastChild,'usage.snapshot',()=>({period:translateLuma(typeLabel(r.type)),percent:pct(r.used)}))
        list.append(item)
        if(Number.isFinite(r.coverage)){
          list.append(setMessage(node('small'),'usage.observed',{amount:pct(r.amount),coverage:pct(r.coverage*100),count:r.resets}))
          if(!r.valid)list.append(setMessage(node('small'),'usage.incomplete'))
        }
      }
    }
    const token=(source==='official'||state.current?.mode==='local'||tokens)&&state.current?.historyToken
    if(token){
      const button=setMessage(node('button',null,'link'),'usage.clearLocal')
      button.onclick=e=>{
        if(e.isTrusted&&state.current?.historyToken===token&&window.confirm(formatMessage(source==='official'?'usage.confirmOfficial':'usage.confirmLocal')))clearHistory(state)
      }
      list.append(button)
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
  const priority=['exhausted','insufficient','fast','normal','ample','unknown']
  const planTime=r=>r.end||r.at
  function countdown(ms){
    const total=Math.floor(ms/60000)
    if(total<1)return formatMessage('usage.underMinute')
    const parts={days:Math.floor(total/1440),hours:Math.floor(total/60)%24,minutes:total%60}
    return formatMessage(total>=1440?'usage.daysLeft':total>=60?'usage.hoursLeft':'usage.minutesLeft',parts)
  }
  function planMessage(plan){
    const key=plan.end||plan.qualifier==='前'?'usage.byPlan':plan.qualifier==='左右'?'usage.aroundPlan':'usage.atPlan'
    return [key,{date:display(planTime(plan)).slice(5).replace('-','/')}]
  }
  function outlook(account,w){
    const {current,stale}=state
    const reset=Date.parse(w.resetAt),left=reset-now(),usedAt=Date.parse(w.updatedAt||account.updatedAt||current.updatedAt)
    const outdated=state.failed||stale||current.stale||account.stale||w.stale||left<=0||usedAt>now()||now()-usedAt>=15*60000
    const f=w.forecast||{},used=w.usedPercent,elapsed=w.elapsedPercent,remaining=w.remainingPercent
    if(source==='proxy'&&current.mode!=='local'){
      const p=w.prediction
      const result={reset,left,outdated,risk:'unknown',target:reset,unsupported:current.predictionSupported===false}
      if(outdated)return result
      if(remaining===0||f.status==='exhausted')return {...result,risk:'exhausted'}
      if(!p||p.target<=now())return result
      return {...result,...p}
    }
    const plan=!outdated&&plans.find(r=>planTime(r)>now()&&planTime(r)<reset)
    const target=plan?planTime(plan):reset
    const waiting=!plan&&plans.some(r=>planTime(r)<=now()&&planTime(r)<reset&&planTime(r)>reset-w.durationSeconds*1000)
    const result={reset,left,outdated,risk:'unknown',target,plan,waiting}
    if(outdated)return result
    if(remaining===0||f.status==='exhausted')return {...result,risk:'exhausted'}
    if(w.stats&&Number.isFinite(usedAt)&&usedAt<=now()&&target>usedAt){
      const adaptive=quotaForecast(w,usedAt,target)
      return {...result,...adaptive,stats:w.stats,stamp:usedAt,short:w.durationSeconds<=86400}
    }
    if(current.mode==='local')return {...result,unsupported:true}
    if(!Number.isFinite(remaining)||!(left>0)||!Object.hasOwn(labels,f.status)||f.status==='unknown')return result
    if(!Number.isFinite(used)||!(elapsed>0&&elapsed<100)||!(w.durationSeconds>0))return result
    // A measured cycle can start at a refill, later than the nominal window start.
    const measured=Number.isFinite(f.cycleHourlyPercent)
    const rate=measured?f.cycleHourlyPercent:used*100/elapsed*3600/w.durationSeconds
    const stamp=Number.isFinite(usedAt)?usedAt:now()
    const projected=(measured||plan)?used+(target-stamp)/hour*rate:100*used/elapsed
    const unitHours=w.durationSeconds<=86400?1:24
    const limit=remaining/Math.max(1,(target-stamp)/(unitHours*hour))
    const risk=projected<80?'ample':projected<=100?'normal':projected<=125?'fast':'insufficient'
    const exhaust=projected>100&&rate>0?((measured||plan)?stamp+hour*remaining/rate:reset-w.durationSeconds*1000*(1-elapsed/used)):null
    const recentRate=measured?f.recentHourlyPercent:f.hourlyPercent
    const hours=measured?(recentRate>0?remaining/recentRate:null):f.estimatedHoursLeft
    const estimate=Number.isFinite(hours)?stamp+hour*hours:null
    const recent=estimate&&estimate<target&&(!exhaust||estimate<exhaust-60000)?estimate:null
    return {...result,risk,projected,exhaust,rate,recent,recentRate,limit}
  }
  function prediction({exhaust,target,projected,observing,short,limit,weight,stamp}){
    if(observing)return [target-stamp<(short?1:24)*hour?'usage.leftBudget':short?'usage.observeHour':'usage.observeDay',{percent:pct(limit)}]
    if(exhaust&&exhaust<=now())return ['usage.empty']
    if(projected===100)return [weight?'usage.blendedEnough':'usage.enough']
    if(weight&&exhaust)return ['usage.blendedEarly',()=>({time:target-exhaust>=24*hour?translateLuma(compactDuration(target-exhaust)):countdown(target-exhaust<60000?0:Math.round((target-exhaust)/60000)*60000)})]
    if(weight)return ['usage.blendedLeft',{percent:pct(100-projected)}]
    if(exhaust)return ['usage.early',()=>({time:translateLuma(compactDuration(target-exhaust))})]
    return ['usage.remaining',{percent:pct(100-projected)}]
  }
  function alertMessage(r){
    if(r.urgent&&r.urgent<=now())return ['usage.urgentPast']
    if(r.urgent)return ['usage.urgent',()=>({time:countdown(r.urgent-now())})]
    if(r.cooling)return ['usage.cooling']
    if(r.low)return ['usage.lowBalance',{percent:pct(r.left)}]
  }
  const observing=r=>r?.observing&&r.risk==='unknown'&&!r.stats?.unavailable
  function describeReading(r,others){
    const lines=[[r.name,translateLuma(r.type),observing(r)?formatMessage('usage.observing'):translateLuma(labels[r.risk])].join(' · ')]
    if(r.unsupported)lines.push(formatMessage('usage.noPrediction'))
    const alert=alertMessage(r)
    if(alert)lines.push(formatMessage(alert[0],typeof alert[1]==='function'?alert[1]():alert[1]))
    if(r.observing||Number.isFinite(r.projected)){
      const [key,values]=prediction(r)
      lines.push(formatMessage(key,typeof values==='function'?values():values))
      if(r.exhaust)lines.push(formatMessage(r.short?'usage.hourBudget':'usage.dayBudget',{percent:pct(r.limit)}))
    }
    if(r.waiting)lines.push(formatMessage('usage.unconfirmed'))
    if(r.plan)lines.push(formatMessage(...planMessage(r.plan)))
    else if(Number.isFinite(r.reset))lines.push(formatMessage('usage.reset',{date:display(r.reset).slice(5)}))
    if(others)lines.push(formatMessage('usage.otherRisks',{count:others}))
    return lines.join('\n')
  }
  function drawTokenDetails(tokens,w,summary,schedule,pace){
    const {windows,days}=tokens,weekly=w.type==='weekly',usage=windows[weekly?168:5]
    const metric=(key,value)=>{
      const line=row('',value);setMessage(line.firstChild,'usage.'+key);pace.append(line)
    }
    summary.append(setMessage(node('div',null,'q-outlook'),usage?'usage.tokenSpent':'usage.noTurns',{count:tokenCount(usage)}),
      setMessage(node('span',null,'q-reset'),'usage.tokenReset'))
    schedule.append(setMessage(node('strong'),'usage.resetTimes'),setMessage(node('div'),'usage.tokenReset'))
    pace.append(setMessage(node('strong'),'usage.pace'),setMessage(node('div'),weekly?'usage.dayBudget':'usage.hourBudget',{percent:'—'}))
    metric('tokenForecast','—')
    if(usage)pace.append(setMessage(node('div'),'usage.ioTokens',tokenSplit(usage)))
    metric('tokenRecent',tokenCount(windows[1])+' / '+tokenCount(windows[3]))
    if(weekly){
      metric('todayTokens',tokenCount(days.find(d=>display(d.at).slice(0,10)===display(now()).slice(0,10))))
      metric('dailyMean',days.length?Math.round(days.reduce((sum,r)=>sum+r.input+r.output,0)/days.length).toLocaleString():'—')
    }
    pace.append(setMessage(node('div'),'usage.tokenHint'))
  }
  function drawWindow(account,w,open){
    const box=node('div',null,'q-window'),remaining=w.remainingPercent
    const tokens=state.current.tokens
    const result=tokens?{risk:'unknown'}:outlook(account,w)
    const {reset,left,outdated,risk,exhaust,rate,recent,recentRate,limit,target,plan,waiting}=result
    const predict=result.observing||risk!=='unknown'&&risk!=='exhausted'
    const early=exhaust&&exhaust<target
    box.dataset.risk=risk
    if(result.stats)box.dataset.adaptive='true'
    const heading=node('div',null,'rc-row q-heading')
    const period=tokens?setMessage(node('span'),w.type==='weekly'?'usage.tokenWeek':'usage.tokenFive'):node('span',typeLabel(w.type))
    heading.append(period,node('span',outdated?'数据已过期，暂停预测':labels[risk],'q-verdict'))
    const metric=node('div',null,'q-metric')
    metric.append(node('span','剩余 '),node('strong',pct(remaining)))
    heading.append(metric);box.append(heading)
    const details=node('div',null,'q-details'),summary=node('div',null,'fold-title')
    details.append(summary)
    const schedule=node('div',null,'q-section q-events')
    const pace=node('div',null,'q-section q-pace')
    if(tokens){
      const bar=node('div',null,'q-track q-unavailable')
      bar.title=formatMessage('usage.tokenMissing');bar.setAttribute('aria-hidden','true');box.append(bar)
      heading.querySelector('.q-verdict').remove()
      drawTokenDetails(tokens,w,summary,schedule,pace)
      details.append(schedule,pace)
    }else drawQuotaDetails()
    function drawQuotaDetails(){
      const stamp=t=>display(t).slice(5).replace('-','/')
      const planKey=plan&&(plan.end?'usage.windowMark':plan.qualifier==='前'?'usage.byMark':plan.qualifier==='左右'?'usage.aroundMark':'usage.planMark')
      const notice=plan&&formatMessage(planKey,{start:stamp(plan.at),end:stamp(target)})
      const depletion=recent||exhaust
      const warning=depletion&&formatMessage(recent?'usage.recentMark':'usage.emptyMark',{date:stamp(depletion)})
      // The display scale changes with the notice. Keep the measured usage rate independent.
      const time=now(),nominal=reset-w.durationSeconds*1000
      const cycle=result.stats?.start
      const start=cycle>=nominal-60000&&cycle<=time?cycle:plan&&w.cycleStart>=nominal&&w.cycleStart<=time?w.cycleStart:nominal
      const span=target-start,position=at=>100*(at-start)/span
      const elapsed=(plan||result.stats)&&span>0&&start<=time?position(time):w.elapsedPercent
      const used=w.usedPercent
      if(Number.isFinite(used)){
        const bar=node('div',null,'q-track'),fill=node('div')
        fill.style.width=used+'%';bar.append(fill)
        fill.title=formatMessage('usage.barUsed',{percent:pct(used)})
        if(Number.isFinite(remaining))bar.title=formatMessage('usage.barLeft',{percent:pct(remaining)})
        bar.setAttribute('role','progressbar');bar.setAttribute('aria-label',typeLabel(w.type)+'已用额度');bar.setAttribute('aria-valuenow',String(used))
        if(Number.isFinite(elapsed)){
          const mark=node('i');mark.style.left=elapsed+'%';bar.append(mark)
          mark.title=formatMessage(plan?'usage.planElapsed':'usage.cycleElapsed',{percent:pct(elapsed)})
          if(span>0)mark.title+=' · '+display(start)+' – '+display(target)
          bar.setAttribute('aria-valuetext',fill.title+' · '+mark.title)
        }
        function mark(time,kind,label){
          if(!(span>0&&time>now()&&time<=target&&time>=start)||outdated)return
          const point=node('span',null,kind)
          point.style.left=position(time)+'%'
          point.title=label;point.tabIndex=0;point.setAttribute('aria-label',label)
          bar.append(point)
          bar.classList.add('q-marked')
          bar.setAttribute('aria-valuetext',(bar.getAttribute('aria-valuetext')||fill.title)+' · '+label)
        }
        if(plan)mark(target,'q-plan',notice)
        if(depletion)mark(depletion,'q-depletion',warning)
        box.append(bar)
      }
      if(predict){
        const forecast=setMessage(node('div',null,'q-outlook'),...prediction(result))
        forecast.title=formatMessage(result.weight?'usage.blendedBasis':'usage.forecastBasis')
        summary.append(forecast)
        const alert=alertMessage({...result,left:remaining})
        if(alert)summary.append(setMessage(node('span',null,'q-outlook'),...alert))
        heading.querySelector('.q-verdict').remove()
      }else summary.append(heading.querySelector('.q-verdict'))
      if(reset){
        const when=left>31*24*hour||left<0?display(reset):display(reset).slice(5).replace('-','/')
        const resetRow=node('span',null,'q-reset')
        const personal=['usage.personalReset',{date:when}]
        if(left>0){
          setMessage(resetRow,plan?'usage.planCountdown':'usage.subscriptionCountdown',()=>({time:countdown(target-time)}))
        }else resetRow.textContent='待更新'
        if(plan){
          resetRow.classList.add('q-planned')
          schedule.append(node('div',notice,'q-plan'))
        }
        resetRow.title=notice||formatMessage(...personal)
        summary.append(resetRow)
        schedule.append(setMessage(node('div'),...personal))
        schedule.prepend(setMessage(node('strong'),'usage.resetTimes'))
        details.append(schedule)
      }
      if(waiting&&!outdated)summary.append(setMessage(node('span',null,'q-waiting'),'usage.unconfirmed'))
      if(result.unsupported&&!outdated)summary.append(setMessage(node('span',null,'q-waiting'),'usage.noPrediction'))
      if(result.calendarAvailable===false)schedule.append(setMessage(node('div'),'usage.noCalendar'))
      if(predict){
        const short=w.durationSeconds<=86400,unit=short?'小时':'天'
        const factor=short?1:24
        pace.append(setMessage(node('strong'),'usage.pace'))
        if(result.stats&&target-result.stamp<factor*hour)pace.append(setMessage(node('div'),'usage.leftBudget',{percent:pct(remaining)}))
        else pace.append(row('建议每'+unit+'不超过 ',pct(limit)))
        const stats=result.stats
        if(stats){
          const metric=(key,value,params)=>{
            const item=row('',value)
            setMessage(item.firstChild,'usage.'+key,params)
            pace.append(item)
            return item.lastChild
          }
          const note=(key,params)=>pace.append(setMessage(node('div'),'usage.'+key,params))
          if(stats.unavailable)note('unavailableHistory')
          else{
            if(exhaust>now())metric('remainingTime',countdown(exhaust-now()))
            if(Number.isFinite(result.combined)&&!short)metric('combined',pct(result.combined*24))
            if(!short){
              if(result.weight){
                metric('average',pct(stats.average),{weight:pct(100*result.weight)})
                metric('cycleWeight',pct(rate*24),{weight:pct(100*(1-result.weight))})
              }else{
                if(Number.isFinite(stats.average))metric('historical',pct(stats.average))
                if(Number.isFinite(rate))metric('cycleDaily',pct(rate*24))
              }
            }else if(Number.isFinite(rate))metric('cycleHourly',pct(rate))
            metric('lastRates',pct(stats.r1)+' / '+pct(stats.r3))
            if(result.sustained)note('sustained')
            if(!result.observing&&!short)setMessage(metric('days','',{days:stats.days}),'usage.'+result.confidence)
            else if(!short)note('days',{days:stats.days})
            note(stats.remote?'remote':'local')
            if(source==='proxy'&&state.current.mode!=='local')note('shared')
          }
        }else{
          if(Number.isFinite(rate))pace.append(row('本周期平均每'+unit+'消耗 ',pct(rate*factor)))
          pace.append(row('近期每'+unit+'消耗 ',pct(Number.isFinite(recentRate)?recentRate*factor:null)))
        }
        if(depletion)pace.append(node('div',warning,'q-depletion'))
        if(early&&recent)pace.append(row('预计耗尽时间 ',display(exhaust)))
        details.append(pace)
      }
    }
    mountFold(details)
    details.dataset.key=account.id+':'+w.type;details.open=open.has(details.dataset.key)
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
      if(state.failed)page.updateRing?.(null,()=>formatMessage('usage.offlineUsage'),null,'offline')
      else page.updateRing?.(null)
      if(active){title();syncAlias();renderHistory([]);results.replaceChildren();onChange()}
      return
    }
    const accounts=current.accounts,p=current.pool
    const tokens=current.tokens
    const nextReset=Math.min(...accounts.flatMap(a=>a.windows.map(w=>Date.parse(w.resetAt))).filter(at=>at>now()))
    if(!accounts.some(a=>a.id===state.selected))state.selected=''
    const {selected}=state
    // A cached reading is useful only while its original quota window is still open.
    const readings=accounts.filter(a=>!selected||a.id===selected).flatMap(a=>a.windows.flatMap(w=>{
      const reset=Date.parse(w.resetAt),updated=Date.parse(w.updatedAt||a.updatedAt||current.updatedAt)
      if(['disabled','abnormal'].includes(a.status))return []
      const result=outlook(a,w),cached=state.failed||result.outdated
      if(!Number.isFinite(w.remainingPercent)||reset<=now()||(cached&&!(reset>now())))return []
      return [{...result,id:a.id,name:accountName(a),type:typeLabel(w.type),short:w.durationSeconds<=86400,left:w.remainingPercent,updated,cached:!!cached}]
    }))
    const rank=r=>r.urgent?0.5:priority.indexOf(r.risk)
    readings.sort((a,b)=>a.cached-b.cached||rank(a)-rank(b)||a.left-b.left)
    const balance=readings[0],freshUntil=(Date.parse(current.updatedAt)||state.received)+900000
    const deadline=Math.min(nextReset,...readings.map(r=>r.target).filter(t=>t>now()),...plans.map(planTime).filter(at=>at>now()),...readings.filter(r=>!r.cached).map(r=>Math.min(freshUntil,(r.updated||state.received)+900000)))
    if(deadline-now()<=hour)resetTimer=setTimeout(()=>{render();if(active)showStatus();tick()},Math.max(0,deadline-now()))
    const others=new Set(readings.filter(r=>!r.cached&&r.id!==balance?.id&&['exhausted','fast','insufficient'].includes(r.risk)).map(r=>r.id)).size
    if(tokens)page.updateRing?.(null,()=>formatMessage(state.failed?'usage.offlineUsage':'usage.modeTokens'),null,state.failed?'offline':'tokens')
    else page.updateRing?.(balance?.left??null,balance&&!balance.cached?()=>describeReading(balance,others):null,
      balance?.cached?{failed:state.failed,updated:Number.isFinite(balance.updated)?display(balance.updated):'—'}:null,observing(balance)?'observing':balance?.risk)
    if(!active)return
    const focused=page.getRootNode().activeElement?.closest?.('#quota-results .fold-title')?.parentElement.dataset.key
    title()
    const open=results.childElementCount?openKeys():state.open||new Set()
    syncAlias();renderHistory(accounts)
    const first=!results.querySelector('.q-account>[data-fold]')&&!state.open
    results.replaceChildren()
    const modeLabel={tokens:'usage.modeTokens',server:'usage.modeServer',local:'usage.modeLocal',official:'usage.modeOfficial'}[current.mode]
    if(modeLabel)results.append(setMessage(node('small',null,'q-brief'),modeLabel))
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
    if(tokens){
      const label=$('#quota-title')
      if(tokens.name){label.translate=false;label.textContent=tokens.name}
      else setMessage(label,'usage.api')
      if(!tokens.active||tokens.partial)results.append(setMessage(node('p',null,'rc-wait'),tokens.active?'usage.partialTokens':'usage.inactiveTokens'))
      const line=node('div',null,'q-account')
      for(const type of ['five_hour','weekly'])line.append(drawWindow({id:'tokens'},{type},open))
      results.append(line)
    }else if(!accounts.length)results.append(node('p','没有可查看的订阅账号。'))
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
    const warning=stale?'缓存已过期':current?.partial?'部分账号数据已过期':''
    const loading=job?.kind==='state'?'正在检查额度来源…':'正在查询额度…'
    report(error||warning||recovery||(!current?(job?loading:'额度来源尚未就绪。'):''),!!(error||warning))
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
    const event=Math.max(s.confirmed||0,...plans.map(planTime).filter(at=>at<=s.attempt))
    const hint=kind==='load'&&source==='proxy'&&event>0&&s.attempt-event<=300000?{resetAt:Math.floor(event/1000)}:{}
    const plan=plans.map(planTime).find(t=>t>now())
    try{send({id,kind,source,endpoint,identity,confirm,...hint,...(plan?{plan}:{})})}catch{page.receiveQuota(id,{code:'unavailable',error:'本地助手未连接。'})}
  }
  const endpointKey=s=>storage+'-endpoint-'+s.identity
  function clearHistory(s){
    if(s!==state||!send||signal.aborted||!s.current?.historyToken||s.extra)return
    if(s.job){status.hidden=false;setMessage(status,'usage.historyError');return}
    const id=crypto.randomUUID(),token=s.current.historyToken
    const timer=setTimeout(()=>page.receiveQuota(id,null),45000)
    s.extra={id,token,timer}
    try{send({id,kind:'clear',identity:s.identity,source:s.source,token,confirm:true})}catch{page.receiveQuota(id,null)}
  }
  page.receiveQuota=(id,reply)=>{
    const extra=Object.values(cache).find(item=>item.extra?.id===id)
    if(extra){
      const {token,timer}=extra.extra;clearTimeout(timer);extra.extra=null
      if(signal.aborted||token!==extra.current?.historyToken)return
      if(reply?.updated){extra.current=null;extra.attempt=0;if(extra===state){render();request(extra)}}
      else if(extra===state){status.hidden=false;setMessage(status,'usage.historyError')}
      return
    }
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
          const recovered=s.source==='proxy'?
            new Set((d.resets||[]).filter(r=>r.reason==='recovery'&&Date.parse(r.at)>=s.confirmed).map(r=>r.accountId)).size:
            d.accounts.filter(a=>!a.stale&&a.windows.some(w=>{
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
    for(const s of Object.values(cache)){clearTimeout(s.job?.timer);clearTimeout(s.extra?.timer)}
  },{once:true})
  window.addEventListener('luma-language',()=>{if(active&&state.current)render()},{signal})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!active)tick()},{signal})
  function tick(){
    if(signal.aborted||(!active&&(!state.background||document.hidden)))return
    const {current,attempt,job,blocked}=state,time=now()
    const resets=current?.accounts.flatMap(a=>a.windows.map(w=>Date.parse(w.resetAt)))||[]
    if(source==='proxy'&&current?.predictionSupported)resets.push(...current.accounts.flatMap(a=>a.windows.map(w=>w.prediction?.target).filter(Number.isFinite)))
    else resets.push(...plans.map(planTime))
    const due=resets.some(at=>at>attempt&&at<=time)
    const sampled=sampleTime()
    const near=current?.mode==='tokens'||state.failed||resets.some(at=>Math.abs(at-time)<=hour)||state.stale||current?.partial||
      (state.source==='proxy'&&sampled&&time-sampled>=600000)
    if(current&&(state.minute!==Math.floor(time/60000)||due||(!state.stale&&time-(Date.parse(current.updatedAt)||state.received)>=900000))){render();if(active)showStatus()}
    if(job||blocked)return
    if(!attempt||due||time-attempt>=(near?60000:300000))request(state)
  }
  return {visible,tick,hasReadings:()=>state.background&&!!state.current?.accounts.length,global(data){
    const last=data.stats.last
    plans=data.plans.filter(r=>!r.banked&&!r.dateOnly&&r.at&&Number.isFinite(planTime(r))).sort((a,b)=>planTime(a)-planTime(b))
    for(const s of Object.values(cache)){
      const changed=last>0&&last>(s.confirmed||0)&&(s.confirmed!==null||Date.parse(s.current?.updatedAt)<last||s.job?.kind==='load'&&last>=s.attempt)
      s.confirmed=last
      if(s.current?.mode==='tokens'||!changed||s.blocked||(!s.current&&s.job?.kind!=='load'))continue
      s.checkRecovery=true
      if(s.job)s.recheck=true
      else{s.attempt=0;request(s)}
    }
    if(state.current)render()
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
    select.value=selected;select.onchange=()=>{state.selected=select.value;page.sourceChanged?.();render();showStatus()}
  }}
}
