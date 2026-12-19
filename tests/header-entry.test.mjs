import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')
test('右上角入口：纯图标、定位、开关、工具栏回退、重新挂载与清理',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-entry-'))
  try{
    const file=join(dir,'entry.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>
      header{display:flex;justify-content:flex-end;align-items:center;gap:6px;height:46px}
      button{height:28px}
    </style><body>
    <header data-app-shell-focus-area="main"><button>续订</button><div data-control-group><button data-app-shell-workspace-layout-toggle="main">侧栏</button></div></header>
    <main><form data-composer-surface-variant><textarea>草稿</textarea>
      <button data-composer-navigation-target="reasoning">模型</button>
    </form></main><output></output><script>
    ${read('thread-width.js')}
    const mount=${read('panel.js')}
    ;(async()=>{
      const $=s=>document.querySelector(s),check=(v,name)=>{if(!v)throw Error(name)}
      const controller=new AbortController()
      const defaults={wideThread:false,width:406,enabled:false}
      const model=$('form button'),left=model.getBoundingClientRect().left
      const version='v1.2.3'
      const release=new AbortController()
      await mount({development:false,defaults,opt:{...defaults,version},apply:()=>{},activeTheme:()=>'',css:'',signal:release.signal})
      const installed=$('#cp-dock').shadowRoot
      check(installed.querySelector('header small').textContent===version&&installed.querySelector('#credits strong').textContent==='Codex Luma '+version,'安装版版本号')
      release.abort()
      const panel=await mount({development:true,defaults,opt:{...defaults,version},apply:()=>{},activeTheme:()=>'',css:${JSON.stringify(read('panel.css'))},signal:controller.signal})
      const root=$('#cp-dock').shadowRoot,drawer=root.querySelector('#drawer'),fallback=root.querySelector('#prism')
      check(root.querySelector('header small').textContent===version+' · DEV'&&root.querySelector('#credits strong').textContent==='Codex Luma '+version+' · DEV','开发版版本号')
      const entry=$('#cp-header-entry'),icon=entry.shadowRoot.querySelector('button')
      check(entry.nextElementSibling===$('[data-control-group]')&&entry.previousElementSibling.textContent==='续订'&&fallback.hidden,'位置')
      check(icon.offsetWidth===32&&icon.offsetHeight===32&&icon.querySelector('svg').getBoundingClientRect().width===20&&!icon.textContent.trim(),'图标尺寸')
      check(model.getBoundingClientRect().left===left,'原控件位置')
      icon.click()
      check(!drawer.hidden&&icon.ariaExpanded==='true','打开')
      icon.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,composed:true}))
      icon.click()
      check(drawer.hidden&&icon.ariaExpanded==='false','再次点击关闭')
      window.dispatchEvent(new KeyboardEvent('keydown',{altKey:true,shiftKey:true,code:'KeyP'}))
      check(!drawer.hidden,'快捷键')
      window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
      check(drawer.hidden,'Esc')
      $('header').hidden=true;$('header').style.display='none';panel.place()
      check(!entry.isConnected&&!fallback.hidden,'隐藏回退')
      fallback.click();check(!drawer.hidden,'回退入口');root.querySelector('#close').click()
      $('header').outerHTML='<header><button data-app-shell-workspace-layout-toggle="main">侧栏</button></header>'
      panel.place();panel.place()
      check(entry.isConnected&&entry.nextElementSibling===$('header button')&&document.querySelectorAll('#cp-header-entry').length===1,'重挂载')
      $('header').remove();panel.place()
      check(!entry.isConnected&&!fallback.hidden&&$('textarea').value==='草稿','保留草稿')
      controller.abort()
      check(!$('#cp-dock')&&!$('#cp-header-entry'),'卸载')
      $('output').textContent='pass'
    })().catch(e=>document.querySelector('output').textContent=e.message)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
