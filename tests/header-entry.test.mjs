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
      check(installed.querySelector('#provider-url')&&!installed.querySelector('[data-account-action=preset]'),'安装版页内代理配置')
      release.abort()
      const panel=await mount({development:true,defaults,opt:{...defaults,version},apply:()=>{},activeTheme:()=>'',css:${JSON.stringify(read('panel.css'))},signal:controller.signal})
      const root=$('#cp-dock').shadowRoot,drawer=root.querySelector('#drawer'),fallback=root.querySelector('#prism')
      check(root.querySelector('header small').textContent===version+' · DEV'&&root.querySelector('#credits strong').textContent==='Codex Luma '+version+' · DEV','开发版版本号')
      const entry=$('#cp-header-entry'),icon=entry.shadowRoot.querySelector('button')
      check(entry.nextElementSibling===$('[data-control-group]')&&entry.previousElementSibling.textContent==='续订'&&fallback.hidden,'位置')
      check(icon.offsetWidth===32&&icon.offsetHeight===32&&icon.querySelector('svg').getBoundingClientRect().width===20&&!icon.textContent.trim(),'图标尺寸')
      check(Math.abs(icon.getBoundingClientRect().top-entry.getBoundingClientRect().top)<1&&Math.abs(icon.getBoundingClientRect().left-entry.getBoundingClientRect().left)<1,'图标对齐')
      check(model.getBoundingClientRect().left===left,'原控件位置')
      icon.click()
      check(!drawer.hidden&&icon.ariaExpanded==='true','打开')
      root.querySelector('[data-tab="3"]').click()
      const form=root.querySelector('#provider-form')
      check(!form.hidden&&!form.querySelector('#provider-official')&&!form.querySelector('#provider-url').readOnly&&root.querySelector('#upgrade'),'第三方 API 地址可编辑且保留升级入口')
      let action
      form.connect({proxy:true,mode:'legacy',saved:true,url:'https://example.org/v1',ids:['a','b'],model:'b'},payload=>{action=payload})
      const pass=form.querySelector('#provider-key')
      check(pass.type==='password'&&!pass.disabled&&!pass.readOnly&&!pass.value&&form.querySelector('#provider-model').value==='b','预填模型，不回显密钥')
      check(!form.querySelector('#provider-save').disabled&&form.querySelector('#provider-refresh').offsetWidth,'页内保存和刷新')
      const view=form.querySelector('#provider-view'),copy=form.querySelector('#provider-copy')
      const press=button=>button.onclick({isTrusted:true})
      check(pass.placeholder==='********'&&!copy.disabled&&!view.disabled,'已保存密钥默认隐藏')
      view.click()
      check(!action,'忽略合成点击')
      press(view)
      check(action.kind==='reveal'&&!action.key,'按需查看')
      form.receive(action.id,{revealed:'demo-key'})
      check(pass.type==='text'&&view.title==='隐藏密钥'&&pass.value==='demo-key','查看已保存密钥')
      press(copy)
      check(action.kind==='copy'&&!action.key,'复制已保存密钥不回传明文')
      form.receive(action.id,{notice:'已复制'})
      press(view)
      check(pass.type==='password'&&!pass.value,'隐藏并清空已保存明文')
      const box=pass.getBoundingClientRect(),eye=view.getBoundingClientRect(),duplicate=copy.getBoundingClientRect()
      check(!form.querySelector('#provider-edit')&&view.querySelector('svg')&&copy.querySelector('svg')&&!view.textContent.trim()&&!copy.textContent.trim(),'仅显示查看与复制图标')
      for(const field of form.querySelectorAll('#provider-url,#provider-model')){
        const rect=field.getBoundingClientRect()
        check(rect.left===box.left&&rect.right===box.right,'代理地址、API Key 和默认模型左右对齐')
      }
      check(eye.left>box.left&&eye.right<=duplicate.left&&duplicate.right<=box.right&&eye.top>=box.top&&duplicate.bottom<=box.bottom,'图标位于输入框内右侧')
      pass.value='draft-key'
      pass.oninput({isTrusted:true})
      press(view)
      check(pass.type==='text'&&!pass.readOnly,'查看新密钥')
      press(view)
      press(copy)
      check(action.key==='draft-key'&&pass.type==='password','隐藏状态复制新密钥')
      form.receive(action.id,{notice:'已复制'})
      pass.value=''
      pass.oninput({isTrusted:true})
      check(pass.placeholder==='********'&&!view.disabled&&view.title==='查看密钥','清空草稿恢复原密钥')
      press(view)
      root.querySelector('[data-tab="0"]').click()
      form.receive(action.id,{revealed:'demo-key'})
      root.querySelector('[data-tab="3"]').click()
      check(!pass.value&&pass.type==='password','离开面板后丢弃迟到的明文')
      check(!form.querySelector('details').open&&form.querySelector('#prediction-history').offsetWidth===0,'默认隐藏诊断')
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

test('登录页独立挂载登录与第三方 API入口，进入主界面后重挂完整面板',{skip:!existsSync(chrome)},async()=>{
  const {ensureVisual,removeVisual}=await import('../theme/bridge.mjs')
  let status,payload
  await ensureVisual({evaluate:async code=>{
    if(!status){status=code;return 'mount'}
    payload=code.replace("location.href!=='app://-/index.html'","location.protocol!=='file:'")
    return '登录前设置'
  }})
  const dir=mkdtempSync(join(tmpdir(),'luma-login-'))
  try{
    const file=join(dir,'login.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><body><div id="root"><h1>登录 ChatGPT</h1><button>继续登录</button></div><output></output><script>
    (async()=>{
      const check=(ok,msg)=>{if(!ok)throw Error(msg)}
      const status=()=>${status}
      check(status()==='mount','登录页应触发挂载')
      const result=await ${payload.replaceAll('</script>','<\\/script>')}
      check(result==='登录前设置'&&status()===result,'仅挂载一次')
      const root=document.querySelector('#cp-dock').shadowRoot
      const button=root.querySelector('#prism')
      check(button.offsetWidth&&button.textContent.includes('登录与第三方 API')&&!document.querySelector('#cp-world'),'入口可见，未注入工作区主题')
      button.click()
      const form=root.querySelector('#provider-form')
      let action
      form.connect({proxy:true,url:'https://example.org/v1',ids:[],saved:false,mode:'official'},p=>action=p)
      const login=root.querySelector('#provider-account')
      login.dataset.action='login'
      check(login.offsetWidth&&!login.disabled&&root.querySelector('#provider-key').offsetWidth,'登录与首次配置可用')
      login.onclick({isTrusted:true})
      check(action.kind==='login'&&action.restart===true,'登录默认自动重启')
      root.querySelector('#close').click()
      window.dispatchEvent(new KeyboardEvent('keydown',{altKey:true,shiftKey:true,code:'KeyP'}))
      check(!root.querySelector('#drawer').hidden&&!form.hidden,'快捷键直达代理')
      document.querySelector('#root').innerHTML='<main data-app-shell-main-surface></main>'
      check(status()==='mount','主界面触发重新加载')
      ;${removeVisual};
      check(!document.querySelector('#cp-dock'),'清理登录页入口')
      document.querySelector('output').textContent='pass'
    })().catch(e=>document.querySelector('output').textContent=e.message)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:8000000,stdio:['ignore','pipe','pipe']})
    assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
  }finally{rmSync(dir,{recursive:true,force:true})}
})
