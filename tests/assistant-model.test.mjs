import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assistantService} from '../scripts/assistant-model.mjs'
import {routeForm,selectRoute} from '../scripts/route-profiles.mjs'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const url='https://example.test/v1'
function setup(t,send,timeout){
  const root=mkdtempSync(join(tmpdir(),'luma-optimization-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const ids=['main','mock']
  writeFileSync(join(root,'models_cache.json'),JSON.stringify(ids.map(slug=>({slug}))))
  selectRoute('save',routeForm(root).version,{url,key:'secret',ids,model:'main'},root)
  const draft={version:routeForm(root).version,model:'mock',id:'abc',kind:'optimize',text:'草稿',template:'模板'}
  return {root,draft,model:assistantService(root,send,timeout)}
}
test('复用第三方 API，不修改默认模型，不采信页面提供的地址与密钥',async t=>{
  const calls=[]
  const {root,draft,model}=setup(t,async(url,options)=>{
    calls.push([url,options]);return {ok:true,json:async()=>({output:[{content:[{type:'output_text',text:'结果'}]}]})}
  })
  const initial=routeForm(root)
  assert.deepEqual(await model({...draft,url:'https://other.test',key:'wrong',history:'私有对话'}),{text:'结果'})
  const [actual,options]=calls[0]
  assert.equal(actual,url+'/responses');assert.equal(JSON.parse(options.body).model,'mock')
  assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Bearer secret')
  assert.doesNotMatch(options.body,/secret|私有对话/);assert.match(options.body,/草稿/);assert.match(options.body,/模板/)
  assert.deepEqual(await model({...draft,kind:'test'}),{tested:true})
  assert.doesNotMatch(calls[1][1].body,/草稿|模板/)
  assert.deepEqual(routeForm(root),initial);assert.equal(calls.length,2)
})
test('过期配置、模型下架、解除绑定不外发',async t=>{
  let sent=false
  const {root,draft,model}=setup(t,()=>{sent=true})
  assert.ok((await model({...draft,model:'missing'})).error)
  assert.ok((await model({...draft,version:'stale'})).error)
  selectRoute('detach',draft.version,{},root)
  assert.ok((await model(draft)).error);assert.equal(sent,false)
})
test('限流、鉴权、空响应及错误不重试或泄露原文',async t=>{
  for(const reply of [{status:401},{status:429},{status:302},{ok:true,json:async()=>({})},null]){
    let calls=0
    const {model,draft}=setup(t,()=>{calls++;if(!reply)throw Error('secret 草稿');return reply})
    const result=await model(draft);assert.ok(result.error);assert.doesNotMatch(result.error,/secret|草稿/);assert.equal(calls,1)
  }
})
test('取消与超时中止请求，请求编号隔离',async t=>{
  const {model,draft}=setup(t,(url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',reject)),30)
  const pending=model(draft)
  await model({kind:'cancel',id:'other'})
  assert.match((await model(draft)).error,/等待/)
  await model({kind:'cancel',id:draft.id})
  assert.match((await pending).error,/取消/);assert.match((await model(draft)).error,/超时/)
})

test('设置面板与后台绑定只转发允许的命令',async()=>{
  const {bindUpgrade,showUpgrade}=await import('../theme/bridge.mjs')
  const {runInNewContext}=await import('node:vm')
  let send,reply
  const page={connectAssistant:fn=>send=fn,receive:(id,result)=>reply={id,error:result.error}}
  const root={querySelector:id=>id==='#writing'?page:id==='#upgrade'?{}:null}
  const connection={send:async()=>{},evaluate(code){
    const {name}=this.upgradeBinding
    return runInNewContext(code,{document:{getElementById:()=>({shadowRoot:root})},window:{[name]:payload=>this.onBinding({name,payload})}})
  }}
  await bindUpgrade(connection,()=>{})
  await showUpgrade(connection,'',false)
  const id=crypto.randomUUID()
  send({id,kind:'arbitrary'});await Promise.resolve();assert.equal(reply,undefined)
  send({id,kind:'save',url:'http://example.test',model:'demo',protocol:'chat',key:'test'})
  await Promise.resolve();assert.equal(reply,undefined)
  send({id,kind:'test',version:'stale',model:'unknown'})
  await Promise.resolve();assert.equal(reply.id,id);assert.match(reply.error,/第三方 API/)
})

test('建议复用第三方模型，独立取消，不阻塞手动优化',async t=>{
  let count=0
  const {model,draft}=setup(t,async(url,{body,signal})=>{
    count++
    const req=JSON.parse(body)
    if(req.input==='草稿')return {ok:true,json:async()=>({output_text:'新草稿'})}
    assert.equal(req.store,false);assert.match(req.instructions,/四条/);assert.doesNotMatch(req.instructions,/模板/)
    return new Promise((_,reject)=>signal.addEventListener('abort',reject))
  })
  const form={...draft,id:'suggestion',kind:'suggest',text:'示例对话'}
  const job=model(form)
  assert.match((await model(form)).error,/等待/)
  assert.deepEqual(await model(draft),{text:'新草稿'})
  await model({kind:'cancel',id:form.id});assert.match((await job).error,/取消/)
  assert.equal(count,2)
})
