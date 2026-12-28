import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {diagnose} from '../scripts/diagnostics.mjs'
const saved={mainMode:'proxy',ready:true,selectedId:'A',url:'https://private.invalid/v1',model:'secret-model'}
const active={id:'A',url:saved.url,model:saved.model}
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'diagnosis-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return (config,state=saved,route=active)=>{
    writeFileSync(join(dir,'config.toml'),config)
    return diagnose(state,route,dir)
  }
}
test('仅在生效版本、模式、地址与模型均一致时允许测试主对话',t=>{
  const check=fixture(t)
  assert.ok(check('').canTest)
  const named=check('',{...saved,displayName:'private-name'})
  assert.equal(named.runningName,'private-name')
  assert.equal(named.savedName,'private-name')
  assert.doesNotMatch(named.report,/private-name/)
  const pending=check('',{...saved,displayName:'new',runningDisplayName:'old'},{...active,id:'B'})
  assert.equal(pending.runningName,'old')
  assert.equal(pending.savedName,'new')
  for(const diff of [{id:'B'},{model:'old'},{url:'https://old.invalid'},{id:'chatgpt'}]){
    const result=check('',saved,{...active,...diff})
    assert.equal(result.canTest,false);assert.match(result.consistency,/不一致/)
  }
  assert.equal(check('',saved,null).consistency,'无法确认')
  const official=check('',{...saved,mainMode:'chatgpt'},{id:'chatgpt'})
  assert.equal(official.consistency,'一致');assert.equal(official.canTest,false);assert.doesNotMatch(official.saved,/private/)
})
test('全局配置检查只标记相关地址与旧版标识，报告不含原始字段',t=>{
  const check=fixture(t)
  const result=check('profile="work"\n[profiles.work]\nmodel_provider="cliproxyapi"\n[model_providers.cliproxyapi]\nbase_url="http://127.0.0.1:8317"\nexperimental_bearer_token="sk-private"')
  assert.match(result.global,/CLIProxy.*本机/)
  assert.doesNotMatch(result.report,/private|secret|127\.0|8317|sk-|work/)
  assert.match(check('[model_providers.other]\nbase_url="https://other.invalid"').global,/未发现/)
  assert.match(check('openai_base_url="https://other.invalid"').global,/不同/)
  assert.match(check('bad = [').global,/无法读取/)
  assert.match(check('model_provider="gone"').global,/缺少/)
})

test('诊断不发请求，主动测试拒绝过期版本，丢弃迟到结果和原始错误',async t=>{
  const {runDiagnostic}=await import('../scripts/diagnostics.mjs')
  const root=mkdtempSync(join(tmpdir(),'probe-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  let version='one',calls=0
  const run=(kind,probe=()=>{calls++})=>runDiagnostic({kind,version:'one'},root,()=>({saved:{...saved,version},running:active}),probe)
  assert.ok((await run('diagnose')).diagnostic);assert.equal(calls,0)
  assert.match((await run('diagnoseTest')).diagnostic.connection,/正常/)
  const failed=await run('diagnoseTest',()=>{throw Error('private HTTP 401 secret')})
  assert.match(failed.diagnostic.connection,/401/);assert.doesNotMatch(failed.diagnostic.connection,/secret|private/)
  assert.match((await run('diagnoseTest',()=>{version='two'})).error,/变化/)
  assert.match((await run('diagnoseTest')).error,/变化/);assert.equal(calls,1)
})
