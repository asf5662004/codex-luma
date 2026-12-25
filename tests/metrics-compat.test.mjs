import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../theme/metrics.js',import.meta.url),'utf8')
const isFinal=runInNewContext(source+';isFinalResponse')

test('最终回复同时识别旧属性和新版祖先标记',()=>{
  const old={dataset:{finalResponse:'true'},closest:()=>null}
  const modern={dataset:{},closest:selector=>selector==='[data-local-conversation-final-assistant="true"]'?{}:null}
  const middle={dataset:{},closest:()=>null}
  assert.equal(isFinal(old),true)
  assert.equal(isFinal(modern),true)
  assert.equal(isFinal(middle),false)
})
