import {languageScript} from '../locales/catalog.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../theme/metrics.js',import.meta.url),'utf8')
const createRate=()=>runInNewContext(source+';createLiveRate()')

test('实时估速按增量计算，排除历史文字、等待、重绘和三秒前的突发输出',()=>{
  const rate=createRate()
  assert.equal(rate('历史',0),null)
  assert.equal(rate('历史文字',250),null)
  assert.equal(rate('历史文字abcd',500),6)
  assert.equal(rate('历史文字abcd',2000),null)
  assert.equal(rate('历史文字abcd新',2500),2)
  assert.equal(rate('重绘',2600),null)
  let text='重绘'+'字'.repeat(100)
  rate(text,2850)
  for(let n=1;n<=12;n++)assert.equal(rate(text+='字',2850+n*250),n===12?4:(100+n)*4/(1+n))
})

test('实时开关独立于完成统计，跟随最新一轮正文，停止或卸载时清理',()=>{
  let now=0,tick,stop=true,visible=true,cleared=false
  const opt={enabled:true,statLive:true,statSpeed:false}
  const ctrl=new AbortController()
  const badge={classList:{add(){},remove(){}},dataset:{},getAnimations:()=>[],
    remove(){this.isConnected=false;this.parentElement=null},addEventListener(){}}
  const body={textContent:'',after(el){this.nextElementSibling=el;el.parentElement=host;el.isConnected=true}}
  const response={dataset:{transcriptKey:'activity-commands:initial'},querySelector:()=>null}
  const host={dataset:{responseUpdateItem:'answer'},querySelector:()=>body}
  const live={append(el){el.parentElement=this;el.isConnected=true},closest:()=>null,querySelector:()=>response,querySelectorAll:()=>body.textContent?[host]:[]}
  const thread={querySelectorAll:()=>[{},live]}
  const button={offsetWidth:28,closest:()=>thread}
  const document={get hidden(){return !visible},createElement:()=>badge,addEventListener(){},
    querySelectorAll:()=>stop?[{offsetWidth:0},button]:[]}
  runInNewContext(source+';attachLiveSpeed(opt,signal)',{document,opt,signal:ctrl.signal,
    performance:{now:()=>now},setInterval(fn,ms){assert.equal(ms,250);tick=fn;return 1},clearInterval(){cleared=true}})
  assert.equal(badge.parentElement,live)
  assert.equal(badge.textContent,'执行中 0s')
  function step(ms){now+=ms;tick()}
  body.textContent='开始';step(500)
  body.textContent+='正文';step(500)
  assert.equal(body.nextElementSibling,badge)
  assert.equal(badge.parentElement,host)
  assert.equal(badge.textContent,'≈ 4.0 tok/s')
  const next={...live}
  thread.querySelectorAll=()=>[live,next]
  step(250)
  assert.equal(badge.textContent,'等待输出')
  body.textContent+='下一轮';step(500)
  assert.equal(badge.textContent,'≈ 6.0 tok/s')
  step(1500)
  assert.equal(badge.textContent,'等待输出')
  body.textContent='';response.dataset.transcriptKey='response-placeholder';step(500)
  assert.equal(badge.textContent,'思考中 0s')
  visible=false;step(250);assert.ok(!badge.isConnected)
  visible=true;step(250);assert.ok(badge.isConnected)
  opt.statLive=false;step(250);assert.ok(!badge.isConnected)
  opt.statLive=true;step(250);assert.ok(badge.isConnected)
  stop=false;step(250);assert.ok(!badge.isConnected)
  stop=true;step(250);ctrl.abort();assert.ok(cleared&&!badge.isConnected)
})

test('切换会话后相同统计不再触发页面刷新，更新和关闭仍生效',()=>{
  let label,changes=0,widthReads=0
  const row={querySelector:()=>label,append(el){label=el}}
  const response={dataset:{responseUpdateThread:'a',responseUpdateTurn:'1',finalResponse:'true'},
    get clientWidth(){widthReads++;return 400},querySelector:()=>row}
  const document={body:{append(){}},addEventListener(){},
    querySelectorAll(q){return q==='.cp-usage'?(label?[label]:[]):q.startsWith('main [data-response-update-thread')?[response]:[]},
    createElement(){return {dataset:{},addEventListener(){},remove(){if(this===label)label=null},matches:()=>false,
      setAttribute(k,v){if(k==='aria-label')changes++;this[k]=v},getAttribute(k){return this[k]}}}}
  const window={addEventListener(){}},opt={enabled:true,statOutput:true,statHistory:true,statDetails:true}
  const render=runInNewContext(source+';attachMetrics(opt,signal)',{formatMessage:runInNewContext(languageScript()+';formatMessage'),document,window,opt,signal:new AbortController().signal,
    localStorage:{getItem(){},setItem(){}},setInterval(){},clearInterval(){}})
  const api=window[Symbol.for('local.reader.usage')]
  const receive=output=>api.receive('a',[{id:'1',output,input:20,reason:1,calls:1}])
  receive(5)
  assert.match(label['aria-label'],/5 tok/)
  render();render()
  assert.equal(changes,1)
  receive(7)
  assert.match(label['aria-label'],/7 tok/)
  opt.statDetails=false;render()
  assert.equal(label['aria-label'],label.textContent)
  assert.equal(label.tabIndex,-1)
  response.dataset.responseUpdateThread='b';widthReads=0;render()
  assert.equal(label,null)
  assert.equal(widthReads,0)
  assert.equal(api.request().id,'b')
  response.dataset.responseUpdateThread='a';render()
  assert.match(label.textContent,/7 tok/)
  opt.statSpeed=true;opt.statFirst=true;opt.statTime=true
  api.receive('a',[{id:'1',output:5048,input:1,reason:83,calls:1,decodeMs:103871,approximate:true,first:10105,ms:113976}])
  assert.match(label.textContent,/速度 ≈ 48.6 tok\/s.*首字 10.11 s.*整轮输出 5,048 tok.*总耗时 1分54秒/)
  api.receive('a',[{id:'1',output:500,input:1,reason:83,calls:2,first:2000,ms:15000,answers:[{tokens:300,ms:3000}]}])
  assert.match(label.textContent,/速度 —.*首字 2.00 s.*整轮输出 500 tok.*总耗时 0分15秒/)
  opt.statDetails=true
  api.receive('a',[{id:'1',output:13127,input:1,reason:912,calls:29,first:6194,ms:500694,decodeTokens:13097,decodeMs:267825.919,approximate:true,reconstructed:true}])
  assert.match(label.textContent,/速度 ≈ 48.9 tok\/s.*整轮输出 13,127 tok/)
  assert.match(label.dataset.detail,/按事件时间重建耗时.*\n.*13,097 tok/)
  const body={id:'1',output:1000,input:5,reason:1,calls:3,bodyRate:true,answers:[{tokens:300,ms:3000}]}
  api.receive('a',[{...body,partial:{calls:2,tokens:500,ms:4000}}])
  assert.match(label.textContent,/速度 ≈ 125.0 tok\/s/);assert.match(label.dataset.detail,/有效调用 2\/3，输出 Token 覆盖率 50.0%/)
  api.receive('a',[body]);assert.match(label.textContent,/正文 100.0 tok\/s/);assert.match(label.dataset.detail,/仅最终正文/);assert.match(label.dataset.detail,/0\/3.*正文单独计算/)
  assert.doesNotMatch(label.dataset.detail,/输出含推理/)
  opt.enabled=false;render()
  assert.equal(label,null)
})

test('完成时立即读取当前轮，按 100/250/500 ms 重试，数据到齐、切换和卸载后停止',()=>{
  const timers=new Map(),ctrl=new AbortController(),calls=[]
  const response={dataset:{responseUpdateThread:'a',responseUpdateTurn:'1'},clientWidth:300,querySelector:()=>null}
  const document={body:{append(){}},addEventListener(){},createElement:()=>({dataset:{},addEventListener(){},setAttribute(){},remove(){},matches:()=>false}),
    querySelectorAll:q=>q.startsWith('main ')?[response]:[]}
  let message,now=0
  const window={addEventListener(type,fn){if(type==='message')message=fn}}
  const render=runInNewContext(source+';attachMetrics({enabled:true,statSpeed:true,statHistory:true},signal)',{
    document,window,signal:ctrl.signal,localStorage:{getItem(){},setItem(){}},setInterval(){},clearInterval(){},
    setTimeout(fn,ms){timers.set(ms,fn);return ms},clearTimeout(ms){timers.delete(ms)}})
  const api=window[Symbol.for('local.reader.usage')]
  api.connect(()=>calls.push([now,api.request(true)?.turns[0]]))
  const done=(id='1',hostId='local')=>message({source:window,data:{type:'mcp-notification',hostId,method:'turn/completed',params:{threadId:'a',turn:{id,status:'completed'}}}})
  const step=ms=>{now=ms;const fn=timers.get(ms);timers.delete(ms);fn?.()}
  done('1','remote');assert.equal(calls.length,0)
  done();done();assert.deepEqual(calls,[[0,'1']]);assert.deepEqual([...timers.keys()],[100,250,500])
  step(100);api.receive('a',[{id:'1',retry:true}]);step(250);step(500)
  assert.deepEqual(calls,[[0,'1'],[100,'1'],[250,'1'],[500,'1']])
  response.dataset.finalResponse='true';assert.equal(api.request().turns[0],'1')
  api.receive('a',[{id:'1',decodeMs:1000,output:25}]);assert.equal(api.request(),null)
  response.dataset.responseUpdateTurn='2';render();done('2');assert.equal(calls.length,5)
  api.receive('a',[{id:'2',decodeMs:1000,output:20}]);assert.equal(timers.size,0)
  response.dataset.responseUpdateTurn='3';done('3');response.dataset.responseUpdateThread='b';step(100)
  assert.equal(calls.length,6);assert.equal(api.request(true),null)
  ctrl.abort();assert.equal(timers.size,0)
})
