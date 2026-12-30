import {test} from 'node:test'
import assert from 'node:assert/strict'
import {record} from '../theme/usage.mjs'

function fixture(){
  const state={rows:new Map()}
  const emit=(type,props={})=>record(state,{type:'event_msg',timestamp:'2026-12-15T10:00:00Z',payload:{turn_id:'test',type,...props}})
  emit('task_started')
  return {emit,rows:state.rows,state}
}

test('Only the final answer contributes to text length',()=>{
  const {emit,rows}=fixture()
  const msg={started_at_ms:1000,completed_at_ms:3000,content_token_count:100}
  for(const phase of ['commentary','final_answer']){
    emit('item_completed',{...msg,item:{id:phase,type:'AgentMessage',phase}})
  }
  emit('task_complete',{duration_ms:70000,time_to_first_token_ms:500})
  assert.deepEqual(rows.get('test').answers,[{item:'final_answer',tokens:100,ms:2000}])
  assert.equal(rows.get('test').ms,70000)
})

test('New session records match the final AgentMessage and estimate its visible text',()=>{
  const {emit,rows}=fixture()
  emit('item_completed',{
    started_at_ms:1000,completed_at_ms:2000,
    item:{id:'commentary',type:'AgentMessage',content:[{type:'Text',text:'正在检查'}]}
  })
  const final='abcd中文'
  emit('item_completed',{
    started_at_ms:2000,completed_at_ms:4000,
    item:{id:'final',type:'AgentMessage',content:[{type:'Text',text:final}]}
  })
  emit('task_complete',{last_agent_message:final,duration_ms:5000})
  assert.deepEqual(rows.get('test').answers,[{item:'final',tokens:3,ms:2000,estimated:true}])
})

test('Repeated usage reports are counted once, missing timings stay absent',()=>{
  const {emit,rows}=fixture()
  const usage={input_tokens:200,output_tokens:110,reasoning_output_tokens:10}
  for(let i=0;i<2;i++)emit('token_count',{info:{last_token_usage:usage,total_token_usage:usage}})
  emit('task_complete')
  assert.equal(rows.get('test').output,110)
  assert.equal(rows.get('test').answers,undefined)
})

test('Interrupted turns do not create records',()=>{
  const {emit,rows}=fixture()
  emit('turn_aborted')
  emit('task_complete')
  assert.equal(rows.size,0)
})

function response(state,id,output,ms,props={}){
  record(state,{type:'token_usage_record',payload:{turn_id:'test',response_id:id,model:'demo',streaming_duration_ms:ms,
    usage:{input_tokens:50,output_tokens:output,reasoning_output_tokens:2},...props}})
}
test('单次调用含推理，按总耗时减首字等待估算，重复记录只计一次',()=>{
  const {emit,rows,state}=fixture()
  for(let i=0;i<2;i++)response(state,'a',5048)
  const usage={input_tokens:50,output_tokens:5048,reasoning_output_tokens:2}
  emit('token_count',{info:{last_token_usage:usage,total_token_usage:usage}})
  emit('task_complete',{duration_ms:113976,time_to_first_token_ms:10105})
  const r=rows.get('test');assert.equal(r.output,5048);assert.equal(r.calls,1);assert.equal(r.decodeMs,103871);assert.equal(r.approximate,true)
})
test('逐次计时缺失只影响当前调用，用量冲突不推算',()=>{
  for(const mode of ['ok','missing','conflict','retry']){
    const {emit,rows,state}=fixture()
    response(state,'a',200,4000);response(state,'b',300,mode==='missing'?undefined:2000)
    if(mode==='conflict')response(state,'b',310,2000)
    if(mode==='retry')emit('token_count',{info:{last_token_usage:{input_tokens:50,output_tokens:300,reasoning_output_tokens:2}}})
    emit('task_complete',{duration_ms:90000,time_to_first_token_ms:5000})
    const r=rows.get('test');assert.equal(r.decodeMs,mode==='ok'?6000:undefined);assert.equal(r.first,5000);assert.equal(r.ms,90000)
    assert.deepEqual(r.partial,mode==='missing'?{tokens:200,ms:4000,calls:1}:undefined)
    if(mode==='ok'){assert.equal(r.output,500);assert.equal(r.approximate,false)}
  }
})
test('短时异常、工具等待和不合规用量不产生速度，正常短回复及持续高速可用',()=>{
  for(const [tokens,ms,first,tool,expected] of [[90,100,120,false,false],[5,100,3000,false,false],[60,600,15000,true,false],[2,500,200,false,true],[1200,1000,30000,false,true],[1,2000,200,false,false]]){
    const {emit,rows,state}=fixture()
    response(state,'a',tokens,ms,{time_to_first_token_ms:first,tool_only:tool})
    emit('task_complete',{duration_ms:ms+first,time_to_first_token_ms:first})
    assert.equal(!!rows.get('test').decodeMs,expected)
  }
  const {emit,rows,state}=fixture();response(state,'a',50);emit('item_completed',{item:{type:'CommandExecution'}})
  emit('task_complete',{duration_ms:5000,time_to_first_token_ms:1200});assert.equal(rows.get('test').decodeMs,undefined)
})
test('同模型五条长样本后识别短时离群值',()=>{
  const {emit,rows,state}=fixture()
  for(let i=0;i<6;i++){
    if(i)emit('task_started')
    response(state,'a'+i,i===5?300:50,i===5?500:1000)
    emit('task_complete',{duration_ms:4000,time_to_first_token_ms:100})
  }
  assert.equal(rows.get('test').filtered,true);assert.equal(rows.get('test').decodeMs,undefined)
})

test('快速统计在读取进行中合并通知，不触发面板和语音，停止后丢弃请求',async()=>{
  const {monitorUsage}=await import('../theme/usage.mjs')
  const calls=[],waiting=Promise.withResolvers()
  const c={async evaluate(code){calls.push(code);if(calls.length===1)await waiting.promise;return '[null]'}}
  const stop=monitorUsage(()=>c,assert.fail)
  try{
    const first=stop.refresh();stop.refresh();stop.refresh();assert.equal(calls.length,1)
    waiting.resolve();await first;assert.equal(calls.length,2)
    for(const code of calls){assert.match(code,/request\(true\)/);assert.doesNotMatch(code,/voiceHistory|luma.performance/)}
  }finally{stop()}
  await stop.refresh();assert.equal(calls.length,2)
})

test('缺少中间调用时只加权首尾调用，正文不能覆盖有效统计',()=>{
  const {emit,state,rows}=fixture()
  response(state,'a',100,2000);response(state,'b',600);response(state,'c',400,3000)
  emit('item_completed',{item:{id:'text',phase:'final_answer',type:'AgentMessage'},started_at_ms:1000,completed_at_ms:2000,content_token_count:80})
  emit('task_complete',{duration_ms:18000})
  const r=rows.get('test');assert.equal(r.output,1100);assert.deepEqual(r.partial,{calls:2,tokens:500,ms:5000})
  assert.equal(r.decodeMs,undefined)
})
test('正文回退仅使用成功回复，排除进度消息、异常速率和失败轮次',()=>{
  for(const [phase,status,tokens,expected] of [['final_answer','completed',100,true],['commentary','completed',100,false],['final_answer','failed',100,false],['final_answer','completed',1000,false]]){
    const {emit,rows}=fixture()
    emit('item_completed',{item:{id:'m',type:'AgentMessage',phase},started_at_ms:1000,completed_at_ms:1800,content_token_count:tokens})
    emit('task_complete',{status,duration_ms:5000});assert.equal(!!rows.get('test').bodyRate,expected)
  }
})
