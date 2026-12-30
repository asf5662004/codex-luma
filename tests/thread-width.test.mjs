import {languageScript} from '../locales/catalog.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')
test('对话区宽度：双入口、侧栏、滚动、恢复及清理',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-width-'))
  try{
    const file=join(dir,'width.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}
      .thread-scroll-container{width:1476px;height:300px;overflow:auto;scrollbar-width:none;--thread-wide-block-inline-shift:154px}
      section{translate:calc(-1 * var(--thread-wide-block-inline-shift)) 0;width:100%;max-width:768px;margin:auto;padding-inline:16px}
      [data-thread-user-message-navigation-content]{width:calc(100% - 2 * var(--thread-wide-block-inline-shift))}
      ${read('theme.css')}
    </style><body>
    <header data-app-shell-header-toolbar><div data-control-group><button class="conversation-header-control">分享</button></div></header>
    <main data-app-shell-main-surface><div class="thread-scroll-container">
      <section data-thread-user-message-navigation-content></section>
      <section data-thread-composer-backdrop><textarea>草稿</textarea></section>
    </div></main><output></output><script>
    ${read('thread-width.js')}
    ${read('panel-help.js')}
    ${read('performance.js')}
    ${read('quota-view.js')}
    ${read('reset-calendar.js')}
    const lumaLanguage={mode:'zh-CN',system:'zh-CN'}
    ${languageScript()}
    const mount=${read('panel.js')}
    ;(async()=>{
      const $=s=>document.querySelector(s),check=(v,name)=>{if(!v)throw Error(name)}
      const scroll=$('.thread-scroll-container'),body=$('section'),footer=$('[data-thread-composer-backdrop]')
      body.innerHTML=('<p data-content-search-turn-key>'+'正文'.repeat(140)+'</p>').repeat(24)
      const defaults={wideThread:false,width:406,enabled:false},key='local-reader-prism-v1'
      let controller
      async function start(){
        controller=new AbortController()
        const opt={...defaults,...JSON.parse(localStorage.getItem(key)||'{}')}
        return mount({defaults,opt,apply:(k,v)=>opt[k]=v,activeTheme:()=>'',css:${JSON.stringify(read('panel.css'))},signal:controller.signal})
      }
      const panel=await start(),dock=$('#cp-dock').shadowRoot,button=$('#cp-thread-width')
      const width=n=>n.clientWidth-2*parseFloat(getComputedStyle(n).paddingLeft)
      check(width(body)===736&&button.nextElementSibling.textContent==='分享','native')
      scroll.scrollTop=scroll.scrollHeight
      button.click()
      function checkRail(available){
        const left=n=>n.getBoundingClientRect().left-scroll.getBoundingClientRect().left
        check(left(body)>=48&&left(body)===left(footer),'native navigation rail')
        check(width(body)===width(footer)&&width(body)>736,'aligned wide content')
        check(Math.abs(2*left(body)+body.clientWidth-available)<1,'centered in available pane')
      }
      checkRail(1168)
      check(scroll.scrollTop+scroll.clientHeight>=scroll.scrollHeight-1,'bottom')
      check(dock.querySelector('[data-width=wide]').ariaPressed==='true','selection')
      scroll.style.setProperty('--thread-wide-block-inline-shift','0px')
      checkRail(1476)
      scroll.style.width='2400px'
      checkRail(2400)
      check(Math.abs(width(body)-2400*.94)<1,'large screen padding')
      scroll.style.width='420px'
      check(width(body)===372&&scroll.scrollWidth===420,'small')
      scroll.style.width='1476px'
      const anchor=body.children[8]
      scroll.scrollTop+=anchor.getBoundingClientRect().top-scroll.getBoundingClientRect().top
      const y=anchor.getBoundingClientRect().top
      dock.querySelector('[data-width=narrow]').click()
      check(Math.abs(anchor.getBoundingClientRect().top-y)<2,'reading position')
      check(width(body)===736&&button.title==='切换至宽屏','narrow')
      dock.querySelector('[data-width=wide]').click()
      check($('textarea').value==='草稿'&&JSON.parse(localStorage.getItem(key)).wideThread,'save')
      button.remove();panel.place();panel.place()
      check(document.querySelectorAll('#cp-thread-width').length===1,'remount')
      controller.abort()
      panel.place()
      check(!$('#cp-thread-width')&&width(body)===736,'remove')
      $('.conversation-header-control').before(button)
      await start()
      panel.place()
      check(!button.isConnected&&document.querySelectorAll('#cp-thread-width').length===1,'replace stale width button')
      check(width(body)>1300,'restore')
      const reset=$('#cp-dock').shadowRoot.querySelector('#reset')
      window.confirm=()=>false;reset.click();check(width(body)>1300,'cancel reset')
      window.confirm=()=>true;reset.click()
      check(width(body)===736&&!localStorage.getItem(key),'reset')
      $('output').textContent='pass'
    })().catch(e=>document.querySelector('output').textContent=e.message)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
