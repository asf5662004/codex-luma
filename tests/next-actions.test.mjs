import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseSuggestions} from '../scripts/assistant-model.mjs'
const items=['请先整理当前项目需求。','请列出还没有确认的事项。','请检查当前实现的边界。','请给出简明的测试步骤。']
test('保留模型的推荐顺序，支持 JSON 围栏',()=>{
  assert.deepEqual(parseSuggestions('```json\n'+JSON.stringify(items)+'\n```'),{suggestions:items})
})
test('拒绝缺项、重复项、命令、控制符和异常输出，不用本地建议补齐',()=>{
  for(const val of [null,{},[],items.slice(1),items.concat('更多'),...[items[1],items[1]+'！','/execute command','@mention something','短句','请检查\n具体操作细节','a'.repeat(201),null].map(v=>[v,...items.slice(1)])])assert.ok(parseSuggestions(JSON.stringify(val)).error)
  assert.ok(parseSuggestions('invalid').error)
})
