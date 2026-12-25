import test from 'node:test'
import assert from 'node:assert/strict'
import {activity} from '../scripts/activity.mjs'
const probe=(...states)=>activity(async(method,params)=>method==='thread/loaded/list'?
  {data:states.map((_,i)=>String(i))}:{thread:{status:{type:states[params.threadId]}}})
test('所有已加载对话空闲才允许自动退出',async()=>{
  assert.equal(await probe(),'idle')
  assert.equal(await probe('idle','idle'),'idle')
  assert.equal(await probe('idle','active'),'busy')
  assert.equal(await probe('notLoaded'),'unknown')
  assert.equal(await probe(undefined),'unknown')
})
test('分页、任务列表变化、缺少响应均需确认',async()=>{
  assert.equal(await activity(async()=>({data:[],nextCursor:'more'})),'unknown')
  let n=0
  assert.equal(await activity(async()=>({data:n++?['added']:[]})),'unknown')
  assert.equal(await activity(async()=>null),'unknown')
})
