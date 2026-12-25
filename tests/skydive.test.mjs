import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectSkydive} from '../scripts/skydive.mjs'

const identity={userID:'sample-user',customIDs:{account_id:'sample-account'}}
function read({user=identity,keys=identity,reason='Network:Recognized',value=true}={}){
  return inspectSkydive({instances:{main:{
    loadingStatus:'Ready',
    getContext:()=>({user,values:{evaluated_keys:keys,time:1797351438331}}),
    getFeatureGate(name,options){
      assert.equal(name,'codex-app-skydive')
      assert.deepEqual(options,{disableExposureLog:true})
      return {value,details:{reason}}
    }
  }}})
}
test('仅报告归属一致的网络开关，不输出身份',()=>{
  assert.equal(read().status,'桌面页面开关已开启')
  assert.equal(read({value:false}).status,'桌面页面开关已关闭')
  assert.doesNotMatch(JSON.stringify(read()),/sample-/)
})
test('缓存保留原值和时间，不推断当前授权',()=>{
  const result=read({reason:'Cache:Recognized',value:false,user:{}})
  assert.equal(result.status,'无法判断')
  assert.equal(result.value,false)
  assert.equal(result.evaluatedAt,'2026-12-15T16:17:18.331Z')
  assert.equal(read({reason:'Cache:Recognized'}).status,'无法判断')
})
test('身份缺失、账号切换、未知开关、非布尔值不作判断',()=>{
  for(const options of [{user:{}},{keys:{...identity,customIDs:{account_id:'other'}}},
    {reason:'Network:Unrecognized',value:false},{value:'false'}])
    assert.equal(read(options).status,'无法判断')
})
test('配置未就绪或有多个实例时不选择默认账号',()=>{
  for(const sdk of [undefined,{instances:{a:{}}},{instances:{a:{},b:{}}}])
    assert.equal(inspectSkydive(sdk).status,'无法判断')
})
test('已匹配的启动配置可以显示开关，账号不匹配仍不作判断',()=>{
 assert.equal(read({reason:'Bootstrap:Recognized'}).status,'桌面页面开关已开启')
 assert.equal(read({reason:'Bootstrap:Recognized',user:{}}).status,'无法判断')
})
