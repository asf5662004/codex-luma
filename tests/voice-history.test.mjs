import test from 'node:test'
import assert from 'node:assert/strict'
import {recordVoice} from '../theme/usage.mjs'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'

test('语音只取正式转写与指定文档，保留开场、分段和结束语，重复事件不重复显示',()=>{
  const state={}
  const emit=(type,id,fields={})=>recordVoice(state,{type:'realtime_item',payload:{type,id,realtime_session_id:'call',...fields}})
  const start=id=>recordVoice(state,{type:'event_msg',payload:{type:'task_started',turn_id:id}})
  emit('realtime_session_started','start')
  emit('transcript_segment','1',{role:'user',text:' 你'})
  emit('transcript_segment','1',{role:'user',text:' 你'})
  start('turn')
  emit('transcript_segment','2',{role:'user',text:'把计划列出来'})
  emit('transcript_segment','3',{role:'assistant',text:'好。'})
  emit('bem_item_promoted','4',{item_id:'tool',presentation:{type:'whole_item'}})
  emit('bem_item_promoted','5',{item_id:'plan',presentation:{type:'inline_markdown'}})
  emit('transcript_segment','6',{role:'assistant',text:'已列出。'})
  start('tail')
  emit('realtime_session_closed','7')
  emit('transcript_segment','8',{role:'user',text:'ignore'})
  assert.deepEqual([...state.voices],[['turn',[{role:'user',text:' 你把计划列出来'},{role:'assistant',text:'好。'},{markdown:'plan'},{role:'assistant',text:'已列出。'}]]])
})
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('语音记录与表格显示在正文，切换、重挂和卸载不串话或重复',{skip:!existsSync(chrome)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-voice-history-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')
  const file=join(dir,'test.html')
  writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>${read('theme.css')}</style>
    <main><div data-app-action-timeline-scroll><div data-content-search-turn-key="a"><div data-turn-transcript="collapsed">
    <div data-transcript-key="activity-agent-activity-standalone:realtime-transcript:0">重复提问</div>
    <div hidden data-history-message-id="plan"><div data-markdown-text-style="assistant-message"><h2>计划</h2><table><tr><td>验收</td></tr></table><button>复制</button></div></div>
    <div data-transcript-key="assistant-item" data-response-update-thread="x"><div data-markdown-text-style="assistant-message">[COMPLETE] internal</div></div>
    </div></div></div></main><output></output><script>
    ${read('voice-history.js')}
    const controller=new AbortController(),$=s=>document.querySelector(s)
    const check=(v,msg)=>{if(!v)throw Error(msg)}
    try{
      attachVoiceHistory(controller.signal)
      const api=window[Symbol.for('local.luma.voiceHistory')],row=$('[data-content-search-turn-key]')
      const groups=[{turn:'a',closed:true,items:[{role:'user',text:'<img src=x>'},{role:'assistant',text:'回答'},{markdown:'plan'}]}]
      check(api.request().id==='x','定位')
      api.receive('y',groups);check(!$('.cp-voice-history'),'跨会话响应')
      api.receive('x',groups);api.receive('x',groups)
      check($('.cp-voice-document td').offsetHeight&&!$('.cp-voice-history button')&&!$('img'),'安全表格')
      check(document.querySelectorAll('.cp-voice-history').length===1&&!$('main').innerText.includes('internal')&&!$('main').innerText.includes('重复提问'),'去重')
      const doc=$('[data-history-message-id]')
      doc.hidden=false;check(!api.request()&&!$('.cp-voice-document')&&doc.offsetHeight,'展开时保留原表格')
      doc.hidden=true;api.request();check($('.cp-voice-document td').offsetHeight,'重新折叠后恢复表格')
      row.dataset.contentSearchTurnKey='b';api.request();check(!$('.cp-voice-history'),'切换')
      row.dataset.contentSearchTurnKey='a';api.receive('x',groups);check($('.cp-voice-user'),'重挂')
      controller.abort();check(!$('.cp-voice-history')&&!$('[data-cp-voice-original]')&&$('main').innerText.includes('重复提问'),'恢复')
      $('output').textContent='pass'
    }catch(e){$('output').textContent=e.message}
    </script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})
