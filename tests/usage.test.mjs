import {test} from 'node:test'
import assert from 'node:assert/strict'
import {record} from '../theme/usage.mjs'

function fixture(){
  const state={rows:new Map()}
  const emit=(type,props={})=>record(state,{type:'event_msg',timestamp:'2026-12-15T10:00:00Z',payload:{turn_id:'test',type,...props}})
  emit('task_started')
  return {emit,rows:state.rows}
}

test('Only the final answer contributes to text speed',()=>{
  const {emit,rows}=fixture()
  const msg={started_at_ms:1000,completed_at_ms:3000,content_token_count:100}
  for(const phase of ['commentary','final_answer']){
    emit('item_completed',{...msg,item:{id:phase,type:'AgentMessage',phase}})
  }
  emit('task_complete',{duration_ms:70000,time_to_first_token_ms:500})
  assert.deepEqual(rows.get('test').answers,[{item:'final_answer',tokens:100,ms:2000}])
  assert.equal(rows.get('test').ms,70000)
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
