import test from 'node:test'
import assert from 'node:assert/strict'
import {compareVersion,parseAppcast,checkForUpdate} from '../scripts/update-check.mjs'
import {bindUpgrade,showUpgrade} from '../theme/bridge.mjs'

test('compareVersion 按语义化三段数值比较',()=>{
  assert.equal(compareVersion('0.6.1','0.6.1'),0)
  assert.equal(compareVersion('v0.6.2','0.6.1'),1)
  assert.equal(compareVersion('0.6.1','0.6.10'),-1)
  assert.equal(compareVersion('1.0.0','0.99.99'),1)
})

test('parseAppcast 提取最高正式版并排除预发布与非法格式',()=>{
  const xml=`<rss><channel>
    <item><sparkle:shortVersionString>0.6.0</sparkle:shortVersionString></item>
    <item><sparkle:shortVersionString>0.6.2-beta.1</sparkle:shortVersionString></item>
    <item><sparkle:shortVersionString>0.6.10</sparkle:shortVersionString></item>
    <item><sparkle:shortVersionString>0.6</sparkle:shortVersionString></item>
    <item><sparkle:shortVersionString>0.6.3</sparkle:shortVersionString></item>
  </channel></rss>`
  assert.equal(parseAppcast(xml),'0.6.10')
  const fallback=`<rss><item><sparkle:version>v0.7.0</sparkle:version></item></rss>`
  assert.equal(parseAppcast(fallback),'0.7.0')
  assert.equal(parseAppcast('<rss></rss>'),null)
  assert.equal(parseAppcast(null),null)
})

test('checkForUpdate 处理新版、最新、HTTP 错误与网络异常',async()=>{
  const xml=v=>`<rss><item><sparkle:shortVersionString>${v}</sparkle:shortVersionString></item></rss>`
  const newer=await checkForUpdate('0.6.1',{fetchImpl:async()=>({ok:true,status:200,text:async()=>xml('0.6.2')})})
  assert.deepEqual(newer,{
    available:true,
    checked:true,
    version:'v0.6.2',
    notesUrl:'https://github.com/asf5662004/codex-luma/releases/tag/v0.6.2'
  })

  const current=await checkForUpdate('0.6.1',{fetchImpl:async()=>({ok:true,status:200,text:async()=>xml('0.6.1')})})
  assert.deepEqual(current,{available:false,checked:true,version:'v0.6.1',notesUrl:null})

  const badStatus=await checkForUpdate('0.6.1',{fetchImpl:async()=>({ok:false,status:503,text:async()=>''})})
  assert.equal(badStatus.available,false)
  assert.equal(badStatus.checked,false)
  assert.match(badStatus.error,/503/)

  const offline=await checkForUpdate('0.6.1',{fetchImpl:async()=>{throw Error('ECONNRESET')}})
  assert.equal(offline.available,false)
  assert.equal(offline.checked,false)
  assert.match(offline.error,/网络/)
})

test('bindUpgrade 支持 check-update，showUpgrade 正确控制显隐与链接白名单',async()=>{
  let checked=0
  const conn={send:async()=>{},evaluate:async code=>code}
  await bindUpgrade(conn,()=>{},undefined,undefined,()=>{checked++})
  const {name,token}=conn.upgradeBinding
  conn.onBinding({name,payload:token+'/check-update'})
  assert.equal(checked,1)

  const hiddenCode=await showUpgrade(conn,'',false,{available:false,version:'v0.6.0',notesUrl:null,checking:false})
  assert.match(hiddenCode,/button\.hidden=true/)
  assert.match(hiddenCode,/toggleAttribute\?\.\('data-update',false\)/)

  const shownCode=await showUpgrade(conn,'',false,{
    available:true,
    version:'v0.6.2',
    notesUrl:'https://github.com/asf5662004/codex-luma/releases/tag/v0.6.2',
    checking:false
  })
  assert.match(shownCode,/button\.hidden=false/)
  assert.match(shownCode,/升级 v0\.6\.2/)
  assert.match(shownCode,/查看更新内容 ↗/)
  assert.match(shownCode,/toggleAttribute\?\.\('data-update',true\)/)

  const rejectedUrlCode=await showUpgrade(conn,'',false,{
    available:true,
    version:'v0.6.2',
    notesUrl:'https://evil.example/payload',
    checking:false
  })
  assert.match(rejectedUrlCode,/if\(true&&""\)/)
})
