import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {applyMode} from '../scripts/providers.mjs'

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'luma-account-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const request=(action='state',options={})=>JSON.parse(execFileSync(process.execPath,['scripts/launcher-account.mjs'],{
    env:{...process.env,HOME:root,CODEX_HOME:root},input:JSON.stringify({action,...options}),encoding:'utf8'
  }))
  return {root,request}
}
test('首次启动识别已有登录，状态不含凭据',t=>{
  const {root,request}=fixture(t)
  assert.equal(request().ready,false)
  writeFileSync(join(root,'auth.json'),JSON.stringify({tokens:{access_token:'secret-token'}}))
  const state=request()
  assert.equal(state.ready,false)
  assert.equal(state.signed,true)
  assert.equal(state.url,'')
  assert.ok(!JSON.stringify(state).includes('secret-token'))
})
test('仅配置代理可启动，不能跨地址沿用密钥',t=>{
  const {root,request}=fixture(t)
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"demo"}]')
  applyMode(root,{mode:'proxy',endpoint:'https://example.invalid/v1',key:'secret-key',model:'demo',ids:['demo']})
  const state=request()
  assert.equal(state.ready,true)
  assert.equal(state.url,'https://example.invalid/v1')
  assert.equal(state.signed,false)
  assert.equal(state.model,'demo')
  assert.ok(!JSON.stringify(state).includes('secret-key'))
  assert.match(request('list',{url:'https://other.invalid',key:''}).error,/新地址/)
  assert.ok(request('official').error)
  assert.equal(request().ready,true)
})
test('拒绝无效地址与未开放的操作',t=>{
  const {request}=fixture(t)
  assert.match(request('list',{url:'http://example.invalid',key:'test'}).error,/HTTPS/)
  assert.ok(request('reveal').error)
})
test('账号不能解锁推理，支持自定义地址，拒绝恢复官方',t=>{
  const endpoint='https://company.invalid/v1'
  const {root,request}=fixture(t)
  writeFileSync(join(root,'auth.json'),JSON.stringify({tokens:{access_token:'test'}}))
  assert.equal(request().ready,false)
  assert.ok(request('official').error)
  const options={mode:'proxy',model:'demo',ids:['demo'],key:'fixture'}
  applyMode(root,{...options,endpoint:'https://other.invalid'})
  assert.equal(request().saved,true)
  assert.equal(request().url,'https://other.invalid')
  applyMode(root,{...options,endpoint,proxyOnly:true})
  assert.equal(request().url,endpoint)
  assert.equal(request().ready,true)
  assert.ok(request('official').error)
  assert.equal(request().mode,'proxy')
  rmSync(join(root,'cliproxyapi.key'))
  assert.equal(request().ready,false)
})
