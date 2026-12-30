import {languageScript} from '../locales/catalog.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {parseTimeline} from '../theme/reset-calendar.mjs'
import {bindUpgrade,showUpgrade} from '../theme/bridge.mjs'
const hour=3600000,now=Date.now(),iso=h=>new Date(now+h*hour).toISOString()
const merge=runInNewContext(readFileSync('theme/reset-calendar.js','utf8')+';mergeCalendar')
const row=(id,h,extra={})=>({id:String(id),announced_at:iso(h),type:'reset',confirmed:true,summary:'Example <img src=x>',url:'https://x.com/thsottiaux/status/'+id,...extra})
const timeline={events:[row(1,-100),row(2,-99),row(3,-52),row(4,-30,{observed_at:iso(-28)}),row(5,-27,{type:'credits'}),
  row(6,-80,{confirmed:false,summary:'Reset tomorrow'}),row(7,-4,{confirmed:false,official_window:{target_at:iso(.5),target_kind:'deadline'}}),
  row(8,-1,{confirmed:false,summary:'Reset tomorrow'}),row(9,-5,{confirmed:false,official_window:{start_at:iso(-3),end_at:iso(-2)}}),row(10,-2,{url:'javascript:bad'})]}
const feed={profile:{handle:'thsottiaux'},tweets:[{id:'7',url:row(7,0).url,at:iso(-4),text:'Reset coming soon'}]}
test('重置时间线按生效或观察时间去重，分离备用额度、预告、待定及已过期窗口',()=>{
  const {stats,history,plans}=merge(null,parseTimeline(timeline,feed))
  assert.deepEqual({...stats},{last:now-28*hour,total:3,average:'1.5',median:'1.5'})
  assert.equal(history[0].banked,true);assert.equal(history[1].basis,'观察')
  assert.deepEqual(Array.from(plans,r=>r.id),['9','7','8'])
  assert.equal(plans[0].end,now-2*hour);assert.equal(plans[1].qualifier,'前');assert.equal(plans[2].at,null)
  assert.throws(()=>parseTimeline({events:[]}));assert.throws(()=>parseTimeline({events:[row(11,0,{announced_at:'bad'})]}))
})
test('Tibo 同帖确认 Plus 并预告下一次，忽略上游错误分类，按太平洋日期计算',()=>{
  const id='2136995950824673692',at='2026-12-27T01:21:52Z'
  const text='Plus reset got a bit stuck, but done now. Tomorrow there is another one to celebrate the holidays. Lands by 4pm PST.'
  const post={id,at,url:row(id,0).url,text,explicit_reset_claim:false}
  const source={...feed,tweets:[post]}
  const events=[row(1,0,{announced_at:'2026-12-26T22:33:59Z'}),row(id,0,{announced_at:at,confirmed:false,announcement_state:'none',summary:text})]
  const d=merge(null,parseTimeline({events},source))
  assert.equal(d.plans.length,1);assert.equal(d.stats.total,1);assert.equal(d.plans[0].qualifier,'前')
  assert.equal(d.plans[0].at,Date.parse('2026-12-28T00:00Z'));assert.match(d.plans[0].zh,/Plus/)
  assert.equal(parseTimeline(null,source).plans[0].at,d.plans[0].at)
  assert.equal(parseTimeline({events},null).plans[0].at,d.plans[0].at)
  assert.equal(merge(d,parseTimeline({events:events.slice(0,1)},null)).plans.length,1)
  events[1].confirmed=true;events[1].observed_at='2026-12-27T23:50Z'
  const next=merge(d,parseTimeline({events},source));assert.equal(next.plans.length,0);assert.equal(next.stats.total,2)
})
test('夏令时、跨日、未给时间及非承诺语句',()=>{
  const plan=(text,at='2026-07-02T01:00Z')=>parseTimeline(null,{...feed,tweets:[{...feed.tweets[0],at,text}]}).plans[0]
  for(const zone of ['PDT','PT'])assert.equal(plan('Reset lands tomorrow before 4:30 pm '+zone).at,Date.parse('2026-07-02T23:30Z'))
  assert.equal(plan('Reset tomorrow at 4pm PT','2026-03-08T01:00Z').at,Date.parse('2026-03-08T23:00Z'))
  assert.equal(plan('Reset tomorrow').at,null);assert.equal(plan('How about I reset every single day for a few days.'),undefined)
  assert.equal(plan('Reset done now'),undefined)
})
test('跨日预告以原帖的太平洋日期为准，后续确认消除错位窗口并保留出处',()=>{
  const id='2137714741552595054',summary='We will reset again tomorrow'
  const posted='2026-12-29T00:58:05Z',observed='2026-12-30T01:48:51Z'
  const plan=row(id,0,{confirmed:false,announced_at:observed,observed_at:observed,summary,
    effective_at:'2026-12-31T07:59:59Z',official_window:{start_at:'2026-12-30T08:00Z',end_at:'2026-12-31T07:59:59.999Z'}})
  const prior=row(11,0,{announced_at:'2026-12-28T23:32:02Z'})
  const source={...feed,tweets:[{id,url:plan.url,at:posted,text:summary}]}
  const parse=(extra=[],f=source)=>parseTimeline({events:[prior,plan,...extra]},f)
  const before=merge(null,parse())
  assert.equal(before.plans[0].at,null);assert.equal(before.plans[0].conflict,true)
  assert.equal(before.plans[0].matchEnd,Date.parse('2026-12-30T08:00Z'))
  const done=row('2138086935554113935',0,{announced_at:'2026-12-30T01:37:03Z'})
  for(const f of [source,null]){
    const d=merge(before,parse([done],f))
    assert.equal(d.plans.length,0);assert.equal(d.history[0].announcement.url,plan.url)
    assert.equal(d.stats.total,2);assert.equal(d.stats.last,Date.parse(done.announced_at))
  }
  assert.equal(merge(before,parse([{...done,type:'credits'}])).plans.length,1)
  assert.equal(merge(before,parse([{...done,announced_at:'2026-12-29T07:59Z'}])).plans.length,1)
  const matched=merge(null,parse([done]))
  assert.equal(merge(matched,parseTimeline(null,source)).plans.length,0)
  assert.equal(merge(before,parseTimeline({events:[done]}, {...feed,tweets:[{id:done.id,url:done.url,at:done.announced_at,text:'Reset done now'}]})).history[0].announcement.url,plan.url)
  assert.equal(merge(before,{warning:'partial',history:[matched.history[0]],plans:[]}).plans.length,0)
})
test('原帖明确时刻优先，夏令时切换的相对日独立计算两端，错误窗口不回退到生效时间',()=>{
  const plan=(summary,announced_at,official_window)=>parseTimeline({events:[row(1,-1),row(2,0,{confirmed:false,summary,announced_at,official_window})]}).plans[0]
  const spring='2026-03-08T01:00Z',wrong={target_at:'2026-03-10T00:00Z'}
  assert.equal(plan('Reset tomorrow by 4pm PT',spring,wrong).at,Date.parse('2026-03-08T23:00Z'))
  for(const [posted,hours] of [[spring,23],['2026-11-01T01:00Z',25]]){
    const r=plan('Reset tomorrow',posted,wrong)
    assert.equal(r.at,null);assert.equal(r.matchEnd-r.matchStart,hours*hour)
  }
  const ok=plan('Reset tomorrow',spring,{start_at:'2026-03-08T08:00Z',end_at:'2026-03-09T06:59:59.999Z'})
  assert.equal(ok.at,Date.parse('2026-03-08T08:00Z'));assert.equal(ok.dateOnly,true)
})
test('沿用旧缓存，按原帖去重，接口故障或数据过期时给出警告',()=>{
  const old={history:[{id:'r001',url:row(1,0).url,at:now-100*hour},{id:'b002',url:row(99,0).url,at:now-10*hour,banked:true}]}
  const d=merge(old,parseTimeline(timeline,{...feed,stale:true}))
  assert.equal(d.history.length,5);assert.equal(d.stats.total,3);assert.match(d.warning,/帖子/)
  const partial=merge(d,parseTimeline(null,feed));assert.equal(partial.history.length,5);assert.match(partial.warning,/历史/)
})
test('macOS 日历绑定只请求固定公开地址，故障后可重试',async t=>{
  let send,reply,count=0
  const page={connect:fn=>send=fn,receive:(id,data)=>reply=data}
  const root={getElementById:()=>page,querySelector:s=>s==='#reset-calendar'?page:s==='#upgrade'?{}:null}
  const c={send:async()=>{},evaluate:async code=>{
    const {name}=c.upgradeBinding
    return runInNewContext(code,{document:{getElementById:()=>({shadowRoot:root})},window:{[name]:payload=>c.onBinding({name,payload})}})
  }}
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.ok(['https://codex-reset.com/api/feed','https://codex-reset.com/api/timeline'].includes(url));assert.match(options.headers['User-Agent'],/Codex-Luma/);assert.deepEqual(Object.keys(options.headers),['User-Agent'])
    return {ok:++count>2,json:async()=>url.endsWith('/feed')?feed:timeline}
  })
  await bindUpgrade(c,()=>{});await showUpgrade(c,'',false)
  await send('bad');assert.equal(count,0)
  await send(crypto.randomUUID());assert.equal(reply,null)
  await send(crypto.randomUUID());assert.equal(reply.history.length,5);assert.equal(reply.warning,'');assert.equal(count,4)
})
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('日历页面按需轮询，筛选、翻译、月份切换、缓存和失败恢复',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-calendar-'))
  try{
    const file=join(dir,'calendar.html')
    const read=f=>readFileSync('theme/'+f,'utf8')
    writeFileSync(file,`<!DOCTYPE html><meta charset="utf-8"><body><div id="dock"></div><output></output><script>
      ${read('panel-help.js')}
    ${languageScript()}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
      const root=document.querySelector('#dock').attachShadow({mode:'open'})
      root.innerHTML='<style>'+${JSON.stringify(read('panel.css'))}+'</style><section id="drawer"><div id="content"><article id="reset-calendar"></article></div></section>'
      const $=s=>root.querySelector(s),page=$('article'),controller=new AbortController(),data=${JSON.stringify(parseTimeline(timeline,feed))}
      let count=0,fail=false,tick,stopped=false
      window.setInterval=fn=>{tick=fn;return 1};window.clearInterval=id=>{if(id)stopped=true}
      const check=(v,k)=>{if(!v)throw Error(k)}
      try{
        localStorage.setItem('luma-reset-calendar-v1',JSON.stringify({history:[],plans:[],stats:{last:0,total:0},synced:Date.now()}))
        const visible=mountResetCalendar(page,controller.signal)
        page.connect(id=>{count++;page.receive(id,fail?null:data)})
        check(count===0,'不应后台加载');visible(true)
        $('.rc-history').open=true
        const card=$('[data-id="7"]'),heading=card.querySelector('.fold-title')
        check(!page.querySelector('details')&&$('#rc-list [data-fold]'),'重置历史使用轻量折叠项')
        check(!card.open&&!card.querySelector('.rc-copy').checkVisibility()&&card.offsetHeight===heading.offsetHeight,'预告默认仅显示摘要')
        heading.click();check(card.open&&card.innerText.includes('个人订阅额度')&&card.innerText.includes('查看英文'),'预告展开可查说明及公告')
        heading.click()
        check($('#rc-overview .fold-title').textContent.includes('上次重置')&&$('#rc-list').textContent.includes('全局重置')&&!page.textContent.includes('已重置'),'全局公告与个人状态分开')
        check(!$('#rc-overview').open&&!$('#rc-stats').checkVisibility(),'统计默认折叠')
        $('#rc-overview .fold-title').click();check($('#rc-stats').checkVisibility(),'统计可展开')
        const plans=$('#rc-plans').textContent
        check(count===1&&plans.includes('已到预计时间，等待确认')&&plans.includes('重置时间待定'),'预告')
        check(/^预计(今天|明天) .* 前$/.test(heading.firstChild.textContent),'截止时间')
        check(/^还剩 [0-9]+ 小时 [0-9]{2} 分$/.test($('[data-id="7"] .rc-count').textContent),'倒计时')
        check(/^距今 .* 小时 [0-9]{2} 分钟$/.test($('#rc-elapsed').textContent),'距今')
        check(!page.querySelector('img'),'纯文本')
        $('.rc-history').open=false
        const historyBox=$('.rc-history'),toggle=$('.rc-history>.fold-title')
        check(!historyBox.open&&!$('#rc-list').checkVisibility()&&$('#rc-total').textContent==='共 4 条','默认折叠且显示数量')
        toggle.click();check(historyBox.open&&$('#rc-list').checkVisibility(),'手动展开')
        for(const w of [320,406,560]){ $('#drawer').style.width=w+'px';check($('#content').scrollWidth<=$('#content').clientWidth,'overflow '+w) }
        $('[data-kind=banked]').click();check($('#rc-list').children.length===1,'备用筛选')
        $('#rc-list .fold-title').click();$('#rc-list button').click();check($('#rc-list').textContent.includes('Example'),'英文')
        toggle.click();check(!historyBox.open&&$('#rc-total').textContent==='备用 1 条','收起保留筛选')
        toggle.click();check($('#rc-list [data-fold]').open&&$('[data-kind=banked]').getAttribute('aria-pressed')==='true','重新展开保留详情和分类')
        toggle.click()
        const month=$('.rc-month button strong').textContent
        for(let i=0;i<2;i++)$('.rc-month button:nth-child(3)').click()
        check($('.rc-legend').hidden,'无记录月份隐藏图例')
        $('.rc-month button:nth-child(2)').click()
        $('.rc-month button').click();check($('.rc-month button strong').textContent!==month,'上个月')
        $('.rc-month button:nth-child(2)').click();check($('.rc-month button strong').textContent===month,'今天')
        if(!$('#rc-grid button:enabled'))$('.rc-month button').click()
        const day=$('#rc-grid button:enabled'),dayLabel=day.getAttribute('aria-label')
        day.click();check(!historyBox.open&&$('#rc-selection .rc-day')&&!$('#rc-clear').hidden&&$('#rc-total').textContent===dayLabel.replace('，',' · ').replace(/记录$/,''),'按日展开记录并清除分类')
        $('#rc-grid [aria-pressed=true]').click();check(!$('#rc-selection').children.length,'再次点击收起')
        toggle.click();check($('#rc-total').textContent==='共 4 条','清除日期')
        fail=true;$('#rc-refresh').click();check($('#rc-status').textContent.includes('缓存')&&$('#rc-list').children.length===4,'离线缓存')
        check(historyBox.open,'失败刷新保持展开');toggle.click()
        fail=false;$('#rc-refresh').click();check(!$('#rc-status').textContent.includes('失败')&&!historyBox.open,'重试后保留折叠')
        toggle.click()
        visible(false);check(stopped,'停止轮询');visible(true);check(count===3&&!historyBox.open,'复用缓存且重新进入时折叠');toggle.click()
        const base=Date.now();Date.now=()=>base+61000;tick();check(count===4&&historyBox.open,'临近一分钟刷新保留展开')
        const local=(day,h,m)=>new Date(2096,11,day,h,m).getTime()
        Date.now=()=>local(29,9,11)
        const done={...data.history[0],id:'29',url:'https://x.com/thsottiaux/status/29',at:local(29,7,32)}
        const plan={...done,id:'30',url:'https://x.com/thsottiaux/status/30',pending:true,posted:local(29,8,58),at:local(29,16,0),end:local(30,15,59)}
        data.history=[done];data.plans=[plan];$('#rc-refresh').click();$('.rc-month button:nth-child(2)').click()
        const dateButton=d=>$('#rc-grid button[aria-label^="2096-12-'+d+'，"]')
        check(dateButton(29).querySelector('.rc-done')&&!dateButton(29).querySelector('.rc-plan'),'起始日只显示已确认重置')
        dateButton(29).click();check($('#rc-selection').children.length===1&&$('#rc-list').children.length===1,'起始日详情和记录排除跨日预告')
        check(dateButton(30).querySelector('.rc-plan'),'结束日显示预告')
        dateButton(30).click();check($('#rc-selection').textContent.includes('12/29 16:00 – 12/30 15:59')&&$('#rc-list').children.length===1,'结束日保留完整预告时间')
        const source=$('#rc-selection .rc-source'),link=source.querySelector('a')
        check(link.href===plan.url&&link.textContent.includes('@thsottiaux')&&link.rel.includes('noreferrer')&&link.target==='_blank','日期可直接访问原帖')
        check(source.textContent.includes('2096-12-29 08:58')&&source.textContent.includes('codex-reset.com')&&source.textContent.includes(plan.en)&&!source.querySelector('img'),'区分发布时间、原文和第三方时段，按纯文本显示')
        lumaLocale='en';dateButton(30).click();dateButton(30).click()
        check($('#rc-selection .rc-source').textContent.includes('Source: @thsottiaux')&&$('#rc-selection .rc-source').textContent.includes('Estimated window'),'英文来源')
        lumaLocale='zh-CN'
        data.history.push({...done,id:plan.id,url:plan.url,at:local(29,22,0)});data.plans=[];$('#rc-refresh').click()
        check(dateButton(30).disabled&&!$('#rc-selection').children.length&&dateButton(29).getAttribute('aria-label').includes('2 条'),'确认后清除预告并按实际日归档')
        data.history=[{...done,announcement:plan}];data.plans=[];$('#rc-refresh').click()
        dateButton(29).click()
        check($('#rc-list small a')?.href===plan.url&&$('#rc-list').textContent.includes('可能对应'),'确认历史可追溯先前预告')
        controller.abort();document.querySelector('output').textContent='pass'
      }catch(e){document.querySelector('output').textContent=e.message}
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('订阅与全局日历独立加载，切换、权限清理、回升和预测',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-quota-view-'))
  try{
    const file=join(dir,'quota.html'),read=f=>readFileSync('theme/'+f,'utf8')
    writeFileSync(file,`<!DOCTYPE html><meta charset="utf-8"><body><div id="dock"></div><output></output><script>
      ${read('panel-help.js')}
    ${languageScript()}
    ${read('quota-view.js')}
      ${read('reset-calendar.js')}
      const root=document.querySelector('#dock').attachShadow({mode:'open'})
      root.innerHTML='<style>'+${JSON.stringify(read('panel.css'))}+'</style><section id="drawer"><div id="content"><article id="reset-calendar"></article></div></section>'
      const $=s=>root.querySelector(s),page=$('article'),controller=new AbortController()
      let now=+new Date(new Date().getFullYear(),new Date().getMonth(),14,10),loads=0,error='',last=0,tick,used=72,stale=false
      Date.now=()=>now;window.setInterval=fn=>{tick=fn;return 1}
      const at=h=>new Date(now+h*3600000).toISOString()
      const account=id=>({id,name:'账号 <img>'+id,status:'available',plan:'Plus',updatedAt:at(0),windows:[
        {type:'weekly',durationSeconds:604800,usedPercent:used,remainingPercent:100-used,elapsedPercent:50,resetAt:at(84),prediction:{risk:'insufficient',target:Date.parse(at(84)),projected:144,limit:8,exhaust:now+32.67*3600000},forecast:{status:'insufficient',estimatedHoursLeft:32.67,hourlyPercent:0.857,recommendedDailyPercent:8}},
        {type:'five_hour',durationSeconds:18000,usedPercent:100,remainingPercent:0,elapsedPercent:60,resetAt:at(2)}]})
      const check=(v,k)=>{if(!v)throw Error(k)}
      try{
        const visible=mountResetCalendar(page,controller.signal)
        page.connect(id=>page.receive(id,last?{history:[{id:String(last),at:last,posted:last,banked:false}],plans:[]}:null))
        page.connectQuota(f=>{
          if(f.kind==='load')loads++
          const accounts=f.source==='proxy'?[account('a'),account('b')]:[{...account('c'),name:'林可'}]
          page.receiveQuota(f.id,error?{error,code:error}:{identity:f.source,data:{accounts,resets:used===10?[{accountId:'b',at:at(0),type:'weekly',reason:'recovery'}]:[],updatedAt:at(0),stale,pool:{total:accounts.length,available:1,abnormal:0,exhausted:1}}})
        })
        let ring
        page.updateRing=value=>ring=value
        page.startQuota('proxy')
        check(loads===1&&ring===0&&!$('#quota-results').children.length,'未开窗也能显示耗尽圆环')
        visible(true)
        const cards=page.querySelectorAll('.q-account .q-window')
        check(cards[0].textContent.includes('5 小时')&&cards[1].textContent.includes('每周'),'周期由短到长')
        check(loads===1&&!page.querySelector('img')&&cards[1].querySelector('.q-track div').style.width==='72%'&&cards[1].querySelector('.q-track i').style.left==='50%'&&$('.q-outlook').innerText.includes('提前 2 天 3 小时'),'进度条与文本')
        check($('#quota-results').textContent.includes('建议每天不超过 8%')&&$('#quota-results').textContent.includes('剩余 0%'),'预算和耗尽')
        check($('#rc-status').textContent.includes('失败')&&$('#rc-list').children.length===2,'全局离线不影响订阅')
        check($('#rc-grid button:enabled').getAttribute('aria-label').includes('2 条记录')&&$('#rc-grid button:enabled small i.rc-sub')&&$('.rc-legend').innerText==='订阅','多账号同日')
        $('#rc-account').value='b';$('#rc-account').onchange();check($('#rc-list').children.length===1,'账号筛选')
        for(const light of [true,false])for(const w of [320,406,560]){
          root.host.toggleAttribute('data-light',light);$('#drawer').style.width=w+'px'
          check($('#content').scrollWidth<=$('#content').clientWidth,'溢出 '+w)
        }
        last=now-86400000;$('#rc-refresh').click();used=10;last=now;$('#rc-refresh').click()
        check($('#quota-status').textContent.includes('额度回升'),'全局确认后复查')
        stale=true;$('#quota-refresh').click();check($('#quota-results').textContent.includes('暂停预测')&&!$('#quota-results').textContent.includes('建议每天'),'过期')
        error='auth';$('#quota-refresh').click();const previous=loads;now+=400000;tick()
        check(!$('#quota-results').children.length&&loads===previous,'鉴权失败清空并暂停')
        error='';stale=false; $('[data-source=official]').click()
        check($('#quota-title').textContent.includes('林可')&&!$('.q-overview')&&$('#rc-account').parentElement.hidden,'切换来源')
        visible(false);check(!$('#quota-results').children.length,'离开清理');controller.abort();document.querySelector('output').textContent='pass'
      }catch(e){document.querySelector('output').textContent=e.message}
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('macOS 额度绑定按白名单传递请求，旧连接不接收结果',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-binding-'))
  const original=process.env.CODEX_HOME
  process.env.CODEX_HOME=dir
  t.after(()=>{if(original===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=original;rmSync(dir,{recursive:true,force:true})})
  let send,result
  const page={connectQuota:fn=>send=fn,receiveQuota:(id,data)=>result=data}
  const root={getElementById:()=>page,querySelector:s=>s==='#reset-calendar'?page:s==='#upgrade'?{}:null}
  const c={send:async()=>{},evaluate:async code=>{
    const {name}=c.upgradeBinding
    return runInNewContext(code,{document:{getElementById:()=>({shadowRoot:root})},window:{[name]:payload=>c.onBinding({name,payload})}})
  }}
  await bindUpgrade(c,()=>{});await showUpgrade(c,'',false)
  const form={id:crypto.randomUUID(),kind:'state',source:'proxy',key:'test-secret'}
  await send({...form,kind:'save'});assert.equal(result,undefined)
  await send(form);assert.equal(result.code,'unconfigured');assert.doesNotMatch(JSON.stringify(result),/test-secret/)
  result=null;const previous=send(form);c.onBinding=null;await previous;assert.equal(result,null)
})
