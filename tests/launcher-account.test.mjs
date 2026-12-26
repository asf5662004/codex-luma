import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync,existsSync,readFileSync,statSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {applyMode} from '../scripts/providers.mjs'

import toml from '../scripts/toml/index.cjs'

function fixture(t,folder=''){
  const temp=mkdtempSync(join(tmpdir(),'luma-account-'))
  const root=join(temp,folder)
  t.after(()=>rmSync(temp,{recursive:true,force:true}))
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

const defaults={model_reasoning_effort:'medium',approval_policy:'on-request',sandbox_mode:'workspace-write',web_search:'cached'}
test('仅启动时创建缺失目录和基础配置，重复启动不重写',t=>{
  const {root,request}=fixture(t,'.codex')
  const file=join(root,'config.toml')
  request()
  assert.equal(existsSync(root),false)
  assert.equal(request('startup').ready,false)
  assert.deepEqual({...toml.parse(readFileSync(file,'utf8'))},defaults)
  const before=statSync(file)
  assert.equal(before.mode&0o077,0)
  assert.equal(request('startup').blocked,false)
  assert.equal(statSync(file).mtimeMs,before.mtimeMs)
})
test('启动只填充空白配置，保留注释、自定义项和错误原文',t=>{
  const {root,request}=fixture(t)
  const file=join(root,'config.toml')
  for(const source of ['',' \n\t','# custom\n','model = "demo"\n','model = [']){
    writeFileSync(file,source)
    const state=request('startup')
    assert.equal(state.blocked,source==='model = [')
    if(state.blocked)assert.match(state.issue,/语法错误/)
    const actual=readFileSync(file,'utf8')
    if(source.trim())assert.equal(actual,source)
    else assert.deepEqual({...toml.parse(actual)},defaults)
  }
})
test('初始化不向符号链接目标写入，无法创建时提示修复',t=>{
  const {root,request}=fixture(t)
  const target=join(root,'target'),file=join(root,'config.toml')
  writeFileSync(target,'')
  symlinkSync(target,file)
  request('startup')
  assert.equal(readFileSync(target,'utf8'),'')
  const other=fixture(t,'blocked/home')
  writeFileSync(join(other.root,'..'),'occupied')
  assert.match(other.request('startup').error,/初始化/)
})

test('直接使用无需第三方配置，已登录也可沿用 Codex',t=>{
  const {root,request}=fixture(t)
  const launch=()=>execFileSync(process.execPath,['--input-type=module','-e',"import {protectedMode} from './scripts/dev-route.mjs';console.log(protectedMode())"],{env:{CODEX_HOME:root},encoding:'utf8'}).trim()
  const initial=request('startup')
  assert.equal(initial.ready,false)
  assert.equal(launch(),'false')
  assert.equal(request('native',{version:initial.version}).saved,true)
  writeFileSync(join(root,'auth.json'),JSON.stringify({tokens:{access_token:'fixture'}}))
  const signed=request('startup')
  assert.ok(signed.signed&&signed.native&&!signed.ready)
  assert.equal(launch(),'false')
})

test('CLIProxy 首次自动导入、只提示一次、解除绑定后不再自动导入',t=>{
  const {root,request}=fixture(t)
  const file=join(root,'config.toml')
  const source='# custom\nmodel="demo"\nmodel_provider="cliproxyapi"\napproval_policy="never"\n[model_providers.cliproxyapi]\nname="Local"\nbase_url="https://example.invalid/v1"\nenv_key="TEST_LUMA_VENDOR"\n[projects."/tmp/demo"]\ntrust_level="trusted"\n'
  writeFileSync(file,source)
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"demo"}]')
  const incomplete=request('startup')
  assert.ok(!incomplete.ready&&incomplete.issue.includes('API Key'))
  assert.equal(readFileSync(file,'utf8'),source)
  writeFileSync(join(root,'.env'),'TEST_LUMA_VENDOR=private-fixture\n')
  assert.ok(request().external)
  assert.equal(readFileSync(file,'utf8'),source)
  const first=request('startup'),text=readFileSync(file,'utf8'),cfg=toml.parse(text)
  assert.ok(first.ready&&first.adopted&&first.mainMode==='proxy')
  assert.ok(text.includes('# custom'))
  assert.equal(cfg.model_providers,undefined)
  assert.equal(existsSync(join(root,'luma-backups')),false)
  assert.equal(cfg.model_provider,undefined)
  assert.equal(cfg.approval_policy,'never')
  assert.equal(cfg.projects['/tmp/demo'].trust_level,'trusted')
  assert.ok(!(text+JSON.stringify(first)).includes('private-fixture'))
  assert.equal(request('startup').adopted,undefined)
  assert.equal(readFileSync(file,'utf8'),text)
  assert.ok(request('detach',{version:first.version}).saved)
  assert.equal(readFileSync(file,'utf8'),text)
  const after=request('startup')
  assert.ok(after.native&&!after.ready&&!after.adopted&&!after.external)
  assert.equal(readFileSync(file,'utf8'),text)
})

test('原配置改为官方后沿用 Luma，独立密钥丢失时禁止静默切回官方',t=>{
  const {root,request}=fixture(t)
  const file=join(root,'config.toml')
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"demo"}]')
  applyMode(root,{mode:'proxy',endpoint:'https://example.invalid/v1',key:'test-key',model:'demo',ids:['demo']})
  const first=request('startup')
  assert.ok(first.adopted)
  writeFileSync(file,'model_provider="openai"\n')
  assert.equal(request('startup').selectedId,first.selectedId)
  rmSync(join(root,'luma-routes',first.selectedId,'cliproxyapi.key'))
  const changed=request('startup')
  assert.ok(!changed.ready&&changed.managed&&!changed.native&&changed.issue)
  assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',"import {protectedMode} from './scripts/dev-route.mjs';protectedMode()"],{env:{CODEX_HOME:root},stdio:'pipe'}),/供应商配置/)
  assert.ok(request('native',{version:changed.version}).error)
  assert.ok(request('detach',{version:changed.version}).saved)
  assert.equal(readFileSync(file,'utf8'),'model_provider="openai"\n')
})

test('旧版 CLIProxy 密钥文件仅导入一次，删除原文件后仍使用 Luma 保存的配置',t=>{
  const {root,request}=fixture(t)
  const key=join(root,'cliproxyapi.key'),file=join(root,'config.toml')
  const source=`model="demo"
model_provider="cliproxyapi"
[model_providers.cliproxyapi]
name="CLIProxy"
base_url="https://example.invalid/v1"
[model_providers.cliproxyapi.auth]
command="/bin/cat"
args=[${JSON.stringify(key)}]
`
  writeFileSync(file,source)
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"demo"}]')
  writeFileSync(key,'local-fixture\n')
  const first=request('startup')
  assert.ok(first.ready&&first.adopted)
  assert.equal(readFileSync(join(root,'luma-routes',first.selectedId,'cliproxyapi.key'),'utf8'),'local-fixture')
  rmSync(key)
  const next=request('startup')
  assert.ok(next.ready&&!next.adopted&&next.selectedId===first.selectedId)
  assert.equal(readFileSync(file,'utf8').trim(),'# Codex 基础配置')
  assert.ok(!JSON.stringify(next).includes('local-fixture'))
})

test('多连接全部迁移，保留项目和 profile 设置，已迁移连接可重新选择',async t=>{
  const {root,request}=fixture(t)
  const file=join(root,'config.toml')
  const source=`model="first"
model_provider="custom"
model_catalog_json="${join(root,'catalog.json')}"
[model_providers.custom]
base_url="https://one.invalid/v1"
experimental_bearer_token="secret-one"
requires_openai_auth=false
[model_providers.second]
base_url="https://two.invalid/v1"
env_key="SECOND_FIXTURE"
[profiles.work]
model_provider="second"
model="second"
sandbox_mode="read-only"
[mcp_servers.example]
url="https://example.invalid/mcp"
`
  writeFileSync(file,source)
  writeFileSync(join(root,'catalog.json'),JSON.stringify({models:[{slug:'first'},{slug:'other'}]}))
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"first"}]')
  assert.ok(request('startup').blocked)
  assert.equal(readFileSync(file,'utf8'),source)
  assert.ok(!request().managed)
  writeFileSync(join(root,'.env'),'SECOND_FIXTURE=secret-two\n')
  const first=request('startup'),text=readFileSync(file,'utf8')
  assert.equal(first.imports.length,2);assert.equal(first.model,'first');assert.ok(first.ids.includes('other'))
  assert.doesNotMatch(text,/model|secret-|base_url|env_key/)
  assert.doesNotMatch(JSON.stringify(first),/secret-/)
  assert.equal(toml.parse(text).profiles.work.sandbox_mode,'read-only')
  assert.equal(toml.parse(text).mcp_servers.example.url,'https://example.invalid/mcp')
  const {selectRoute,routeKey,markLoaded}=await import('../scripts/route-profiles.mjs')
  markLoaded(first.selectedId,root)
  const second=first.imports.find(r=>r.name==='second')
  selectRoute('adopt',first.version,{importId:second.id},root)
  assert.equal(routeKey(second.url,root),'secret-two')
  markLoaded(second.id,root)
  writeFileSync(file,source)
  const migrated=request('startup')
  assert.equal(migrated.selectedId,second.id);assert.deepEqual(migrated.imports,first.imports)
  assert.equal(readFileSync(file,'utf8'),text)
})

test('独立第三方地址与官方地址分开处理，迁移后重复启动不改文件',t=>{
  const {root,request}=fixture(t),file=join(root,'config.toml')
  const official='openai_base_url="https://api.openai.com/v1"\nmodel="demo"\n'
  writeFileSync(file,official)
  request('startup');assert.equal(readFileSync(file,'utf8'),official)
  writeFileSync(file,official.replace('api.openai.com','relay.invalid'))
  writeFileSync(join(root,'.env'),'OPENAI_API_KEY=fixture-only\n')
  writeFileSync(join(root,'models_cache.json'),'[{"slug":"demo"}]')
  const migrated=request('startup'),before=statSync(file)
  assert.equal(migrated.url,'https://relay.invalid/v1')
  assert.equal(migrated.adopted,true)
  assert.doesNotMatch(readFileSync(file,'utf8'),/relay|model|base_url/)
  assert.equal(request('startup').selectedId,migrated.selectedId)
  assert.equal(statSync(file).mtimeMs,before.mtimeMs)
})
