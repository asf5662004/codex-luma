import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {catalog} from '../scripts/providers.mjs'
import {routeForm,selectRoute} from '../scripts/route-profiles.mjs'

const grok={
  slug:'grok-4.7',
  display_name:'Grok 4.7',
  description:'Grok',
  tool_mode:'code_mode_only',
  use_responses_lite:true,
  apply_patch_tool_type:'freeform',
  context_window:500000
}

function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'luma-catalog-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  writeFileSync(join(root,'config.toml'),'')
  writeFileSync(join(root,'models_cache.json'),JSON.stringify({models:[grok]}))
  return root
}

test('第三方模型目录不继承 Codex 专用工具模式',t=>{
  const root=fixture(t)
  const model=JSON.parse(catalog(root,['grok-4.7'])).models[0]
  assert.equal(model.tool_mode,undefined)
  assert.equal(model.use_responses_lite,false)
  assert.equal(model.apply_patch_tool_type,null)
  assert.equal(model.context_window,500000)
})

test('启动时修正已有路由的 Codex 专用工具模式',t=>{
  const root=fixture(t)
  const route=selectRoute('save',routeForm(root).version,{
    url:'https://example.org/v1',key:'test-key',model:'grok-4.7',ids:['grok-4.7']
  },root)
  const file=join(route.dir,'model-catalog.json')
  writeFileSync(file,JSON.stringify({models:[{...grok,priority:100}]},null,2)+'\n')
  selectRoute('launch',routeForm(root).version,{},root)
  const model=JSON.parse(readFileSync(file,'utf8')).models[0]
  assert.equal(model.tool_mode,undefined)
  assert.equal(model.use_responses_lite,false)
  assert.equal(model.apply_patch_tool_type,null)
})
