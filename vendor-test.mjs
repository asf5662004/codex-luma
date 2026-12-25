import assert from 'node:assert/strict'
import {classifyCodexTarget as classify} from './vendor/target.mjs'
import {nextDiscoveryDelayMs as next,discoveryLogIntervalMs as log} from './vendor/backoff.mjs'
for(const [url,kind] of [['app://-/index.html','main'],['app://-/index.html?restoreLastRoute=1','main'],['app://-/index.html?initialRoute=/avatar-overlay','overlay'],['app://-/index.html#x','unknown'],['app://-/index.html?x=1','unknown'],['https://example.org/index.html','unknown'],['app://-/','unknown']]) assert.equal(classify({type:'page',url}),kind)
assert.equal(classify({type:'worker',url:'app://-/index.html'}),'unknown')
assert.equal(classify(null),'unknown')
for(const [ms,expected] of [[0,500],[9999,500],[10000,5000],[59999,5000],[60000,30000]]){
 let gap=100
 for(let i=0;i<40;i++) gap=next(gap,ms)
 assert.equal(gap,expected)
}
assert.equal(next(100,0),160)
assert.equal(log(100),2000)
assert.equal(log(30000),60000)
console.log('17 checks passed')
