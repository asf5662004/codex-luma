// Serialized into the isolated panel fixture. Measure rendered boxes after each language change.
export async function checkLayout(root,scene){
  const q=s=>root.querySelector(s),settings=q('#drawer'),popup=q('#usage-popup'),errors=new Set()
  const visible=el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden'
  const name=el=>el.id||el.className||el.innerText?.slice(0,20)||el.tagName
  for(const mode of ['zh-CN','en','expanded']){
    if(mode==='expanded'){
      root.host.applyLanguage({mode:'zh-CN',system:'zh-CN'})
      if(!q('.q-outlook').textContent.includes(scene.adaptive?'按综合速度，重置时预计剩余 61.4%':'按周期均速，预计提前 9 小时 22 分钟 耗尽'))throw Error('切回中文后预测错误 '+q('.q-outlook').textContent)
      // Expand the resources before rendering so live messages and rerenders are stressed too.
      for(const dictionary of [lumaStrings,englishTabs])for(const [key,value] of Object.entries(dictionary)){
        dictionary[key]=value.replace(/\{[^}]+\}|[a-z]+/gi,w=>w.startsWith('{')?w:w+w.slice(0,Math.round(w.length*.4)))
      }
    }
    root.host.applyLanguage({mode:mode==='zh-CN'?mode:'en',system:'zh-CN'})
    await Promise.resolve()
    if(mode==='en'){
      const page=q('#reset-calendar')
      let pending
      page.connectQuota(({id})=>{pending=id})
      q('#quota-refresh').click();await Promise.resolve()
      if(!pending||!q('#quota-refresh').disabled||/[一-鿿]/.test(q('#quota-status').textContent))throw Error('查询中状态异常')
      page.receiveQuota(pending,{error:'查询超时，请重试。',code:'timeout'});await Promise.resolve()
      if(q('#quota-refresh').disabled||!q('#quota-status').textContent.includes('timed out')||/[一-鿿]/.test(q('#quota-status').textContent))throw Error('重试状态 '+q('#quota-status').textContent)
      page.connectQuota(scene.quotaReply)
      q('#quota-refresh').click();await Promise.resolve()
      if(!q('.q-outlook')||q('#quota-status').textContent)throw Error('重试后预测未恢复')
      // Include collapsed sections, help text and accessibility labels in this synthetic fixture.
      for(const el of root.querySelectorAll('#drawer *,#usage-popup *')){
        if(el.closest('pre,[translate=no]'))continue
        const values=[...el.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.data)
        for(const attr of languageAttributes)values.push(el.getAttribute(attr))
        for(const value of values)if(/[一-鿿]/.test(value))errors.add((el.id||el.tagName)+' '+value.trim().slice(0,85))
      }
    }
    for(const width of [320,360,380,406,560]){
      q('#prism').click()
      for(const tab of [...root.querySelectorAll('nav button'),document.querySelector('#luma-usage-entry')]){
        const calendar=tab.id==='luma-usage-entry',drawer=calendar?popup:settings
        drawer.style.width=width+'px'
        tab.click();await Promise.resolve()
        const fail=msg=>errors.add(mode+' '+tab.dataset.tab+' '+width+' '+msg)
        if(tab.dataset.tab==='assistant'){
          if(!q('#apiPrediction').checked){
            q('#apiPrediction').click()
            if(!visible(q('#prediction-confirm')))fail('第三方预测确认不可见')
            q('#prediction-enable').onclick({isTrusted:true})
          }
          await Promise.resolve()
          if(!visible(q('#prediction-model')))fail('预测模型不可见')
          q('#catchUp').click();await Promise.resolve()
          if(!visible(q('#prediction-confirm'))||q('#catchUp').checked)fail('补充预测未等待确认')
        }
        if(calendar){
          q('.q-details').open=false
          if(scene.adaptive)q(".q-history").open=false
          const geometry=()=>[q('.q-window').offsetHeight,q('#rc-calendar').getBoundingClientRect().top].join('/')
          const before=geometry()
          if(visible(q('.q-events')))fail('近期预警在收起时占用空间')
          q('[data-source=official]').click();await Promise.resolve()
          if(geometry()!==before)fail('切换至无近期预警的账号后卡片或日历移位')
          q('[data-source=proxy]').click();await Promise.resolve()
          if(geometry()!==before)fail('切回有近期预警的账号后卡片或日历移位')
          q('#quota-config').click();await Promise.resolve()
          if(!visible(q('#q-alias-input'))||q('#q-alias').scrollWidth>q('#q-alias').clientWidth+1)fail('账号备注输入框不可用或溢出')
          q('#quota-config').click()
          q('#rc-grid i.rc-expiry').closest('button').click();await Promise.resolve()
          if(!visible(q('#rc-selection .rc-expiry'))||!visible(q('#rc-selection .rc-sub')))fail('订阅到期与同日重置未并列展示')
          q('.q-details').open=true
          if(scene.adaptive)q('.q-history').open=true
          const body=q('#reset-calendar'),switcher=q('.q-sources'),top=switcher.getBoundingClientRect().top
          body.scrollTop=body.scrollHeight
          if(switcher.getBoundingClientRect().top!==top||switcher.getBoundingClientRect().bottom>body.getBoundingClientRect().top+1)fail('来源切换栏被滚动或遮挡')
          body.scrollTop=0
        }
        if(mode==='expanded'&&calendar&&q('.q-outlook').textContent.includes(scene.adaptive?'left at reset':'before reset'))fail('未加长预测文案')
        if(drawer.offsetWidth!==width)fail('width '+width)
        if(mode==='en'){
          const text=drawer.innerText.replace('界面语言 / Language','').replaceAll('简体中文','')
          const leak=text.match(/.{0,12}[一-鿿].{0,18}/)
          if(leak)fail('漏译 '+leak[0])
          if(calendar&&!q('.q-outlook').textContent.includes(scene.adaptive?'61.4% left at reset':'9h 22m before reset'))fail(q('.q-outlook').textContent)
        }
        for(const el of drawer.querySelectorAll('.q-sources,.usage-head,#reset-calendar,header,nav,footer,#content,button,label,.fold-title,h3,select,.config-bar,#prediction-confirm,.actions,.rc-row,.q-outlook,[role=status],.help-switch,.context-caption')){
          if(!visible(el)||!el.clientWidth)continue
          if(el.matches('select')&&el.selectedOptions.length){
            const ctx=document.createElement('canvas').getContext('2d'),style=getComputedStyle(el)
            ctx.font=style.font
            if(ctx.measureText(el.selectedOptions[0].text).width>el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)+1)fail('下拉框裁切 '+name(el))
          }
          if(el.scrollWidth>el.clientWidth+1)fail('横向溢出 '+name(el))
          if(getComputedStyle(el).overflowY!=='visible'&&getComputedStyle(el).overflowY!=='auto'&&el.scrollHeight>el.clientHeight+1)fail('纵向溢出 '+name(el))
          const children=[...el.children].filter(c=>visible(c)&&getComputedStyle(c).position!=='absolute')
          for(const [i,a] of children.entries())for(const b of children.slice(i+1)){
            const x=a.getBoundingClientRect(),y=b.getBoundingClientRect()
            if(Math.min(x.right,y.right)-Math.max(x.left,y.left)>1&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>1)fail('重叠 '+name(a)+' / '+name(b))
          }
        }
        if(calendar){
          q('#rc-grid button[aria-pressed=true]').click();await Promise.resolve()
          const page=q('#reset-calendar'),totals={input:1200000,output:12345}
          page.connectQuota(({id})=>page.receiveQuota(id,{identity:'demo',data:{mode:'tokens',updatedAt:new Date().toISOString(),
            historyToken:'fixture',accounts:[],pool:{total:0},tokens:{active:true,windows:{1:totals,3:totals,5:totals,168:totals},days:[{at:Date.now(),...totals}],models:[{model:'sample-model-'.repeat(6),...totals}]}}}))
          q('#quota-refresh').click();await Promise.resolve()
          for(const fold of root.querySelectorAll('.q-details,.q-history'))fold.open=true
          if(!q('.q-window+.q-window')||!visible(q('.q-history button.link')))fail('本机双周期或历史入口缺失')
          for(const box of root.querySelectorAll('.q-window,.q-history,.q-pace,.q-events,.q-history .rc-row')){
            if(!visible(box)||box.scrollWidth>box.clientWidth+1)fail('本机统计不可见或溢出 '+name(box))
            if(mode==='en'&&/[一-鿿]/.test(box.innerText))fail('本机统计漏译 '+name(box))
          }
          q('.q-history').open=false
          page.connectQuota(scene.quotaReply);q('#quota-refresh').click();await Promise.resolve()
        }
      }
    }
  }
  if(Math.abs(devicePixelRatio-scene.scale)>.01)throw Error('设备缩放未生效 '+devicePixelRatio)
  if(errors.size)throw Error([...errors].join(' | ').replace(/\s+/g,' '))
}
