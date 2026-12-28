import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,readdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {preference,saveLanguage,supportedLanguage} from '../theme/language.mjs'

test('语言偏好独立持久化，拒绝未知值，写入失败保留原设置',t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-lang-')),path=join(dir,'language')
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  assert.equal(preference(path),'system')
  for(const mode of ['en','zh-CN','system']){
    assert.equal(saveLanguage(mode,path),true)
    assert.equal(saveLanguage('../en',path),false)
    assert.equal(saveLanguage('en',join(path,'bad')),false)
    assert.equal(preference(path),mode)
  }
  writeFileSync(path,'bad');assert.equal(preference(path),'system')
  for(const locale of ['zh','zh-Hant-TW','ZH_cn','zh-HK'])assert.equal(supportedLanguage(locale),'zh-CN')
  for(const locale of ['en-US','de-DE','ja',''])assert.equal(supportedLanguage(locale),'en')
})
test('两端原生界面的本地化文案均有对应翻译',()=>{
  const translations=JSON.parse(readFileSync('locales/en.json'))
  for(const dir of ['launcher','windows'])for(const name of readdirSync(dir).filter(f=>/\.(m|h|cs)$/.test(f))){
    const source=readFileSync(join(dir,name),'utf8')
    for(const [,quoted] of source.matchAll(/(?:LumaText|Localization\.TextFor)\(@?("[^"\n]+")\)/g))assert.ok(translations[JSON.parse(quoted)],name+' '+quoted)
  }
})
test('语言同步只接受白名单，刷新返回本机设置，丢弃过期响应',async()=>{
  const {languageRequest}=await import('../theme/language.mjs')
  const {runInNewContext}=await import('node:vm')
  const received=[],results=[]
  const document={getElementById:id=>id==='cp-dock'?{applyLanguage:data=>received.push(data)}:null}
  const c={evaluate:async code=>results.push(runInNewContext(code,{document}))}
  await languageRequest(c,'untrusted')
  const stale=languageRequest(c,'refresh');c.onBinding=()=>{};await stale
  assert.equal(received.length,0)
  await Promise.all([languageRequest(c,'refresh'),languageRequest(c,'refresh')])
  assert.deepEqual(results,['ok'])
  assert.equal(received[0].mode,preference())
  assert.ok(['zh-CN','en'].includes(received[0].system))
})

test('完整句子按语言重排参数，保留用户输入并拒绝缺失译文和错误参数',async()=>{
  const {languageScript,validateCatalog}=await import('../locales/catalog.mjs')
  const {runInNewContext}=await import('node:vm')
  const format=runInNewContext(languageScript()+'\nformatMessage')
  const zh=JSON.parse(readFileSync('locales/zh-CN.json')),en=JSON.parse(readFileSync('locales/en.json'))
  for(const id of Object.keys(zh)){
    const values=Object.fromEntries([...zh[id].matchAll(/\{(\w+)\}/g)].map(m=>[m[1],'42']))
    assert.doesNotMatch(format(id,values,'en'),/[一-鿿{}]/,id)
    assert.throws(()=>validateCatalog(zh,{...en,[id]:''}),/Invalid translation/)
  }
  assert.throws(()=>validateCatalog(zh,{...en,'usage.poolEarly':'Missing {percent}'}),/Invalid translation/)
  assert.throws(()=>format('usage.poolEarly',{},'en'),/Missing/)
  assert.equal(format('usage.poolEarly',{time:'5d 7h'},'en'),'At this cycle’s average rate, quota will run out 5d 7h before reset.')
  assert.equal(format('usage.poolEarly',{time:'5 天 7 小时'},'zh-CN'),'按周期均速，预计提前 5 天 7 小时 耗尽')
  assert.equal(format('review.instructions',{model:'工作 · $& {model}'},'en'),'Review draft and instructions · 工作 · $& {model}')
})
