import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')

test('主题对比度：4 套皮肤均覆盖 [data-theme] 子树与 color-scheme / --theme-variant',()=>{
  const css=read('theme.css')
  for(const selector of [
    'html[data-cp-prism], html[data-cp-prism] [data-theme]',
    'html[data-cp-prism=warm], html[data-cp-prism=warm] [data-theme]',
    'html:is([data-cp-prism=crystal],[data-cp-prism=alabaster]),\nhtml:is([data-cp-prism=crystal],[data-cp-prism=alabaster]) [data-theme]',
    'html[data-cp-prism=alabaster], html[data-cp-prism=alabaster] [data-theme]',
    'html[data-cp-prism=obsidian], html[data-cp-prism=obsidian] [data-theme]',
  ]){
    assert.ok(css.includes(selector),`缺少作用域选择器: ${selector}`)
  }
  assert.match(css,/color-scheme:\s*dark\s*!important;[\s\S]*?--theme-variant:\s*dark\s*!important;/)
  assert.match(css,/color-scheme:\s*light\s*!important;[\s\S]*?--theme-variant:\s*light\s*!important;/)
})

test('主题对比度：补齐 Codex 运行时弹窗、卡片与按钮变量且保留 anchor popover 排除',()=>{
  const css=read('theme.css')
  const requiredTokens=[
    '--color-background-control-opaque:',
    '--app-color-background-control:',
    '--color-surface-elevated-secondary:',
    '--app-color-background-elevated-primary:',
    '--app-color-background-elevated-primary-opaque:',
    '--app-color-background-elevated-secondary:',
    '--app-color-background-elevated-secondary-opaque:',
    '--app-color-background-elevated-tertiary-opaque:',
    '--app-color-background-application-menu:',
    '--app-color-foreground-application-menu:',
    '--color-background-tooltip:',
    '--color-background-tooltip-classic:',
    '--color-text-tooltip:',
    '--color-background-panel:',
    '--color-background-neutral-soft-alpha:',
    '--app-color-background-card:',
    '--color-surface-card:',
    '--color-background-callout-surface:',
    '--color-background-security-recommendation:',
    '--app-color-background-editor-opaque:',
    '--color-background-composer-action-bar:',
    '--color-background-composer-primary:',
    '--app-color-background-button-primary:',
    '--app-color-text-button-primary:',
    '--app-color-text-primary-solid:',
    '--app-color-background-button-secondary:',
    '--app-color-text-button-secondary:',
    '--app-color-background-button-tertiary:',
    '--app-color-text-button-tertiary:',
    '--color-background-mode-toggle-track:',
    '--color-background-mode-toggle-selected:',
    '--app-color-icon-primary:',
    '--app-color-icon-secondary:',
    '--app-color-border-heavy:',
  ]
  for(const token of requiredTokens){
    assert.ok(css.includes(token),`缺少变量覆写: ${token}`)
  }
  assert.ok(css.includes(':not(:where([popover]:has(> [data-anchor-positioning])))'),'缺少原生 anchor popover 的 backdrop-filter 排除规则')
  assert.ok(css.includes('rgb(var(--cp-glass) / .94)!important'),'设置页吸顶栏背景不透明度应为 .94')
})

test('主题对比度：warm 与 alabaster 同步定义前景色与表面色变量',()=>{
  const css=read('theme.css')
  const blockOf=selector=>{
    const start=css.indexOf(selector)
    assert.notEqual(start,-1,`缺少规则块: ${selector}`)
    const open=css.indexOf('{',start)
    const close=css.indexOf('}',open)
    return css.slice(open+1,close)
  }

  const warm=blockOf('html[data-cp-prism=warm], html[data-cp-prism=warm] [data-theme]')
  for(const decl of [
    '--app-color-text-foreground:#fff1da!important',
    '--color-token-foreground:#fff1da!important',
    '--color-text:#fff1da!important',
  ]){
    assert.ok(warm.includes(decl),`warm 缺少变量声明: ${decl}`)
  }

  const alabaster=blockOf('html[data-cp-prism=alabaster], html[data-cp-prism=alabaster] [data-theme]')
  for(const token of [
    '--app-color-text-foreground:#33261d!important',
    '--color-token-foreground:#33261d!important',
    '--color-text:#33261d!important',
    '--color-text-secondary:#5c4b3f!important',
    '--app-color-text-secondary:#5c4b3f!important',
    '--color-border:#33261d29!important',
    '--color-border-subtle:#33261d1c!important',
    '--color-surface:#f8f4ee!important',
    '--app-color-background-surface:#f8f4ee!important',
    '--color-surface-elevated:#fffdf8!important',
    '--color-surface-secondary:#f2e8d9!important',
    '--app-color-background-surface-under:#f2e8d9!important',
    '--color-surface-tertiary:#e6d8c3!important',
  ]){
    assert.ok(alabaster.includes(token),`alabaster 缺少变量声明: ${token}`)
  }

  for(const rule of [
    'border-color:color-mix(in oklab, var(--app-color-text-foreground) 54%, transparent)',
    'border:1px solid #fd8d40b8!important',
    'border-color:#ffa866e0!important',
    'border-color:#5c7399!important',
    'border-color:#2b5aa0!important',
    'border-color:#9e5d28!important',
    'border-color:#7d4214!important',
  ]){
    assert.ok(css.includes(rule),`缺少达标边框规则: ${rule}`)
  }
})

test('主题产物：visual.js 与 theme.css 保持同步',()=>{
  const css=read('theme.css')
  const visual=read('visual.js')
  assert.ok(visual.includes(JSON.stringify(css)),'theme/visual.js 未包含最新的 theme/theme.css，请运行 node theme/rebuild.mjs')
})

test('布局层叠：消除侧边栏 ::after 溢出并统一四区域色槽',()=>{
  const css=read('theme.css')
  for(const rule of [
    'aside.app-shell-left-panel::after {display:none!important}',
    '[data-app-shell-surface-backing]::after {box-shadow:none!important}',
    ':is([data-app-shell-surface-backing],[data-app-shell-main-pane],main[data-app-shell-main-surface],[data-app-shell-fade]) {border-start-start-radius:0!important;border-end-start-radius:0!important;border-top-left-radius:0!important;border-bottom-left-radius:0!important}',
    'border-inline-end:1px solid var(--color-border)',
    'background:rgb(var(--cp-glass) / var(--cp-titlebar,1))!important',
    'border-start-start-radius:0!important',
    'border-start-end-radius:0!important',
    '[data-composer-utility-rail] {background:rgb(var(--cp-tint,22 15 9) / .88)!important;border-color:var(--color-border)!important',
  ]){
    assert.ok(css.includes(rule),`缺少层叠/色槽修复规则: ${rule}`)
  }
  assert.ok(!css.includes('[data-composer-utility-rail]):not(:where([popover]:has(> [data-anchor-positioning])))'),'obsidian 不应单独覆盖 [data-composer-utility-rail] 背景')
})

test('流光动效：使用 Codex 官方主题色且具备近场感应边框、仅生成态停止按钮光环与动效降级',()=>{
  const css=read('theme.css')
  const renderJs=read('render.js')

  for(const token of [
    '@keyframes cp-orbit-spin',
    '--cp-codex-spot:',
    '--cp-codex-send-ring:',
    '--cp-send-core:',
    '[data-composer-surface-variant]::before',
    '[data-composer-surface-variant][data-cp-glow="1"]::before',
    'inset: 0;',
    'padding: 1.75px;',
    'opacity: 0;',
    'mask: linear-gradient(#000 0 0) content-box exclude',
    'html[data-cp-still]',
    '@media (prefers-reduced-motion: reduce)',
  ]){
    assert.ok(css.includes(token),`theme.css 缺少流光规则: ${token}`)
  }
  assert.ok(!css.includes('cp-prism-flow'),'输入框不应常驻全边框旋转流光')
  assert.ok(!css.includes('button.bg-composer-primary:not(:disabled)'),'未发送态的发送/继续按钮不应出现旋转光环')
  assert.ok(!css.includes('button[type="submit"]:not(:disabled)'),'未发送态的提交按钮不应出现旋转光环')
  assert.ok(!css.includes('-webkit-mask-composite: xor'),'不应使用会覆盖标准 mask 的 -webkit-mask-composite: xor')

  for(const hex of ['#2f26f5','#6176f6','#7f9cf8','#978ff9','#c0b1f9','#f4f8fe']){
    assert.ok(css.includes(hex),`theme.css 缺少 Codex 官方主题色: ${hex}`)
  }

  for(const googleHex of ['#4285F4','#EA4335','#FBBC04','#34A853']){
    assert.ok(!css.toUpperCase().includes(googleHex),`theme.css 不应包含 Google 主题色: ${googleHex}`)
  }

  for(const snippet of ['data-cp-still','--cp-px','--cp-py','trackComposer','cpGlow','clearGlow','<=180']){
    assert.ok(renderJs.includes(snippet),`render.js 缺少流光交互逻辑: ${snippet}`)
  }
})

import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'

const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('语音圆钮：四主题的波形、圆底与输入框均可区分，保留听写与停止样式',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-voice-'))
  try{
    const file=join(dir,'voice.html')
    writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>
      .bg-composer-primary{background-color:var(--color-background-composer-primary)}
      .text-composer-primary{color:var(--color-text-composer-primary)}
      ${read('theme.css')}
      *{transition:none!important}
    </style><body><div id="root" data-theme="native"><main data-app-shell-main-surface>
      <div data-composer-surface-variant>
        <button aria-label="听写" style="color:#123456"></button>
        <button data-composer-voice-start="true" class="bg-composer-primary text-composer-primary"><svg fill="currentColor"><path/></svg></button>
        <button aria-label="停止"></button>
      </div></main></div><output></output><script>
      const box=document.querySelector('[data-composer-surface-variant]'),voice=box.children[1]
      const rows=[]
      for(const theme of ['obsidian','warm','crystal','alabaster']){
        document.documentElement.dataset.cpPrism=theme
        for(const color of ['#fff','#000']){
          box.style.setProperty('--color-text-composer-primary',color)
          rows.push([theme,getComputedStyle(voice.querySelector('path')).fill,getComputedStyle(voice).backgroundColor,
            getComputedStyle(box).backgroundColor,getComputedStyle(box.firstElementChild).color,getComputedStyle(box.lastElementChild).backgroundColor])
        }
      }
      document.querySelector('output').textContent=JSON.stringify(rows)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    const luminance=rgb=>rgb.match(/\d+/g).slice(0,3).reduce((sum,v,i)=>{
      const c=Number(v)/255
      return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
    },0)
    const contrast=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
    const rows=JSON.parse(html.match(/<output>(.*?)<\/output>/)[1])
    assert.equal(rows.length,8)
    for(const [theme,fg,bg,surface,mic,stop] of rows){
      assert.ok([fg,bg,surface].every(c=>c.startsWith('rgb(')),JSON.stringify({theme,fg,bg,surface}))
      assert.ok(contrast(luminance(fg),luminance(bg))>=7,theme+' waveform')
      assert.ok(contrast(luminance(bg),luminance(surface))>=3,theme+' disc')
      assert.equal(mic,'rgb(18, 52, 86)')
      assert.equal(stop,'rgba(0, 0, 0, 0)')
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('四主题按钮：发送、主操作、活动控件及禁用图标的实际合成对比度',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-actions-'))
  try{
    const file=join(dir,'actions.html')
    writeFileSync(file,`<!doctype html><style>
      [data-theme]{--color-text-composer-primary:black;--color-text-primary-soft:white}
      .bg-composer-primary{background:var(--color-background-composer-primary);color:var(--color-text-composer-primary)}
      .text-tertiary{color:var(--color-text-tertiary);background:transparent}
      :disabled,[aria-disabled=true]{opacity:.4}
      ${read('theme.css')}
      *{transition:none!important}
    </style><div id="root" data-theme="native"><main data-app-shell-main-surface>
      <div data-composer-surface-variant><button class="bg-composer-primary"><svg fill="currentColor"><path/></svg></button></div>
      <button class="bg-composer-primary"></button>
      <button class="text-tertiary disabled:opacity-40 aria-disabled:opacity-40"></button>
    </main></div><output></output><script>
      const [send,action,icon]=document.querySelectorAll('button')
      const ctx=document.createElement('canvas').getContext('2d'),rows=[]
      function check(name,b,minimum){
        const s=getComputedStyle(b),base=getComputedStyle(b.parentElement).backgroundColor
        const surface=b===send?base:s.getPropertyValue('--color-surface')
        function luminance(ink){
          ctx.globalAlpha=1
          ctx.fillStyle=surface
          ctx.fillRect(0,0,1,1)
          ctx.globalAlpha=Number(s.opacity)
          ctx.fillStyle=ink
          ctx.fillRect(0,0,1,1)
          return [...ctx.getImageData(0,0,1,1).data].slice(0,3).reduce((sum,v,i)=>{
            const c=v/255
            return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
          },0)
        }
        const fg=luminance(b===send?getComputedStyle(b.querySelector('path')).fill:s.color),bg=luminance(s.backgroundColor)
        rows.push([document.documentElement.dataset.cpPrism,name,(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),minimum])
      }
      for(const theme of ['obsidian','warm','crystal','alabaster']){
        document.documentElement.dataset.cpPrism=theme
        send.disabled=false
        check('send',send,7)
        send.disabled=true
        check('disabled send',send,4.5)
        icon.disabled=true
        check('attachment',icon,3)
        icon.disabled=false
        icon.ariaDisabled='true'
        check('preview',icon,3)
        icon.removeAttribute('aria-disabled')
        action.removeAttribute('style')
        check('composer primary',action,7)
        for(const kind of ['primary-solid','neutral-solid','accent-action','activity-control']){
          for(const state of ['','-hover','-active']){
            const activity=kind==='activity-control'
            const bg=activity&&state==='-active'?'activity-stop-hover':kind+state
            action.style.backgroundColor='var(--color-background-'+bg+')'
            action.style.color='var(--color-text-'+kind+(activity&&state?'-active':'')+')'
            check(kind+state,action,4.5)
          }
        }
      }
      document.querySelector('output').textContent=JSON.stringify(rows)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    const rows=JSON.parse(html.match(/<output>(.*?)<\/output>/)[1])
    assert.equal(rows.length,68)
    for(const [theme,name,ratio,min] of rows)assert.ok(ratio>=min,`${theme} ${name}: ${ratio} < ${min}`)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('助手回复操作栏同步原生可见性变量，避免非悬停时只剩分享图标',()=>{
  const css=read('theme.css')
  const footer=css.slice(css.indexOf('html[data-cp-prism] [data-response-update-host] {'),css.indexOf('html[data-cp-prism] .cp-usage {'))
  assert.match(footer,/& > \.turn-action-controls\s*\{\s*--cp-footer-opacity:\.6;/)
  assert.ok(footer.includes('& > [class~="opacity-(--actions-opacity)"]'))
  assert.ok(footer.includes('--actions-opacity:var(--cp-footer-opacity)!important;'))
  assert.ok(footer.includes(':is(:hover,:focus-within) > .turn-action-controls {--cp-footer-opacity:1}'))
})

test('侧栏运行环仅覆盖运行会话和折叠项目，沿用停止按钮渐变和转速',()=>{
  const css=read('theme.css')
  const sidebar=css.slice(css.indexOf('aside.app-shell-left-panel :is(\n  [data-app-action-sidebar-thread-row]'))
  assert.ok(sidebar.includes('[data-sidebar-indicator="working"]'))
  assert.ok(sidebar.includes('[data-app-action-sidebar-project-row][aria-expanded="false"]'))
  assert.ok(sidebar.includes('[data-loading-indicator]'))
  for(const rule of ['background: var(--cp-codex-send-ring);','animation: cp-orbit-spin 1.9s linear infinite;']){
    assert.ok(sidebar.includes(rule) && css.indexOf(rule)<css.indexOf(sidebar))
  }
  assert.ok(sidebar.includes('transition: opacity 260ms ease-out, display 260ms allow-discrete'))
  assert.match(sidebar,/display: block;\s*opacity: 1;\s*@starting-style\s*\{\s*opacity: 0;/)
  assert.match(sidebar,/data-cp-still.*animation: none; transition: none/)
  assert.match(sidebar,/prefers-reduced-motion: reduce[\s\S]*::after.*animation: none; transition: none/)
})

test('日光水晶使用纯白底，切换壁纸恢复颗粒，黑曜石仍为深色',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-crystal-'))
  try{
    const file=join(dir,'theme.html')
    writeFileSync(file,`<!doctype html><style>${read('theme.css')}</style>
      <div id="root"><aside class="app-shell-left-panel"></aside><div data-user-message-bubble></div></div>
      <div id="cp-world"><div id="cp-grain"></div></div><div data-theme="native" style="background:var(--color-surface)"></div>
      <div data-composer-surface-variant><div class="ProseMirror"><p class="placeholder"></p></div></div>
      <div data-response-update-host><div class="turn-action-controls"><button class="cp-usage">usage</button></div></div>
      <div data-code-block-source><span class="hljs-attr"></span><span class="hljs-string"></span></div>
      <span class="text-codex-git-added"></span><output></output><script>
      const world=document.querySelector('#cp-world'),rows=[]
      for(const [theme,source] of [['crystal','plain'],['crystal','media'],['obsidian','plain']]){
        document.documentElement.dataset.cpPrism=theme
        world.dataset.source=source
        const bg=getComputedStyle(world),surface=getComputedStyle(document.querySelector('[data-theme]'))
        rows.push([bg.backgroundColor,bg.backgroundImage,surface.backgroundColor,surface.colorScheme,getComputedStyle(world.firstElementChild).display])
      }
      document.documentElement.dataset.cpPrism='crystal'
      const style=(q,p)=>getComputedStyle(document.querySelector(q),p)
      for(const theme of ['crystal','obsidian']){
        document.documentElement.dataset.cpPrism=theme
        const bubble=style('[data-user-message-bubble]')
        if(bubble.backdropFilter!=='none'||bubble.backgroundColor==='rgba(0, 0, 0, 0)')throw Error(theme+' bubble')
        for(const target of ['aside','[data-composer-surface-variant]'])if(!style(target).backdropFilter.includes('blur('))throw Error(target)
      }
      document.documentElement.dataset.cpPrism='crystal'
      rows.push(['.hljs-attr','.hljs-string','.text-codex-git-added','.cp-usage','.placeholder'].map(q=>{
        const s=style(q,q==='.placeholder'?'::before':null)
        return [s.color,+s.opacity]
      }))
      document.querySelector('.cp-usage').focus()
      rows.push(style('.cp-usage').opacity)
      document.querySelector('output').textContent=JSON.stringify(rows)
      </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    const [plain,media,dark,colors,focused]=JSON.parse(html.match(/<output>(.*?)<\/output>/)[1])
    assert.deepEqual(plain,['rgb(255, 255, 255)','none','rgb(255, 255, 255)','light','none'])
    assert.equal(media[4],'block')
    assert.equal(dark[0],'rgb(8, 8, 9)')
    assert.equal(dark[3],'dark')
    assert.equal(focused,'1')
    assert.deepEqual(colors.map(([,opacity])=>opacity),[1,1,1,.8,.75])
    for(const [color,opacity] of colors){
      const luminance=color.match(/\d+/g).reduce((sum,value,i)=>{
        const c=1-opacity+opacity*Number(value)/255
        return sum+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
      },0)
      assert.ok(1.05/(luminance+.05)>=4.5,color)
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('明暗主题快速滚动时正文止于输入区，末条消息和控件仍可见',{skip:!existsSync(chrome)},()=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-footer-'))
  try{
    const file=join(dir,'footer.html')
    writeFileSync(file,`<!doctype html><html data-cp-prism="crystal"><style>
      ${read('theme.css')}
      body{margin:0;height:400px;position:relative;--spacing:4px}
      .thread-scroll-container{box-sizing:border-box;height:400px;padding-top:20px;overflow:auto}
      #column{container-type:inline-size}
      #messages{height:980px}
      .pointer-events-none{height:calc(var(--thread-scroll-padding-bottom) - 16px)}
      #footer{position:absolute;bottom:0;width:100%;pointer-events:none}
      button{pointer-events:auto}
    </style><body><div class="thread-scroll-container"><div id="column">
      <div id="messages"><div data-thread-find-target></div></div>
      <div class="pointer-events-none h-[calc(var(--thread-scroll-padding-bottom)-var(--spacing)*4)]"></div></div>
      <div id="footer"><div data-thread-scroll-footer><button>Send</button></div></div></div><output></output><script>
      const host=document.querySelector('.thread-scroll-container'),column=document.querySelector('#column'),footer=document.querySelector('#footer')
      const failures=[]
      for(const theme of ['obsidian','warm','crystal','alabaster']){
        document.documentElement.dataset.cpPrism=theme
        for(const height of [114,205]){
          host.style.setProperty('--thread-scroll-padding-bottom',height+16+'px')
          footer.style.height=height+'px'
          const boundary=footer.getBoundingClientRect().top
          if(host.getBoundingClientRect().bottom!==boundary)failures.push([theme,height,'viewport'])
          for(const top of [0,600,22,730,150,9999]){
            host.scrollTop=top
            const hit=y=>column.contains(document.elementFromPoint(100,y))
            if(!hit(boundary-4)||hit(boundary+2)||hit(398)||document.elementFromPoint(10,boundary+8).tagName!=='BUTTON')
              failures.push([theme,height,top])
          }
          if(document.querySelector('#messages').getBoundingClientRect().bottom!==boundary)failures.push([theme,height,'end'])
        }
      }
      document.querySelector('output').textContent=JSON.stringify(failures)
    </script>`)
    const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking',
      '--user-data-dir='+join(dir,'profile'),'--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
    assert.deepEqual(JSON.parse(html.match(/<output>(.*?)<\/output>/)[1]),[])
  }finally{rmSync(dir,{recursive:true,force:true})}
})
