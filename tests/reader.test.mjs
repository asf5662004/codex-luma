import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('阅读增强：无格式指令、排除项、动态更新及恢复',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-reader-'))
  try{
    const file=join(dir,'sample.html')
    const reader=readFileSync(new URL('../reader.js',import.meta.url),'utf8')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>@layer components { .native-quote{background:transparent!important} }</style><body>
      <div data-local-conversation-final-assistant="true"><div data-markdown-text-style="assistant-message">
      <p>最终结论：本次已完成。</p><blockquote class="native-quote">🟢 提示</blockquote><ul><li>已完成检查</li><li><span>尚未完成</span></li><li>建议采用方案二</li></ul>
      <p><strong><span>推荐方案二。</span></strong><span>先修复再上线。</span></p>
      <p>如果测试通过</p><p>是否已完成？</p><p>已完成吗？</p><p>测试通过率下降</p>
      <p>如果<strong>测试通过</strong></p><p>🔴 <strong>已完成</strong></p>
      <pre><code>已完成</code></pre><a><strong>已完成</strong></a><button><strong>已完成</strong></button>
      <div contenteditable="true"><p>已完成</p></div><div class="katex"><p>未验证</p></div>
      <table><tr><td>23/23 通过</td><td>50/51 通过</td><td>未通过</td><td>0/0 通过</td><td>未验证</td><td>50 项通过，1 项失败</td></tr></table>
      </div></div><div data-conversation-role="user"><p>已完成</p></div>
      <output></output><script>
      const reader=${reader}
      ;(async()=>{
        const check=(ok,name)=>{if(!ok)throw Error(name)}
        const el=document.querySelector('[data-markdown-text-style]')
        const source=el.innerHTML
        const phrases=k=>[...CSS.highlights.get('luma-'+k)].map(String).join(',')
        reader('ensure')
        const quote=el.querySelector('blockquote')
        for(const [scheme,bg] of [['dark','rgb(41, 45, 53)'],['light','rgb(246, 248, 251)']]){
          document.documentElement.style.colorScheme=scheme
          check(getComputedStyle(quote).backgroundColor===bg,'quote '+scheme)
        }
        document.documentElement.style.removeProperty('color-scheme')
        check(el.firstElementChild.hasAttribute('data-cr-lead'),'lead')
        check(phrases('ok')==='已完成' && phrases('warn')==='尚未完成' && phrases('pick')==='推荐方案,建议采用','plain')
        check(document.querySelectorAll('strong[data-cr-mark]').length===1 && el.querySelector('[data-cr-mark=error]').tagName==='STRONG','explicit')
        check([...el.querySelectorAll('td')].map(n=>n.dataset.crMark).join(',')==='ok,,error,,warn,','cells')
        reader('off')
        check(getComputedStyle(quote).backgroundColor==='rgba(0, 0, 0, 0)','quote restore')
        check(el.innerHTML===source && !CSS.highlights.has('luma-ok'),'restore')
        reader('on')
        el.querySelector('li').firstChild.data='执行失败'
        await Promise.resolve()
        check(!phrases('ok') && phrases('error')==='执行失败','stream')
        el.parentElement.removeAttribute('data-local-conversation-final-assistant')
        await Promise.resolve()
        check(!phrases('error') && !el.querySelector('[data-cr-mark],[data-cr-lead]'),'role change')
        reader('off')
        document.documentElement.dataset.cpPrism='obsidian'
        document.documentElement.style.setProperty('--cp-size','13px')
        reader('ensure')
        const turn=document.createElement('section')
        turn.dataset.turnTranscript=''
        turn.innerHTML='<div data-response-update-host><div data-markdown-text-style="assistant-message"><ol><li>已完成检查</li></ol><table><tr><td>通过</td></tr></table></div></div>'
        document.body.append(turn)
        await Promise.resolve()
        const progress=turn.firstChild.firstChild, cell=progress.querySelector('td')
        check(reader('check').includes('正文 1 处') && phrases('ok')==='已完成','progress only')
        check([progress,progress.querySelector('li'),cell].every(n=>getComputedStyle(n).fontSize==='13px'),'progress size')
        check(cell.dataset.crMark==='ok','progress table')
        cell.firstChild.data='未通过'
        await Promise.resolve()
        check(cell.dataset.crMark==='error','streaming table')
        turn.firstChild.dataset.conversationRole='user'
        await Promise.resolve()
        check(!cell.dataset.crMark && !phrases('ok') && !getComputedStyle(progress).getPropertyValue('--cr-blue'),'user excluded')
        delete turn.firstChild.dataset.conversationRole
        el.parentElement.dataset.localConversationFinalAssistant='true'
        await Promise.resolve()
        check(reader('check').includes('正文 2 处') && cell.dataset.crMark==='error','mixed')
        reader('off')
        check(!cell.dataset.crMark && !getComputedStyle(progress).getPropertyValue('--cr-blue'),'progress restore')
        document.querySelector('output').textContent='pass'
      })().catch(e=>document.querySelector('output').textContent=e.message)
      </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
