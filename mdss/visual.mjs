import {quotaForecast} from '../theme/quota-forecast.mjs'
import {languageScript} from '../locales/catalog.mjs'
import {checkLayout} from './layout.mjs'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {showPanel} from './fixture.mjs'

const root=resolve(import.meta.dirname,'..'),base=join(import.meta.dirname,'products/luma/source/snapshots')
const read=file=>readFileSync(file,'utf8'),source=file=>read(join(root,'theme',file))
const spec=JSON.parse(read(join(base,'index.json')))
const chrome=process.env.CHROME_BIN||(process.platform==='win32'?join(process.env.ProgramFiles,'Google/Chrome/Application/chrome.exe'):'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const layout=process.argv.includes('--layout')
const capture=process.argv[2]==='--capture'
if((!layout&&process.platform!==spec.platform)||!existsSync(chrome)){
  if(!process.argv.includes('--if-supported'))throw Error(layout?'布局检查需要 Chrome，可通过 CHROME_BIN 指定路径':'截图基准需要 macOS 和 Chrome，可通过 CHROME_BIN 指定路径')
  console.warn(layout?'未执行布局检查，缺少 Chrome':'MDSS 未执行像素比对，当前环境缺少 macOS 或 Chrome')
  process.exit(0)
}
const work=mkdtempSync(join(tmpdir(),'luma-mdss-'))
const output=mkdtempSync(join(tmpdir(),'luma-screens-'))
const helpers=['thread-width','panel-help','performance','quota-view','reset-calendar','composer','predictions','role-memory','prompt-optimize','metrics']
const language=`const lumaLanguage={mode:'zh-CN',system:'zh-CN'};\n${languageScript()}`
const defaults=source('render.js').match(/const defaults=\{[\s\S]*?\n  (?=const systemDark)/)?.[0]
if(!defaults)throw Error('请核对 theme/render.js 中的面板默认设置')
const script=`${quotaForecast.toString()}\n${language}\n${helpers.map(name=>source(name+'.js')).join('\n')}
const source={blur:7},currentPrism={aura:'balanced',spectrum:'neon',glow:true,ripples:true,conversation:true}
${defaults}
const mount=${source('panel.js')};
const css=${JSON.stringify(source('panel.css'))};
(${showPanel})(scene,defaults,css,mount).then(async root=>{
  if(scene.layout)await (${checkLayout})(root,scene)
  document.title='ready'
}).catch(e=>document.title=e.message)`
writeFileSync(join(work,'panel.js'),script)
function browser(html,args=[]){
  const file=join(work,'index.html')
  writeFileSync(file,'<!doctype html><meta charset="utf-8"><body style="background:#ddd">'+html)
  return execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--disable-extensions',
    ...(layout?[]:['--force-device-scale-factor=1']),'--force-color-profile=srgb','--user-data-dir='+join(work,'profile'),
    '--virtual-time-budget=700','--dump-dom',...args,pathToFileURL(file).href],
    {encoding:'utf8',timeout:25000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']})
}
// Use Chrome's PNG decoder so metadata and compression never count as changed pixels.
function compare(){
  const [a,b]=document.images
  if(!a.naturalWidth||!b.naturalWidth)throw Error('截图解码失败')
  const w=a.width,h=a.height
  if(w!==b.width||h!==b.height)throw Error('截图尺寸变化')
  const canvas=document.createElement('canvas');canvas.width=3*w;canvas.height=h
  const ctx=canvas.getContext('2d');ctx.drawImage(a,0,0);ctx.drawImage(b,w,0)
  const left=ctx.getImageData(0,0,w,h),right=ctx.getImageData(w,0,w,h),mask=ctx.createImageData(w,h)
  let changed=0
  for(let i=0;i<left.data.length;i+=4){
    const diff=[0,1,2].some(c=>Math.abs(left.data[i+c]-right.data[i+c])>16)
    if(diff)changed++
    mask.data.set(diff?[220,25,60,255]:[245,245,245,255],i)
  }
  ctx.putImageData(mask,w*2,0)
  document.body.textContent=JSON.stringify({changed,strip:changed?canvas.toDataURL().split(',')[1]:null})
}
function difference(expected,actual,file){
  if(expected.equals(actual))return 0
  const images=[expected,actual].map(buf=>`<img src="data:image/png;base64,${buf.toString('base64')}">`).join('')
  // Chrome dumps the DOM after load, which may precede async Image.decode().
  const html=browser(`${images}<script>
    window.onload=()=>{try{(${compare})()}catch(e){document.body.textContent=JSON.stringify({error:e.message})}}
  </script>`)
  const result=JSON.parse(html.match(/<body[^>]*>(.*?)<\/body>/s)[1])
  if(result.error)throw Error(result.error)
  if(result.strip)writeFileSync(file,Buffer.from(result.strip,'base64'))
  return result.changed
}
let count=0,failures=0
try{
  if(layout){
    for(const adaptive of [true,false])for(const scale of [1,1.25,1.5,2])for(const theme of spec.themes){
      const scene={layout:true,adaptive,scale,drawerWidth:406,theme,page:'calendar',early:true,pending:true,locale:'zh-CN'}
      const html=browser(`<script>const scene=${JSON.stringify(scene)}</script><script src="panel.js"></script>`,
        ['--window-size=700,900','--force-device-scale-factor='+scale])
      const title=html.match(/<title>(.*?)<\/title>/s)?.[1]
      if(title!=='ready')throw Error(`${theme} ${scale} ${title||'布局检查未就绪'}`)
      count++
    }
    console.log(`Luma 布局 · ${count} 组主题和缩放 · 3 种文案 × 5 个宽度 × 4 个页签和用量浮窗`)
  }else for(const locale of spec.locales)for(const item of spec.scenes)for(const theme of spec.themes){
    const scene={drawerWidth:spec.drawerWidth,...item,theme,locale}
    const name=`${item.id}-${theme}.png`,id=`${locale}-${item.id}-${theme}`,actual=join(output,id+'.png')
    const html=browser(`<script>const scene=${JSON.stringify(scene)}</script><script src="panel.js"></script>`,
      ['--window-size='+(item.viewport||spec.viewport).join(','),'--screenshot='+actual])
    const title=html.match(/<title>(.*?)<\/title>/s)?.[1]
    if(title!=='ready')throw Error(`${id} ${title||'面板未就绪'}`)
    count++
    if(capture)continue
    const expected=join(base,locale==='en'?'en':item.languageVariant?'language':'',name)
    const pixels=difference(readFileSync(expected),readFileSync(actual),join(output,id+'-comparison.png'))
    if(pixels>80){failures++;console.error(`${id} 有 ${pixels} 个差异像素`)}
  }
  if(!count)throw Error('没有截图场景')
  if(!layout)console.log(`MDSS 中英文 · ${count} 张${capture?'候选截图':`截图 · ${failures} 项超限`}`)
  if(failures)process.exitCode=1
  if(!capture&&!failures)rmSync(output,{recursive:true,force:true})
}finally{
  rmSync(work,{recursive:true,force:true})
  if(existsSync(output))console.log('截图目录',output)
}
