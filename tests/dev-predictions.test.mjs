import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {mountPredictions,suggestion} from '../scripts/dev-predictions.mjs'

test('只接受单行高置信度普通文本',()=>{
  for(const s of ['','/run','!command','one\ntwo','x'.repeat(65),'\u202eabc']){
    assert.equal(suggestion(JSON.stringify({suggestion:s,confidence:1})),'')
  }
  assert.equal(suggestion('{"suggestion":"继续","confidence":0.2}'),'')
  assert.throws(()=>suggestion('invalid'))
})
async function fixture({provider='luma_cliproxyapi',enabled=true,hold=false,hidden=false,hideOnResponse=false,cssBlocked=false,recover=false,withToggle=false}={}){
  const listeners={},calls=[],line={},window={addEventListener(type,handler){listeners[type]=handler}}
  let tick,change
  const toggle={disabled:true,addEventListener(type,handler){change=handler}}
  const frame={isConnected:true,style:{setProperty(k,v){this[k]=v},removeProperty(k){delete this[k]}},setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]}}
  const paragraph={matches:()=>true,offsetWidth:700,offsetHeight:20}
  const getComputedStyle=()=>({content:cssBlocked?'none':frame.style['--luma-next'],visibility:'visible',display:'block',opacity:1})
  const row={offsetWidth:800,dataset:{responseUpdateThread:'abc',responseUpdateTurn:'xyz'}}
  const editor={parentElement:frame,offsetWidth:800,textContent:'',childElementCount:1,firstElementChild:paragraph,contains:t=>t===editor,querySelector:()=>null,
    closest:s=>s==='main'?{querySelectorAll:()=>[row]}:{querySelector:()=>null,querySelectorAll:()=>[]}}
  const document={hidden,activeElement:editor,head:{append(){}},createElement:()=>({remove(){}}),getElementById:()=>({shadowRoot:{querySelector:q=>q==='#prediction-switch'?(withToggle?toggle:null):line}}),querySelectorAll:()=>[editor],
    execCommand(cmd,ui,text){assert.equal(cmd,'insertText');editor.textContent=text;return true}}
  const receive=data=>listeners.message({source:window,data:{hostId:'local',...data}})
  const request=async(_, {request:{method,id,params}})=>{
    calls.push(method)
    if(method==='config/value/write'){
      assert.equal(params.keyPath,'desktop.composer-predictions-enabled')
      enabled=params.value
    }
    if(method==='thread/sample'){
      assert.equal(params.expectedTurnId,'xyz')
      assert.equal(params.disableMcp,true)
      if(hideOnResponse)editor.offsetWidth=0
      if(hold)return
    }
    const result={config:{desktop:{'composer-predictions-enabled':enabled}},thread:{id:'abc',status:{type:'idle'},modelProvider:provider},text:'{"suggestion":"查看详情","confidence":0.9}'}
    receive({type:'mcp-response',message:{id,result}})
  }
  const source=String(mountPredictions).replace(/  const script=[\s\S]*?  if\(!service/,'  const service={}\n  if(!service')
  await runInNewContext('('+source+')(parse)',{parse:suggestion,window,document,request,getComputedStyle,queueMicrotask,AbortController,crypto,getSelection:()=>({anchorNode:editor}),setTimeout:(fn,ms)=>setTimeout(fn,ms===650?0:ms),clearTimeout,setInterval:fn=>{tick=fn;return 0},clearInterval})
  await new Promise(r=>setTimeout(r,0))
  const complete=()=>receive({type:'mcp-notification',method:'turn/completed',params:{threadId:'abc',turn:{id:'xyz',status:'completed'}}})
  if(recover){
    const api=window[Symbol.for('local.luma.predictions')]
    document.querySelectorAll=s=>s.includes('response-update')?[row]:[editor]
    api.completed('abc',[{at:Date.now(),id:'xyz'}])
    document.querySelectorAll=()=>[editor]
  }else complete()
  await new Promise(r=>setTimeout(r,15))
  const key=(key,extras={})=>listeners.keydown({key,isTrusted:true,target:editor,preventDefault(){},stopImmediatePropagation(){},...extras})
  return {document,calls,key,editor,row,complete,listeners,toggle,tick,change,ghost:()=>frame.style['--luma-next']&&JSON.parse(frame.style['--luma-next'])}
}
test('建议不写草稿，原始 Enter 接受，不派发发送请求',async()=>{
  const f=await fixture()
  assert.equal(f.ghost(),'查看详情')
  assert.equal(f.editor.textContent,'')
  f.complete()
  f.key('Enter',{isTrusted:false})
  assert.equal(f.editor.textContent,'')
  f.key('Enter')
  assert.equal(f.editor.textContent,'查看详情')
  assert.equal(f.ghost(),undefined)
  assert.deepEqual(f.calls,['config/read','thread/read','thread/sample'])
})
test('关闭预测或使用其他供应商时不采样',async()=>{
  for(const opts of [{enabled:false},{provider:'openai'}])assert.equal((await fixture(opts)).calls.includes('thread/sample'),false)
})
test('输入法、切换会话、已有草稿、Esc 均不接受建议',async()=>{
  for(const op of ['composition','navigate','draft','escape']){
    const f=await fixture()
    if(op==='navigate')f.row.dataset.responseUpdateThread='other'
    if(op==='draft')f.editor.textContent='draft'
    if(op==='escape')f.key('Escape')
    f.key('Enter',{isComposing:op==='composition'})
    assert.equal(f.editor.textContent,op==='draft'?'draft':'')
    assert.equal(f.ghost(),undefined)
  }
})
test('输入时取消未完成的采样',async()=>{
  const f=await fixture({hold:true})
  f.listeners.beforeinput({target:f.editor})
  assert.equal(f.calls.at(-1),'thread/sample/cancel')
})

test('漏掉完成通知时由本地轮次记录触发，重绘后保留建议',async()=>{
  const f=await fixture({provider:'cliproxyapi',recover:true})
  assert.equal(f.ghost(),'查看详情')
  f.editor.firstElementChild={matches:()=>true,offsetWidth:700,offsetHeight:20}
  let tab=false
  f.key('Tab',{preventDefault(){tab=true}})
  assert.ok(tab)
  assert.equal(f.editor.textContent,'查看详情')
  assert.equal(f.ghost(),undefined)
})
test('支持代码围栏包裹的 JSON',()=>{
  assert.equal(suggestion('```json\n{"suggestion":"查看详情","confidence":0.9}\n```'),'查看详情')
})

test('开关读取客户端设置，关闭后立即移除建议并回读确认',async()=>{
 const f=await fixture({withToggle:true})
 assert.equal(f.toggle.checked,true)
 assert.equal(f.ghost(),'查看详情')
 f.toggle.checked=false
 await f.change({isTrusted:true})
 assert.equal(f.ghost(),undefined)
 assert.equal(f.toggle.checked,false)
 assert.deepEqual(f.calls.slice(-2),['config/value/write','config/read'])
 const off=await fixture({withToggle:true,enabled:false})
 assert.deepEqual(off.calls,['config/read'])
 off.toggle.checked=true
 await off.change({isTrusted:true})
 assert.equal(off.toggle.checked,true)
})
test('采样时短暂隐藏输入框不取消，切换对话仍取消',async()=>{
 const f=await fixture({hold:true})
 f.editor.offsetWidth=0
 f.tick()
 assert.equal(f.calls.at(-1),'thread/sample')
 f.editor.offsetWidth=800
 f.row.dataset.responseUpdateThread='another'
 f.tick()
 assert.equal(f.calls.at(-1),'thread/sample/cancel')
})

test('后台完成时等到原会话可见才发起一次预测',async()=>{
 const f=await fixture({hidden:true})
 assert.deepEqual(f.calls,[])
 f.document.hidden=false
 f.tick()
 f.tick()
 await new Promise(r=>setTimeout(r,15))
 assert.equal(f.ghost(),'查看详情')
 assert.equal(f.calls.filter(m=>m==='thread/sample').length,1)
})
test('响应返回时输入框已隐藏，恢复后显示同一建议，不写草稿',async()=>{
 const f=await fixture({hideOnResponse:true})
 assert.equal(f.ghost(),undefined)
 f.tick()
 f.editor.offsetWidth=800
 f.tick()
 assert.equal(f.ghost(),'查看详情')
 assert.equal(f.editor.textContent,'')
 assert.equal(f.calls.filter(m=>m==='thread/sample').length,1)
})

test('跨会话隐藏并按轮次恢复，Esc 后不复现',async()=>{
 const f=await fixture()
 const switchTo=id=>{f.row.dataset.responseUpdateThread=id;f.tick()}
 switchTo('other')
 assert.equal(f.ghost(),undefined)
 switchTo('abc')
 assert.equal(f.ghost(),'查看详情')
 f.key('Escape')
 switchTo('other');switchTo('abc')
 assert.equal(f.ghost(),undefined)
 assert.equal(f.calls.filter(x=>x==='thread/sample').length,1)
})
test('返回时轮次不同不恢复旧建议',async()=>{
 const f=await fixture()
 f.row.dataset.responseUpdateThread='other';f.tick()
 f.row.dataset.responseUpdateThread='abc';f.row.dataset.responseUpdateTurn='new';f.tick()
 assert.equal(f.ghost(),undefined)
})

test('实际占位样式未生效时不得拦截 Tab 或写入建议',async()=>{
 const f=await fixture({cssBlocked:true})
 assert.equal(f.ghost(),undefined)
 let blocked=false
 f.key('Tab',{preventDefault(){blocked=true}})
 assert.equal(blocked,false)
 assert.equal(f.editor.textContent,'')
})
