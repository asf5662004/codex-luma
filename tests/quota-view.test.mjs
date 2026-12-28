import {languageScript} from '../locales/catalog.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('单账号突出剩余额度，详情按账号和周期保留，异常和预测风险不折叠',{skip:!existsSync(chrome)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-quota-card-')),file=join(dir,'quota.html')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const read=f=>readFileSync('theme/'+f,'utf8')
  writeFileSync(file,`<!DOCTYPE html><meta charset="utf-8"><body><div id="dock"></div><output></output><script>
    ${read('panel-help.js')}
    ${languageScript()}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
    const root=document.querySelector('#dock').attachShadow({mode:'open'})
    root.innerHTML='<style>'+${JSON.stringify(read('panel.css'))}+'</style><section id="drawer"><div id="content"><article id="reset-calendar"></article></div></section>'
    const $=s=>root.querySelector(s),page=$('article'),controller=new AbortController()
    const now=+new Date(2026,11,27,22,32),at=h=>new Date(now+h*3600000).toISOString()
    Date.now=()=>now
    const weekly={type:'weekly',durationSeconds:604800,usedPercent:3,remainingPercent:97,elapsedPercent:8.64,resetAt:at(153.55),forecast:{status:'ample',projectedUsedPercent:34.87,hourlyPercent:.2075,recommendedDailyPercent:15.16}}
    const account={id:'acct',name:'账号 13DA2A',plan:'Pro-20x',status:'available',windows:[weekly]}
    const data={accounts:[account],updatedAt:at(0),pool:{total:1,available:1,exhausted:0,abnormal:0}}
    const refresh=()=>$('#quota-refresh').click(),check=(v,k)=>{if(!v)throw Error(k)}
    try{
      const visible=mountResetCalendar(page,controller.signal)
      visible(true)
      check($('#rc-calendar').hidden&&$('#rc-status').textContent.includes('未连接'),'未连接时不显示空记录')
      $('#rc-refresh').click()
      check($('#rc-refresh').disabled&&$('#rc-status').textContent.includes('重新检查'),'重试等待助手绑定')
      let requestId
      page.connect(id=>{requestId=id})
      check($('#rc-calendar').hidden&&$('#rc-status').textContent.includes('正在获取'),'首次加载不显示零条')
      page.receive(requestId,null)
      check($('#rc-calendar').hidden&&$('#rc-refresh').textContent==='重试','失败可重试')
      $('#rc-refresh').click();page.receive(requestId,{history:[],plans:[]})
      check(!$('#rc-calendar').hidden&&$('#rc-total').textContent==='暂无重置记录','成功后才呈现空状态')
      visible(false)
      let plans=[]
      page.connect(id=>page.receive(id,{history:[],plans}))
      page.connectQuota(f=>page.receiveQuota(f.id,{identity:'pool',data}));visible(true)
      check(!$('.q-overview')&&$('#quota-time').textContent==='22:32 更新','单账号精简标题')
      check($('.q-metric strong').textContent==='97%'&&$('.q-track').getAttribute('aria-valuenow')==='3'&&$('.q-track div').style.width==='3%'&&$('.q-track i').style.left==='8.64%','剩余额度与用量时间对比')
      check($('.q-outlook').innerText.includes('重置时预计剩余 65.28%'),'收起后仍显示预测')
      check(!$('.q-details').open&&$('.q-details').offsetHeight<=$('.q-details .fold-title').offsetHeight+1,'预测说明默认隐藏')
      check($('.q-reset').textContent.includes('1 月 3 日 08:05 重置')&&$('.q-reset').textContent.includes('6 天 9 小时'),'跨年重置时间')
      const burst={...weekly,usedPercent:5,remainingPercent:95,elapsedPercent:9.34,resetAt:at(152.31),forecast:{status:'insufficient',estimatedHoursLeft:55.1,hourlyPercent:1.7241,projectedUsedPercent:267.6}}
      plans=[{id:'p',at:+new Date(at(24)),posted:now,pending:true,qualifier:'前'}];$('#rc-refresh').click()
      account.windows[0]=burst;refresh()
      check($('.q-window').dataset.risk==='ample'&&$('.q-outlook').textContent.includes('按周期均速，重置时预计剩余 46.47%'),'周均速度决定主结论')
      check($('.q-events .q-depletion').textContent.includes('按近期速度耗尽')&&$('.q-details').textContent.includes('7.65%')&&$('.q-details').textContent.includes('41.38%'),'近期速度单独提示')
      const position=selector=>parseFloat($('.q-track '+selector).style.left)
      check(Math.abs(position('.q-plan')-23.625)<0.01&&Math.abs(position('.q-depletion')-42.137)<0.01,'两处标记按时间定位')
      check($('.q-events .q-plan').textContent.includes('12/28 22:32前')&&!$('.q-window').textContent.includes('若全局重置')&&!$('.q-window').textContent.includes('近期消耗偏快'),'预告图例替代条件提示')
      plans=[{...plans[0],at:+new Date(at(55.1))}];$('#rc-refresh').click()
      check($('.q-track .q-plan').getBoundingClientRect().bottom<$('.q-track .q-depletion').getBoundingClientRect().top,'同时发生时上下分开')
      plans=[{...plans[0],at:+new Date(at(180))}];$('#rc-refresh').click()
      check(!$('.q-plan')&&$('.q-depletion'),'周期外预告不显示')
      data.accounts.push({...account,id:'second'});data.pool.total=2;refresh()
      check(!$('.q-overview .rc-wait'),'多账号汇总不把短时高峰当作周期不足')
      data.accounts.pop();data.pool.total=1
      account.windows[0]={...burst,forecast:{status:'ample',estimatedHoursLeft:298.14}};refresh()
      check(!$('.q-events .q-depletion')&&$('.q-outlook').textContent.includes('46.47%'),'近期恢复正常')
      account.windows[0]={...burst,elapsedPercent:0};refresh()
      check(!$('.q-outlook')&&!$('.q-events .q-depletion'),'零周期进度不外推')
      account.windows[0]={...burst,remainingPercent:0,usedPercent:100};refresh()
      check($('.q-window').dataset.risk==='exhausted'&&!$('.q-outlook')&&!$('.q-events .q-depletion'),'耗尽优先')
      account.windows[0]={...burst,usedPercent:72,remainingPercent:28,elapsedPercent:50,resetAt:at(84),forecast:{status:'ample',estimatedHoursLeft:200}};refresh()
      check($('.q-window').dataset.risk==='insufficient'&&$('.q-outlook').textContent.includes('提前 2 天 3 小时')&&$('.q-events .q-depletion').textContent.includes('预计耗尽'),'周期不足不会因近期放缓消失')
      account.windows[0]={...weekly,forecast:{status:'unknown'},elapsedPercent:null};refresh()
      check(!$('.q-outlook')&&!$('.q-track i')&&$('.q-track div').style.width==='3%'&&$('.q-verdict').innerText.includes('暂无法预测'),'样本不足时只显示可用的实际数据')
      account.windows[0]={...weekly,usedPercent:48,remainingPercent:52,elapsedPercent:50,forecast:{status:'normal',projectedUsedPercent:96}};refresh()
      check($('.q-window').dataset.risk==='normal'&&$('.q-outlook').innerText.includes('剩余 4%'),'正常用量预测')
      account.windows[0]=weekly;refresh()
      $('.q-details .fold-title').focus();$('.q-details .fold-title').click();refresh()
      check($('.q-details').open&&root.activeElement===$('.q-details .fold-title')&&$('.q-details').innerText.includes('15.16%'),'刷新后保留焦点和预测')
      account.windows.unshift({...weekly,type:'five_hour',durationSeconds:18000,resetAt:at(2),forecast:{status:'fast',estimatedHoursLeft:1}})
      account.status='abnormal';refresh()
      check(!$('.q-details').open&&$('.q-window:nth-last-child(1) .q-details').open,'不同周期独立折叠')
      check($('#quota-results').innerText.includes('账号异常')&&$('#quota-results').innerText.includes('按近期速度耗尽'),'异常与提前耗尽直接可见')
      for(const light of [true,false])for(const width of [320,350,406,560]){
        root.host.toggleAttribute('data-light',light);$('#drawer').style.width=width+'px'
        check($('#content').scrollWidth<=$('#content').clientWidth,'窄屏溢出 '+width)
      }
      data.accounts.push({...account,id:'other',name:'账号 02'});data.pool.total=2;refresh()
      check($('.q-overview')&&root.querySelectorAll('.q-details[open]').length===1,'多账号独立详情')
      visible(false);visible(true);check(!$('.q-details[open]'),'重新打开默认收起')
      const globalAt=now-35*60000,start=globalAt+22*60000
      const recovery={accountId:'acct',type:'weekly',at:at(-0.2),reason:'recovery',cycleStart:start}
      const next={...weekly,resetAt:new Date(start+168*3600000).toISOString(),forecast:{status:'unknown'}}
      const refreshed={...data,accounts:[{...account,windows:[next]}],resets:[recovery],pool:{total:1}}
      let loads=0
      page.connectQuota(f=>{loads++;page.receiveQuota(f.id,{identity:'pool',data:refreshed})})
      page.connect(id=>page.receive(id,{history:[{at:globalAt,id:'g',posted:globalAt,basis:'公告',zh:'全局记录'}],plans:[]}))
      $('#rc-refresh').click()
      const day=()=>$('#rc-grid button[aria-current]')
      check(loads===1&&day().querySelector('.rc-done')&&!day().querySelector('.rc-sub'),'全局确认主动刷新且仅有绿点')
      day().click();check($('#rc-list').children.length===1&&$('#rc-list').textContent.includes('可能相关')&&$('#rc-list').textContent.includes('检测到额度回升'),'合并详情')
      $('[data-kind=subscription]').click();check($('#rc-list').children.length===1,'订阅筛选保留恢复记录')
      $('#rc-clear').click();check($('#rc-list').textContent.includes('2027-01-03 22:19')&&!$('#rc-list').textContent.includes('08:05'),'跨年预告替换')
      refreshed.resets=[{...recovery,reason:'cycle'}];refresh()
      check(day().querySelector('.rc-sub')&&day().querySelector('.rc-done'),'独立到期保留双色')
      refreshed.resets=[{...recovery,cycleStart:undefined}];refresh()
      check(day().querySelector('.rc-sub')&&$('#rc-list').textContent.includes('检测到额度回升'),'无周期证据不合并')
      refreshed.resets=[{...recovery,at:at(-2)}];refresh();check(day().querySelector('.rc-sub'),'早于全局的回升不归并')
      refreshed.resets=[recovery];refreshed.accounts.push({...account,id:'other',name:'账号 02'})
      refreshed.resets.push({...recovery,accountId:'other',reason:'cycle'});refresh()
      check(day().querySelector('.rc-sub'),'另一个账号独立重置')
      $('#rc-account').value='acct';$('#rc-account').onchange();check(!day().querySelector('.rc-sub'),'按账号独立归并')
      controller.abort();document.querySelector('output').textContent='pass'
    }catch(e){document.querySelector('output').textContent=e.message}
  </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})
