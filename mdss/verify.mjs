import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'

const root=process.argv[2]||process.env.MDSS_ROOT
const {verifyTarget}=createRequire(import.meta.url)(root?resolve(root,'scripts/verify-page.js'):'./vendor/verify-page.cjs')
const theme=resolve(import.meta.dirname,'../theme')
const pack=resolve(import.meta.dirname,'products/luma')
const json=name=>JSON.parse(readFileSync(resolve(pack,name),'utf8'))
const manifest=json('manifest.json'),index=json(manifest.files.snapshots)
assert.equal(manifest.id,'luma')
assert.equal(json(manifest.files.tokens).productId,manifest.id)
assert.ok(['verified','production'].includes(manifest.status),'请核对正式档案状态')
assert.ok(json('generated/check-manifest.json').allowedSemanticTokens.length,'缺少变量清单')
for(const key of ['domain','rules'])assert.ok(readFileSync(resolve(pack,manifest.files[key]),'utf8').trim())
const pages=new Set(index.scenes.map(scene=>scene.page))
for(const page of ['appearance','workspace','account','assistant','calendar'])assert.ok(pages.has(page),`缺少场景 ${page}`)
assert.ok(index.scenes.some(scene=>scene.viewport?.[1]<=680),'缺少矮窗口场景')
assert.deepEqual(index.locales,['zh-CN','en'])
assert.ok(index.scenes.some(scene=>scene.page==='calendar'&&scene.early))
for(const themeName of ['crystal','obsidian']){
  assert.ok(index.themes.includes(themeName))
  for(const scene of index.scenes){
    const [w,h]=scene.viewport||index.viewport
    for(const folder of scene.languageVariant?['','language','en']:['','en']){
      const path=resolve(pack,'source/snapshots',folder,`${scene.id}-${themeName}.png`)
      const png=readFileSync(path)
      assert.ok(png.readUInt32BE(0)===0x89504e47&&png.readUInt32BE(16)===w&&png.readUInt32BE(20)===h,`无效基准图 ${path}`)
    }
  }
}
let p0=0,p1=0,count=0
// MDSS directory discovery skips plain JS and CSS. Verify each source explicitly.
for(const file of readdirSync(theme).filter(f=>/\.(js|css)$/.test(f)&&f!=='visual.js')){
  const report=verifyTarget(resolve(theme,file),{productId:'luma',repoRoot:import.meta.dirname})
  count+=report.filesChecked;p0+=report.totalP0;p1+=report.totalP1
  for(const {findings} of report.results)for(const f of findings)console.error(`${file}:${f.line} ${f.severity} ${f.message}`)
}
console.log(`MDSS Luma · ${count} 个源文件 · P0 ${p0} · P1 ${p1}`)
if(!count||p0||p1)process.exitCode=1
