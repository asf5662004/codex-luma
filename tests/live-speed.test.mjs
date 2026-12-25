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
