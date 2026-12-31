import {quotaForecast} from '../theme/quota-forecast.mjs'
import {languageScript} from '../locales/catalog.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')
test('右上角入口：纯图标、定位、开关、工具栏回退、重新挂载与清理',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-entry-'))
  try{
    const file=join(dir,'entry.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>
      header{display:flex;justify-content:flex-end;align-items:center;gap:6px;height:46px}
      button{height:28px}
    </style><body>
    <header data-app-shell-focus-area="main"><button>续订</button><div data-control-group><button data-app-shell-workspace-layout-toggle="main">侧栏</button></div></header>
    <main><form data-composer-surface-variant><textarea>草稿</textarea>
      <button data-composer-navigation-target="reasoning">模型</button>
    </form></main><output></output><script>
    ${read('thread-width.js')}
    ${read('panel-help.js')}
    ${read('performance.js')}
    ${quotaForecast.toString()}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
    ${['composer','predictions','role-memory','prompt-optimize','metrics'].map(n=>read(n+'.js')).join('\n')}
    const lumaLanguage={mode:'zh-CN',system:'zh-CN'}
    ${languageScript()}
    const mount=${read('panel.js')}
    ;(async()=>{
      const $=s=>document.querySelector(s),check=(v,name)=>{if(!v)throw Error(name)}
      const controller=new AbortController()
      const defaults={wideThread:false,width:406,enabled:false}
      const model=$('form button'),left=model.getBoundingClientRect().left
      const version='v1.2.3'
      const release=new AbortController()
      await mount({development:false,defaults,opt:{...defaults,version},apply:()=>{},activeTheme:()=>'',css:'',signal:release.signal})
      const installed=$('#cp-dock').shadowRoot
      check(installed.querySelector('header small').textContent===version&&installed.querySelector('#credits strong').textContent==='Codex Luma '+version,'安装版版本号')
      check(installed.querySelector('#provider-url')&&!installed.querySelector('[data-account-action=preset]'),'安装版页内代理配置')
      release.abort()
      let theme='obsidian'
      const opt={...defaults,version}
      const panel=await mount({development:true,defaults,opt,apply:()=>{},activeTheme:()=>theme,css:${JSON.stringify(read('panel.css'))},signal:controller.signal})
      mountWriting(panel,controller.signal)
      const root=$('#cp-dock').shadowRoot,drawer=root.querySelector('#drawer'),fallback=root.querySelector('#prism')
      check(root.querySelector('header small').textContent===version+' · DEV'&&root.querySelector('#credits strong').textContent==='Codex Luma '+version+' · DEV','开发版版本号')
      const entry=$('#cp-header-entry'),icon=entry.shadowRoot.querySelector('button')
      check(entry.nextElementSibling===$('[data-control-group]')&&entry.previousElementSibling.textContent==='续订'&&fallback.hidden,'位置')
      check(icon.offsetWidth===32&&icon.offsetHeight===32&&icon.querySelector('svg').getBoundingClientRect().width===20&&!icon.textContent.trim(),'图标尺寸')
      check(Math.abs(icon.getBoundingClientRect().top-entry.getBoundingClientRect().top)<1&&Math.abs(icon.getBoundingClientRect().left-entry.getBoundingClientRect().left)<1,'图标对齐')
      check(model.getBoundingClientRect().left===left,'原控件位置')
      check(!root.styleSheets.length&&!entry.shadowRoot.styleSheets.length,'抽屉关闭时不保留独立样式表')
      entry.toggleAttribute('data-update',true)
      check(getComputedStyle(icon,'::after').width==='6px','更新圆点仍然可见')
      entry.removeAttribute('data-update')
      icon.click()
      check(!drawer.hidden&&icon.ariaExpanded==='true'&&root.styleSheets.length===1&&drawer.offsetWidth,'打开当帧恢复抽屉样式')
      const el=q=>root.querySelector(q),styleOf=q=>getComputedStyle(el(q))
      check([...root.querySelectorAll('nav button')].map(n=>n.textContent).join('/')==='外观/工作区/账号与模型/AI 助手','四页导航')
      if(innerHeight<=680){
        drawer.style.width='380px'
        el('[data-tab=account]').click()
        const content=el('#content'),bar=el('#account-bar')
        check(content.contains(el('footer'))&&content.clientHeight>=280,'矮窗口释放内容空间')
        content.scrollTop=content.scrollHeight
        check(el('#about').offsetHeight&&content.contains(bar)&&bar.getBoundingClientRect().bottom<=content.getBoundingClientRect().bottom+1,'局部操作随内容滚动且许可入口可达')
        $('output').textContent='pass';return
      }
      const sidebar=document.createElement('aside')
      sidebar.className='app-shell-left-panel'
      sidebar.innerHTML='<div class="h-toolbar"><button aria-haspopup="menu">Profile</button><div><button aria-label="用量" aria-haspopup="menu" data-icon-size></button><span class="contents"><button data-skydive-launcher>Other</button></span></div></div>'
      document.body.append(sidebar);panel.place();panel.place()
      const usage=$('#luma-usage-entry'),native=sidebar.querySelector('[data-icon-size]'),page=el('#reset-calendar')
      for(const button of [usage,$('#luma-performance-entry')]){
        check([button,...button.querySelectorAll('svg, path, circle')].every(node=>getComputedStyle(node).cursor==='default'),button.id+' 使用默认箭头')
      }
      check(usage.nextElementSibling===native&&!native.offsetWidth&&sidebar.querySelector('[data-skydive-launcher]').offsetWidth,'仅替换原生用量控件')
      native.remove();panel.place();check(usage.nextElementSibling.className==='contents','未登录无原生用量仍保留入口')
      usage.after(native);panel.place()
      const requests=[]
      page.connectQuota(f=>requests.push(f));page.connect(id=>page.receive(id,{plans:[],history:[]}))
      el('#provider-form').renderAccount({ready:true,signedIn:false,version:'start'})
      check(requests.length===1&&requests[0].source==='proxy'&&el('#usage-popup').hidden,'账号就绪后自动查询且不打开浮窗')
      usage.click()
      check(!el('#usage-popup').hidden&&el('#usage-popup').offsetWidth===380&&drawer.hidden&&requests.length===1,'按需打开独立用量浮窗')
      el('#quota-config').click();check(el('#quota-proxy p').offsetHeight&&el('#quota-proxy p').innerText.includes('API Key'),'密钥外发警告保持可见')
      el('[data-source=official]').click()
      check(requests.length===2&&requests[1].source==='official'&&requests[1].kind==='state'&&!requests[1].endpoint,'查询来源切换')
      page.receiveQuota(requests[0].id,{identity:'old'})
      check(requests.length===2,'丢弃旧查询')
      page.receiveQuota(requests[1].id,{code:'signed_out',error:'请先登录 ChatGPT 账号。'})
      check(!el('#q-empty').hidden&&!el('#rc-calendar').hidden&&!el('.q-window'),'未登录可见全局日历且无虚假额度')
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
      check(el('#usage-popup').hidden&&document.activeElement===usage,'关闭用量后返回焦点')
      usage.click();check(requests.at(-1).source==='official','记住查询来源')
      el('[data-source=proxy]').click();check(requests.at(-1).source==='proxy','切回第三方')
      el('#usage-close').click()
      const reading={type:'weekly',remainingPercent:64,resetAt:new Date(Date.now()+7200000).toISOString()}
      page.receiveQuota(requests.at(-1).id,{identity:'old',data:{updatedAt:new Date().toISOString(),pool:{total:1},accounts:[{id:'demo',name:'Demo',windows:[reading]}]}})
      check(usage.querySelector('circle:last-child').getAttribute('stroke-dasharray')==='64 100'&&usage.title.includes('64%')&&el('#usage-popup').hidden,'关窗后圆弧和悬停提示同步更新')
      usage.click()
      const arc=usage.querySelector('circle:last-child'),freshColor=arc.style.color
      const sample=(stale,remainingPercent)=>{
        el('#quota-refresh').click()
        page.receiveQuota(requests.at(-1).id,{identity:'old',data:{stale,updatedAt:new Date().toISOString(),pool:{total:1},accounts:[{id:'demo',name:'Demo',windows:[{...reading,remainingPercent,updatedAt:stale?new Date(2026,11,28,18,25).toISOString():new Date().toISOString()}]}]}})
      }
      const glyph=()=>usage.querySelector('path').getAttribute('d'),icons=new Set([glyph()])
      check(usage.dataset.risk==='unknown'&&glyph()&&usage.title.includes('暂无法预测'),'无样本显示问号')
      Object.assign(reading,{usedPercent:11,durationSeconds:604800,stats:{start:Date.now()-3600000,base:0,days:0}})
      reading.prediction={risk:'unknown',target:Date.parse(reading.resetAt),stamp:Date.now(),observing:true,limit:89}
      sample(false,89);icons.add(glyph())
      check(usage.dataset.risk==='observing'&&usage.title.includes('观察中')&&!usage.title.includes('暂无法预测')&&arc.getAttribute('stroke-dasharray')==='89 100','观察期显示独立沙漏和实际余额')
      root.host.applyLanguage({mode:'en',system:'en'})
      check(usage.title.includes('Collecting data')&&!/[一-鿿]/.test(usage.title),'观察提示切换英文')
      root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
      delete reading.prediction;reading.stats={unavailable:true};sample(false,89)
      check(usage.dataset.risk==='unknown','历史不可用保留问号')
      delete reading.stats
      for(const [risk,left,rate] of [['ample',64,1],['normal',8,2],['fast',30,20],['insufficient',65,49],['exhausted',0,0]]){
        Object.assign(reading,{usedPercent:100-left,elapsedPercent:50,durationSeconds:604800,forecast:{status:'normal',cycleHourlyPercent:rate}})
        reading.prediction={risk,target:Date.parse(reading.resetAt),projected:100-left+rate*2,limit:left,exhaust:rate*2>left?Date.now()+left/rate*3600000:null}
        sample(false,left);icons.add(glyph())
        check(usage.dataset.risk===risk&&arc.getAttribute('stroke-dasharray')===left+' 100'&&usage.ariaLabel===usage.title,'圆环和风险同步 '+risk)
        if(risk==='fast'){
          root.host.applyLanguage({mode:'en',system:'en'})
          check(usage.title.includes('before reset')&&usage.title.includes('Suggested daily limit')&&!/[一-鿿]/.test(usage.title),'风险与预算同步切换英文')
          root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
        }
      }
      delete reading.prediction;delete reading.forecast
      sample(true,57);icons.add(glyph())
      check(icons.size===8&&usage.dataset.risk==='cached','八种图标各自独立')
      check(arc.getAttribute('stroke-dasharray')==='57 100'&&arc.style.color!==freshColor&&usage.title.includes('18:25')&&usage.ariaLabel.includes('缓存'),'过期灰环显示原始采样时间')
      root.host.applyLanguage({mode:'en',system:'en'})
      check(usage.title.includes('Cached')&&usage.title.includes('57%'),'缓存提示切换英文')
      root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
      sample(false,64);check(arc.style.color===freshColor&&!usage.title.includes('缓存'),'恢复彩色环')
      el('#quota-refresh').click();page.receiveQuota(requests.at(-1).id,{code:'timeout',error:'timeout'})
      check(usage.title.includes('查询失败')&&usage.title.includes('64%')&&arc.style.color!==freshColor,'失败提示缓存')
      const replyMode=data=>{
        el('#quota-refresh').click()
        page.receiveQuota(requests.at(-1).id,{identity:'old',data:{historyToken:'demo',updatedAt:new Date().toISOString(),pool:{total:0},accounts:[],...data}})
      }
      replyMode({mode:'local',accounts:[{id:'demo',name:'Demo',windows:[{...reading,usedPercent:36,remainingPercent:64,stats:{start:Date.now()-3600000,base:0}}]}]})
      check(el('#quota-results').textContent.includes('本机预测')&&el('.q-history button.link')&&usage.dataset.risk==='observing','基础额度在本机预测并允许清除')
      const totals={input:1024,output:550}
      replyMode({mode:'tokens',tokens:{active:true,windows:{1:totals,3:totals,5:totals,168:totals},days:[{at:Date.now(),...totals}],models:[{model:'test-model',...totals}]}})
      check(usage.dataset.risk==='tokens'&&glyph()&&!icons.has(glyph())&&!usage.title.includes('%')&&root.querySelectorAll('.q-account .q-window').length===2&&el('.q-track.q-unavailable')&&!el('.q-track[aria-valuenow]')&&el('.q-history').textContent.includes('test-model'),'本机统计沿用双周期卡片和历史入口，不伪造百分比')
      root.host.applyLanguage({mode:'en',system:'en'})
      check(usage.title.includes('Local Token')&&!/[一-鿿]/.test(el('#quota-results').innerText),'本机统计英语切换')
      root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
      check(el('#quota-results').textContent.includes('今日 Token')&&el('.q-metric strong').textContent==='—'&&el('.q-reset').textContent.includes('—'),'本机统计切回中文且不显示虚构余额和重置时间')
      el('.q-details .fold-title').click();check(el('.q-details').open&&el('.q-pace').textContent.includes('预计耗尽时间'),'本机统计共用详情')
      el('#quota-refresh').click();page.receiveQuota(requests.at(-1).id,{code:'timeout',error:'timeout'})
      check(usage.dataset.risk==='offline'&&el('.q-details').open&&el('.q-history').textContent.includes('test-model'),'离线保留统计并提示异常')
      sample(false,64);el('#usage-close').click()
      icon.click()
      const appearance=el('[data-page="appearance"]'),workspace=el('[data-page="workspace"]')
      check(appearance.querySelector('#pick')&&appearance.querySelector('[name=bubble]')&&workspace.querySelector('[name=compact]')&&workspace.querySelector('[name=readTable]')&&workspace.querySelector('[name=statHistory]'),'视觉和阅读设置归属')
      check(el('#provider-form').firstElementChild.id==='provider-account-box'&&el('#model-heading').compareDocumentPosition(el('#native-predictions'))&Node.DOCUMENT_POSITION_FOLLOWING,'账号和优化优先')
      check([...root.querySelectorAll('[data-fold][open]')].map(d=>d.dataset.group).join(',')==='layout-help,reading','默认仅展开布局与阅读')
      check(!drawer.querySelector('details'),'隐藏抽屉不为每个折叠项创建原生影子树')
      const fold=appearance.querySelector('[data-fold]'),trigger=fold.querySelector('.fold-title')
      trigger.focus()
      for(const key of ['Enter',' ']){
        const before=fold.open
        trigger.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))
        check(root.activeElement===trigger&&fold.open!==before&&trigger.ariaExpanded===String(fold.open),'键盘切换折叠状态并保留焦点')
      }
      check(el('[name=fit]').parentElement.hidden&&el('[name=wallpaper]').parentElement.hidden&&el('#original').disabled,'未选取媒体时隐藏无效设置')
      check(root.querySelectorAll('#palette button i').length===4,'四个主题预览')
      opt.custom=true;opt.wallpaper=true;panel.reflect()
      check(!el('[name=fit]').parentElement.hidden&&!el('#original').disabled,'有媒体时可调布局')
      opt.wallpaper=false;panel.reflect()
      check(el('[name=fit]').parentElement.hidden&&!el('[name=wallpaper]').parentElement.hidden,'关闭壁纸保留重开入口')
      opt.custom=false;panel.reflect()
      const folds=[...root.querySelectorAll('article:not(#provider-form) [data-fold]')]
      folds.forEach(d=>d.open=true)
      el('#content').scrollTop=100
      const scroll=el('#content').scrollTop
      el('[data-tab="workspace"]').click();el('[data-tab="appearance"]').click()
      check(scroll>0&&el('#content').scrollTop===scroll&&folds.every(d=>d.open),'滚动与展开状态')
      const longName='long-model-'.repeat(12)
      const serviceForm=el('#provider-form'),badge=el('#route-badge'),custom='保存 · '+'A'.repeat(58)
      const named={displayName:custom,ready:true,saved:true,mainMode:'proxy',model:'demo',ids:['demo'],url:'https://example.org/v1'}
      serviceForm.connect(named,()=>{})
      serviceForm.showRoute('proxy','第三方 API','',named)
      const quotaSource=el('[data-source=proxy]')
      check([badge,el('#mode-proxy'),quotaSource].every(n=>n.textContent===custom),'名称同步到版本栏、主对话和用量来源')
      check(badge.title===custom&&badge.getBoundingClientRect().right<=el('#close').getBoundingClientRect().left,'长名称保留悬停全文和关闭入口')
      check(el('#assistant-service').textContent.includes(custom)&&el('#provider').title.includes(custom)&&el('#provider').title.includes(named.url),'助手名称和真实地址')
      root.host.applyLanguage({mode:'en',system:'en'})
      check(el('#assistant-service').textContent===custom+' · Configured'&&el('#provider').title.includes(custom)&&badge.textContent===custom&&quotaSource.textContent===custom,'切换语言保留原名')
      root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
      for(const [mode,label] of [['waiting','等待重启'],['error','连接异常'],['chatgpt','ChatGPT']]){
        serviceForm.showRoute(mode,label,'',{...named,pending:mode==='waiting'})
        check(badge.textContent===label&&!badge.title&&el('#assistant-service').textContent.includes(custom),'异常与账号优先，助手保留独立服务')
      }
      serviceForm.connect({...named,displayName:''},()=>{})
      serviceForm.showRoute('proxy','第三方 API','',{...named,displayName:''})
      check(badge.textContent==='第三方 API'&&el('#mode-proxy').textContent==='第三方 API'&&!quotaSource.textContent.includes(custom)&&!el('#provider').title.includes(custom),'清空恢复原显示')
      el('#provider-form').connect({mainMode:'proxy',ready:true,saved:true,url:'https://example.org/v1',ids:[longName],model:longName,imports:[{id:'other',name:'custom',url:'https://other.invalid',model:longName}]},()=>{})
      el('#provider-form').renderAccount({signedIn:true,email:longName+'@example.org',matched:true,runningMode:'proxy',mainMode:'proxy'})
      const accountForm=el('#provider-form'),prediction=el('#prediction-status')
      check(workspace.querySelector('[name=dynamicTitles]')&&!workspace.querySelector('#title-search, #title-results'),'工作区保留动态标题，移除历史搜索')
      check(prediction.textContent.includes('无需登录')&&!el('#apiPrediction').checked,'第三方建议默认关闭')
      accountForm.renderAccount({signedIn:true,mainMode:'chatgpt',runningMode:'proxy'})
      check(prediction.textContent.includes('当前仍使用第三方'),'切换尚未生效')
      check(el('#running-route').textContent.includes('第三方 API')&&el('#next-route').innerText.includes('ChatGPT'),'切换前后来源分列')
      accountForm.renderAccount({signedIn:true,pending:true,runningMode:'proxy',mainMode:'proxy',runningModel:'old-model',model:'new-model'})
      check(el('#running-route').textContent.includes('old-model')&&!el('#running-route').textContent.includes('new-model')&&el('#next-route').textContent.includes('new-model'),'不将保存模型误报为运行模型')
      accountForm.renderAccount({signedIn:false,mainMode:'chatgpt',runningMode:'chatgpt'})
      check(prediction.textContent.includes('先登录'),'未登录指引')
      accountForm.renderAccount({signedIn:true,mainMode:'chatgpt',runningMode:'chatgpt'})
      check(prediction.textContent.includes('旧会话')&&!prediction.textContent.includes('已开启'),'账号模式不承诺官方预测可用')
      accountForm.renderAccount({signedIn:true,email:longName+'@example.org',matched:true,runningMode:'proxy',mainMode:'proxy'})
      Object.assign(drawer.style,{top:'0',bottom:'auto',height:'820px'})
      el('#startup-group').hidden=false
      function checkHelp(page){
        const bounds=page.getBoundingClientRect()
        for(const button of page.querySelectorAll('.panel-info')){
          if(!button.getClientRects().length)continue
          const id=button.getAttribute('aria-describedby'),name=[drawer.lang,theme,drawer.offsetWidth,id].join(' ')
          check(button.clientWidth===24&&button.clientHeight===24,name+' 保留完整点击区域')
          const label=button.previousElementSibling,icon=button.querySelector('svg').getBoundingClientRect()
          const hit=button.getBoundingClientRect(),caption=label.getBoundingClientRect()
          const range=document.createRange();range.selectNodeContents(label.firstChild)
          const text=range.getBoundingClientRect()
          check(hit.left>=text.right-0.5&&hit.left-caption.right<=6.5,name+' 图标应紧跟文字且不重叠')
          check(Math.abs(icon.top+icon.height/2-text.top-text.height/2)<=1,name+' 图标与文字垂直居中')
          check(hit.left>=bounds.left&&hit.right<=bounds.right+0.5&&icon.width===15&&icon.height===15,name+' 图标未裁切')
          const row=button.closest('#context-setting,.help-switch,.title,.rc-row,.help-heading,.fold-title')
          for(const control of row.querySelectorAll('select,input,button.link,small')){
            if(!control.clientWidth)continue
            const r=control.getBoundingClientRect()
            check(hit.right<=r.left||r.right<=hit.left||hit.bottom<=r.top||r.bottom<=hit.top,name+' 不覆盖邻近控件 '+control.id)
          }
          if(id==='context-note'){
            const field=el('#context-turns'),value=field.value
            check(field.labels[0]===label,name+' 关联下拉框')
            button.click();check(el('#context-note').matches(':popover-open')&&field.value===value,name+' 点击只展开帮助')
            button.click()
          }
        }
      }
      const picker=el('#language'),host=$('#cp-dock')
      check(picker.closest('article')===appearance&&picker.disabled,'外观页语言入口')
      let requested
      host.connectLanguage(mode=>requested=mode)
      const change=async mode=>{
        picker.value=mode;picker.dispatchEvent(new Event('change',{bubbles:true}));await Promise.resolve()
        check(requested===mode,'请求保存语言')
      }
      const originalName=el('#provider-name').value
      el('#provider-name').value='草稿 · Save'
      await change('en')
      check(el('#content').scrollTop===scroll&&folds.every(d=>d.open),'语言切换保留滚动和展开')
      check(el('#provider-name').value==='草稿 · Save'&&el('#provider-name').placeholder==='Optional','草稿保留')
      el('#provider-name').value=originalName
      check(el('nav').innerText.replace(/\\s+/g,' ')==='Theme Workspace Accounts AI Tools','英文标签 '+el('nav').innerText)
      for(theme of ['obsidian','crystal']){
        panel.reflect();await Promise.resolve()
        for(const w of [320,360,380,406,560]){
          drawer.style.width=w+'px'
          for(const tab of root.querySelectorAll('nav button')){
            tab.click();await Promise.resolve()
            const name=tab.textContent+' '+w
            for(const item of root.querySelectorAll('nav,header,footer,#content,.config-bar,button')){
              if(item.clientWidth)check(item.scrollWidth<=item.clientWidth+1,name+' overflow '+(item.id||item.tagName)+' '+item.scrollWidth+'/'+item.clientWidth)
            }
            const article=el('article:not([hidden])')
            checkHelp(article)
            for(const field of article.querySelectorAll('select')){
              if(!field.clientWidth)continue
              check(getComputedStyle(field).gridArea===getComputedStyle(field.parentElement,'::after').gridArea,'arrow '+field.id)
              if(['provider-model','model','imported-route'].includes(field.id))continue
              const ctx=document.createElement('canvas').getContext('2d');ctx.font=getComputedStyle(field).font
              for(const option of field.options)check(ctx.measureText(option.text).width<=field.clientWidth-48,name+' clipped '+option.text+' '+field.clientWidth)
            }
            const text=article.innerText.replace('界面语言 / Language','').replaceAll('简体中文','')
            check(!/[一-鿿]/.test(text),name+' untranslated '+text.match(/.{0,12}[一-鿿].{0,30}/)?.[0])
          }
        }
      }
      host.applyLanguage({mode:'system',system:'en'})
      check(drawer.lang==='en'&&picker.value==='system','跟随英文')
      host.applyLanguage({mode:'system',system:'zh-CN'})
      check(drawer.lang==='zh-CN'&&el('nav button').textContent==='外观','自动变更')
      await change('en');host.applyLanguage({mode:'zh-CN',system:'en',ok:false})
      check(!el('#language-error').hidden&&drawer.lang==='zh-CN','写入失败回退')
      host.applyLanguage({mode:'zh-CN',system:'en'})
      el('[data-tab=appearance]').click()
      for(theme of ['crystal','alabaster','warm','obsidian','crystal']){
        panel.reflect()
        const light=['crystal','alabaster'].includes(theme)
        check(styleOf('#drawer').colorScheme===(light?'light':'dark'),theme+' 面板模式')
        check((styleOf('#drawer').backgroundColor==='rgb(255, 255, 255)')===light,theme+' 面板背景')
        for(const w of [320,360,380,406,560]){
          drawer.style.width=w+'px'
          check(drawer.offsetWidth===w&&el('header').offsetHeight===56&&el('nav').offsetHeight===36&&el('footer').offsetHeight===44,theme+w+' 固定区尺寸')
          check(el('#close').getBoundingClientRect().right<=drawer.getBoundingClientRect().right,theme+w+' 关闭按钮')
          for(const [i,tab] of root.querySelectorAll('nav button').entries()){
            tab.click()
            check(el('footer').firstElementChild===el('#reset')&&el('#reset').offsetWidth&&el('#reset svg[aria-hidden=true]'),tab.dataset.tab+' 页脚左侧恢复默认')
            check(styleOf('#reset').color===styleOf('#about').color,theme+' 页脚按钮同色')
            const content=el('#content')
            check(!root.querySelectorAll('article')[i].hidden&&content.scrollWidth<=content.clientWidth,theme+w+' '+tab.textContent+' 溢出')
            const article=root.querySelectorAll('article')[i],tips=article.querySelectorAll('.panel-info')
            checkHelp(article)
            check(tips.length>0&&[...tips].every(b=>b.nextElementSibling.id===b.getAttribute('aria-describedby')&&!b.nextElementSibling.offsetHeight),tab.dataset.tab+' 说明默认隐藏并关联控件')
            const first=tips[0],height=article.offsetHeight
            first.click()
            const tip=first.nextElementSibling,rect=tip.getBoundingClientRect()
            check(tip.matches(':popover-open')&&article.offsetHeight===height&&rect.left>=8&&rect.right<=innerWidth-8&&rect.bottom<=innerHeight-8,tab.dataset.tab+' 提示浮层不占位、不越界 '+w+JSON.stringify([tip.matches(':popover-open'),height,article.offsetHeight,rect.left,rect.right,rect.bottom,innerHeight,first.disabled,innerWidth]))
            first.click()
            if(tab.dataset.tab==='account'){
              const bar=el('#account-bar')
              check(el('#api-config').contains(bar)&&bar.contains(el('#provider-save'))&&bar.scrollWidth<=bar.clientWidth,'保存按钮只属于 API 配置 '+w)
              el('#provider-save').scrollIntoView({block:'nearest'})
              const rect=el('#provider-save').getBoundingClientRect()
              check(rect.top>=content.getBoundingClientRect().top-1&&rect.bottom<=content.getBoundingClientRect().bottom+1,'API 操作可达 '+w)
              content.scrollTop=0
            }
            if(tab.dataset.tab==='assistant'){
              const field=el('#context-turns')
              check(field.offsetHeight===34&&el('#model').offsetHeight===34&&content.scrollWidth<=content.clientWidth,'优化设置尺寸')
              if(w===406)check(field.getBoundingClientRect().bottom<=content.getBoundingClientRect().bottom,'优化控件应在首屏')
            }
            for(const field of root.querySelectorAll('article:not([hidden]) :is(select,#provider-url,#provider-key,#provider-save,#edit-mode)')){
              if(field.closest('[hidden]'))continue
              if(field.matches('select')){
                const style=getComputedStyle(field),arrow=getComputedStyle(field.parentElement,'::after')
                check(style.appearance==='none'&&style.paddingLeft==='12px'&&style.paddingRight==='36px'&&style.textOverflow==='ellipsis',field.id+' 文字留白')
                check(arrow.width==='10px'&&arrow.height==='6px'&&arrow.marginRight==='12px'&&arrow.maskImage!=='none'&&arrow.pointerEvents==='none','下拉箭头')
                check(arrow.gridArea===style.gridArea&&arrow.alignSelf==='center'&&style.gridRowStart===(w<380?'2':'1')&&field.offsetWidth>120,'下拉框同格居中')
                check(arrow.backgroundColor===styleOf('header small').color,'箭头主题色')
              }
              check(field.offsetHeight===34&&getComputedStyle(field).fontSize==='13px',field.id+' 尺寸')
            }
          }
        }
        check(el('#model').title===longName,'长模型名提示')
        if(light){
          check(styleOf('nav button[aria-pressed=true]').color==='rgb(35, 86, 149)','导航选中态')
          check(styleOf('header small').color==='rgb(82, 96, 120)','版本文字')
        }
      }
      root.querySelector('[data-tab="account"]').click()
      panel.showWriting();check(!el('#writing').hidden&&el('#assistant-service').textContent.includes('已配置'),'AI 助手服务状态')
      check(el('#model-source').textContent.includes('example.org')&&el('#model-source').textContent.includes('计费'),'展示服务商主机和计费来源')
      el('#optimize').click();check(!el('#model').offsetHeight&&el('#native-predictions').offsetHeight,'关闭优化仍可设置预测')
      el('#optimize').click();check(el('#model').offsetHeight&&el('#projectOn').checked&&el('#roleOn').checked,'重新打开优化设置')
      const info=el('#writing .panel-info'),help=el('#optimize-note'),bodyHeight=el('#writing').offsetHeight
      check(root.querySelectorAll('#writing .panel-info').length===4&&!help.offsetHeight&&!prediction.offsetHeight,'常规提示默认不占空间')
      info.dispatchEvent(new FocusEvent('focus'));check(help.matches(':popover-open')&&help.textContent.includes('可能计费')&&bodyHeight===el('#writing').offsetHeight,'聚焦提示不改变布局')
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}))
      check(!help.matches(':popover-open')&&!drawer.hidden,'Esc 优先关闭提示')
      const apiInfo=el('[aria-describedby="api-help"]'),enabled=el('#apiPrediction').checked
      apiInfo.click();check(el('#api-help').matches(':popover-open')&&el('#apiPrediction').checked===enabled,'点击提示不切换开关')
      apiInfo.click();check(!el('#api-help').matches(':popover-open'),'再次点击收起')
      el('#apiPrediction').click()
      check(!el('#prediction-confirm').hidden&&root.activeElement===el('#prediction-cancel'),'面板内确认默认聚焦取消')
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}))
      check(el('#prediction-confirm').hidden&&!drawer.hidden&&root.activeElement===el('#apiPrediction')&&!el('#apiPrediction').checked,'Esc 取消并返回开关')
      el('#apiPrediction').click();el('#close').click();panel.showWriting()
      check(el('#prediction-confirm').hidden&&!el('#apiPrediction').checked,'关闭后不保留待确认状态')
      el('#apiPrediction').click()
      el('#prediction-account').click();check(el('#prediction-confirm').hidden,'切页取消待确认状态')
      panel.showWriting();info.click()
      el('#prediction-account').click();check(!accountForm.hidden&&el('#mode-confirm').hidden&&!help.matches(':popover-open'),'切页收起提示并定位主对话模式')
      panel.showWriting();el('#provider').click()
      const form=root.querySelector('#provider-form')
      check(!form.hidden&&!form.querySelector('#provider-official')&&!form.querySelector('#provider-url').readOnly&&root.querySelector('#upgrade'),'第三方 API 地址可编辑且保留升级入口')
      let action
      form.connect({mainMode:'proxy',ready:true,chatGPT:true,version:'initial',proxy:true,mode:'legacy',saved:true,url:'https://example.org/v1',ids:['a','b'],model:'b'},payload=>{action=payload})
      check(el('#imported-row').hidden,'没有其他迁移连接时隐藏选择器')
      const pass=form.querySelector('#provider-key')
      check(pass.type==='password'&&!pass.disabled&&!pass.readOnly&&!pass.value&&form.querySelector('#provider-model').value==='b','预填模型，不回显密钥')
      check(el('#provider-save').disabled&&!el('#provider-probe').disabled&&form.querySelector('#provider-refresh').offsetWidth,'未修改时禁用保存，可直接测试')
      const view=form.querySelector('#provider-view'),copy=form.querySelector('#provider-copy')
      const press=button=>button.onclick({isTrusted:true})
      {
        const diagnostics=el('#diagnose'),test=el('#diagnostic-test'),copy=el('#diagnostic-copy')
        press(diagnostics)
        check(action.kind==='diagnose'&&!('key' in action)&&diagnostics.disabled,'诊断只提交本地检查动作')
        const data={running:'https://example.org/v1 · b',saved:'https://example.org/v1 · b',consistency:'一致',global:'未发现冲突',canTest:true,report:'配置一致'}
        form.receive(action.id,{diagnostic:data})
        check(!el('#diagnostic').hidden&&el('#diagnostic-running').textContent===data.running&&!test.disabled,'诊断结果')
        const old=window.confirm
        window.confirm=()=>false;press(test);check(action.kind==='diagnose','取消不产生计费请求')
        window.confirm=()=>true;press(test);window.confirm=old
        check(action.kind==='diagnoseTest'&&!('url' in action)&&test.disabled,'仅测试保存版本')
        form.receive(action.id,{diagnostic:{...data,connection:'连接正常'}})
        let text
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>{text=v}}})
        await press(copy);check(text==='配置一致\\n连接 连接正常','只复制脱敏报告')
        Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error()}}})
        await press(copy);check(el('#diagnostic-status').textContent.includes('复制失败'),'剪贴板失败')
        delete navigator.clipboard
        press(el('#diagnostic-refresh'));form.receive(action.id,{diagnostic:{...data,canTest:false,consistency:'不一致'}})
        check(test.disabled&&!el('#diagnostic-connection').textContent.includes('连接正常'),'更新后撤销旧测试结果')
        press(diagnostics);check(el('#diagnostic').hidden,'收起诊断')
      }
      const selectModel=value=>{el('#provider-model').value=value;el('#provider-model').onchange()}
      selectModel('a');check(!el('#provider-save').disabled,'修改后可以保存')
      el('#provider-save').focus();check(root.activeElement===el('#provider-save'),'API 保存可通过键盘聚焦')
      const restart=el('#provider-restart'),beforeRestart=restart.checked
      restart.checked=!beforeRestart;restart.onchange({isTrusted:true})
      el('#provider-cancel').click();check(el('#provider-model').value==='b'&&el('#provider-save').disabled&&restart.checked!==beforeRestart,'取消 API 修改保留独立的重启偏好')
      restart.checked=beforeRestart;restart.onchange({isTrusted:true})
      selectModel('a');el('[data-tab="assistant"]').click();check(el('#leave-config').open,'账号离开保护')
      press(el('#save-changes'));check(action.kind==='save'&&!form.hidden,'保存完成前不离开')
      form.receive(action.id,{error:'保存失败'});check(!form.hidden&&el('#provider-model').value==='a'&&!el('#provider-save').disabled,'失败保留草稿')
      el('[data-tab="assistant"]').click();press(el('#save-changes'))
      form.receive(action.id,{saved:true,state:{mainMode:'proxy',ready:true,saved:true,version:'changed',url:'https://example.org/v1',ids:['a','b'],model:'a'}})
      check(!el('#writing').hidden&&!el('#assistant-bar')&&!el('#assistant-save')&&!el('#assistant-cancel'),'助手无页面保存操作')
      el('#roleOn').click();el('#close').click();check(!el('#leave-config').open&&drawer.hidden,'助手关闭无需二次保存')
      panel.showWriting();el('#provider').click()
      check(!form.hidden&&!el('#roleOn').checked&&!el('#leave-config').open,'助手设置即时保存并直接切页')
      form.connect({mainMode:'proxy',ready:true,chatGPT:true,version:'initial',saved:true,url:'https://example.org/v1',ids:['a','b'],model:'b'},payload=>{action=payload})
      action=null
      check(pass.placeholder==='********'&&!copy.disabled&&!view.disabled,'已保存密钥默认隐藏')
      view.click()
      check(!action,'忽略合成点击')
      press(view)
      check(action.kind==='reveal'&&!action.key,'按需查看')
      form.receive(action.id,{revealed:'demo-key'})
      check(pass.type==='text'&&view.title==='隐藏密钥'&&pass.value==='demo-key','查看已保存密钥')
      press(copy)
      check(action.kind==='copy'&&!action.key,'复制已保存密钥不回传明文')
      form.receive(action.id,{notice:'已复制'})
      press(view)
      check(pass.type==='password'&&!pass.value,'隐藏并清空已保存明文')
      const probe=el('#provider-probe'),originalConfirm=window.confirm
      window.confirm=()=>{throw Error('测试不应弹窗')}
      probe.onclick({isTrusted:true,currentTarget:probe})
      check(action.kind==='probe'&&probe.disabled&&probe.textContent==='测试中…','直接测试')
      form.receive(action.id,{error:'连接测试超时'})
      form.probeState(action.id,null)
      const complete=(status,hostId='local')=>window.dispatchEvent(new MessageEvent('message',{source:window,data:{type:'mcp-notification',hostId,method:'turn/completed',params:{threadId:'thread',turn:{status}}}}))
      complete('failed');complete('interrupted');complete('completed','remote')
      check(!form.takeCompleted().length,'忽略失败、中断与远端')
      complete('completed');check(form.takeCompleted()[0]==='thread'&&!form.takeCompleted().length,'仅消费一次成功事件')
      form.probeState(null,'连接测试超时')
      check(el('#dev-notice').textContent.includes('已恢复')&&!el('#dev-notice').classList.contains('provider-error'),'连接已恢复')
      let testCall
      el('#writing').connectAssistant(payload=>{testCall=payload})
      el('#test').onclick({isTrusted:true})
      check(testCall?.kind==='test','辅助模型直接测试')
      el('#writing').receive(testCall.id,{tested:true})
      window.confirm=originalConfirm
      const box=pass.getBoundingClientRect(),eye=view.getBoundingClientRect(),duplicate=copy.getBoundingClientRect()
      check(!form.querySelector('#provider-edit')&&view.querySelector('svg')&&copy.querySelector('svg')&&!view.textContent.trim()&&!copy.textContent.trim(),'仅显示查看与复制图标')
      for(const field of form.querySelectorAll('#provider-url,#provider-model')){
        const rect=field.getBoundingClientRect()
        check(rect.left===box.left&&rect.right===box.right,'代理地址、API Key 和默认模型左右对齐')
      }
      check(eye.left>box.left&&eye.right<=duplicate.left&&duplicate.right<=box.right&&eye.top>=box.top&&duplicate.bottom<=box.bottom,'图标位于输入框内右侧')
      pass.value='draft-key'
      pass.oninput({isTrusted:true})
      press(view)
      check(pass.type==='text'&&!pass.readOnly,'查看新密钥')
      const confirmLeave=window.confirm;window.confirm=()=>false
      check(panel.showWriting()===false&&!form.hidden&&pass.value==='draft-key','跳转助手时保护未保存配置')
      check(el('#leave-config').open&&el('#save-changes').disabled,'配置不完整时禁止提交')
      el('#keep-editing').click()
      window.confirm=confirmLeave
      if(pass.type==='text')press(view)
      press(copy)
      check(action.key==='draft-key'&&pass.type==='password','隐藏状态复制新密钥')
      form.receive(action.id,{notice:'已复制'})
      pass.value=''
      pass.oninput({isTrusted:true})
      check(pass.placeholder==='********'&&!view.disabled&&view.title==='查看密钥','清空草稿恢复原密钥')
      press(view)
      root.querySelector('[data-tab="appearance"]').click()
      form.receive(action.id,{revealed:'demo-key'})
      root.querySelector('[data-tab="account"]').click()
      check(!pass.value&&pass.type==='password','离开面板后丢弃迟到的明文')
      const official=form.querySelector('#mode-chatgpt'),proxy=form.querySelector('#mode-proxy'),prompt=form.querySelector('#mode-confirm')
      check(!form.querySelector('#provider-detach')&&proxy.ariaChecked==='true'&&prompt.hidden,'显示当前选择且移除解除绑定')
      press(official);check(!prompt.hidden&&action.kind!=='chatgpt','切换需确认')
      press(form.querySelector('#mode-cancel'));check(prompt.hidden&&proxy.ariaChecked==='true','取消保留原模式')
      press(official)
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
      check(prompt.hidden&&!drawer.hidden&&root.activeElement===official,'Esc 只取消切换并恢复焦点')
      press(official);press(form.querySelector('#mode-apply'))
      check(action.kind==='chatgpt'&&action.version==='initial'&&!action.key&&!action.url,'只切换模式')
      form.receive(action.id,{saved:true,state:{mainMode:'chatgpt',version:'second',ready:true,saved:true,ids:['a','b'],url:'https://example.org/v1',model:'b'}})
      check(official.ariaChecked==='true'&&prompt.hidden&&!pass.value&&pass.placeholder==='********'&&form.querySelector('#provider-model').value==='b','账号模式保留辅助 API')
      press(proxy);check(prompt.textContent.includes('example.org')&&prompt.textContent.includes('第三方计费'),'显示切换目标与费用')
      press(form.querySelector('#mode-apply'));check(action.kind==='proxy'&&action.version==='second','切回第三方 API')
      form.receive(action.id,{error:'配置已变化'});check(official.ariaChecked==='true','失败不切换')
      check(!form.querySelector('[data-fold]').open&&form.querySelector('#dev-gate').offsetWidth===0&&!form.querySelector('#prediction-switch'),'默认隐藏诊断')
      icon.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true}))
      icon.click()
      check(drawer.hidden&&icon.ariaExpanded==='false'&&!root.styleSheets.length,'再次点击关闭并移除闲置样式')
      window.dispatchEvent(new KeyboardEvent('keydown',{altKey:true,shiftKey:true,code:'KeyP'}))
      check(!drawer.hidden,'快捷键')
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
      check(drawer.hidden,'Esc')
      $('header').hidden=true;$('header').style.display='none';panel.place()
      check(!entry.isConnected&&!fallback.hidden,'隐藏回退')
      fallback.click();check(!drawer.hidden,'回退入口');root.querySelector('#close').click()
      $('header').outerHTML='<header><button data-app-shell-workspace-layout-toggle="main">侧栏</button></header>'
      panel.place();panel.place()
      check(entry.isConnected&&entry.nextElementSibling===$('header button')&&document.querySelectorAll('#cp-header-entry').length===1,'重挂载')
      $('header').remove();panel.place()
      check(!entry.isConnected&&!fallback.hidden&&$('textarea').value==='草稿','保留草稿')
      const stats=el('[data-group=stats]')
      stats.open=false;stats.open=true
      check(stats.querySelector('.fold-title').getAttribute('aria-expanded')==='true','折叠状态可访问')
      controller.abort()
      check(!$('#luma-usage-entry')&&native.offsetWidth,'移除增强后恢复原生用量')
      const remount=new AbortController()
      await mount({development:true,defaults,opt,apply:()=>{},activeTheme:()=>theme,css:'',signal:remount.signal})
      check($('#cp-dock').shadowRoot.querySelector('[data-group=stats]').open,'重挂后保留统计展开偏好')
      remount.abort()
      check(!$('#cp-dock')&&!$('#cp-header-entry'),'卸载')
      $('output').textContent='pass'
    })().catch(e=>document.querySelector('output').textContent=e.message)
    </script>`)
    for(const size of ['1100,900','600,600']){
      const html=execFileSync(chrome,['--headless','--window-size='+size,'--no-first-run','--disable-background-networking',
        '--user-data-dir='+join(dir,'profile-'+size),'--dump-dom',pathToFileURL(file).href],
        {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
      assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('登录页独立挂载登录与第三方 API入口，进入主界面后重挂完整面板',{skip:!existsSync(chrome)},async()=>{
  const {ensureVisual,removeVisual}=await import('../theme/bridge.mjs')
  let status,payload
  await ensureVisual({evaluate:async code=>{
    if(!status){status=code;return 'mount'}
    payload=code.replace("location.href!=='app://-/index.html'","location.protocol!=='file:'")
    return '登录前设置'
  }})
  const dir=mkdtempSync(join(tmpdir(),'luma-login-'))
  try{
    const file=join(dir,'login.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><body><div id="root"><h1>登录 ChatGPT</h1><button>继续登录</button></div><output></output><script>
    (async()=>{
      const check=(ok,msg)=>{if(!ok)throw Error(msg)}
      const status=()=>${status}
      check(status()==='mount','登录页应触发挂载')
      const result=await ${payload.replaceAll('</script>','<\\/script>')}
      check(result==='登录前设置'&&status()===result,'仅挂载一次')
      const root=document.querySelector('#cp-dock').shadowRoot
      const revision=root.host.dataset.lumaVisual
      check(revision?.length===64,'记录当前脚本指纹')
      delete root.host.dataset.lumaVisual
      check(status()==='mount','无标记旧版必须重新加载')
      root.host.dataset.lumaVisual='previous'
      check(status()==='mount','同版本不同脚本必须重新加载')
      root.host.dataset.lumaVisual=revision
      check(status()===result,'相同脚本不重复挂载')
      const button=root.querySelector('#prism')
      const entryLabel=root.host.lang==='en'?'Sign-in and third-party API':'登录与第三方 API'
      check(button.offsetWidth&&button.textContent.includes(entryLabel)&&!document.querySelector('#cp-world'),'入口可见，未注入工作区主题')
      button.click()
      const form=root.querySelector('#provider-form')
      let action
      form.connect({proxy:true,url:'https://example.org/v1',ids:[],saved:false,mode:'official'},p=>action=p)
      const login=root.querySelector('#provider-account')
      login.dataset.action='login'
      check(login.offsetWidth&&!login.disabled&&root.querySelector('#provider-key').offsetWidth,'登录与首次配置可用')
      login.onclick({isTrusted:true})
      check(action.kind==='login'&&action.restart===true,'登录默认自动重启')
      root.querySelector('#close').click()
      window.dispatchEvent(new KeyboardEvent('keydown',{altKey:true,shiftKey:true,code:'KeyP'}))
      check(!root.querySelector('#drawer').hidden&&!form.hidden,'快捷键直达代理')
      document.querySelector('#root').innerHTML='<main data-app-shell-main-surface></main>'
      check(status()==='mount','主界面触发重新加载')
      ;${removeVisual};
      check(!document.querySelector('#cp-dock'),'清理登录页入口')
      document.querySelector('output').textContent='pass'
    })().catch(e=>document.querySelector('output').textContent=e.message)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:8000000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('账号卡片渲染四种状态，邮箱只作为文本写入',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-account-card-'))
  try{
    const file=join(dir,'card.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>${read('theme.css')}</style><body>
    <button data-sidebar-destination="builtin:orbit:account">dot</button>
    <button data-sidebar-destination="builtin:dot-hub">Team dots</button>
    <div data-dot-sidebar>dot</div><button data-sidebar-destination="builtin:space">资料空间</button>
    <button data-sidebar-archive-thread-id="thread">Dot</button>
    <header data-app-shell-focus-area="main"><div data-control-group><button data-app-shell-workspace-layout-toggle="main">侧栏</button></div></header>
    <output></output><script>
    ${read('thread-width.js')}
    ${read('panel-help.js')}
    ${read('performance.js')}
    ${quotaForecast.toString()}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
    const lumaLanguage={mode:'zh-CN',system:'zh-CN'}
    ${languageScript()}
    const mount=${read('panel.js')}
    ;(async()=>{
      const check=(ok,msg)=>{if(!ok)throw Error(msg)}
      const controller=new AbortController()
      const defaults={wideThread:false,width:406,enabled:false}
      await mount({development:true,defaults,opt:{...defaults,version:'v1.2.3'},apply:()=>{},activeTheme:()=>'crystal',css:${JSON.stringify(read('panel.css'))},signal:controller.signal})
      const root=document.querySelector('#cp-dock').shadowRoot
      root.querySelector('[data-tab="account"]').click()
      const form=root.querySelector('#provider-form'),$=s=>form.querySelector(s)
      const checkDot=hidden=>{
        for(const node of document.querySelectorAll('[data-sidebar-destination],[data-dot-sidebar],[data-sidebar-archive-thread-id]')){
          const dot=node.matches('[data-dot-sidebar],[data-sidebar-destination^="builtin:orbit"],[data-sidebar-destination="builtin:dot-hub"]')
          check((getComputedStyle(node).display==='none')===(hidden&&dot),'Dot 屏蔽范围 '+node.textContent)
        }
      }
      checkDot(false)
      check(typeof form.renderAccount==='function','账号渲染接口')
      form.renderAccount({signedIn:true,matched:true,mainMode:'chatgpt',runningMode:'chatgpt',email:'lin.ke@example.com',name:'林可',plan:'pro'})
      checkDot(true)
      check($('#account-title').textContent==='lin.ke@example.com'&&$('#account-pill').textContent==='已匹配'&&!$('#account-pill').classList.contains('warn')&&$('#account-meta').textContent==='林可 · Pro 订阅'&&!$('#account-sub').hidden&&$('#account-hint').hidden&&$('#running-route').textContent==='当前使用 · ChatGPT 账号 · 账号额度'&&$('#next-route').hidden&&$('#provider-account').textContent==='退出登录'&&$('#provider-account').dataset.action==='logout'&&!$('#provider-account').classList.contains('accent')&&!$('#account-avatar').classList.contains('muted'),'已匹配')
      form.renderAccount({signedIn:true,matched:false,mainMode:'chatgpt',runningMode:'chatgpt',email:'lin.ke@example.com',name:'林可',plan:'pro'})
      checkDot(true)
      check($('#account-pill').textContent==='待同步'&&$('#account-pill').classList.contains('warn')&&$('#account-hint').classList.contains('chip')&&$('#account-hint').classList.contains('warn')&&$('#account-hint').textContent==='客户端会话尚未同步到该账号，重启客户端后生效。','待同步')
      form.renderAccount({signedIn:true,matched:true,mainMode:'proxy',runningMode:'proxy',model:'deepseek-flash',email:'lin.ke@example.com',name:'林可',plan:'pro'})
      checkDot(true)
      check($('#account-pill').textContent==='已匹配'&&$('#account-hint').hidden&&$('#running-route').textContent==='当前使用 · 第三方 API · 服务商计费\\ndeepseek-flash','第三方 API')
      form.renderAccount({signedIn:false})
      checkDot(false)
      check($('#account-title').textContent==='未登录 ChatGPT 账号'&&$('#account-sub').hidden&&$('#provider-account').textContent==='设备码登录'&&$('#provider-account').dataset.action==='login'&&$('#provider-account').classList.contains('accent')&&$('#account-avatar').classList.contains('muted')&&$('#account-hint').textContent==='登录后可在「主对话模式」选择 ChatGPT 账号。','未登录')
      form.renderAccount({signedIn:true,matched:true,mainMode:'chatgpt',runningMode:'chatgpt',email:'<img src=x onerror=alert(1)>',name:'',plan:''})
      checkDot(true)
      check($('#account-title').textContent==='<img src=x onerror=alert(1)>'&&$('#account-title').children.length===0&&$('#account-meta').hidden&&$('#account-hint').hidden&&$('#running-route').textContent==='当前使用 · ChatGPT 账号 · 账号额度'&&$('#next-route').hidden,'以文本渲染')
      const side=document.createElement('aside')
      side.className='app-shell-left-panel'
      side.innerHTML='<div class="h-toolbar"><div class="sidebar-item"><button aria-label="tools" data-block></button><button aria-label="Account" title="Account" aria-haspopup="menu" data-block><span class="text-start">Account</span></button></div></div>'
      document.body.append(side)
      let account=side.querySelector('[aria-haspopup]'),clicks=0
      account.onclick=()=>clicks++
      const session={signedIn:false,mainMode:'proxy',runningMode:'proxy'}
      const configure=(displayName,ready=true)=>{
        form.connect({mainMode:'proxy',ready,saved:ready,displayName,url:'https://example.org/v1',ids:['demo'],model:'demo'},()=>{})
        form.renderAccount(session)
      }
      const native=()=>account.title==='Account'&&!account.hasAttribute('data-luma-profile')&&getComputedStyle(account.firstChild).display!=='none'
      configure('alpha',false)
      check(native(),'未配置时保留原生账号')
      account.focus()
      configure('alpha')
      account.click()
      check(clicks===1&&document.activeElement===account&&account.title==='alpha'&&getComputedStyle(account,'::before').content==='"A"'&&getComputedStyle(account,'::after').content==='"alpha"'&&getComputedStyle(account.firstChild).display==='none','保留账号菜单、焦点并显示名称和头像')
      configure('云端')
      check(account.dataset.lumaInitial==='云'&&account.title==='云端','改名同步')
      form.renderAccount({...session,pending:true,runningDisplayName:'old'})
      check(account.title==='old','重启前保留运行中的名称')
      for(const change of [{signedIn:true},{signedIn:undefined},{error:'unknown'},{runningMode:'native'}]){
        form.renderAccount(session)
        form.renderAccount({...session,...change})
        check(native(),'登录或状态不明确时恢复原生账号')
      }
      configure('')
      check(account.title==='第三方 API','未命名时的默认名称')
      root.host.applyLanguage({mode:'en',system:'en'})
      check(account.title==='Third-party API','默认名称跟随英文')
      root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
      const previous=account
      account=document.createElement('button')
      account.innerHTML='<span class="sidebar-footer-label">Account</span>'
      previous.replaceWith(account)
      window.dispatchEvent(new Event('resize'))
      check(previous.title==='Account'&&account.title==='第三方 API','侧栏重建后重新绑定')
      controller.abort()
      check(!account.hasAttribute('title')&&!account.hasAttribute('data-luma-profile'),'卸载恢复原生账号')
      checkDot(false)
      document.querySelector('output').textContent='pass'
    })().catch(e=>document.querySelector('output').textContent=e.message)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
