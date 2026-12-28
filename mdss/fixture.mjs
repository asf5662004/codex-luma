// Run in a disposable Chrome profile. Never connect to the desktop or a real service.
export async function showPanel(scene,defaults,css,mount){
  const now=+new Date(2026,11,15,10,30)
  Date.now=()=>now
  localStorage.clear()
  const signal=new AbortController().signal
  const opt={...defaults,width:scene.drawerWidth,version:'v0.7.0'}
  const panel=await mount({development:true,defaults,opt,apply(){},activeTheme:()=>scene.theme,css,signal})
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
  calendar.connect(id=>calendar.receive(id,{plans:[],history:[]}))
  const weekly={type:'weekly',durationSeconds:604800,usedPercent:25,remainingPercent:75,elapsedPercent:50,
    resetAt:new Date(now+84*3600000).toISOString(),forecast:{status:'ample',projectedUsedPercent:50,recommendedDailyPercent:21.43}}
  if(scene.early)Object.assign(weekly,{usedPercent:5,remainingPercent:95,elapsedPercent:1.21,resetAt:new Date(now+166*3600000).toISOString(),forecast:{status:'insufficient',estimatedHoursLeft:37}})
  const quotaReply=({id})=>calendar.receiveQuota(id,{identity:'demo',data:{updatedAt:new Date(now).toISOString(),
    accounts:[{id:'demo',name:scene.locale==='en'||scene.layout?'Demo account':'演示账号',plan:'Pro',status:'available',windows:[weekly]}],pool:{total:1,available:1,exhausted:0,abnormal:0}}})
  calendar.connectQuota(quotaReply)
  if(scene.layout)scene.quotaReply=quotaReply
  q('#prism').click()
  q(`[data-tab="${scene.page}"]`).click()
  await document.fonts.ready
  const content=q('#content')
  if(q('article:not([hidden])')?.dataset.page!==scene.page||q('#drawer').offsetWidth!==scene.drawerWidth||
    content.scrollWidth>content.clientWidth||!content.clientHeight)throw Error('面板未正确挂载或横向溢出')
  if(scene.page==='account'&&(q('#next-route').hidden===!!scene.pending||!q('#account-bar').offsetHeight))throw Error('账号状态异常')
  if(scene.page==='calendar'&&(!q('.q-metric')||!q('#rc-grid button')))throw Error('用量或日历未加载')
  return root
}
