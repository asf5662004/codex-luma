import {quotaForecast} from '../theme/quota-forecast.mjs'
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
    ${quotaForecast.toString()}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
    const root=document.querySelector('#dock').attachShadow({mode:'open'})
    root.innerHTML='<style>'+${JSON.stringify(read('panel.css'))}+'</style><section id="drawer"><div id="content"><article id="reset-calendar"></article></div></section>'
    const $=s=>root.querySelector(s),page=$('article'),controller=new AbortController()
    const now=+new Date(2026,11,27,22,32),at=h=>new Date(now+h*3600000).toISOString()
    Date.now=()=>now
    const weekly={type:'weekly',durationSeconds:604800,usedPercent:3,remainingPercent:97,elapsedPercent:8.64,resetAt:at(153.55),forecast:{status:'ample',projectedUsedPercent:34.87,hourlyPercent:.2075,recommendedDailyPercent:15.16}}
    weekly.prediction={risk:'ample',target:Date.parse(weekly.resetAt),projected:300/8.64,limit:97*24/153.55,rate:3*100/8.64/168,recentRate:.2075}
    const account={id:'acct',aliasId:'scope-a',name:'账号 13DA2A',plan:'Pro-20x',status:'available',windows:[weekly]}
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
      let plans=[],ring
      page.updateRing=(left,describe,cached,risk)=>ring={left,text:describe?.(),risk}
      page.connect(id=>page.receive(id,{history:[],plans}))
      page.connectQuota(f=>page.receiveQuota(f.id,{identity:f.source,data:f.source==='official'&&data.accounts.length===1?{...data,accounts:[{...account,name:'demo@example.org'}]}:data}));visible(true)
      check(!$('.q-overview')&&$('#quota-time').textContent==='22:32 更新','单账号精简标题')
      check($('.q-metric strong').textContent==='97%'&&$('.q-track').getAttribute('aria-valuenow')==='3'&&$('.q-track div').style.width==='3%'&&$('.q-track i').style.left==='8.64%','剩余额度与用量时间对比')
      check($('.q-outlook').innerText.includes('重置时预计剩余 65.28%'),'收起后仍显示预测')
      check(!$('.q-details').open&&$('.q-details').offsetHeight<=$('.q-details .fold-title').offsetHeight+1,'预测说明默认隐藏')
      check($('.q-reset').title.includes('01/03 08:05')&&$('.q-reset').textContent==='距订阅重置 6 天 9 小时 33 分钟','跨年重置时间')
      const original=weekly.prediction
      delete weekly.prediction;data.predictionSupported=false;refresh()
      check(!$('.q-outlook')&&ring.risk==='unknown'&&$('.q-waiting').textContent.includes('当前服务暂不支持用量预测')&&$('.q-metric strong').textContent==='97%','旧服务只显示真实读数，忽略旧版预测')
      data.predictionSupported=true;weekly.prediction={...original,risk:'fast',projected:109,exhaust:now+100*3600000,calendarAvailable:false}
      account.history=[{at:now,used:3,type:'weekly',coverage:.8,amount:1,resets:0}];refresh()
      check(ring.risk==='fast'&&$('.q-events').textContent.includes('预告暂不可用')&&$('.q-history').textContent.includes('北京时间')&&!$('.q-history button.link'),'第三方展示服务端结论和历史，无清除或补录操作')
      plans=[{id:'local',at:now+3600000,pending:true,posted:now}];$('#rc-refresh').click()
      check(ring.risk==='fast'&&!$('.q-plan')&&$('.q-reset').textContent.includes('订阅重置'),'本机预告不覆盖服务端预测')
      plans=[];$('#rc-refresh').click();weekly.prediction=original;delete account.history;refresh()
      const early={...weekly,usedPercent:5,remainingPercent:95,resetAt:at(168-194/60),stats:{start:now-194*60000,base:0,days:0,average:null}}
      $('[data-source=official]').click();account.windows[0]=early;refresh()
      check($('.q-outlook').textContent.includes('观察中')&&ring.text.includes('13.84%')&&!$('.q-depletion'),'冷启动仅展示预算')
      Object.assign(early.stats,{days:14,average:12,remote:true,truncated:true});refresh()
      check($('.q-outlook').textContent.includes('7 小时 39 分钟')&&ring.risk==='fast'&&$('.q-track .q-depletion')&&$('.q-pace').textContent.includes('14.51%'),'综合预测与侧栏、详情和标记一致')
      Object.assign(early,{usedPercent:96,remainingPercent:4});early.stats.r1=8;refresh()
      check($('.q-details').textContent.includes('30 分钟')&&ring.risk==='insufficient','紧急风险提示')
      account.windows[0]=weekly;refresh();$('[data-source=proxy]').click();refresh()
      weekly.updatedAt=at(-.3);data.stale=true;refresh()
      check($('#quota-time').textContent==='22:14 采样'&&$('#quota-status').textContent.includes('缓存已过期')&&!$('.q-outlook'),'汇总更新不能掩盖18分钟前的旧样本')
      weekly.updatedAt=at(-.01);data.stale=false;refresh()
      check($('#quota-time').textContent==='22:31 采样'&&$('.q-outlook'),'新样本恢复预测')
      delete weekly.updatedAt;refresh()
      const summary=()=>[$('.q-window').textContent,$('.q-track').getAttribute('aria-valuetext'),$('.q-window').dataset.risk].join('|')
      const baseline=summary()
      $('[data-source=official]').click()
      check(summary()===baseline&&$('#quota-title').textContent==='demo@example.org · 套餐 Pro 200','切换来源保留同一组进度、摘要、预测明细与单位')
      check($('.q-details').textContent.includes('近期每天消耗')&&$('.q-details').textContent.includes('建议每天不超过'),'两来源展示相同预测字段')
      $('[data-source=proxy]').click()
      check(summary()===baseline&&$('#quota-title').textContent==='13DA2A · 套餐 Pro 200','第三方与 ChatGPT 使用相同套餐和账号标题格式')
      $('#quota-config').click()
      const rename=value=>{$('#q-alias-input').value=value;$('#q-alias button').click()}
      rename('设计组')
      check($('#quota-title').textContent==='设计组 · 套餐 Pro 200'&&$('#rc-list').textContent.includes('设计组'),'备注同步显示到标题和订阅记录')
      $('[data-source=official]').click();check($('#quota-title').textContent==='demo@example.org · 套餐 Pro 200'&&$('#q-alias').hidden,'官方身份与本地备注隔离')
      $('[data-source=proxy]').click();$('#quota-config').click()
      check($('#q-alias-input').value==='设计组','切回恢复备注')
      account.name='team@example.org';delete account.aliasId;refresh()
      check($('#quota-title').textContent.startsWith('team@example.org')&&$('#q-alias').hidden,'第三方返回邮箱后覆盖旧备注并隐藏备注输入框')
      account.name='账号 13DA2A';account.aliasId='scope-a';refresh()
      check($('#quota-title').textContent.startsWith('设计组'),'仅匿名账号使用本机备注')
      rename('sk-test-secret');check($('#quota-title').textContent.startsWith('设计组'),'密钥样式文本不能作为备注保存')
      rename('');check($('#quota-title').textContent.startsWith('13DA2A'),'清空备注恢复原名')
      $('#quota-config').click()
      // Only one account has enough recent activity for an earlier depletion warning.
      const cardGeometry=()=>[$('.q-window').offsetHeight,$('#rc-calendar').getBoundingClientRect().top].join('/')
      const poolWindow={...weekly,usedPercent:20,remainingPercent:80,elapsedPercent:2.7,resetAt:at(163.464),forecast:{status:'insufficient',estimatedHoursLeft:17.8}}
      poolWindow.prediction={risk:'insufficient',target:Date.parse(poolWindow.resetAt),recent:now+17.8*3600000,projected:740,limit:11.7}
      const personalWindow={...poolWindow,usedPercent:21,remainingPercent:79,forecast:{status:'insufficient',cycleHourlyPercent:4.63,recentHourlyPercent:null}}
      $('#drawer').style.width='380px'
      account.windows[0]=poolWindow;refresh()
      const geometry=cardGeometry()
      check($('.q-track .q-depletion').title.includes('按近期速度耗尽')&&!$('.q-window').innerText.includes('按近期速度耗尽'),'近期预警不在收起的卡片另占一行')
      $('.q-details .fold-title').click()
      check($('.q-details').innerText.split('按近期速度耗尽').length===2,'详情只显示一次近期耗尽时间')
      $('.q-details .fold-title').click()
      $('[data-source=official]').click();account.windows[0]=personalWindow;refresh()
      check($('.q-metric strong').textContent==='79%'&&geometry===cardGeometry()&&!$('.q-window').textContent.includes('按近期速度耗尽'),'不同预警下切换账号保持卡片高度和日历位置')
      account.windows[0]=poolWindow;$('[data-source=proxy]').click()
      check($('.q-metric strong').textContent==='80%'&&geometry===cardGeometry(),'缓存切回布局一致')
      $('[data-source=official]').click()
      const burst={...weekly,usedPercent:5,remainingPercent:95,elapsedPercent:9.34,resetAt:at(152.31),forecast:{status:'insufficient',estimatedHoursLeft:55.1,hourlyPercent:1.7241,projectedUsedPercent:267.6}}
      plans=[{id:'p',at:+new Date(at(24)),posted:now,pending:true,qualifier:'前'}];$('#rc-refresh').click()
      account.windows[0]=burst;refresh()
      check($('.q-window').dataset.risk==='ample'&&$('.q-outlook').textContent.includes('剩余 87.35%'),'按预告截止时间计算周期均速')
      check(!$('.q-depletion')&&$('.q-details').textContent.includes('7.65%')&&$('.q-details').textContent.includes('41.38%'),'截止后的近期耗尽不再标记，保留两种速度')
      check($('.q-events').textContent.split('12/28 22:32').length===2&&$('.q-pace .rc-row').textContent.includes('建议每天')&&!$('.q-details').textContent.includes('色条表示')&&$('.q-outlook').title.includes('平均消耗'),'时间不重复，建议优先，解释移至悬停')
      const position=selector=>parseFloat($('.q-track '+selector).style.left)
      check(position('.q-plan')===100&&Math.abs(position('i')-100*15.69/39.69)<.001&&$('.q-reset').title.includes('12/28 22:32前')&&$('.q-reset').textContent==='距预告重置 1 天 0 小时 0 分钟'&&$('.q-details').textContent.includes('订阅重置'),'预告和个人时间分开显示')
      check($('.q-track div').title.includes('已用额度 5%')&&$('.q-track').title.includes('剩余额度 95%')&&$('.q-track i').title.includes('预告周期已过 39.53%')&&$('.q-track .q-plan').title.includes('22:32前'),'各部分独立提示用量、时间和预告')
      const hit=(sel,dx,dy)=>{
        const el=$('.q-track '+sel),rect=el.getBoundingClientRect()
        return root.elementFromPoint(rect.x+rect.width/2+dx,rect.y+rect.height/2+dy)===el
      }
      check(hit('i',4,0)&&hit('.q-plan',-6,-2),'竖线和预告标记扩展鼠标命中区')
      lumaLocale='en';window.dispatchEvent(new Event('luma-language'))
      check($('.q-reset').textContent==='Announced reset in 1d 0h 0m'&&$('.q-track i').title.includes('39.53%')&&$('.q-track .q-plan').title.includes('expected by')&&!/[一-鿿]/.test($('.q-track').getAttribute('aria-valuetext')),'悬停和无障碍提示切换英文')
      lumaLocale='zh-CN';window.dispatchEvent(new Event('luma-language'))
      check($('.q-track i').title.includes('预告周期已过'),'提示恢复中文')
      const event=(id,h)=>({id,at:+new Date(at(h)),posted:now,pending:true})
      plans=[{...event('range',1),end:+new Date(at(72))},event('p',48),{...event('b',2),banked:true},{...event('d',3),dateOnly:true}]
      account.windows[0]={...weekly,usedPercent:60,remainingPercent:40,resetAt:at(120),forecast:{status:'insufficient',cycleHourlyPercent:.625}};refresh();$('#rc-refresh').click()
      check(ring.risk==='normal'&&ring.text.includes('剩余 10%')&&$('.q-details').textContent.includes('建议每天不超过 20%'),'选最早有效截止，按实测均速重算预算')
      check(position('i')===50&&$('.q-track div').style.width==='60%','48小时已过，距离预告48小时，实际用量保持60%')
      account.windows[0].cycleStart=now-24*3600000;refresh()
      check(Math.abs(position('i')-100/3)<.001,'优先使用已记录的本轮起点')
      delete account.windows[0].cycleStart
      plans=plans.slice(0,1);$('#rc-refresh').click()
      check(ring.risk==='fast'&&ring.text.includes('提前 8 小时')&&ring.text.includes('13.33%'),'时间段取结束时间')
      check(position('i')===40&&Math.abs(position('.q-depletion')-100*112/120)<.001&&$('.q-track .q-depletion').title.includes('预计耗尽')&&hit('.q-depletion',5,0),'耗尽与当前时间共享预告结束标尺')
      plans=[];$('#rc-refresh').click()
      check(position('i')===weekly.elapsedPercent&&$('.q-track i').title.includes('周期已过 8.64%'),'撤销预告后标尺回归个人周期')
      check(ring.risk==='insufficient'&&!$('.q-plan')&&ring.text.includes('提前 2 天 8 小时'),'撤销预告后恢复个人预测')
      plans=[{...event('conflict',1),at:null,conflict:true,matchStart:now,matchEnd:now+86400000},{...event('relative',1),dateOnly:true,end:now+86400000}];$('#rc-refresh').click()
      check(ring.risk==='insufficient'&&!$('.q-plan')&&ring.text.includes('提前 2 天 8 小时')&&position('i')===weekly.elapsedPercent,'冲突或仅有日期的预告不影响预测、建议及进度')
      plans=[event('late',-1)];$('#rc-refresh').click()
      check(ring.left===40&&ring.text.includes('待确认')&&$('.q-waiting'),'过期未确认保留真实余额')
      data.accounts.push({...account,id:'other',name:'Other',windows:[{...weekly,usedPercent:92,remainingPercent:8,resetAt:at(1),forecast:{status:'normal',cycleHourlyPercent:2}}]});data.pool.total=2;refresh()
      check(ring.left===40&&ring.risk==='insufficient'&&ring.text.includes('13DA2A'),'最高风险优先于最低余额')
      $('#rc-account').value='other';$('#rc-account').onchange();check(ring.left===8&&ring.risk==='normal'&&ring.text.includes('Other'),'只看指定账号')
      data.accounts.pop();data.pool.total=1;account.windows[0]=burst;refresh()
      plans=[event('p',56)];$('#rc-refresh').click()
      check($('.q-track .q-plan').getBoundingClientRect().bottom<$('.q-track .q-depletion').getBoundingClientRect().top,'预告推迟后恢复近期耗尽标记')
      plans=[{...plans[0],at:+new Date(at(180))}];$('#rc-refresh').click()
      check($('.q-reset').textContent.startsWith('距订阅重置')&&!$('.q-plan')&&$('.q-depletion'),'周期外预告不显示')
      data.accounts.push({...account,id:'second'});data.pool.total=2;refresh()
      check(!$('.q-overview .rc-wait'),'多账号汇总不把短时高峰当作周期不足')
      data.accounts.pop();data.pool.total=1
      account.windows[0]={...burst,forecast:{status:'ample',estimatedHoursLeft:298.14}};refresh()
      check(!$('.q-pace .q-depletion')&&$('.q-outlook').textContent.includes('46.47%'),'近期恢复正常')
      account.windows[0]={...burst,elapsedPercent:0};refresh()
      check(!$('.q-outlook')&&!$('.q-pace .q-depletion'),'零周期进度不外推')
      account.windows[0]={...burst,remainingPercent:0,usedPercent:100};refresh()
      check($('.q-window').dataset.risk==='exhausted'&&!$('.q-outlook')&&!$('.q-pace .q-depletion'),'耗尽优先')
      account.windows[0]={...burst,usedPercent:72,remainingPercent:28,elapsedPercent:50,resetAt:at(84),forecast:{status:'ample',estimatedHoursLeft:200}};refresh()
      check($('.q-window').dataset.risk==='insufficient'&&$('.q-outlook').textContent.includes('提前 2 天 3 小时')&&$('.q-pace .q-depletion').textContent.includes('预计耗尽'),'周期不足不会因近期放缓消失')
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
      check($('#quota-results').innerText.includes('账号异常')&&!$('#quota-results').innerText.includes('按近期速度耗尽')&&$('.q-track .q-depletion'),'账号异常和耗尽标记常显，近期说明随详情折叠')
      for(const light of [true,false])for(const width of [320,350,406,560]){
        root.host.toggleAttribute('data-light',light);$('#drawer').style.width=width+'px'
        check($('#content').scrollWidth<=$('#content').clientWidth,'窄屏溢出 '+width)
      }
      data.accounts.push({...account,id:'other',name:'账号 02'});data.pool.total=2;refresh()
      check($('.q-overview')&&root.querySelectorAll('.q-details[open]').length===1,'多账号独立详情')
      visible(false);visible(true);check($('.q-details[open]'),'重新打开保留展开状态')
      $('[data-source=proxy]').click();refresh()
      const globalAt=now-35*60000,start=globalAt+22*60000
      const recovery={accountId:'acct',type:'weekly',at:at(-0.2),reason:'recovery',cycleStart:start}
      const next={...weekly,resetAt:new Date(start+168*3600000).toISOString(),forecast:{status:'unknown'}}
      const refreshed={...data,accounts:[{...account,windows:[next]}],resets:[recovery],pool:{total:1}}
      let loads=0
      page.connectQuota(f=>{loads++;page.receiveQuota(f.id,{identity:f.source,data:refreshed})})
      page.connect(id=>page.receive(id,{history:[{at:globalAt,id:'g',posted:globalAt,basis:'公告',zh:'全局记录'}],plans:[]}))
      $('#rc-refresh').click()
      const day=()=>$('#rc-grid button[aria-current]')
      check(loads===1&&day().querySelector('.rc-done')&&!day().querySelector('.rc-sub'),'全局确认主动刷新且仅有绿点')
      day().click();check($('#rc-list').children.length===1&&$('#rc-list').textContent.includes('可能相关')&&$('#rc-list').textContent.includes('检测到额度回升'),'合并详情')
      $('[data-kind=subscription]').click();check($('#rc-list').children.length===1,'订阅筛选保留恢复记录')
      $('#rc-clear').click();check($('#rc-list').textContent.includes('2027-01-03 22:19')&&!$('#rc-list').textContent.includes('08:05'),'跨年预告替换')
      refreshed.resets=[{...recovery,reason:'cycle'}];refresh()
      const greenOnly=()=>day().querySelectorAll('small i').length===1&&day().querySelector('i.rc-done')
      for(const source of ['proxy','official','proxy']){
        $('[data-source='+source+']').click();refresh()
        check(greenOnly(),source+' 同日全局和独立订阅重置只显示绿点')
        day().click()
        check($('#rc-selection .rc-done')&&$('#rc-selection .rc-sub')&&$('#rc-selection').children.length===2,source+' 独立明细均保留')
        day().click()
      }
      refreshed.resets=[{...recovery,cycleStart:undefined}];refresh()
      check(greenOnly()&&[...root.querySelectorAll('#rc-list .rc-sub-event')].some(item=>item.textContent.includes('检测到额度回升')),'无周期证据仅合并标记')
      refreshed.resets=[{...recovery,at:at(-2)}];refresh();check(greenOnly()&&day().getAttribute('aria-label').includes('2 条记录'),'早于全局的回升独立保留')
      refreshed.resets=[recovery];refreshed.accounts.push({...account,id:'other',name:'账号 02'})
      refreshed.resets.push({...recovery,accountId:'other',reason:'cycle'});refresh()
      check(greenOnly()&&day().getAttribute('aria-label').includes('2 条记录'),'另一个账号独立重置仅合并标记')
      $('#rc-account').value='acct';$('#rc-account').onchange();check(greenOnly()&&day().getAttribute('aria-label').includes('1 条记录'),'按账号独立归并')
      const [one,two]=refreshed.accounts
      one.subscriptionActiveUntil=at(1);two.subscriptionActiveUntil=at(1.25);refresh()
      check(day().querySelector('.rc-expiry')&&day().querySelector('.rc-done')&&$('.rc-legend .rc-expiry').textContent==='订阅到期','同日保留全局重置和订阅到期')
      const markerColors=()=>[...day().querySelectorAll('small i')].map(dot=>getComputedStyle(dot).backgroundColor)
      const unselected=markerColors()
      day().click();check(new Set(unselected).size===2&&String(markerColors())===String(unselected),'选中日保留到期菱形和重置圆点原色')
      check($('#rc-selection .rc-expiry').textContent.includes('23:32')&&$('#rc-selection .rc-expiry').textContent.includes('Pro'),'本地截止时间和套餐')
      $('#rc-account').value='';$('#rc-account').onchange();day().click()
      check(day().querySelectorAll('i.rc-expiry').length===1&&root.querySelectorAll('#rc-selection .rc-expiry').length===2,'多账号同日一个标记、独立明细')
      $('[data-kind=subscription]').click();check(root.querySelectorAll('#rc-list .rc-expiry').length===2,'订阅筛选包含到期')
      delete two.subscriptionActiveUntil;one.subscriptionActiveUntil=at(168);refresh()
      check(!day().querySelector('.rc-expiry')&&!$('#rc-selection .rc-expiry'),'续费后清理旧日标记')
      root.querySelectorAll('.rc-month button')[2].click()
      check($('#rc-grid .rc-expiry').closest('button').textContent==='3','跨年按本地日期显示')
      one.stale=true;refresh();check(!$('#rc-grid .rc-expiry'),'失效数据不显示到期标记')
      root.querySelectorAll('.rc-month button')[0].click();one.stale=false;one.subscriptionActiveUntil=at(1)
      refreshed.resets=[{...recovery,reason:'cycle'}];refresh()
      page.connect(id=>page.receive(id,{history:[],plans:[{id:'next',pending:true,posted:now,at:now+60000}]}))
      $('#rc-refresh').click()
      for(const light of [true,false]){
        root.host.toggleAttribute('data-light',light)
        check(day().querySelector('.rc-done')&&day().querySelector('.rc-plan')&&day().querySelector('.rc-expiry')&&!day().querySelector('.rc-sub'),'同日保留全局、预告和到期标记')
        const before=markerColors();check(new Set(before).size===3,'三类标记具有独立配色')
        day().click();check(markerColors().every((color,i)=>color===before[i]&&color!==getComputedStyle(day()).backgroundColor),'选中日保留三色标记')
        day().click()
      }
      controller.abort();document.querySelector('output').textContent='pass'
    }catch(e){document.querySelector('output').textContent=e.message}
  </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})

test('双来源独立缓存、乱序响应、到期复查和身份失效',{skip:!existsSync(chrome)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-quota-cache-')),file=join(dir,'cache.html')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const read=f=>readFileSync('theme/'+f,'utf8')
  writeFileSync(file,`<!DOCTYPE html><meta charset="utf-8"><article style="height:130px;overflow:auto"></article><output></output><script>
    ${read('panel-help.js')}
    ${languageScript()}
    ${quotaForecast.toString()}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
    const page=document.querySelector('article'),$=s=>page.querySelector(s),controller=new AbortController()
    const check=(v,k)=>{if(!v)throw Error(k)},requests=[],last=()=>requests.at(-1)
    let now=Date.now(),tick,busy,ring,globalLoads=0
    page.updateRing=value=>ring=value
    Date.now=()=>now;window.setInterval=fn=>{tick=fn;return 1}
    const at=ms=>new Date(now+ms).toISOString(),choose=k=>$('[data-source='+k+']').click()
    const refresh=()=>$('#quota-refresh').click(),metric=()=>$('.q-metric strong')?.textContent
    const reply=(request,left,resetAt=at(7200000))=>{
      const account=id=>({id,name:'账号 '+id,status:'available',windows:[{type:'weekly',resetAt,durationSeconds:604800,usedPercent:100-left,remainingPercent:left,elapsedPercent:50,forecast:{status:'ample',projectedUsedPercent:50}}]})
      const accounts=request.source==='proxy'?[account('1'),account('2')]:[account('1')]
      page.receiveQuota(request.id,{identity:request.source,data:{updatedAt:at(0),accounts,pool:{total:accounts.length}}})
    }
    try{
      const visible=mountResetCalendar(page,controller.signal)
      page.refreshing=v=>busy=v;page.accountChanged(true,'a');page.connectionChanged('v1')
      page.connect(id=>{globalLoads++;page.receive(id,{history:[],plans:[]})})
      page.connectQuota(r=>{requests.push(r);if(r.kind==='state')page.receiveQuota(r.id,{identity:r.source})})
      check(!requests.length,'等待来源就绪')
      page.startQuota('proxy');page.startQuota('proxy')
      check(requests.length===2&&last().kind==='load'&&!last().confirm&&!globalLoads&&!metric(),'启动仅查一次当前额度，不查询日历')
      visible(true);const proxy=last();choose('official');const official=last()
      choose('proxy');choose('official');refresh();check(requests.length===4&&busy,'在途请求合并')
      reply(official,80);reply(proxy,65);check(metric()==='80%'&&!busy,'迟到响应不覆盖当前来源')
      choose('proxy');check(metric()==='65%'&&requests.length===4,'迟到结果可直接使用')
      $('#rc-account').value='2';$('#rc-account').onchange();$('.q-details .fold-title').click();page.scrollTop=42
      choose('official');check(!$('.q-details').open&&page.scrollTop===0,'相同账号标识的界面隔离')
      choose('proxy');check($('#rc-account').value==='2'&&$('.q-details').open&&page.scrollTop===42,'恢复筛选折叠与滚动')
      visible(false);now+=299999;tick();visible(true);check(requests.length===4&&metric()==='65%'&&globalLoads===1,'关窗重开复用两类数据')
      now++;tick();check(requests.length===5&&busy&&metric()==='65%'&&!$('#quota-status').textContent,'五分钟无闪屏更新')
      page.receiveQuota(last().id,{code:'timeout',error:'查询超时，请重试。'})
      check(!busy&&metric()==='65%'&&!$('.q-outlook')&&$('#quota-time').textContent,'失败保留有效值和时间')
      now+=600001;tick();check(ring===65&&!$('.q-outlook')&&$('#quota-results').textContent.includes('暂停预测'),'过期停预测')
      const reset=at(75000);reply(last(),55,reset);now+=59999;tick();check(requests.length===6,'近重置不提前重复请求')
      now++;tick();check(requests.length===7,'近重置一分钟刷新');reply(last(),50,reset)
      check($('.q-reset').textContent.includes('不足 1 分钟'),'最后一分钟不提前归零')
      now+=15000;tick();check(requests.length===8&&!$('.q-outlook')&&$('.q-reset').textContent==='待更新','到点立即复查');reply(last(),99)
      refresh();const pending=last();visible(false);reply(pending,97)
      check(ring===97&&!metric(),'关窗后在途响应只更新圆环');visible(true)
      check(metric()==='97%'&&requests.length===9,'关窗完成后台请求')
      choose('official');const previous=last();page.accountChanged(true,'b');reply(previous,11)
      check(!metric()&&last()!==previous,'已登录账号切换后旧响应失效');reply(last(),90)
      page.connectionChanged('v2');check(metric()==='90%','连接变更不影响账号')
      choose('proxy');check(!metric()&&last().source==='proxy'&&requests.at(-2).kind==='state','配置变更隔离')
      reply(last(),33);page.accountChanged(false,'');choose('official');check(!metric(),'退出清除个人数据')
      page.receiveQuota(last().id,{code:'signed_out',error:'未登录'});choose('proxy');choose('official')
      check(!$('#q-empty').hidden&&!busy&&globalLoads===3,'未登录和全局日历独立复用')
      choose('proxy');visible(false)
      const count=requests.length
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      now+=960000;tick();check(requests.length===count,'窗口隐藏时暂停圆环查询')
      delete document.hidden;document.dispatchEvent(new Event('visibilitychange'))
      check(requests.length===count+1,'窗口恢复可见立即补查');tick()
      check(requests.length===count+1&&last().source==='proxy'&&last().kind==='load'&&globalLoads===4,'关窗恢复可见后同步当前额度及全局预告')
      reply(last(),27,at(30000));check(ring===27&&!metric()&&!busy,'后台恢复圆环且不重建浮窗')
      now+=30000;tick();check(requests.length===count+2&&ring===null,'到点清空旧周期并复查')
      reply(last(),98);check(ring===98,'新周期恢复圆环')
      now+=300000;tick();page.receiveQuota(last().id,{code:'timeout',error:'timeout'})
      check(ring===98,'后台失败保留有效读数')
      now+=300000;tick();reply(last(),88);check(ring===88,'失败后下轮恢复')
      page.connectionChanged('v3');now+=960000;tick()
      check(ring===null&&requests.length===count+4,'连接失效后停止后台查询')
      controller.abort()
      const next=document.createElement('article'),session=new AbortController()
      document.body.append(next);localStorage.setItem('luma-quota-source','official')
      mountResetCalendar(next,session.signal);next.updateRing=v=>ring=v
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      next.startQuota('proxy');const bind=()=>next.connectQuota(r=>requests.push(r))
      bind();tick();check(requests.length===count+4,'隐藏启动暂不查询')
      delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));bind()
      check(requests.length===count+5&&last().source==='official'&&last().kind==='state','恢复后只查询上次选中来源')
      next.receiveQuota(last().id,{code:'timeout',error:'timeout'});now+=300000;tick()
      check(requests.length===count+6,'首次失败后台重试')
      next.receiveQuota(last().id,{identity:'official'});check(last().kind==='load'&&!last().confirm,'后台不触发授权')
      next.receiveQuota(last().id,{code:'signed_out',error:'signed out'});now+=300000;tick();bind()
      check(requests.length===count+7&&ring===null,'未登录暂停且不切换来源')
      session.abort()
      const side=document.createElement('article'),background=new AbortController()
      document.body.append(side);mountResetCalendar(side,background.signal)
      let risk,tip,loads=0,hint
      const plan={id:'soon',at:now+30000,posted:now,pending:true}
      side.updateRing=(left,describe,cached,status)=>{ring=left;risk=status;tip=describe?.()}
      side.connect(id=>side.receive(id,{history:[],plans:[plan]}))
      side.connectQuota(r=>{
        if(r.kind==='load'){loads++;hint=r.resetAt}
        const w={type:'weekly',durationSeconds:604800,resetAt:at(84*3600000),elapsedPercent:50,usedPercent:72,remainingPercent:28,forecast:{status:'insufficient'}}
        const planned=loads>1&&plan.at>now
        w.prediction={risk:planned?'ample':'insufficient',projected:planned?72:144,limit:8,target:planned?plan.at:Date.parse(w.resetAt),plan:planned?plan:null,waiting:plan.at<=now}
        side.receiveQuota(r.id,{identity:'official',data:{predictionSupported:true,updatedAt:at(0),accounts:[{id:'a',name:'A',windows:[w]}],pool:{total:1}}})
      })
      localStorage.setItem('luma-quota-source','proxy');side.startQuota('proxy');check(risk==='insufficient','未同步预告时按个人周期预测')
      now+=300000;plan.at=now+30000;tick()
      check(risk==='ample'&&tip.includes('全局预告')&&!side.querySelector('.q-window'),'关窗后预告改变圆环且不打开面板')
      const before=loads;now+=30000;tick()
      check(hint===Math.floor(plan.at/1000),'按预告时间传递复查提示')
      check(loads===before+1&&ring===28&&risk==='insufficient'&&tip.includes('待确认'),'预告到点后台复查，保留余额并恢复个人预测')
      background.abort();document.querySelector('output').textContent='pass'
    }catch(e){document.querySelector('output').textContent=e.message+' '+requests.length+' / '+globalLoads}
  </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})
