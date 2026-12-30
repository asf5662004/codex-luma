function performanceStats(values,mean=false){
  const a=values.filter(Number.isFinite).sort((x,y)=>x-y),n=a.length
  if(!n)return {n}
  const at=p=>{const i=(n-1)*p;return a[Math.floor(i)]+(a[Math.ceil(i)]-a[Math.floor(i)])*(i%1)}
  const average=a.reduce((v,x)=>v+x,0)/n,median=at(.5)
  return {n,average,median,low:at(.1),high:at(.9),value:mean?average:median}
}
function performanceSample(row){
  const tokens=row.decodeTokens??row.output
  const speed=row.decodeMs>0&&tokens>0?tokens*1000/row.decodeMs:undefined
  const reason=row.filtered?'filtered':!Number.isFinite(speed)?'missing':row.reconstructed?'reconstructed':row.approximate?'estimated':'valid'
  const provider=row.provider||''
  const source=provider==='openai'?'official':/^(?:cliproxyapi|luma_cliproxyapi|luma_session_*|luma_windows)$/.test(provider)?'proxy':'unknown'
  return {...row,reasonTokens:row.reason,reason,speed,source,latency:row.first/1000,duration:row.ms/1000,
    kind:row.calls===1?'single':row.calls>1?'multi':'unknown',length:!row.tokens?'unknown':row.tokens<200?'short':row.tokens<500?'medium':row.tokens<2000?'long':'large'}
}
function performanceSummary(list,metric,method){
  const stat=performanceStats(list.map(r=>r[metric]),method==='average')
  if(metric!=='speed'||!stat.n)return stat
  const valid=list.filter(r=>Number.isFinite(r.speed))
  const tokens=valid.reduce((n,r)=>n+(r.decodeTokens??r.output),0),ms=valid.reduce((n,r)=>n+r.decodeMs,0)
  stat.weighted=tokens*1000/ms
  stat.value=method==='median'?stat.median:stat.weighted
  stat.approximate=valid.some(r=>r.approximate)
  return stat
}
function mountPerformance(root,opt,signal,close){
  const t=(name,args)=>formatMessage('perf.'+name,args)
  const node=(parent,tag,text,cls)=>{
    const el=document.createElement(tag)
    if(text!=null)el.textContent=text
    if(cls)el.className=cls
    parent.append(el);return el
  }
  function button(parent,text,click,key){
    const el=node(parent,'button',text);el.type='button';el.onclick=click
    if(key)el.dataset.perf=key
    return el
  }
  const entry=node(document.body,'button');entry.id='luma-performance-entry';entry.type='button'
  entry.setAttribute('aria-haspopup','dialog');entry.setAttribute('aria-expanded','false')
  entry.innerHTML='<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"><path d="M4 20h16M6 16v-5m6 5V4m6 12V8"/></svg>'
  const panel=node(root,'section');panel.id='performance-popup';panel.hidden=true;panel.setAttribute('role','dialog')
  const head=node(panel,'div',null,'usage-head'),title=node(head,'strong')
  const refresh=button(head,'↻',()=>request(false),'refresh'),exit=button(head,'×',()=>close(true),'close')
  const tabs=node(panel,'div',null,'pf-tabs'),body=node(panel,'div',null,'pf-body')
  const key=Symbol.for('local.luma.performance'),day=86400000
  const date=ms=>{const d=new Date(ms);return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}
  const midnight=str=>+new Date(str+'T00:00:00')
  const shift=(ms,n)=>{const d=new Date(ms);d.setDate(d.getDate()+n);return +d}
  const f={page:'compare',range:'week',start:date(shift(Date.now(),-6)),end:date(Date.now()),metric:'speed',method:'weighted',group:'model',step:'auto',focusModel:'',multi:false,models:new Set()}
  let speedMethod='weighted',otherMethod='median'
  let rows=[],pending,buffer,serial=0,error=false,status={},more=false,limit=40,reverse=false,loadedFrom=Infinity,timer
  const since=Number(localStorage.getItem('local-reader-usage-since'))||Date.now()
  const historyStart=()=>opt.statHistory?0:since
  function range(){
    const now=Date.now(),today=midnight(date(now))
    if(f.range==='custom')return [midnight(f.start),shift(midnight(f.end),1)]
    return [{today,hours:now-day,week:shift(today,-6),month:shift(today,-29)}[f.range],now+1]
  }
  const earliest=()=>Math.max(historyStart(),Math.min(shift(midnight(date(Date.now())),-29),range()[0]))
  function request(rebuild,quiet=false){
    if(panel.hidden||pending||!Number.isFinite(earliest()))return
    pending={id:++serial,from:earliest(),rebuild,quiet};buffer=[];error=false
    refresh.disabled=true;refresh.setAttribute('aria-busy','true')
    if(!quiet)render()
    clearTimeout(timer);timer=setTimeout(()=>receive(pending?.id,{error:true}),120000)
  }
  function receive(id,data){
    if(!pending||pending.id!==id||panel.hidden)return false
    if(data.rows){for(const row of data.rows)buffer.push(performanceSample(row));return true}
    clearTimeout(timer);error=!!data.error
    const changed=error||data.skipped!==status.skipped||data.volatile!==status.volatile||buffer.length!==rows.length||buffer[0]?.id!==rows[0]?.id||rows.some(r=>r.retry)
    if(!error){rows=buffer;status=data;loadedFrom=pending.from}
    const quiet=pending.quiet
    pending=null;buffer=null;refresh.disabled=false;refresh.setAttribute('aria-busy','false')
    if(!quiet||changed)render()
    if(!error&&earliest()<loadedFrom)request(false)
    else if(!error&&rows.some(r=>r.retry)){
      clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>request(false,true),2000)
    }
    return true
  }
  window[key]={request:()=>pending,receive}
  function visible(show){
    panel.hidden=!show;entry.setAttribute('aria-expanded',String(show))
    if(show){f.focusModel='';f.multi=false;request(false);exit.focus({preventScroll:true})}
    else{clearTimeout(refreshTimer);clearTimeout(timer);pending=null;buffer=null;body.replaceChildren()}
  }
  let refreshTimer
  window.addEventListener('message',({source,data})=>{
    if(panel.hidden||source!==window||data?.type!=='mcp-notification'||data.hostId!=='local'||data.method!=='turn/completed')return
    clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>request(false,true),700)
  },{signal})
  signal.addEventListener('abort',()=>{clearTimeout(timer);clearTimeout(refreshTimer);entry.remove();delete window[key]},{once:true})
  function update(){
    title.textContent=entry.title=t('title');entry.setAttribute('aria-label',entry.title);panel.setAttribute('aria-label',entry.title)
    for(const [el,name] of [[refresh,'refresh'],[exit,'close']]){el.title=t(name);el.setAttribute('aria-label',el.title)}
    if(!panel.hidden)render()
  }
  window.addEventListener('luma-language',update,{signal});update()
  function change(name,value){
    f[name]=value;limit=40
    if(name==='group'){f.base='';f.focusModel=''}
    if(name==='metric'){
      reverse=false
      f.method=value==='speed'?speedMethod:otherMethod
    }
    if(name==='method'){
      if(f.metric==='speed')speedMethod=value
      else otherMethod=value
    }
    if(name==='page')more=false
    if(earliest()<loadedFrom&&!pending)request(false)
    else render()
    const field=body.querySelector(`[data-perf="${name}"]`)
    if(field&&!field.closest('details:not([open])'))field.focus({preventScroll:true})
  }
  function select(parent,name,entries){
    const wrap=node(parent,'div',null,'pf-field'),label=node(wrap,'span',t(name)),el=node(wrap,'select')
    el.dataset.perf=name;el.setAttribute('aria-label',label.textContent)
    for(const item of entries){
      const [value,text]=Array.isArray(item)?item:[item,t(item)]
      const option=node(el,'option',text);option.value=value
      if(value===f[name])option.selected=true
    }
    el.title=el.selectedOptions[0]?.textContent||'';el.onchange=()=>change(name,el.value)
    return el
  }
  const fmt=v=>Number.isFinite(v)?Number(v.toFixed(2)).toLocaleString(lumaLocale):'—'
  const summary=(list,metric=f.metric)=>performanceSummary(list,metric,f.method)
  const speedText=(v,approximate)=>Number.isFinite(v)?(approximate?'≈ ':'')+v.toFixed(1):'—'
  const display=(v,metric=f.metric,approximate=false)=>metric==='speed'&&Number.isFinite(v)?speedText(v,approximate)+' tok/s':
    fmt(v)+(Number.isFinite(v)&&['latency','duration','decodeMs'].includes(metric)?' s':'')
  const reading=stat=>display(stat.value,f.metric,stat.approximate)
  const value=(r,k)=>['source','kind','length'].includes(k)?t(r[k]):r[k]||t('unknown')
  function filters(available){
    const strip=node(body,'div',null,'pf-toolbar')
    select(strip,'range',['today','hours','week','month','custom'])
    if(f.page!=='details'){
      const quick=node(strip,'div',null,'pf-quick')
      for(const metric of ['speed','latency']){
        const btn=button(quick,t(metric==='speed'?'speed':'waiting'),()=>{change('metric',metric);body.querySelector(`[data-perf="${metric}"]`).focus()},metric)
        btn.setAttribute('aria-pressed',String(f.metric===metric))
      }
    }
    if(f.range==='custom'){
      const dates=node(body,'div',null,'pf-grid')
      for(const k of ['start','end']){
        const wrap=node(dates,'div',null,'pf-field');node(wrap,'span',t(k))
        const el=node(wrap,'input');el.type='date';el.value=f[k];el.max=date(Date.now());el.dataset.perf=k;el.setAttribute('aria-label',t(k))
        el.onchange=()=>change(k,el.value)
      }
    }
    const extra=node(body,'details',null,'pf-extra');extra.open=more
    const active=['source','provider','effort','tier','kind','length'].filter(k=>f[k]).length+f.models.size
    const labels=[t(f.page==='details'?'filters':'advanced')]
    if(active)labels.push(t('active',{count:active}))
    if(f.page!=='details'){
      if(f.page==='compare'&&reverse)labels.push(t('sort')+(f.metric==='speed'?' ↑':' ↓'))
      if(!['speed','latency'].includes(f.metric))labels.push(t(f.metric))
      if(f.method!==(f.metric==='speed'?'weighted':'median'))labels.push(t(f.method))
      if(f.group!=='model')labels.push(t(f.group))
    }
    node(extra,'summary',labels.join(' · '));extra.ontoggle=()=>{if(extra.isConnected)more=extra.open}
    const controls=node(extra,'div',null,'pf-grid')
    if(f.page!=='details'){
      select(controls,'metric',['speed','latency','duration','reasonTokens','calls'])
      select(controls,'method',f.metric==='speed'?['weighted','median']:['median','average'])
      select(controls,'group',['model','bySource','byTier','byProvider'])
    }
    const grid=node(extra,'div',null,'pf-grid')
    for(const k of ['source','provider','effort','tier','kind','length']){
      const values=[...new Set(available.map(r=>r[k]||'unknown'))].sort()
      if(f[k]&&!values.includes(f[k]))values.push(f[k])
      select(grid,k,[['',t('all')],...values.map(v=>[v,['source','kind','length'].includes(k)||v==='unknown'?t(v):v])])
    }
    const models=node(extra,'div',null,'pf-models')
    for(const model of new Set([...available.map(r=>r.model),...f.models].filter(Boolean))){
      const b=button(models,model,()=>{if(!f.models.delete(model))f.models.add(model);more=true;limit=40;render()})
      b.setAttribute('aria-pressed',String(f.models.has(model)));b.translate=false
    }
    button(models,t('reset'),()=>{f.models.clear();for(const k of ['source','provider','effort','tier','kind','length'])f[k]='';render()})
    return controls
  }
  function render(){
    const scroll=body.scrollTop
    tabs.replaceChildren();body.replaceChildren()
    for(const key of ['compare','trend','details']){
      const tab=button(tabs,t(key),()=>{change('page',key);body.scrollTop=0;tabs.querySelector('[aria-pressed=true]').focus()},key)
      tab.setAttribute('aria-pressed',String(f.page===key))
    }
    const cutoff=historyStart(),[start,end]=range(),available=rows.filter(r=>r.at>=cutoff&&r.at>=start&&r.at<end)
    const controls=filters(available)
    const note=(key,args)=>node(body,'p',t(key,args),'pf-note')
    if(!(start<end)||start>Date.now())return note('dates')
    if(pending&&!pending.quiet)note('loading')
    if(error)note('error')
    if(status.skipped)note('partial',{count:status.skipped})
    if(status.volatile)note('volatile')
    const matches=r=>(!f.models.size||f.models.has(r.model))&&['source','provider','effort','tier','kind','length'].every(k=>!f[k]||f[k]===(r[k]||'unknown'))
    const list=available.filter(matches)
    if(!list.length){if(!pending&&!error)note('empty')}
    else if(f.page==='details')details(list)
    else{
      const groups=new Map(),current=root.querySelector('#writing')?.currentModel?.()
      const dimension={bySource:'source',byTier:'tier',byProvider:'provider'}[f.group]
      const groupName=r=>r.model+(dimension?' · '+value(r,dimension):'')
      for(const r of list){
        if(!r.model)continue
        const name=groupName(r)
        if(!groups.has(name))groups.set(name,[])
        groups.get(name).push(r)
      }
      const series=[...groups].map(([name,samples])=>({name,samples,...summary(samples)})).filter(g=>g.n)
      for(const g of series)g.current=!!current&&g.samples[0].model===current
      if(f.page==='compare')compare(series,controls)
      else{
        if(f.range==='week'){
          const prior=rows.filter(r=>r.at>=Math.max(cutoff,shift(start,-7))&&r.at<start&&matches(r))
          for(const g of series)g.previous=summary(prior.filter(r=>groupName(r)===g.name))
        }
        trends(series,controls,start,Math.min(end,Date.now()+1))
      }
      if(!series.length)note('noValid')
      else node(controls.parentElement,'p',t('total',{count:series.reduce((n,g)=>n+g.n,0),total:list.length}),'pf-note')
    }
    const rules=node(body,'details',null,'pf-extra');node(rules,'summary',t('rules'));node(rules,'p',t('explanation'))
    const management=node(body,'details',null,'pf-extra');node(management,'summary',t('manage'))
    button(management,t('rebuild'),()=>request(true),'rebuild')
    body.scrollTop=scroll
  }
  function compare(series,controls){
    const sign=(f.metric==='speed'?-1:1)*(reverse?-1:1)
    series.sort((a,b)=>Number(a.n<5)-Number(b.n<5)||sign*(a.value-b.value))
    const ranked=series.filter(g=>g.n>=5),base=ranked.find(g=>g.name===f.base)
    select(controls,'base',[['',t('none')],...ranked.map(g=>[g.name,g.name])])
    const sort=button(controls,t('sort')+(sign<0?' ↓':' ↑'),()=>{reverse=!reverse;render()},'sort');sort.style.alignSelf='end'
    if(!series.length)return
    if(['speed','latency'].includes(f.metric))node(body,'p',t(f.metric==='speed'?'speedHint':'waitHint'),'pf-note')
    const max=Math.max(...ranked.map(g=>g.value),1e-9)
    for(const g of series){
      const item=node(body,'div',null,'pf-item'),card=node(item,'details',null,'pf-card'),line=node(card,'summary'),row=node(line,'div',null,'pf-line')
      const name=node(row,'strong',g.name);name.translate=false
      if(g.n<20)item.classList.add('pf-limited')
      if(g.current&&f.group==='model')node(row,'span',t('current'),'pf-current')
      node(row,'b',reading(g))
      if(g.n>=5&&f.metric==='speed'){
        const track=node(line,'div',null,'pf-track');node(track,'div').style.width=100*g.value/max+'%'
      }
      const sub=node(line,'div',null,'pf-line pf-muted')
      node(sub,'span',t('replies',{count:g.n}))
      if(g.n<20)node(sub,'span',t(g.n<5?'unranked':'reference'),'pf-caution')
      if(base&&g.n>=5){
        const delta=(g.value/base.value-1)*100
        node(sub,'strong',base===g?t('base'):base.value?(delta>0?'+':'')+fmt(delta)+'%':'—')
      }
      const link=button(sub,t('viewTrend'),event=>{
        event.preventDefault()
        f.focusModel=g.name;f.multi=false;more=false;tabs.querySelector('[data-perf=trend]').click()
      },'viewTrend')
      link.setAttribute('aria-label',t('viewModel',{name:g.name}))
      const grid=node(card,'div',null,'pf-stats')
      for(const k of ['median',f.metric==='speed'?'weighted':'average'])field(grid,t(k),display(g[k],f.metric,g.approximate))
      for(const k of ['speed','latency','duration','reasonTokens','calls']){
        if(k===f.metric)continue
        const stat=summary(g.samples,k)
        field(grid,t(k),display(stat.value,k,stat.approximate))
      }
      const bound=v=>f.metric==='speed'?speedText(v,g.approximate):fmt(v)
      node(card,'p',t('spread',{low:bound(g.low),high:bound(g.high)}))
    }
  }
  function field(parent,key,text){const box=node(parent,'div');node(box,'span',key);node(box,'strong',text)}
  function trends(series,controls,start,end){
    select(controls,'step',['auto','daily','hourly'])
    if(!series.length)return
    const toolbar=node(body,'div',null,'pf-toolbar')
    const chosen=series.find(g=>g.name===f.focusModel)||series.find(g=>g.current)||series[0]
    const multi=f.multi&&series.length>1
    if(!multi){
      const picker=select(toolbar,'focusModel',series.map(g=>[g.name,g.name]))
      picker.value=chosen.name;picker.title=chosen.name;picker.translate=false
    }
    if(series.length>1)button(toolbar,t(multi?'singleModel':'multiModel'),()=>change('multi',!multi),'multi')
    if(!multi){
      series=[chosen]
      const {value,n,previous}=chosen
      const canCompare=previous?.value>0&&previous.n>=5&&n>=5&&!error&&!status.skipped
      if(canCompare){
        const delta=(value/previous.value-1)*100
        const key=Math.abs(delta)<.005?'same':f.metric==='speed'?(delta>0?'faster':'slower'):
          ['latency','duration'].includes(f.metric)?(delta>0?'longer':'shorter'):(delta>0?'higher':'lower')
        node(body,'strong',t(key,{metric:t(f.metric),percent:fmt(Math.abs(delta))}),'pf-headline')
        node(body,'div',t('periods',{before:reading(previous),after:reading(chosen)}),'pf-note')
      }else{
        node(body,'strong',t('reading',{metric:t(f.metric),value:reading(chosen)}),'pf-headline')
        if(f.range==='week'&&!error&&!status.skipped)node(body,'div',t('insufficient'),'pf-note')
      }
      if(n<20||canCompare&&previous.n<20)node(body,'div',t('reference'),'pf-caution')
    }
    const hourly=f.step==='hourly'||f.step==='auto'&&(f.range==='hours'||f.range==='today'||f.range==='custom'&&f.start===f.end),hour=3600000
    const bucket=ms=>hourly?ms-ms%hour:midnight(date(ms))
    const times=[]
    for(let ms=bucket(start);ms<end;ms=hourly?ms+hour:shift(ms,1))times.push(ms)
    const stamp=ms=>new Date(ms).toLocaleString(lumaLocale,{month:'numeric',day:'numeric',...(hourly?{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}:{})})
    let max=0
    for(const g of series){
      const bins=new Map()
      for(const r of g.samples){const k=bucket(r.at);if(!bins.has(k))bins.set(k,[]);bins.get(k).push(r)}
      g.points=new Map()
      for(const [k,bin] of bins){const stat=summary(bin);if(stat.n){g.points.set(k,stat);max=Math.max(max,stat.value)}}
    }
    const detailed=!multi&&!hourly&&times.length<=7
    const chart=node(body,'div',null,'pf-chart'),svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    svg.setAttribute('viewBox','0 0 540 175');svg.setAttribute('role','img');svg.setAttribute('aria-label',t(f.metric));chart.append(svg)
    function shape(tag,attrs){const el=document.createElementNS(svg.namespaceURI,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);svg.append(el);return el}
    for(const y of [27,94.5,162])shape('path',{d:`M8 ${y}H532`,stroke:'var(--line)'})
    node(chart,'small',display(max,f.metric,series.some(g=>g.approximate)))
    const ends=node(body,'div',null,'pf-line pf-muted pf-axis')
    ends.classList.toggle('pf-daily',detailed)
    for(const ms of detailed?times:[...new Set([times[0],times.at(-1)])])node(ends,'span',stamp(ms))
    series.forEach((g,i)=>{
      const color=['var(--accent)','var(--success)','var(--warning)','var(--danger)'][i]||`hsl(${i*137%360} 57% 51%)`
      const path=shape('path',{fill:'none',stroke:color,'stroke-width':2,'pointer-events':'none'})
      let points='',connected=false
      times.forEach((ms,j)=>{
        const stat=g.points.get(ms)
        if(!stat){connected=false;return}
        const cx=times.length===1?270:detailed?540*(j+.5)/times.length:8+524*j/(times.length-1),cy=162-135*stat.value/(max||1)
        if(detailed){
          const label=f.metric==='speed'?speedText(stat.value,stat.approximate):stat.value.toLocaleString(lumaLocale,{maximumSignificantDigits:3,notation:'compact'})
          shape('text',{x:cx,y:cy-10,'text-anchor':'middle',fill:color,'font-size':16}).textContent=label
        }
        points+=(connected?'L':'M')+cx+' '+cy;connected=true
        const dot=shape('circle',{cx,cy,r:3.5,fill:color})
        const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=[g.name,stamp(ms),reading(stat),t('samples',{count:stat.n})].join(' · ');dot.append(title)
      })
      path.setAttribute('d',points)
      const card=node(body,'details',null,'pf-card'),line=node(card,'summary',null,'pf-line')
      const name=node(line,'strong',g.name);name.translate=false;name.style.borderInlineStart='4px solid '+color;name.style.paddingInlineStart='8px'
      node(line,'span',reading(g)+' · '+t('samples',{count:g.n}))
      if(multi&&g.previous?.value>0&&g.previous.n>=5&&g.n>=5&&!error&&!status.skipped){
        const delta=(g.value/g.previous.value-1)*100
        node(line,'span',t('prior',{delta:(delta>0?'+':'')+fmt(delta)+'%'}),'pf-muted')
      }
      card.ontoggle=()=>{
        if(!card.open||card.children.length>1)return
        for(const [ms,stat] of g.points){const row=node(card,'div',null,'pf-line');node(row,'span',stamp(ms));node(row,'span',reading(stat)+' · '+t('samples',{count:stat.n}))}
      }
    })
  }
  function details(list){
    const valid=button(body,t('onlyValid'),()=>change('onlyValid',!f.onlyValid),'onlyValid')
    valid.setAttribute('aria-pressed',String(!!f.onlyValid))
    if(f.onlyValid)list=list.filter(r=>r.model&&Number.isFinite(r.speed))
    if(!list.length)node(body,'p',t('empty'),'pf-note')
    for(const r of list.slice(0,limit)){
      const card=node(body,'details',null,'pf-card'),line=node(card,'summary'),top=node(line,'div',null,'pf-line')
      node(top,'strong',r.model||t('unknown')).translate=false;node(top,'b',display(r.speed,'speed',r.approximate))
      const sub=node(line,'div',null,'pf-line pf-muted');node(sub,'span',new Date(r.at).toLocaleString(lumaLocale));node(sub,'span',t(r.model?r.reason:'unknownModel'))
      const grid=node(card,'div',null,'pf-stats')
      for(const k of ['source','provider','effort','tier'])field(grid,t(k),value(r,k))
      for(const k of ['tokens','decodeMs','latency','input','output','reasonTokens','calls','duration'])field(grid,t(k),k==='decodeMs'?(r.approximate?'≈ ':'')+display(r.decodeMs/1000,'decodeMs'):display(r[k],k))
      if(r.decodeTokens<r.output)node(card,'p',t('included',{tokens:r.decodeTokens.toLocaleString(lumaLocale)}),'pf-note')
      button(card,t('open'),async()=>{
        try{
          const {router}=titleShell()
          if(!router||!/^([a-f0-9-]{36})$/.test(r.thread))throw Error()
          await router.navigate('/local/'+r.thread);close(false)
        }catch{if(!card.querySelector('p'))node(card,'p',t('openFailed'))}
      },'open')
    }
    if(limit<list.length)button(body,t('more'),()=>{limit+=40;render()},'more')
  }
  return {panel,entry,visible}
}
