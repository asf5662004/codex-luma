import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {sortModels} from '../scripts/model-sort.mjs'
import {routeForm,selectRoute} from '../scripts/route-profiles.mjs'

test('按用途、供应商、版本降序与能力档位排序当前 12 个模型',()=>{
  const raw=[
    'grok-4.7-build-fast',
    'grok-tts',
    'gpt-6.2-sol',
    'deepseek-v4-pro',
    'grok-4.7',
    'gpt-6.1-terra',
    'gpt-6.3-astra',
    'gpt-6-luna',
    'deepseek-flash',
    'grok-composer-2.5-fast',
    'grok-voice-tts-1.0',
    'grok-4.6'
  ]
  const snapshot=[...raw]
  const sorted=sortModels(raw)

  assert.deepEqual(raw,snapshot)
  assert.deepEqual(sorted,[
    'gpt-6.3-astra',
    'gpt-6.2-sol',
    'gpt-6.1-terra',
    'gpt-6-luna',
    'deepseek-v4-pro',
    'deepseek-flash',
    'grok-4.7',
    'grok-4.7-build-fast',
    'grok-4.6',
    'grok-composer-2.5-fast',
    'grok-voice-tts-1.0',
    'grok-tts'
  ])
})

test('多厂商混合排序、日期后缀忽略与专用模型沉底',()=>{
  const mixed=[
    'zeta-2',
    'text-embedding-3-large',
    'qwen-2.5-coder',
    'gemini-2.5-flash',
    'claude-3.7-sonnet-20250219',
    'claude-3.7-opus',
    'gemini-2.5-pro',
    'alpha-1',
    'whisper-1',
    'openai/o3-mini',
    'openai/gpt-4.1',
    'dall-e-3',
    'zeta-10'
  ]
  assert.deepEqual(sortModels(mixed),[
    'openai/gpt-4.1',
    'openai/o3-mini',
    'claude-3.7-opus',
    'claude-3.7-sonnet-20250219',
    'gemini-2.5-pro',
    'gemini-2.5-flash',
    'qwen-2.5-coder',
    'alpha-1',
    'zeta-10',
    'zeta-2',
    'dall-e-3',
    'text-embedding-3-large',
    'whisper-1'
  ])
})

test('launch 时自动重排已有路由的 model-catalog.json',t=>{
  const root=mkdtempSync(join(tmpdir(),'luma-sort-route-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  writeFileSync(join(root,'config.toml'),'')
  writeFileSync(join(root,'models_cache.json'),JSON.stringify({models:[{slug:'grok-tts',display_name:'grok-tts'},{slug:'gpt-6.3-astra',display_name:'GPT-6.3-Astra'},{slug:'deepseek-flash',display_name:'deepseek-flash'}]}))
  const initial=routeForm(root)
  const route=selectRoute('save',initial.version,{url:'https://example.org/v1',key:'test-key',model:'deepseek-flash',ids:['grok-tts','deepseek-flash','gpt-6.3-astra']},root)
  const catalogPath=join(route.dir,'model-catalog.json')
  // 模拟旧版本留下的无序目录
  writeFileSync(catalogPath,JSON.stringify({models:[
    {slug:'grok-tts',display_name:'grok-tts',priority:100},
    {slug:'deepseek-flash',display_name:'deepseek-flash',priority:101},
    {slug:'gpt-6.3-astra',display_name:'GPT-6.3-Astra',priority:102}
  ]},null,2)+'\n')
  const launched=selectRoute('launch',routeForm(root).version,{},root)
  assert.equal(launched.id,route.id)
  const updated=JSON.parse(readFileSync(catalogPath,'utf8')).models
  assert.deepEqual(updated.map(m=>({slug:m.slug,priority:m.priority})),[
    {slug:'gpt-6.3-astra',priority:100},
    {slug:'deepseek-flash',priority:101},
    {slug:'grok-tts',priority:102}
  ])
})
