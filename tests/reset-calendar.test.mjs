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
const row=(id,h,extra={})=>({id,at:iso(h),kind:'reset',state:'confirmed',quote:'Example',quote_zh:'<img src=x> 公告',source_url:'https://x.com/thsottiaux/status/123',...extra})
const timeline={events:[row('a',-100),row('duplicate',-99),row('b',-52),row('c',-30,{observed_at:iso(-28)}),row('bank',-27,{kind:'banked',source_url:'javascript:bad'}),
  row('old',-50,{state:'preview'}),row('soon',-4,{state:'announced',mentioned_times:[{iso:iso(.5),raw:'by 5 pm'}]}),
  row('unknown',-1,{state:'preview'}),row('waiting',-5,{state:'announced',mentioned_times:[{iso:iso(-3),end_iso:iso(-2)}]})]}
test('重置时间线按生效或观察时间去重，分离备用额度、预告、待定及已过期窗口',()=>{
  const {stats,history,plans}=parseTimeline(timeline)
  assert.deepEqual(stats,{last:now-28*hour,total:3,average:'1.5',median:'1.5'})
  assert.equal(history[0].url,'');assert.equal(history[1].basis,'观察')
  assert.deepEqual(plans.map(r=>r.id),['waiting','soon','unknown'])
  assert.equal(plans[0].end,now-2*hour);assert.equal(plans[1].qualifier,'前');assert.equal(plans[2].at,null)
  assert.throws(()=>parseTimeline({events:[]}));assert.throws(()=>parseTimeline({events:[row('bad',0,{at:'bad'})]}))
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
    assert.equal(url,'https://codex-reset.opentunnel.asia/api/timeline');assert.equal(options.headers,undefined)
    return {ok:++count>1,json:async()=>timeline}
  })
  await bindUpgrade(c,()=>{});await showUpgrade(c,'',false)
  await send('bad');assert.equal(count,0)
  await send(crypto.randomUUID());assert.equal(reply,null)
  await send(crypto.randomUUID());assert.equal(reply.stats.total,3)
})
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('日历页面按需轮询，筛选、翻译、月份切换、缓存和失败恢复',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-calendar-'))
  try{
    const file=join(dir,'calendar.html')
    const read=f=>readFileSync('theme/'+f,'utf8')
    writeFileSync(file,`<!DOCTYPE html><meta charset="utf-8"><body><div id="dock"></div><output></output><script>
      ${read('reset-calendar.js')}
      const root=document.querySelector('#dock').attachShadow({mode:'open'})
      root.innerHTML='<style>'+${JSON.stringify(read('panel.css'))}+'</style><section id="drawer"><div id="content"><article id="reset-calendar"></article></div></section>'
      const $=s=>root.querySelector(s),page=$('article'),controller=new AbortController(),data=${JSON.stringify(parseTimeline(timeline))}
      let count=0,fail=false,tick,interval,stopped=false
      window.setInterval=fn=>{tick=fn;return 1};window.clearInterval=id=>{if(id)stopped=true}
      const check=(v,k)=>{if(!v)throw Error(k)}
      try{
        const visible=mountResetCalendar(page,controller.signal)
        page.connect(id=>{count++;page.receive(id,fail?null:data)})
        check(count===0,'不应后台加载');visible(true)
        check(count===1&&$('#rc-plans').textContent.includes('等待确认')&&$('#rc-plans').textContent.includes('距截止')&&$('#rc-plans').textContent.includes('时间待定'),'预告')
        check(!page.querySelector('img'),'纯文本')
        for(const w of [320,406,560]){ $('#drawer').style.width=w+'px';check($('#content').scrollWidth<=$('#content').clientWidth,'overflow '+w) }
        $('[data-kind=banked]').click();check($('#rc-list').children.length===1,'备用筛选')
        $('#rc-list summary').click();$('#rc-list button').click();check($('#rc-list').textContent.includes('Example'),'英文')
        const month=$('.rc-month strong').textContent
        $('.rc-month button').click();check($('.rc-month strong').textContent!==month,'上个月')
        $('.rc-month button:nth-child(2)').click();check($('.rc-month strong').textContent===month,'今天')
        if(!$('#rc-grid button:enabled'))$('.rc-month button').click()
        $('#rc-grid button:enabled').click();check(!$('#rc-clear').hidden,'按日');$('#rc-clear').click()
        fail=true;$('#rc-refresh').click();check($('#rc-status').textContent.includes('缓存')&&$('#rc-list').children.length===4,'离线缓存')
        fail=false;$('#rc-refresh').click();check(!$('#rc-status').textContent.includes('失败'),'重试')
        visible(false);check(stopped,'停止轮询');visible(true);check(count===3,'复用缓存')
        const base=Date.now();Date.now=()=>base+61000;tick();check(count===4,'临近一分钟刷新')
        controller.abort();document.querySelector('output').textContent='pass'
      }catch(e){document.querySelector('output').textContent=e.message}
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
