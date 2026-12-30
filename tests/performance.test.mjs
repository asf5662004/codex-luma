import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,readFileSync,appendFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {languageScript} from '../locales/catalog.mjs'
import {record} from '../theme/usage.mjs'
import {performanceIndex} from '../theme/performance.mjs'
const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')
const {performanceStats,performanceSample}=Function(read('performance.js')+';return {performanceStats,performanceSample}')()
const directory=t=>{const dir=mkdtempSync(join(tmpdir(),'luma-perf-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
test('正文速度独立筛选，推理用量与耗时保留，分位数按线性插值',()=>{
  const sample=performanceSample({tokens:200,body:4000,ms:9000,first:3100,reason:70,calls:2})
  assert.equal(sample.speed,50);assert.equal(sample.duration,9);assert.equal(sample.reasonTokens,70);assert.equal(sample.kind,'multi')
  for(const r of [{tokens:199},{estimated:true},{body:0}])assert.equal(performanceSample({tokens:200,body:4000,...r}).speed,undefined)
  const s=performanceStats([48,49,50,51,202,undefined,NaN]);assert.equal(s.n,5);assert.equal(s.value,50);assert.equal(s.average,80);assert.equal(s.low,48.4)
  assert.equal(performanceStats([5,10]).value,7.5);assert.equal(performanceStats([]).value,undefined)
})
test('索引按轮关联，支持续写、断行、分卷、去重、撤销、重建与文件删除，不保存正文',async t=>{
  const dir=directory(t),folder=join(dir,'sessions/2026/12/30');mkdirSync(folder,{recursive:true})
  const thread='11111111-2222-3333-4444-555555555555',path=join(folder,'rollout-demo-'+thread+'.jsonl')
  const event=(type,payload)=>JSON.stringify({timestamp:new Date().toISOString(),type,payload})+'\r\n'
  const turn=(turn_id,model)=>{
    const emit=(type,fields)=>event('event_msg',{type,turn_id,...fields})
    return emit('task_started')+event('turn_context',{turn_id,model,effort:'high',cwd:'private-path'})+emit('item_completed',{item:{type:'AgentMessage',id:'m',phase:'final_answer',text:'private-content'},content_token_count:500,started_at_ms:1000,completed_at_ms:11000})+emit('task_complete',{duration_ms:12000})
  }
  const load=performanceIndex(dir,record),query={from:0},second=turn('two','B')
  writeFileSync(path,event('session_meta',{model_provider:'luma_session'})+turn('one','A')+second.slice(0,-16))
  const first=await load(query);assert.equal(first.rows.length,1);assert.equal(first.rows[0].model,'A');assert.equal(first.rows[0].provider,'luma_session')
  appendFileSync(path,second.slice(-16));const next=await load(query);assert.equal(next.rows.length,2);assert.equal(next.rows.find(r=>r.id==='two').model,'B')
  const split=path.replace('.jsonl','_2.jsonl');writeFileSync(split,second+turn('bad','C').replace('task_complete','turn_aborted'))
  assert.equal((await load({...query,rebuild:true})).rows.length,2)
  assert.doesNotMatch(readFileSync(join(dir,'luma-performance-v1.json'),'utf8'),/private-/)
  assert.equal((await performanceIndex(dir,record)(query)).rows.length,2)
  rmSync(path);assert.equal((await load(query)).rows.length,1)
  writeFileSync(split,'');assert.equal((await load(query)).rows.length,0)
  await assert.rejects(load({...query,signal:AbortSignal.abort()}))
})
const chrome=process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('模型性能面板双语切换、窄屏、基准、趋势断点、历史开关、失败恢复、跳转与关闭',{skip:!existsSync(chrome)},t=>{
  const dir=directory(t),html=join(dir,'test.html')
  writeFileSync(html,`<!doctype html><meta charset="utf-8"><body><script>
  const lumaLanguage={mode:'zh-CN',system:'zh-CN'}
  ${languageScript()}
  ${read('performance.js')}
  let route
  function titleShell(){return {router:{navigate:path=>route=path}}}
  ;(async()=>{
    const host=document.createElement('div');document.body.append(host);host.dataset.light=''
    const root=host.attachShadow({mode:'open'});root.innerHTML='<style>'+${JSON.stringify(read('panel.css'))}+'</style>'
    localStorage.setItem('local-reader-usage-since',String(Date.now()+1000))
    const controller=new AbortController(),opt={statHistory:true},p=mountPerformance(root,opt,controller.signal,()=>p.visible(false))
    const api=window[Symbol.for('local.luma.performance')],q=s=>root.querySelector(s),el=k=>q('[data-perf="'+k+'"]'),check=(x,label)=>{if(!x)throw Error(label)}
    const choose=(k,v)=>{const b=el(k);b.value=v;b.onchange()}
    const rows=Array.from({length:32},(_,i)=>({model:i<16?'Astra':'Sol',at:Date.now()-(i%2)*172800000,body:5000,tokens:i<16?250:500,ms:10000,first:900,thread:'11111111-2222-3333-4444-555555555555',effort:'high',calls:2,reason:40}))
    const send=()=>{const id=api.request().id;api.receive(id,{rows});api.receive(id,{done:true})}
    p.visible(true);send();check(q('.pf-card b').textContent==='100 tok/s','ranking')
    choose('base','Astra');check(q('.pf-body').textContent.includes('+100%'),'baseline')
    el('trend').click();check(q('.pf-chart path[fill=none]').getAttribute('d').split('M').length===3,'missing day')
    for(const locale of ['en','zh-CN']){
      lumaLocale=locale;window.dispatchEvent(new Event('luma-language'))
      for(const width of [320,406,620])for(const tab of ['compare','trend','details']){
        p.panel.style.width=width+'px';el(tab).click();q('.pf-extra').open=true;q('.pf-card').open=true
        check(q('.pf-body').scrollWidth<=q('.pf-body').clientWidth,'overflow '+width+tab)
        if(locale==='en')check(!/[一-龥]/.test(p.panel.innerText),'translation '+tab)
      }
    }
    el('open').click();await Promise.resolve();check(route==='/local/'+rows[0].thread&&p.panel.hidden,'navigation')
    p.visible(true);api.receive(api.request().id,{error:true});check(p.panel.textContent.includes('读取失败'),'error')
    opt.statHistory=false;localStorage.setItem('local-reader-usage-since',String(Date.now()+100));el('refresh').click();send();check(!q('.pf-card'),'disabled history')
    opt.statHistory=true;el('compare').click();if(api.request())send();choose('metric','reasonTokens');check(q('.pf-card b').textContent==='40','reasoning')
    choose('metric','speed');p.panel.style.left='12px';p.entry.hidden=true
    if(!${!!process.env.LUMA_PERF_CAPTURE}){controller.abort();check(!window[Symbol.for('local.luma.performance')],'dispose')}
    document.title='passed'
  })().catch(e=>document.title=e.stack)
  </script>`)
  const capture=process.env.LUMA_PERF_CAPTURE
  const result=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--disable-extensions','--user-data-dir='+join(dir,'profile'),'--window-size=670,760',...(capture?['--screenshot='+capture]:[]),'--dump-dom',pathToFileURL(html).href],{encoding:'utf8',stdio:['ignore','pipe','pipe']})
  assert.equal(result.match(/<title>(.*?)<\/title>/s)?.[1],'passed')
})
