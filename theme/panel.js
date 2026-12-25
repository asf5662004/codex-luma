/* Codex Luma, 2026-12-15. Modified from RecursiveEcho/Codex Prism for scoped reading styles and visual controls. GPL-3.0-only. */
// Codex Prism • independent settings and local media, 2026-12-13
(async function mountPanel({development,setup=false,opt,defaults,apply,activeTheme,media,actors,css,signal}){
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
  tabs.push('第三方 API')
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
          ${sw('statLive','实时输出速度')}
          ${sw('statSpeed','显示正文速度')}
          ${sw('statFirst','显示首字时间')}
          ${sw('statOutput','显示整轮输出量')}
          ${sw('statTime','显示总耗时')}
          ${sw('statDetails','悬停显示详细统计')}
          ${sw('statHistory','历史会话统计')}
          <p>正文末尾显示最近 3 秒的估算速度，≈ 表示估算值。完成后仅计算最终正文速度，缺少记录时不显示速度。总耗时含工具等待。首字取自 Codex 记录。关闭历史统计会隐藏首次启用前的回复数据。</p>
          <p>拖动面板左边缘可改变宽度。使用 ⌥⇧P 开关面板，Esc 收起。</p>
        </article>
        <article hidden id="provider-form">
          <h3>第三方 API</h3>
          <div id="provider-fields">
            <label>API 地址<input id="provider-url" type="url" autocomplete="off" spellcheck="false" placeholder="https://…/v1"></label>
            <div id="key-row">
              <label for="provider-key">API Key</label>
              <div id="key-field">
                <input id="provider-key" type="password" spellcheck="false" autocomplete="new-password" placeholder="输入个人密钥">
                <button id="provider-view" title="查看密钥" aria-label="查看密钥">
                  <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3L21 21"/></svg>
                </button>
                <button id="provider-copy" title="复制密钥" aria-label="复制密钥">
                  <svg aria-hidden="true" viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M15.5 5V4.5A2 2 0 0 0 13.5 2.5H5A2.5 2.5 0 0 0 2.5 5V13.5A2 2 0 0 0 4.5 15.5H5"/></svg>
                </button>
              </div>
            </div>
            <label>默认模型<select id="provider-model"></select></label>
            <div class="provider-row"><span id="provider-info" role="status"></span><button id="provider-refresh" title="刷新模型列表" aria-label="刷新模型列表">↻</button></div>
          </div>
          <p id="provider-impact"></p>
          <label>登录或保存后自动重启 Codex<input id="provider-restart" type="checkbox" role="switch" checked></label>
          <button id="provider-save" disabled>保存配置</button>
          <button id="provider-reload">重新加载设置</button>
          <button id="provider-adopt" hidden>沿用当前外部配置</button>
          <button id="provider-restore" hidden>恢复上次可用配置</button>
          <p id="dev-notice" role="status"></p>
          <div class="provider-row"><span id="dev-account">正在读取账号…</span><button id="provider-account" disabled>登录</button></div>
          <label>回复后自动建议下一句<input id="prediction-switch" type="checkbox" role="switch" disabled></label>
          <p id="dev-prediction" role="status">正在读取预测设置…</p>
          <details><summary>高级设置与诊断</summary>
            <p id="dev-route"></p><p id="dev-gate"></p><p id="prediction-history"></p>
            <p>预测会使用第三方 API 额度。Tab 编辑，Enter 发送，Esc 忽略。</p>
          </details>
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
  const view=$('#provider-view'),copy=$('#provider-copy')
  let revealing=false
  function mask(){
    revealing=false
    if(reusable())secret.value=''
    secret.type='password'
  }
  const form=$('#provider-form'),url=$('#provider-url'),secret=$('#provider-key'),model=$('#provider-model')
  const info=$('#provider-info'),notice=$('#dev-notice'),submit=$('#provider-save'),refresh=$('#provider-refresh')
  const account=$('#provider-account')
  let initial,sendRequest,busy=false,seq=0,delay,editing=false,loaded=false
  const sameAddress=()=>url.value.trim().replace(/\/+$/,'')===initial.url
  const reusable=()=>initial.saved&&sameAddress()&&!editing
  function controls(){
    const allowed=!busy&&!initial.blocked
    const ready=!!url.value.trim()&&(reusable()||!!secret.value.trim())
    for(const kind of ['adopt','restore','reload'])$('#provider-'+kind).disabled=busy
    $('#provider-restore').hidden=!initial.good
    if(initial.good)$('#provider-restore').textContent='恢复上次可用配置 · '+initial.good
    $('#provider-adopt').hidden=!initial.external
    url.disabled=!allowed
    secret.disabled=!allowed
    view.title=secret.type==='password'?'查看密钥':'隐藏密钥'
    view.setAttribute('aria-label',view.title)
    view.disabled=copy.disabled=!allowed||!(reusable()||secret.value.trim())
    secret.placeholder=reusable()?'********':'输入个人密钥'
    refresh.disabled=!allowed||!ready
    model.disabled=!allowed||!loaded
    submit.disabled=!allowed||!ready||!loaded||!model.value
    account.disabled=busy
  }
  function choices(ids,preferred,verified=false){
    model.replaceChildren(...ids.map(id=>new Option(id,id)))
    if(!ids.includes(preferred))model.prepend(new Option(ids.length?'请选择模型':'等待获取模型',''))
    model.value=ids.includes(preferred)?preferred:''
    loaded=ids.length>0
    info.textContent=loaded?(verified?'连接正常 · ':'已缓存 ')+ids.length+' 个模型':'输入地址和密钥后自动获取'
    controls()
  }
  function resetKey(){
    clearTimeout(delay)
    mask()
    secret.value=''
    editing=false
  }
  function loadSettings(){
    resetKey()
    url.value=initial.url
    notice.textContent=''
    notice.classList.remove('provider-error')
    $('#provider-impact').textContent=initial.issue||
      '请填写兼容 OpenAI Responses API 的服务地址。ChatGPT 登录可选，模型仅使用第三方 API Key。'
    choices(initial.ids,initial.model)
    maybeLoad()
  }
  function request(kind){
    if(!sendRequest||busy||kind==='list'&&refresh.disabled)return
    clearTimeout(delay)
    busy=true
    notice.textContent=''
    notice.classList.remove('provider-error')
    if(kind==='list')info.textContent='正在获取模型…'
    if(kind==='save')notice.textContent='正在保存…'
    controls()
    const payload={kind,id:++seq,version:initial.version}
    if(['login','save','adopt','restore'].includes(kind))payload.restart=$('#provider-restart').checked
    if(kind==='reveal'||kind==='copy'){
      revealing=kind==='reveal'
      payload.url=url.value.trim()
      payload.key=reusable()?'':secret.value.trim()
    }
    if(kind==='save'||kind==='list')Object.assign(payload,{mode:'proxy',url:url.value.trim(),key:reusable()?'':secret.value.trim(),model:model.value})
    sendRequest(payload)
  }
  function maybeLoad(){
    clearTimeout(delay)
    if(!initial||loaded||busy||refresh.disabled||form.hidden||$('#drawer').hidden)return
    delay=setTimeout(()=>request('list'),550)
  }
  function leaveForm(){
    if(!initial)return
    clearTimeout(delay)
    mask()
    controls()
    if(secret.value||editing){
      resetKey()
      if(!busy)choices(sameAddress()?initial.ids:[],initial.model)
    }
  }
  form.connect=(state,send)=>{
    initial=state;sendRequest=send;busy=false
    form.prepend(account.parentElement)
    submit.after($('#dev-route'))
    loadSettings()
  }
  form.receive=(id,result)=>{
    if(id!==seq)return
    busy=false
    if(result.revealed){
      if(revealing&&reusable()&&!form.hidden&&!$('#drawer').hidden){
        secret.type='text'
        secret.value=result.revealed
      }
      revealing=false
      controls()
      return
    }
    revealing=false
    if(result.state){
      initial=result.state
      loadSettings()
      notice.textContent=result.notice||(result.saved?'已保存，下次启动时生效。':'已重新读取设置。')
    }else{
      if(result.ids)choices(result.ids,model.value||initial.model,true)
      if(result.ids&&!result.error)notice.textContent=initial.model&&!result.ids.includes(initial.model)?
        '此 API 没有原默认模型，请选择可用模型。继续旧对话时也请检查模型选择。':'保存后将在下次启动使用所选模型。'
      if(result.error)info.textContent=loaded?'保留原模型列表':'未获取模型'
      if(result.error||result.notice)notice.textContent=result.error||result.notice
      notice.classList.toggle('provider-error',!!result.error)
    }
    controls()
  }
  for(const kind of ['reload','restore','adopt']){
    $('#provider-'+kind).onclick=e=>{if(e.isTrusted)request(kind)}
  }
  url.oninput=e=>{
    if(!e.isTrusted)return
    resetKey()
    choices(sameAddress()?initial.ids:[],initial.model)
    maybeLoad()
  }
  view.onclick=e=>{
    if(!e.isTrusted||view.disabled)return
    if(secret.type==='text')mask()
    else if(reusable())return request('reveal')
    else secret.type='text'
    controls()
  }
  copy.onclick=e=>{if(e.isTrusted&&!copy.disabled)request('copy')}
  secret.oninput=e=>{
    if(!e.isTrusted)return
    clearTimeout(delay)
    editing=!!secret.value
    if(!editing)mask()
    choices(reusable()?initial.ids:[],initial.model)
    if(e.inputType==='insertFromPaste'||e.inputType==='insertReplacementText')maybeLoad()
  }
  secret.onchange=e=>{if(e.isTrusted)maybeLoad()}
  secret.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault()
      e.stopPropagation()
      if(e.isTrusted&&!refresh.disabled)request('list')
    }
  }
  for(const [button,kind] of [[refresh,'list'],[submit,'save'],[account,'account']]){
    button.onclick=e=>{if(e.isTrusted)request(kind==='account'?button.dataset.action:kind)}
  }
  signal.addEventListener('abort',()=>{clearTimeout(delay);secret.value=''},{once:true})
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
    const toggle=!setup&&[...document.querySelectorAll('button[data-app-shell-workspace-layout-toggle="main"]')]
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
    if(setup){if(k==='width')$('#drawer').style.width=v+'px';return}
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
    $('#saved').hidden=$('#reset').hidden=!form.hidden
    if(form.hidden)leaveForm();else maybeLoad()
  }
  function open(show,focus=true){
    $('#drawer').hidden=!show
    if(show)maybeLoad();else leaveForm()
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
  if(setup){
    host.dataset.setup='true'
    all('nav button').slice(0,3).forEach(button=>button.hidden=true)
    $('#prediction-switch').closest('label').hidden=true
    $('#dev-prediction').hidden=true
    $('footer').hidden=true
    fallback.append('登录与第三方 API')
    fallback.setAttribute('aria-label','Luma 登录与第三方 API')
  }
  tab(setup?3:0)
  placeEntry()
  return {reflect,place(){width.place();placeEntry()}}
})
