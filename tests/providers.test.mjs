import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,statSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import toml from '../scripts/toml/index.cjs'
import {current,restore,applyMode,formState,prepareProxy,savedKey,endpoint} from '../scripts/providers.mjs'
function fixture(t,legacy=false){
 const root=mkdtempSync(join(tmpdir(),'luma test '))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const write=(name,value)=>writeFileSync(join(root,name),value)
 const read=name=>readFileSync(join(root,name),'utf8')
 const config=()=>toml.parse(read('config.toml'))
 const source='model = "old"\n'+(legacy?'model_provider = "cliproxyapi"\n':'')+'# 留下\n[projects."my app"]\nmodel="custom"\n[model_providers.custom]\nname="test"\n[shell_environment_policy]\nexclude=["A"]\n'+(legacy?'[model_providers.cliproxyapi]\nbase_url="https://example.org/v1"\n[model_providers.cliproxyapi.auth]\ncommand="/bin/cat"\nargs=['+JSON.stringify(join(root,'cliproxyapi.key'))+']\n':'')
 write('config.toml',source)
 write('.env','OTHER=value\n')
 write('auth.json','untouched')
 write('models_cache.json',JSON.stringify({models:[{slug:'model-a',display_name:'A'}]}))
 const proxy={mode:'proxy',key:'example-test',endpoint:'https://example.org/v1',ids:['model-a','model-b'],model:'model-b'}
 return {root,source,proxy,config,read,write}
}
test('接管旧脚本，保留自定义供应商、项目和账号，恢复原文件',t=>{
 const {root,source,proxy,config,read}=fixture(t,true)
 assert.equal(current(root).mode,'legacy')
 applyMode(root,proxy)
 assert.equal(current(root).mode,'proxy')
 assert.equal(config().model_providers.custom.name,'test')
 assert.equal(config().projects['my app'].model,'custom')
 assert.ok(read('config.toml').includes('# 留下'))
 assert.ok(!read('config.toml').includes(proxy.key))
 assert.equal(config().model_providers.cliproxyapi.auth,undefined)
 assert.deepEqual(config().model_providers.luma_cliproxyapi,config().model_providers.cliproxyapi)
 assert.equal(config().model_providers.cliproxyapi.requires_openai_auth,true)
 assert.deepEqual(config().shell_environment_policy.exclude,['A','LUMA_CLIPROXY_KEY'])
 assert.equal(statSync(join(root,'.env')).mode&511,384)
 assert.equal(read('auth.json'),'untouched')
 restore(root)
 assert.equal(read('config.toml'),source)
 assert.equal(read('.env'),'OTHER=value\n')
 assert.equal(current(root).mode,'legacy')
})
test('官方模式往返并保留个人模型，重复保存不重复写入密钥',t=>{
 const {root,proxy,config,read}=fixture(t)
 applyMode(root,proxy);applyMode(root,proxy)
 assert.equal(read('.env').split('LUMA_CLIPROXY_KEY').length,2)
 applyMode(root,{mode:'official'})
 assert.equal(current(root).mode,'official')
 assert.equal(config().model,'old')
 assert.equal(config().openai_base_url,undefined)
 assert.equal(read('.env'),'OTHER=value\n')
 assert.equal(read('cliproxyapi.key').trim(),proxy.key)
})
test('无效模型、非 HTTPS 和第三方设置保持不变',t=>{
 const {root,proxy,read,write,source}=fixture(t)
 assert.throws(()=>endpoint('http://test'))
 assert.throws(()=>applyMode(root,{...proxy,model:'absent'}))
 assert.equal(read('config.toml'),source)
 write('config.toml','model_provider="outside"\n')
 assert.throws(()=>applyMode(root,proxy))
 assert.ok(!existsSync(join(root,'luma-backups')))
})
test('首次使用和默认模型下架',async t=>{
 const {root,proxy,read,write}=fixture(t)
 write('config.toml','')
 applyMode(root,proxy)
 const previous=read('model-catalog.json')
 t.mock.method(globalThis,'fetch',async()=>Response.json({data:[{id:'model-a'}]}))
 const result=await prepareProxy({url:proxy.endpoint,model:proxy.model},root)
 assert.ok(!result.ids.includes(result.model))
 assert.throws(()=>applyMode(root,result),/模型/)
 assert.equal(read('model-catalog.json'),previous)
 applyMode(root,{mode:'official'})
 assert.equal(current(root).mode,'official')
})

test('公司预置仅用于首次配置，不覆盖主动切回的官方模式',t=>{
 const {root,write,proxy,read}=fixture(t)
 write('config.toml','')
 const defaults={endpoint:proxy.endpoint,model:'model-b'}
 assert.equal(formState(root).proxy,false)
 assert.equal(formState(root,defaults).proxy,true)
 applyMode(root,proxy)
 assert.ok(!Object.hasOwn(JSON.parse(read('luma-provider.json')),'auto'))
 applyMode(root,{mode:'official'})
 const info=formState(root,defaults)
 assert.equal(info.proxy,false)
 assert.equal(info.saved,true)
 assert.equal(info.model,'model-b')
 assert.ok(!JSON.stringify(info).includes(proxy.key))
})
test('仅同一代理可复用已有密钥，新地址必须重新输入',async t=>{
 const {root,proxy}=fixture(t,true)
 applyMode(root,proxy)
 const calls=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   calls.push([url,opts.headers.Authorization])
   return Response.json({data:[{id:'model-a'}]})
 })
 await assert.rejects(prepareProxy({url:'https://new.example.org/v1',key:''},root),/新地址/)
 assert.equal(calls.length,0)
 await prepareProxy({url:proxy.endpoint,key:''},root)
 await prepareProxy({url:'https://new.example.org/v1',key:'replacement'},root)
 assert.deepEqual(calls,[[proxy.endpoint+'/models','Bearer '+proxy.key],['https://new.example.org/v1/models','Bearer replacement']])
})

test('查看与复制仅允许读取原代理地址的密钥',t=>{
 const {root,proxy}=fixture(t)
 applyMode(root,proxy)
 assert.equal(savedKey(proxy.endpoint,root),proxy.key)
 assert.throws(()=>savedKey('https://new.example.org/v1',root),/新地址/)
 assert.ok(!JSON.stringify(formState(root)).includes(proxy.key))
})

test('Codex 重置后允许重新配置，保留独立的供应商和密钥改动',t=>{
 const {root,proxy,source,write,read}=fixture(t)
 applyMode(root,proxy)
 for(const partial of ['model_provider="outside"', 'model_catalog_json="/custom/catalog"', '[model_providers.cliproxyapi]\nname="custom"']){
   write('config.toml',partial+'\n')
   assert.equal(formState(root).blocked,true)
   assert.throws(()=>applyMode(root,proxy),/外部改动/)
 }
 write('config.toml',source)
 assert.equal(formState(root).blocked,false)
 const originalEnv=read('.env')
 write('.env',originalEnv.replace(proxy.key,'external-key'))
 assert.throws(()=>applyMode(root,proxy),/外部密钥/)
 assert.equal(read('config.toml'),source)
 write('.env',originalEnv)
 applyMode(root,{...proxy,key:'replacement'})
 assert.equal(current(root).mode,'proxy')
 assert.equal(read('.env'),'OTHER=value\nLUMA_CLIPROXY_KEY=replacement\n')
 assert.equal(read('auth.json'),'untouched')
})
