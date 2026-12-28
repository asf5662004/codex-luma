import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('仅切换缓存模型可离线保存，刷新、换地址、换密钥和缓存未命中仍验证',async t=>{
  const root=mkdtempSync(join(tmpdir(),'luma-offline-'))
  const previous=process.env.CODEX_HOME
  process.env.CODEX_HOME=root
  t.after(()=>{
    if(previous===undefined)delete process.env.CODEX_HOME
    else process.env.CODEX_HOME=previous
    rmSync(root,{recursive:true,force:true})
  })
  const {configure}=await import('../scripts/provider-settings.mjs')
  const {selectRoute,routeForm}=await import('../scripts/route-profiles.mjs')
  const url='https://example.invalid/v1',key='test-secret',ids=['first','second']
  writeFileSync(join(root,'models_cache.json'),JSON.stringify(ids.map(slug=>({slug}))))
  const initial=selectRoute('save',routeForm().version,{url,key,ids,model:'first'})
  const form=()=>({mode:'proxy',version:routeForm().version,url:url+'/',key:'',model:'second'})
  const offline=t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('fetch failed',{cause:{code:'EHOSTUNREACH',message:key}})})
  const unchanged=await configure('save',{...form(),key,model:'first'})
  assert.equal(unchanged.unchanged,true);assert.equal(routeForm().selectedId,initial.id)
  const rename=displayName=>configure('save',{...form(),model:'first',displayName})
  const renamed=await rename('  工作专用 API  ')
  assert.equal(renamed.unchanged,true)
  assert.equal(routeForm().displayName,'工作专用 API')
  assert.equal(routeForm().selectedId,initial.id)
  assert.equal(routeForm().mainMode,'proxy')
  await assert.rejects(rename('x'.repeat(65)),/64/)
  assert.equal(routeForm().displayName,'工作专用 API')
  await rename('   ')
  assert.equal(routeForm().displayName,'')
  await rename('工作专用 API')
  const stale=form()
  assert.ok((await configure('save',form())).saved)
  assert.equal(routeForm().model,'second')
  assert.equal(routeForm().displayName,'工作专用 API')
  assert.equal(JSON.parse(readFileSync(join(initial.dir,'route.json'))).model,'first')
  await assert.rejects(configure('save',stale),/配置已变化/)
  assert.ok((await configure('save',{...form(),key,model:'first'})).saved)
  assert.equal(offline.mock.callCount(),0)
  const selected=routeForm().selectedId
  for(const [kind,changes] of [['list',{}],['save',{key:'different'}],['save',{url:'https://other.invalid',key}],['save',{model:'missing'}]]){
    await assert.rejects(configure(kind,{...form(),...changes}),e=>e.message.includes('本地网络')&&!e.message.includes(key))
    assert.equal(routeForm().selectedId,selected)
  }
  assert.equal(offline.mock.callCount(),4)
  await assert.rejects(configure('save',{...form(),url:'https://other.invalid'}),/新地址/)
  assert.equal(offline.mock.callCount(),4)
  offline.mock.mockImplementation(async()=>Response.json({data:[{id:'first'},{id:'third'}]}))
  assert.ok((await configure('save',{...form(),model:'third'})).saved)
  assert.equal(routeForm().model,'third')
  assert.equal(offline.mock.callCount(),5)
})

test('模型接口错误区分超时、域名、证书、端口和响应格式',async t=>{
  const {models}=await import('../scripts/providers.mjs')
  const fetch=t.mock.method(globalThis,'fetch')
  const list=()=>models('https://example.invalid/v1','fixture')
  for(const [code,reason] of [['ETIMEDOUT',/超时/],['ENOTFOUND',/域名/],['CERT_HAS_EXPIRED',/证书/],['ECONNREFUSED',/端口/]]){
    fetch.mock.mockImplementation(async()=>{throw new TypeError('fetch failed',{cause:{code}})})
    await assert.rejects(list(),reason)
  }
  fetch.mock.mockImplementation(async()=>new Response('not json'))
  await assert.rejects(list(),/格式/)
  fetch.mock.mockImplementation(async()=>Response.json({error:'unexpected'}))
  await assert.rejects(list(),/格式/)
})
