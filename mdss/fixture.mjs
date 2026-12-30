// Run in a disposable Chrome profile. Never connect to the desktop or a real service.
export async function showPanel(scene,defaults,css,mount){
  const now=+new Date(2026,11,15,10,30)
  Date.now=()=>now
  localStorage.clear()
  // Keep the reference screenshots on their original explicit demo model.
  if(!scene.layout)localStorage.setItem('local.luma.writing.v1',JSON.stringify({optimizationModel:{url:'https://example.org/v1',model:'demo-model'}}))
  const signal=new AbortController().signal
  const opt={...defaults,width:scene.drawerWidth,version:'v0.7.0'}
  const panel=await mount({development:true,defaults,opt,apply(){},activeTheme:()=>scene.theme,css,signal})
  if(scene.page==='optimizer'){
    document.body.insertAdjacentHTML('beforeend','<main><div data-composer-surface-variant><div class="ProseMirror" contenteditable="true"><p></p></div><button data-composer-navigation-target="model">Demo</button></div></main>')
    document.querySelector('.ProseMirror p').textContent=scene.locale==='en'?'Review the order page layout.':'检查订单页的布局。'
  }
  mountWriting(panel,signal)
  const host=document.querySelector('#cp-dock'),root=host.shadowRoot,q=s=>root.querySelector(s)
  host.connectLanguage?.(()=>{})
  host.applyLanguage({mode:scene.locale,system:scene.locale})
  const form=q('#provider-form')
  form.connect({mainMode:'proxy',ready:true,saved:true,url:'https://example.org/v1',ids:['demo-model'],model:'demo-model'},()=>{})
  form.renderAccount({signedIn:true,email:'demo@example.org',matched:true,runningMode:'proxy',mainMode:'proxy',
    model:'demo-model',pending:!!scene.pending,runningModel:'demo-model',runningHost:scene.pending?'service.example.org':'example.org'})
  q('#route-badge').textContent=scene.pending?'等待重启':'第三方 API'
  q('#route-badge').dataset.mode=scene.pending?'waiting':'proxy'
  const calendar=q('#reset-calendar')
  const planned={id:'p',pending:true,at:now+48*3600000,posted:now,zh:'示例',en:'Example'}
  calendar.connect(id=>calendar.receive(id,{plans:[planned],history:[{id:'past',at:now-86400000,posted:now-86400000,basis:'公告'}]}))
  const weekly={type:'weekly',durationSeconds:604800,usedPercent:25,remainingPercent:75,elapsedPercent:50,
    resetAt:new Date(now+84*3600000).toISOString(),forecast:{status:'ample',projectedUsedPercent:50,recommendedDailyPercent:21.43}}
  if(scene.early)Object.assign(weekly,{usedPercent:5,remainingPercent:95,elapsedPercent:1.21,resetAt:new Date(now+166*3600000).toISOString(),forecast:{status:'insufficient',estimatedHoursLeft:37}})
  if(scene.details){
    Object.assign(planned,{at:now+2*3600000,end:now+26*3600000})
    Object.assign(weekly,{usedPercent:17,remainingPercent:83,resetAt:new Date(now+162.54*3600000).toISOString(),forecast:{status:'normal',cycleHourlyPercent:3.12,recentHourlyPercent:3.21}})
  }
  if(scene.adaptive)weekly.stats={start:now-2*3600000,base:0,days:14,average:12,remote:true,truncated:true,r1:2,r3:null}
  const short={type:'five_hour',durationSeconds:18000,usedPercent:18,remainingPercent:82,elapsedPercent:40,
    resetAt:new Date(now+3*3600000).toISOString(),forecast:{status:'ample',hourlyPercent:9,projectedUsedPercent:45}}
  // Fixed server results, independent of the browser's calendar and local usage history.
  const target=planned.end||planned.at
  short.prediction={risk:'ample',target:Date.parse(short.resetAt),projected:45,limit:82/3,rate:9,recentRate:9}
  weekly.prediction={risk:'ample',plan:planned,target,projected:25+48*25/84,limit:37.5,rate:25/84}
  if(scene.details)weekly.prediction={risk:'normal',plan:planned,target,projected:98.12,limit:83*24/26,rate:3.12,recentRate:3.21,recent:now+83/3.21*3600000}
  if(scene.layout)weekly.prediction=scene.adaptive?
    {risk:'ample',plan:planned,target,projected:38.6,limit:47.5,rate:2.5,weight:.9,combined:.7,stats:weekly.stats,stamp:now,confidence:'medium'}:
    {risk:'fast',plan:planned,target,projected:5+48*5/2.0328,limit:47.5,rate:5/2.0328,exhaust:now+95*2.0328/5*3600000}
  const quotaReply=({id,source})=>calendar.receiveQuota(id,scene.signedOut&&source==='official'?{code:'signed_out',error:'请先登录 ChatGPT 账号。'}:{identity:'demo',data:{mode:scene.layout?(source==='official'?'official':'server'):undefined,historyToken:scene.layout&&source==='official'?'fixture':null,updatedAt:new Date(now).toISOString(),
    accounts:[{id:'demo',subscriptionActiveUntil:scene.layout?weekly.resetAt:scene.expiry?new Date(now+81*3600000).toISOString():undefined,aliasId:source==='proxy'?'demo-alias':'',name:scene.layout?'Long account name for narrow screen layout checks':source==='official'?'demo@example.org':'team@example.org',plan:'Pro-20x',status:'available',history:[{at:now,coverage:scene.adaptive ? .85 : null,resets:1,amount:10,type:'weekly',used:weekly.usedPercent}],windows:scene.details?[weekly]:scene.layout?[source==='official'?{...weekly,forecast:{status:'insufficient'}}:weekly]:[short,weekly]}],pool:{total:1,available:1,exhausted:0,abnormal:0}}})
  calendar.connectQuota(quotaReply)
  if(scene.layout)scene.quotaReply=quotaReply
  if(scene.page==='optimizer'){
    const writing=q('#writing')
    const get=id=>document.getElementById('luma-writing').shadowRoot.getElementById(id)
    writing.connectAssistant(form=>writing.receive(form.id,form.kind==='project'?{project:'Demo'}:{text:JSON.stringify({optimizedPrompt:scene.locale==='en'?'Review the layout and spacing on the order page.':'请检查订单页的布局与间距。'})}))
    document.getElementById('luma-optimize').shadowRoot.getElementById('run').onclick({isTrusted:true})
    if(scene.result)get('generate').click()
    document.querySelector('main').style.opacity='0'
    await document.fonts.ready
    const dialog=get('compare').closest('dialog')
    if(!dialog.open||!!get('result').hidden===!!scene.result||dialog.scrollWidth>dialog.clientWidth||get('compare').scrollWidth>get('compare').clientWidth)throw Error('优化弹窗布局异常')
    return root
  }
  if(scene.page==='calendar'){
    document.querySelector('#luma-usage-entry').click()
    if(scene.signedOut||!scene.layout&&scene.early)q('[data-source=official]').click()
    if(scene.early&&!scene.layout)q('#rc-grid .rc-sub').click()
    if(scene.signedOut)q('#rc-grid .rc-plan').click()
    if(scene.details)q('.q-details').open=true
    if(scene.expiry){
      q('#rc-grid i.rc-expiry').closest('button').click()
      if(!q('#rc-selection .rc-expiry')||!q('#rc-selection .rc-sub'))throw Error('缺少同日订阅到期或重置详情')
    }
    await document.fonts.ready
    if((scene.signedOut?q('#q-empty').hidden:!q('.q-metric'))||!q('#rc-grid button')||q('#usage-popup').hidden)throw Error('用量或日历未加载')
    return root
  }
  q('#prism').click()
  q(`[data-tab="${scene.page}"]`).click()
  await document.fonts.ready
  const content=q('#content')
  if(q('article:not([hidden])')?.dataset.page!==scene.page||q('#drawer').offsetWidth!==scene.drawerWidth||
    content.scrollWidth>content.clientWidth||!content.clientHeight)throw Error('面板未正确挂载或横向溢出')
  if(scene.page==='account'&&(q('#next-route').hidden===!!scene.pending||!q('#account-bar').offsetHeight))throw Error('账号状态异常')
  return root
}
