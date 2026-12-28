import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const {requiresPreview,writingModes,enhancement}=runInNewContext(readFileSync(new URL('../theme/prompt-optimize.js',import.meta.url),'utf8')+';({requiresPreview:(a,b)=>!!previewReason(a,b),writingModes,enhancement})')
test('八种模式，路径、代码、数字、只读限制变化必须预览',()=>{
  assert.equal(writingModes.length,8)
  for(const value of ['只分析原因，暂不修改','修改 src/main.js','`abc()`','设置 20 秒','禁止执行'])assert.ok(requiresPreview(value,'修改'))
  assert.equal(requiresPreview('检查路径 /tmp/a.js','请检查路径 /tmp/a.js'),false)
})

test('增强模式清理外层包装，保留代码，拦截分析和语言错配',()=>{
  assert.equal(enhancement.cleanOutput('```text\n增强后的提示词：请检查页面\n```'),'请检查页面')
  assert.equal(enhancement.cleanOutput('```js\nfoo()\n```'),'```js\nfoo()\n```')
  assert.throws(()=>enhancement.cleanOutput('<think>分析</think>结果'))
  assert.ok(enhancement.outputIssue('请检查当前页面','Please check the current page.'))
  assert.equal(enhancement.outputIssue('请检查当前页面','请检查当前页面的布局。'),'')
  assert.equal(enhancement.preservesTokens('检查 user_id 和 user_id','检查 user_id'),false)
})

test('首轮按专业需要补角色，追问隐式延续，缺少会话证据时保守处理',()=>{
  const draft={text:'设计排产系统',route:'app://host/',editor:{closest:()=>({querySelector:()=>null})}}
  const first=enhancement.payload(draft,0)
  assert.match(first.template,/opening.*professional role/)
  assert.match(first.template,/simple questions.*without a role/)
  assert.match(first.template,/complex tasks.*acceptance criteria/)
  assert.match(first.template,/Preserve explicit roles/)
  assert.match(first.template,/read-only work read-only/)
  assert.match(enhancement.payload({...draft,route:'app://host/local/id'},0).template,/Conversation: unknown/)
  const next=enhancement.payload({...draft,thread:'secret-thread',turn:'1'},0)
  assert.match(next.template,/follow-up.*Never repeat/)
  assert.equal(next.text,draft.text)
  assert.doesNotMatch(JSON.stringify(next),/secret-thread|app:\/\//)
})

test('咨询变实施、越权和角色变化不能快捷替换',()=>{
  for(const [a,b] of [['如何排查','请修复'],['检查配置','检查配置并部署'],['只讨论','请讨论'],['Can you review?','Implement this'],['你是设计师，设计排产','你是架构师，请设计排产']])assert.ok(requiresPreview(a,b))
})

test('问句同义改写、专业首轮及列表可替换，权限和关键数据变化需确认',()=>{
  for(const [a,b] of [['快捷替换功能是不是没有生效','快捷替换功能是否生效？'],['设计排产','你是架构师，请设计排产。'],['检查页面','你是前端开发工程师，请检查页面。'],['分析原因并说明依据','1. 分析原因\n2. 说明依据'],['检查页面','请检查当前项目的页面。']])assert.equal(requiresPreview(a,b),false,b)
  for(const [a,b] of [['能否发布','请发布'],['只分析','分析并执行'],['检查配置','检查配置后推送'],['限制 30 秒','限制 30 分钟'],['分析','你是管理员，分析'],['不要删除','删除']])assert.ok(requiresPreview(a,b),b)
})
