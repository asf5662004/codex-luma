/* Codex Luma, 2026-12-15. Modified from RecursiveEcho/Codex Prism for scoped reading styles and visual controls. GPL-3.0-only. */
// Codex Prism • independent settings and local media, 2026-12-13
(async function mountPanel({development,opt,defaults,apply,activeTheme,media,actors,css,signal}){
  const versionLabel=development?opt.version+' · DEV':opt.version
  const host=document.createElement('div')
  host.id='cp-dock'
  document.body.append(host)
  const root=host.attachShadow({mode:'open'})
  const $=sel=>root.querySelector(sel)
  const all=sel=>[...root.querySelectorAll(sel)]
  const sw=(key,label)=>`<label>${label}<input type="checkbox" name="${key}" role="switch"></label>`
  const range=(key,label,min,max,suffix='')=>`<label>${label}<input type="range" min="${min}" max="${max}" name="${key}"><output data-unit="${suffix}"></output></label>`
  const select=(key,label,entries)=>`<label>${label}<select name="${key}">${Object.entries(entries).map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></label>`
  const glyph=`<svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" fill="#4659c9"/><path d="m8 11 5 5-5 5m8 0h7" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 5Q22 10 26 11Q22 12 21 17Q20 12 16 11Q20 10 21 5" fill="#adfff6"/></svg>`
  const tabs=['外观','壁纸','工作区']
  root.innerHTML=`<style>${css}</style>
    <button type="button" id="prism" title="Codex Luma 设置  ⌥⇧P" aria-label="Codex Luma 设置" aria-controls="drawer" aria-expanded="false">${glyph}</button>
    <section id="drawer" role="dialog" aria-label="Codex Luma 设置" hidden>
      <div id="grip" title="拖动调整面板宽度"></div>
      <header>${glyph}<strong>Codex Luma</strong><small>${versionLabel}</small><button id="upgrade" disabled>升级</button><button id="close" aria-label="关闭面板">×</button></header>
      <div id="upgrade-status" role="status"></div>
      <nav>${tabs.map((label,i)=>`<button data-tab="${i}">${label}</button>`).join('')}</nav>
      <div id="content">
        <article hidden>
          ${sw('enabled','启用 Luma 外观')}${sw('followSystem','跟随系统外观')}
          <small>浅色用日光水晶，深色用黑曜石。手动选色会关闭跟随。</small><h3>界面色调</h3>
          <div id="palette">${[['obsidian','黑曜石','#111114','#468aca'],['warm','暖炭灰','#382820','#fdc480'],['crystal','日光水晶','#dae5f9','#628ed9'],['alabaster','雪花石膏','#f8ebd8','#d2945b']].map(([id,name,c,a])=>`<button data-theme="${id}"><i style="background:linear-gradient(115deg,${c} 67%,${a} 68%)"></i>${name}</button>`).join('')}</div>
          <h3>光晕与涟漪</h3>
          ${sw('glow','地平线光晕')}
          ${select('aura','光晕浓度',{subtle:'轻柔',balanced:'均衡',vivid:'鲜明'})}
          ${select('spectrum','光谱',{neon:'霓虹',default:'棱镜',warm:'暖焰',cobalt:'钴蓝',iris:'鸢尾',amber:'琥珀',mono:'石墨'})}
          ${range('ambient','环境光',0,100,'%')}
          ${sw('ripples','首页字符涟漪')}
          ${sw('conversation','会话字符涟漪')}
          ${sw('motion','动态效果')}
          <p>开启动态效果时仍会遵循系统的「减少动态效果」。</p>
        </article>
        <article hidden>
          <h3>壁纸</h3>
          <div class="actions two"><button id="pick">选取图片或视频</button><button id="original">还原默认壁纸</button></div>
          <input id="file" type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm">
          <p id="source"></p>
          ${sw('wallpaper','显示壁纸')}
          ${select('fit','图片布局',{cover:'铺满',contain:'完整显示'})}
          ${range('opacity','不透明度',0,100,'%')}
          ${range('exposure','曝光',40,135,'%')}
          ${range('focalX','横向焦点',0,100,'%')}
          ${range('focalY','纵向焦点',0,100,'%')}
          ${range('blur','阅读区柔焦',0,18,' px')}
          ${range('grain','颗粒',0,100,'%')}
          <p>媒体只保存在本机当前配置中。视频静音循环，在后台自动暂停。</p>
        </article>
        <article hidden>
          <div id="startup-group" hidden>
            <h3>启动</h3>
            <div class="actions two"><button id="startup">启动设置…</button></div>
            <p>管理菜单栏助手、登录项和增强加载方式。直接打开官方客户端时会先询问。</p>
          </div>
          <h3>阅读与布局</h3>
          <div class="width-row">对话区宽度<div role="group" aria-label="对话区宽度">
            <button data-width="narrow">窄屏</button><button data-width="wide">宽屏</button>
          </div></div>
          ${range('sidebar','侧栏底色',10,95,'%')}
          ${range('titlebar','标题栏不透明度',0,100,'%')}
          ${range('composer','输入框不透明度',0,100,'%')}
          ${range('settings','设置页底色',10,95,'%')}
          ${range('textSize','正文大小',12,22,' px')}
          ${select('font','界面字体',{default:'跟随系统',pingfang:'苹方',song:'宋体',mono:'等宽'})}
          ${select('code','代码字体',{jetbrains:'JetBrains Mono',menlo:'Menlo',system:'系统等宽'})}
          ${sw('ligatures','代码连字')}
          ${sw('compact','紧凑侧栏')}
          ${sw('bubble','用户消息玻璃气泡')}
          ${sw('smooth','平滑滚动')}
          <h3>阅读增强</h3>
          ${sw('readLayout','阅读排版增强')}
          ${sw('readMeaning','语义高亮')}
          ${sw('readLead','自动结论框')}
          ${sw('readTable','表格状态高亮')}
          <h3>性能统计</h3>
          ${sw('statSpeed','显示正文速度')}
          ${sw('statFirst','显示首字时间')}
          ${sw('statOutput','显示整轮输出量')}
          ${sw('statTime','显示总耗时')}
          ${sw('statDetails','悬停显示详细统计')}
          ${sw('statHistory','历史会话统计')}
          <p>生成中显示估速。完成后仅计算最终正文速度，缺少记录时不显示速度。总耗时含工具等待。首字取自 Codex 记录。关闭历史统计会隐藏首次启用前的回复数据。</p>
          <p>拖动面板左边缘可改变宽度。使用 ⌥⇧P 开关面板，Esc 收起。</p>
        </article>
      </div>
      <footer><div><a href="https://github.com/asf5662004/codex-luma" target="_blank" rel="noopener noreferrer">@asf5662004</a> · <button id="about" aria-expanded="false" aria-controls="credits">关于与许可</button><br><span id="saved" role="status">本机自动保存 · GPL-3.0</span></div><button id="reset">恢复默认</button></footer>
      <div id="credits" hidden>
        <strong>Codex Luma ${versionLabel}</strong>
        <p>由 @asf5662004 独立维护。2026-12-15 修改了阅读排版、配色、设置面板和性能统计。与 OpenAI 或上游作者无官方关联。</p>
        <p>基于 <a href="https://github.com/RecursiveEcho/codex-obsidian-prism" target="_blank" rel="noopener noreferrer">Codex Prism · RecursiveEcho</a>，原作 <a href="https://github.com/RMvdesi/obsidian-prism" target="_blank" rel="noopener noreferrer">Obsidian Prism · © 2026 RMvdesi</a>。感谢 0DNANCY、ATtacK030130、LLYSH-HANNARI、yiheng8023 等贡献者，以及 HeiGe 和 Dynamic Skin。</p>
        <p>GPL-3.0-only · 不提供担保。<a href="https://github.com/asf5662004/codex-luma/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">许可证</a> · <a href="https://github.com/asf5662004/codex-luma/blob/main/theme/THIRD_PARTY_NOTICES.md" target="_blank" rel="noopener noreferrer">完整第三方声明</a></p>
      </div>
    </section>`
  // Keep the drawer outside the toolbar so native overflow cannot clip it.
  const fallback=$('#prism')
  const entry=document.createElement('span')
  entry.id='cp-header-entry'
  const inline=entry.attachShadow({mode:'open'})
  const icon=fallback.cloneNode(true)
  icon.removeAttribute('aria-controls')
  icon.setAttribute('aria-haspopup','dialog')
  const style=document.createElement('style')
  style.textContent=css
  inline.append(style,icon)
  icon.onclick=()=>open($('#drawer').hidden)
  function placeEntry(){
    if(signal.aborted)return
    const toggle=[...document.querySelectorAll('button[data-app-shell-workspace-layout-toggle="main"]')]
      .find(b=>b.clientWidth && !b.closest('[hidden],[inert]'))
    if(toggle){
      const group=toggle.closest('[data-control-group]')
      const anchor=group?.parentElement.matches('[data-app-shell-focus-area="main"]')?group:toggle
      if(entry.nextElementSibling!==anchor)anchor.before(entry)
    }else entry.remove()
    fallback.hidden=!!toggle||!$('#drawer').hidden
  }
  let restoreFocus
  const save=(k,v)=>{
    if(k!=='width')apply(k,v)
    else opt.width=v
    const overrides=Object.fromEntries(Object.keys(defaults).filter(n=>opt[n]!==defaults[n]).map(n=>[n,opt[n]]))
    localStorage.setItem('local-reader-prism-v1',JSON.stringify(overrides))
    $('#saved').textContent='已在本机保存 · GPL-3.0'
    reflect()
  }
  const width=attachThreadWidth(opt,save,signal)
  function reflect(){
    width.reflect()
    for(const b of all('[data-width]'))b.setAttribute('aria-pressed',(b.dataset.width==='wide')===opt.wideThread)
    for(const b of all('[data-theme]'))b.setAttribute('aria-pressed',activeTheme()===b.dataset.theme)
    const side=$('[name=sidebar],[name=nightSidebar]')
    const night=activeTheme()==='obsidian'
    side.name=night?'nightSidebar':'sidebar'
    side.min=night?0:10
    side.max=night?100:95
    side.parentElement.firstChild.nodeValue=night?'侧栏不透明度':'侧栏底色'
    for(const el of all('[name]')){
      const v=opt[el.name]
      if(el.type==='checkbox')el.checked=v
      else {
        el.value=v
        if(el.type==='range')el.nextElementSibling.textContent=Math.round(v)+el.nextElementSibling.dataset.unit
      }
    }
    $('#drawer').style.width=opt.width+'px'
    $('#source').textContent=opt.custom?'使用本机选取的媒体':opt.image?'使用反重力的图片壁纸':'使用内置渐变背景'
  }
  function tab(i){
    all('nav button').forEach((b,j)=>b.setAttribute('aria-pressed',j===i))
    all('article').forEach((b,j)=>b.hidden=i!==j)
    $('#content').scrollTop=0
  }
  function open(show,focus=true){
    $('#drawer').hidden=!show
    fallback.hidden=show||entry.isConnected
    for(const button of [icon,fallback])button.setAttribute('aria-expanded',show)
    if(show){
      restoreFocus=document.activeElement===entry?icon:document.activeElement
      $('#close').focus({preventScroll:true})
    }else if(focus&&restoreFocus?.isConnected)restoreFocus.focus({preventScroll:true})
  }
  root.addEventListener('click',async e=>{
    const b=e.target.closest('button')
    if(!b)return
    const d=b.dataset
    if(b.id==='prism')open($('#drawer').hidden)
    if(b.id==='about'){
      const credits=$('#credits')
      credits.hidden=!credits.hidden
      b.setAttribute('aria-expanded',String(!credits.hidden))
    }
    if(b.id==='close')open(false)
    if(d.width)save('wideThread',d.width==='wide')
    if(d.tab!==undefined)tab(+d.tab)
    if(d.theme){opt.followSystem=false;save('theme',d.theme);if(!opt.enabled)save('enabled',true)}
    if(b.id==='pick')$('#file').click()
    if(b.id==='original')await choose(null)
    if(b.id==='reset'){
      if(opt.custom)await choose(null)
      for(const [k,v] of Object.entries(defaults))if(opt[k]!==v)apply(k,v)
      localStorage.removeItem('local-reader-prism-v1')
      reflect()
      $('#saved').textContent='已恢复默认 · GPL-3.0'
    }
  })
  root.addEventListener('input',e=>{
    const el=e.target
    if(el.name)save(el.name,el.type==='checkbox'?el.checked:el.type==='range'?el.valueAsNumber:el.value)
  })
  async function choose(file){
    try{
      await media(file)
      save('custom',!!file)
      save('wallpaper',true)
    }catch(e){$('#source').textContent='壁纸加载失败 · '+e.message}
  }
  $('#file').onchange=async e=>{
    const file=e.target.files[0]
    if(file)await choose(file)
    e.target.value=''
  }
  const grip=$('#grip')
  grip.onpointerdown=e=>grip.setPointerCapture(e.pointerId)
  grip.onpointermove=e=>{
    if(grip.hasPointerCapture(e.pointerId))save('width',Math.round(Math.min(560,Math.max(380,innerWidth-e.clientX-12))))
  }
  window.addEventListener('keydown',e=>{
    if(e.altKey&&e.shiftKey&&e.code==='KeyP'&&!e.repeat){
      e.preventDefault(); e.stopPropagation(); open($('#drawer').hidden)
    }else if(!$('#drawer').hidden&&e.key==='Escape'){
      e.preventDefault();e.stopPropagation();open(false)
    }
  },{capture:true,signal})
  document.addEventListener('pointerdown',e=>{
    if(!$('#drawer').hidden&&!e.composedPath().includes(host)&&!e.composedPath().includes(entry)&&!e.target.closest('#cp-friends'))open(false,false)
  },{capture:true,signal})
  window.addEventListener('resize',placeEntry,{signal})
  signal.addEventListener('abort',()=>{entry.remove();host.remove()},{once:true})
  reflect()
  tab(0)
  placeEntry()
  return {reflect,place(){width.place();placeEntry()}}
})
