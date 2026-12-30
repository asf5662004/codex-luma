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
const {performanceStats,performanceSample,performanceSummary}=Function(read('performance.js')+';return {performanceStats,performanceSample,performanceSummary}')()
const directory=t=>{const dir=mkdtempSync(join(tmpdir(),'luma-perf-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir}
test('速度按有效输出量与流式时长加权，保留单独的中位数和其他指标',()=>{
  const sample=performanceSample({tokens:200,body:4000,output:300,decodeMs:5000,ms:9000,first:3100,reason:70,calls:2})
  assert.equal(sample.speed,60);assert.equal(sample.duration,9);assert.equal(sample.reasonTokens,70);assert.equal(sample.kind,'multi')
  const missing=performanceSample({tokens:300,body:4000,output:600,ms:13000,first:900,calls:2})
  assert.equal(missing.speed,undefined)
  const list=[sample,missing,performanceSample({output:120,decodeMs:1000,approximate:true})]
  const weighted=performanceSummary(list,'speed','weighted')
  assert.equal(weighted.value,70);assert.equal(weighted.n,2);assert.ok(weighted.approximate)
  assert.equal(performanceSummary(list,'speed','median').value,90)
  assert.equal(performanceSummary(list,'latency','median').value,2)
  const s=performanceStats([48,49,50,51,202,undefined,NaN]);assert.equal(s.n,5);assert.equal(s.value,50);assert.equal(s.average,80);assert.equal(s.low,48.4)
  assert.equal(performanceStats([5,10]).value,7.5);assert.equal(performanceStats([]).value,undefined)
})
test('索引按轮关联，支持续写、断行、分卷、去重、撤销、重建与文件删除，不保存正文',async t=>{
  const dir=directory(t),folder=join(dir,'sessions/2026/12/30');mkdirSync(folder,{recursive:true})
  const thread='11111111-2222-3333-4444-555555555555',path=join(folder,'rollout-demo-'+thread+'.jsonl')
  const event=(type,payload)=>JSON.stringify({timestamp:new Date().toISOString(),type,payload})+'\r\n'
  const turn=(turn_id,model)=>{
    const emit=(type,fields)=>event('event_msg',{type,turn_id,...fields})
    return emit('task_started')+event('turn_context',{turn_id,model,effort:'high',cwd:'private-path'})+emit('item_completed',{item:{type:'AgentMessage',id:'m',phase:'final_answer',text:'private-content'},content_token_count:500,started_at_ms:1000,completed_at_ms:11000})+event('token_usage_record',{turn_id,model,response_id:'private-request-'+turn_id,usage:{input_tokens:1,output_tokens:600,reasoning_output_tokens:50}})+emit('task_complete',{duration_ms:12000,time_to_first_token_ms:1500})
  }
  const load=performanceIndex(dir,record),query={from:0},second=turn('two','B')
  writeFileSync(path,event('session_meta',{model_provider:'luma_session'})+turn('one','A')+second.slice(0,-16))
  writeFileSync(join(dir,'luma-performance-v1.json'),JSON.stringify({legacy:{rows:[{id:'old'}]}}))
  const first=await load(query);assert.equal(first.rows[0].decodeMs,10500);assert.equal(first.rows[0].approximate,true);assert.equal(first.rows.length,1);assert.equal(first.rows[0].model,'A');assert.equal(first.rows[0].provider,'luma_session')
  appendFileSync(path,second.slice(-16));const next=await load(query);assert.equal(next.rows.length,2);assert.equal(next.rows.find(r=>r.id==='two').model,'B')
  const split=path.replace('.jsonl','_2.jsonl');writeFileSync(split,second+turn('bad','C').replace('task_complete','turn_aborted'))
  assert.equal((await load({...query,rebuild:true})).rows.length,2)
  assert.doesNotMatch(readFileSync(join(dir,'luma-performance-v5.json'),'utf8'),/private-/)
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
    const rows=Array.from({length:32},(_,i)=>({model:i<16?'Astra':'Sol',at:Date.now()-(i%2)*172800000,body:4000,tokens:120,output:i<16?250:500,decodeMs:5000,approximate:true,ms:10000,first:900,thread:'11111111-2222-3333-4444-555555555555',effort:'high',calls:2,reason:40}))
    const send=()=>{const id=api.request().id;api.receive(id,{rows});api.receive(id,{done:true})}
    const writing=document.createElement('div');writing.id='writing';writing.currentModel=()=>'Astra';root.append(writing)
    p.visible(true);send();check(q('.pf-card b').textContent==='≈ 100.0 tok/s','ranking')
    check(q('.pf-current').parentElement.querySelector('strong').textContent==='Astra'&&!el('method').closest('details').open,'current and simplified controls')
    check(!q('.pf-card').textContent.includes('1,000 Token')&&el('method').value==='weighted'&&q('.pf-caution'),'weighted default and warning')
    el('trend').click();check(el('focusModel').value==='Astra'&&q('.pf-body').textContent.includes('可比记录不足'),'prefer current')
    el('compare').click();el('viewTrend').click();check(el('focusModel').value==='Sol'&&root.querySelectorAll('.pf-chart path[fill=none]').length===1,'direct trend')
    el('multi').click();check(root.querySelectorAll('.pf-chart path[fill=none]').length===2,'compare lines');el('multi').click()
    const previous=rows.map(r=>({...r,at:r.at-7*86400000,first:1800,decodeMs:10000}));rows.push(...previous)
    el('refresh').click();send();check(q('.pf-headline').textContent.includes('快了约 100%'),'speed change')
    el('latency').click();check(q('.pf-headline').textContent.includes('缩短约 50%'),'latency direction')
    el('speed').click();check(el('method').value==='weighted','restore weighting');check(!el('metric').closest('details').open,'quick switch keeps advanced settings closed')
    choose('range','hours');check(!q('.pf-chart text')&&q('.pf-axis').textContent.includes(':'),'automatic hourly scale')
    choose('range','week');el('compare').click();rows.splice(32)
    choose('base','Astra');check(q('.pf-body').textContent.includes('+100%'),'baseline')
    el('trend').click();check(q('.pf-chart path[fill=none]').getAttribute('d').split('M').length===3,'missing day')
    check(p.panel.offsetWidth===400,'responsive width at 670px')
    for(const locale of ['en','zh-CN']){
      lumaLocale=locale;window.dispatchEvent(new Event('luma-language'))
      for(const width of [300,360,406,480])for(const tab of ['compare','trend','details']){
        p.panel.style.width=width+'px';el(tab).click();q('.pf-extra').open=true;q('.pf-card').open=true
        check(q('.pf-body').scrollWidth<=q('.pf-body').clientWidth,'overflow '+width+tab)
        const left=selector=>q(selector).getBoundingClientRect().left
        const edge=left('.pf-toolbar')
        for(const selector of ['.usage-head strong','.pf-tabs button','.pf-card',...(tab==='trend'?['.pf-chart']:[])])
          check(Math.abs(left(selector)-edge)<1,'misaligned '+selector+' '+width+tab)
        check(q('.pf-tabs').scrollWidth<=q('.pf-tabs').clientWidth,'tab overflow '+width+tab)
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

test('重建逐次流式耗时，隔离并发与工具执行，按有效输出加权，重建索引可复用轮转前的时间',async t=>{
  const {DatabaseSync}=process.getBuiltinModule('node:sqlite')
  const dir=directory(t),folder=join(dir,'sessions');mkdirSync(folder)
  const thread='11111111-2222-3333-4444-555555555555',turn='22222222-2222-3333-4444-555555555555'
  const path=join(folder,'rollout-demo-'+thread+'.jsonl'),db=new DatabaseSync(join(dir,'logs_2.sqlite'))
  db.exec('CREATE TABLE logs(id INTEGER PRIMARY KEY,ts,ts_nanos,target,thread_id,feedback_log_body)')
  const log=(ms,type,done=false,id=turn,owner=thread)=>db.prepare('INSERT INTO logs VALUES(NULL,?,?,?,?,?)').run(
    1000+Math.floor(ms/1000),ms%1000*1e6,'codex_core::stream_events_utils',owner,
    `turn_id="${id}" ${done?'handle_output_item_done:':''}${done&&type==='function_call'?'ToolCall:':`Output item item_type="${type}"`} private-body`)
  const emit=(ms,type,payload)=>JSON.stringify({timestamp:new Date(1000000+ms).toISOString(),type,payload})+'\n'
  const usage=(ms,id,output,raw)=>emit(ms,'token_usage_record',{turn_id:turn,thread_id:thread,response_id:'private-'+id,streaming_duration_ms:raw,usage:{input_tokens:1,output_tokens:output,reasoning_output_tokens:0}})
  const item=(ms,type)=>emit(ms,'response_item',{type,role:'assistant',text:'private-content'})
  const start=emit(0,'event_msg',{type:'task_started',turn_id:turn}),end=emit(20000,'event_msg',{type:'task_complete',turn_id:turn,duration_ms:20000,time_to_first_token_ms:1000})
  const first=item(2000,'reasoning')+item(3000,'function_call')+usage(3010,'a',100)
  const rest=item(8000,'function_call_output')+item(15100,'function_call')+usage(15110,'b',30)+item(18100,'message')+usage(18110,'c',200)
  const load=performanceIndex(dir,record),read=async data=>{writeFileSync(path,data);return (await load({from:0,rebuild:true})).rows[0]}
  log(1000,'reasoning');log(2000,'reasoning',true);log(2100,'function_call');log(3000,'function_call',true)
  log(15000,'function_call');log(15100,'function_call',true);log(16100,'message');log(18100,'message',true,thread);log(18100,'message',true,turn,turn)
  const incomplete=await read(start+first+rest+end)
  assert.deepEqual(incomplete.partial,{calls:1,tokens:100,ms:2000})
  assert.equal(performanceSample(incomplete).speed,undefined)
  log(18100,'message',true)
  const filtered=await read(start+first+usage(3011,'a',100)+rest+end)
  assert.deepEqual(filtered.partial,{calls:2,tokens:300,ms:4000})
  assert.equal(performanceSample(filtered).speed,undefined)
  const good=rest.replace(usage(15110,'b',30),usage(15110,'b',30,1000))
  const r=await read(start+first+good+end)
  assert.equal(r.output,330);assert.equal(r.decodeTokens,330);assert.equal(r.decodeMs,5000);assert.equal(r.reconstructed,true)
  const sample=performanceSample(r);assert.equal(sample.speed,66);assert.equal(sample.reason,'reconstructed')
  assert.equal(performanceSummary([sample,performanceSample({output:100,decodeMs:1000})],'speed','weighted').value,430/6)
  assert.equal((await read(start+first+usage(3011,'a',101)+rest+end)).decodeMs,undefined)
  assert.deepEqual((await read(start+first.replace('reasoning','message')+rest+end)).partial,{calls:1,tokens:200,ms:2000})
  assert.equal((await read(start+first.replace(usage(3010,'a',100),usage(3010,'a',100,1500))+rest+end)).partial.ms,3500)
  const single=await read(start+item(2000,'reasoning')+usage(2010,'d',50)+end)
  assert.equal(single.decodeMs,1000);assert.ok(single.reconstructed)
  const delayed=(id='r',begin=1000,finish=2000)=>emit(2000,'event_msg',{type:'item_completed',turn_id:turn,
    item:{type:'Reasoning',id},started_at_ms:1000000+begin,completed_at_ms:1000000+finish})+
    emit(2105,'response_item',{type:'reasoning',id:'r'})+item(3000,'function_call')+usage(3010,'a',100)
  const late=await read(start+delayed()+rest+end)
  assert.equal(late.partial.ms,4000);assert.equal(late.partial.tokens,300)
  for(const mismatch of [delayed('wrong'),delayed('r',1200),delayed('r',1000,1800)]){
    assert.equal((await read(start+mismatch+rest+end)).decodeMs,undefined)
  }
  const compact=item(5100,'message')+usage(5110,'summary',3589)+emit(5120,'compacted',{compaction_response_id:'private-summary',latest_token_usage_record:{response_id:'private-summary'}})
  const compressed=await read(start+first+compact+rest+end)
  assert.equal(compressed.calls,4);assert.equal(compressed.output,3919)
  assert.equal(compressed.partial.tokens,300);assert.equal(compressed.partial.ms,4000)
  assert.equal((await read(start+first+compact.replace('private-summary','other')+rest+end)).decodeMs,undefined)
  assert.equal((await read(start+first+compact+rest.replace('message','reasoning')+end)).decodeMs,undefined)
  assert.equal((await read(start+compact+end)).decodeMs,undefined)
  db.exec('DELETE FROM logs');db.close()
  assert.equal((await read(start+first+rest+end)).partial.ms,4000)
  assert.equal((await read(start+first+rest.replace('private-c"','private-new"')+end)).decodeMs,undefined)
  assert.doesNotMatch(readFileSync(join(dir,'luma-stream-times.sqlite'),'utf8'),/private-/)
})
