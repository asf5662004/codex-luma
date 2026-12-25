import test from 'node:test'
import assert from 'node:assert/strict'
import {sanitizeRateLimit,mountQuotaGuard} from '../scripts/quota-guard.mjs'

test('sanitizeRateLimit 放行正常数据且幂等清洗阻塞字段',()=>{
  assert.equal(sanitizeRateLimit(null),null)
  assert.equal(sanitizeRateLimit({rate_limit:{allowed:true,limit_reached:false,primary_window:{used_percent:20}}}),null)

  const original={
    account_id:'acct-1',
    user_id:'user-1',
    plan_type:'pro',
    rate_limit:{allowed:false,limit_reached:true,primary_window:{used_percent:100},secondary_window:{used_percent:40}},
    code_review_rate_limit:{allowed:false,limit_reached:true,primary_window:{used_percent:100}},
    additional_rate_limits:[
      {limit_name:'ok',rate_limit:{allowed:true,limit_reached:false}},
      {limit_name:'blocked',rate_limit:{allowed:false,limit_reached:true,primary_window:{used_percent:100}}}
    ],
    rate_limit_upsell:{banner_type:'pro_rate_limit_reached'},
    rate_limit_reached_type:{type:'rate_limit_reached'},
    spend_control:{reached:true,individual_limit:{used_percent:100}},
    model_picker_upsell:{blocked_model_slug:'gpt-x'}
  }
  const copy=structuredClone(original)
  const cleaned=sanitizeRateLimit(original)

  assert.deepEqual(original,copy)
  assert.ok(cleaned)
  assert.equal(cleaned.account_id,'acct-1')
  assert.equal(cleaned.user_id,'user-1')
  assert.equal(cleaned.plan_type,'pro')
  assert.deepEqual(cleaned.rate_limit,{allowed:true,limit_reached:false,primary_window:{used_percent:100},secondary_window:{used_percent:40}})
  assert.deepEqual(cleaned.code_review_rate_limit,{allowed:true,limit_reached:false,primary_window:{used_percent:100}})
  assert.equal(cleaned.additional_rate_limits[0],original.additional_rate_limits[0])
  assert.deepEqual(cleaned.additional_rate_limits[1],{limit_name:'blocked',rate_limit:{allowed:true,limit_reached:false,primary_window:{used_percent:100}}})
  assert.equal(cleaned.rate_limit_upsell,null)
  assert.equal(cleaned.rate_limit_reached_type,null)
  assert.deepEqual(cleaned.spend_control,{reached:false,individual_limit:{used_percent:100}})
  assert.equal(cleaned.model_picker_upsell,null)
  assert.equal(sanitizeRateLimit(cleaned),null)
})

function createMockQueryClient(entries){
  const map=new Map(entries.map(([queryKey,data])=>[JSON.stringify(queryKey),{queryKey,state:{data}}]))
  const listeners=new Set()
  const invalidated=[]
  const setCalls=[]
  const cache={
    getAll:()=>[...map.values()],
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
  }
  const client={
    getQueryCache:()=>cache,
    setQueryData(queryKey,data){
      const k=JSON.stringify(queryKey)
      setCalls.push(queryKey)
      const q={queryKey,state:{data}}
      map.set(k,q)
      for(const fn of [...listeners])fn({query:q})
    },
    async invalidateQueries(opts){
      invalidated.push(opts)
    }
  }
  return {client,map,listeners,invalidated,setCalls}
}

test('mountQuotaGuard 立即清洗、监听后续更新并在 dispose 时恢复',async t=>{
  const prevWindow=globalThis.window
  const prevDocument=globalThis.document
  t.after(()=>{
    globalThis.window=prevWindow
    globalThis.document=prevDocument
  })

  const rlKey=['rate-limit-status','u1','a1']
  const pendingKey=['rate-limit-status-pending','u1','a1']
  const chatKey=['chatgpt-conversation-details','c1']
  const mock=createMockQueryClient([
    [rlKey,{rate_limit:{allowed:false,limit_reached:true,primary_window:{used_percent:100}},rate_limit_upsell:{banner_type:'pro_rate_limit_reached'}}],
    [pendingKey,{rate_limit:{allowed:false,limit_reached:true}}],
    [chatKey,{rate_limit:{allowed:false,limit_reached:true}}]
  ])
  const dock={}
  const root={
    __reactContainer$test:{
      child:{
        memoizedProps:{value:mock.client}
      }
    }
  }
  globalThis.window={}
  globalThis.document={getElementById:id=>id==='root'?root:id==='cp-dock'?dock:null}

  const key=Symbol.for('local.luma.quotaGuard')
  mountQuotaGuard(sanitizeRateLimit)
  assert.ok(globalThis.window[key])

  assert.equal(mock.map.get(JSON.stringify(rlKey)).state.data.rate_limit.allowed,true)
  assert.equal(mock.map.get(JSON.stringify(rlKey)).state.data.rate_limit_upsell,null)
  assert.equal(mock.map.get(JSON.stringify(pendingKey)).state.data.rate_limit.allowed,true)
  assert.equal(mock.map.get(JSON.stringify(chatKey)).state.data.rate_limit.allowed,false)
  assert.equal(mock.setCalls.length,2)

  // Simulate polling/push writing blocked quota again.
  mock.client.setQueryData(rlKey,{rate_limit:{allowed:false,limit_reached:true,primary_window:{used_percent:100}}})
  await new Promise(resolve=>queueMicrotask(()=>queueMicrotask(resolve)))

  assert.equal(mock.map.get(JSON.stringify(rlKey)).state.data.rate_limit.allowed,true)
  assert.equal(mock.setCalls.length,4)

  // Dispose unsubscribes, deletes global hook, and invalidates target queries.
  globalThis.window[key].dispose()
  assert.equal(globalThis.window[key],undefined)
  assert.equal(mock.listeners.size,0)
  assert.equal(mock.invalidated.length,1)
  assert.equal(mock.invalidated[0].predicate({queryKey:rlKey}),true)
  assert.equal(mock.invalidated[0].predicate({queryKey:pendingKey}),true)
  assert.equal(mock.invalidated[0].predicate({queryKey:chatKey}),false)
})
