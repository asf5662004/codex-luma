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
  const heading=(label,id,text)=>`<div class="title help-heading"><h3>${label}</h3>${panelHelp(id,label,text)}</div>`
  const helpSwitch=(key,label,text)=>`<div class="help-switch"><label for="switch-${key}">${label}</label>${panelHelp(key+'-note',label,text)}<input id="switch-${key}" name="${key}" type="checkbox" role="switch" aria-describedby="${key}-note"></div>`
  const range=(key,label,min,max,suffix='')=>`<label>${label}<input type="range" min="${min}" max="${max}" name="${key}"><output data-unit="${suffix}"></output></label>`
  const select=(key,label,entries)=>`<label>${label}<select name="${key}">${Object.entries(entries).map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></label>`
  const glyph=`<svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" fill="#4659c9"/><path d="m8 11 5 5-5 5m8 0h7" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M21 5Q22 10 26 11Q22 12 21 17Q20 12 16 11Q20 10 21 5" fill="#adfff6"/></svg>`
  const tabs=setup?{account:'账号与模型'}:{appearance:'外观',workspace:'工作区',account:'账号与模型',assistant:'AI 助手'}
  root.innerHTML=`<style>${css}</style>
    <button type="button" id="prism" title="Codex Luma 设置  ⌥⇧P" aria-label="Codex Luma 设置" aria-controls="drawer" aria-expanded="false">${glyph}</button>
    <section id="drawer" role="dialog" aria-label="Codex Luma 设置" hidden>
      <div id="grip" title="拖动调整面板宽度"></div>
      <header>${glyph}<strong>Codex Luma</strong><small>${versionLabel}</small><span id="route-badge" role="status"></span><button id="close" title="关闭面板" aria-label="关闭面板"><svg width="16" height="16" aria-hidden="true"><path d="M3 3L13 13M13 3L3 13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></header>
      <button id="upgrade" hidden disabled>升级</button>
      <div id="upgrade-status" role="status"></div>
      <nav>${Object.entries(tabs).map(([id,label])=>`<button data-tab="${id}">${label}</button>`).join('')}</nav>
      <div id="content">
        <article hidden data-page="appearance">
          <label id="language-row" translate="no">界面语言 / Language<select id="language"><option value="system">跟随系统 / System</option><option value="zh-CN">简体中文</option><option value="en">English</option></select></label>
          <p id="language-error" class="provider-error" role="alert" hidden></p>
          ${sw('enabled','启用 Luma 外观')}${sw('followSystem','跟随系统外观')}
          <p id="appearance-hint"></p>${heading('主题与配色','theme-note','跟随系统时，浅色使用日光水晶，深色使用黑曜石。手动选色会关闭跟随并启用外观。')}
          <div id="palette">${Object.entries({obsidian:'黑曜石',warm:'暖炭灰',crystal:'日光水晶',alabaster:'雪花石膏'}).map(([id,name])=>`<button data-theme="${id}"><i aria-hidden="true"></i>${name}</button>`).join('')}</div>
          ${heading('壁纸与背景','wallpaper-note','媒体只保存在本机当前配置中。视频静音循环，在后台自动暂停。')}
          <div class="actions two"><button id="pick">选取图片或视频</button><button id="original">还原默认壁纸</button></div>
          <input id="file" type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif,image/gif,video/mp4,video/webm">
          <p id="source"></p>
          ${sw('wallpaper','显示壁纸')}
          ${select('fit','图片布局',{cover:'铺满',contain:'完整显示'})}
          <div data-fold><div class="fold-title">画面精细调整</div>
            ${range('opacity','不透明度',0,100,'%')}
            ${range('exposure','曝光',40,135,'%')}
            ${range('focalX','横向焦点',0,100,'%')}
            ${range('focalY','纵向焦点',0,100,'%')}
            ${range('blur','阅读区柔焦',0,18,' px')}
            ${range('grain','颗粒',0,100,'%')}
          </div>
          <div data-fold><div class="fold-title">界面透明度</div>
            ${range('sidebar','侧栏底色',10,95,'%')}
            ${range('titlebar','标题栏不透明度',0,100,'%')}
            ${range('composer','输入框不透明度',0,100,'%')}
            ${range('settings','设置页底色',10,95,'%')}
            ${sw('bubble','用户消息玻璃气泡')}
          </div>
          <div data-fold><div class="fold-title">光晕与动效</div>
            ${sw('glow','地平线光晕')}
            ${select('aura','光晕浓度',{subtle:'轻柔',balanced:'均衡',vivid:'鲜明'})}
            ${select('spectrum','光谱',{neon:'霓虹',default:'棱镜',warm:'暖焰',cobalt:'钴蓝',iris:'鸢尾',amber:'琥珀',mono:'石墨'})}
            ${range('ambient','环境光',0,100,'%')}
            ${sw('ripples','首页字符涟漪')}
            ${sw('conversation','会话字符涟漪')}
            ${helpSwitch('motion','动态效果','开启动态效果时仍会遵循系统的「减少动态效果」。')}
          </div>
        </article>
        <article hidden data-page="workspace">
          <div data-fold data-group="layout-help" open><div class="fold-title"><span>布局与交互</span>${panelHelp('layout-help','布局与交互','<span id="layout-note">拖动面板左边缘可改变宽度。使用 ⌥⇧P 开关面板，Esc 收起。</span>')}</div>
            <div class="width-row">对话区宽度<div role="group" aria-label="对话区宽度">
              <button data-width="narrow">窄屏</button><button data-width="wide">宽屏</button>
            </div></div>
            ${sw('compact','紧凑侧栏')}
            ${sw('smooth','平滑滚动')}
          </div>
          <div data-fold data-group="reading" open><div class="fold-title">字体与阅读</div>
            ${range('textSize','正文大小',12,22,' px')}
            ${select('font','界面字体',{default:'跟随系统',pingfang:'苹方',song:'宋体',mono:'等宽'})}
            ${select('code','代码字体',{jetbrains:'JetBrains Mono',menlo:'Menlo',system:'系统等宽'})}
            ${sw('ligatures','代码连字')}
            <h3>阅读增强</h3>
            ${sw('readLayout','阅读排版增强')}
            ${sw('readMeaning','语义高亮')}
            ${sw('readLead','自动结论框')}
            ${sw('readTable','表格状态高亮')}
          </div>
          <div data-fold data-group="titles-note"><div class="fold-title"><span>会话标题</span>${panelHelp('titles-note','会话标题','每 3 轮评估一次，可能消耗额度。若原标题无法概括最近两轮的共同任务，则自动更新。手动命名受保护。')}</div>
            ${sw('dynamicTitles','跟随话题自动更新标题')}
            <p id="title-status" role="status"></p>
            <div data-fold id="title-checks" hidden><div class="fold-title">最近评估记录</div><div id="title-entries"></div></div>
          </div>
          <div data-fold data-group="stats"><div class="fold-title">回复统计</div>
            ${helpSwitch('statLive','实时输出速度','')}
            ${sw('statSpeed','<span id="stat-speed-label"></span>')}
            ${sw('statFirst','显示首字时间')}
            ${sw('statOutput','显示整轮输出量')}
            ${sw('statTime','显示总耗时')}
            ${sw('statDetails','悬停显示详细统计')}
            ${sw('statHistory','历史会话统计')}
          </div>
          <div data-fold data-group="startup" id="startup-group" hidden><div class="fold-title">启动设置</div>
            <div class="help-heading"><button id="startup">打开启动设置…</button>${panelHelp('startup-help','启动设置','<span id="startup-note">管理菜单栏助手、登录项和增强加载方式。直接打开官方客户端时会先询问。</span>')}</div>
          </div>
        </article>
        <article hidden id="provider-form" data-page="account">
          <div id="provider-account-box">
            <div class="account-card" id="account-card">
              <div class="avatar" id="account-avatar" aria-hidden="true"><span id="account-initial"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20c1.4-3.4 4.2-5 7.5-5s6.1 1.6 7.5 5"/></svg></div>
              <div class="account-who">
                <div class="account-title" id="account-title">正在读取账号…</div>
                <div class="account-sub" id="account-sub" hidden><span class="account-pill" id="account-pill"></span><span class="account-meta" id="account-meta"></span></div>
              </div>
              <button id="provider-account" disabled>登录</button>
              <p id="account-hint" hidden></p>
            </div>
          </div>
          <div id="route-summary" hidden><div id="running-route"></div><div id="next-route" hidden></div></div>
          <h3>主对话模式</h3>
          <div id="main-modes" role="radiogroup" aria-label="主对话模式">
            <button role="radio" aria-checked="false" id="mode-chatgpt" disabled>ChatGPT 账号</button>
            <button role="radio" aria-checked="false" id="mode-proxy" disabled>第三方 API</button>
          </div>
          <div id="mode-confirm" hidden>
            <p id="mode-message"></p>
            <div class="actions"><button id="mode-cancel">取消</button><button class="primary" id="mode-apply">确认切换</button></div>
          </div>
          <section class="section" id="api-config" aria-labelledby="provider-heading">
            <div class="title help-heading"><h3 id="provider-heading">第三方 API 配置</h3>${panelHelp('provider-help','第三方 API 配置','<span id="provider-scope">在这里管理服务地址、密钥和默认模型。</span>')}</div>
            <div id="provider-fields">
              <label hidden id="imported-row">已迁移连接<select id="imported-route"></select></label>
              <label><span id="provider-name-label"></span><input id="provider-name" type="text" maxlength="64" placeholder="可选" autocomplete="off" spellcheck="false"></label>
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
              <div class="provider-row"><span id="provider-info" role="status"></span><button class="link" id="provider-refresh" title="刷新模型列表" aria-label="刷新模型列表">刷新列表</button></div>
            </div>
            <button id="provider-adopt" hidden>导入当前第三方 API</button>
            <p id="provider-impact"></p>
            <div class="config-bar" id="account-bar">
              <p id="provider-dirty" role="status"></p><p id="dev-notice" role="status"></p>
              <div class="config-actions"><button id="provider-probe" title="发送固定测试文本，可能计费" disabled>测试连接</button><button id="provider-cancel" disabled>取消修改</button><button class="primary" id="provider-save" disabled></button></div>
            </div>
          </section>
          <div class="title"><h3>操作与诊断</h3><button class="link" id="diagnose" aria-expanded="false" aria-controls="diagnostic" disabled>运行诊断</button></div>
          <div id="diagnostic" hidden>
            <div class="title"><strong>运行诊断</strong><button class="link" id="diagnostic-refresh">重新检查</button></div>
            <dl>
              <dt>当前运行</dt><dd id="diagnostic-running"></dd>
              <dt>已保存</dt><dd id="diagnostic-saved"></dd>
              <dt>配置一致性</dt><dd id="diagnostic-consistency"></dd>
              <dt>全局配置</dt><dd id="diagnostic-global"></dd>
              <dt>连接测试</dt><dd id="diagnostic-connection"></dd>
            </dl>
            <p>仅核对主对话启动配置和 config.toml。单条请求、上游转发与计费归属无法确认。</p>
            <div class="actions"><button id="diagnostic-test">测试当前连接</button><button id="diagnostic-copy">复制脱敏报告</button></div>
            <p role="status" id="diagnostic-status"></p>
          </div>
          <div class="help-switch"><label id="restart-label" for="provider-restart">登录或更改主对话配置后自动重启</label>${panelHelp('restart-help','重启设置','<span id="restart-note">有任务运行时，先询问何时重启。</span>')}<input id="provider-restart" type="checkbox" role="switch" checked aria-describedby="restart-help"></div>
          <p id="restart-error" class="provider-error" role="alert"></p>
          <div data-fold><div class="fold-title">启动配置详情</div>
            <p id="dev-route"></p>
            <p id="dev-gate"></p>
          </div>
        </article>
        ${setup?'':'<article hidden id="writing" data-page="assistant"></article>'}
      </div>
      <dialog id="leave-config" aria-labelledby="leave-title">
        <strong id="leave-title">配置尚未保存</strong><p id="leave-message"></p>
        <div class="config-actions"><button id="discard-changes">放弃修改</button><button id="keep-editing" autofocus>继续编辑</button><button class="primary" id="save-changes">保存</button></div>
      </dialog>
      <footer>
        <button class="link" id="reset"><svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8"/></svg>恢复默认</button>
        <span id="saved" role="status"></span>
        <button class="link" id="about" aria-expanded="false" aria-controls="credits">关于与许可</button>
      </footer>
      <div id="credits" hidden>
        <div class="credits-head"><strong><a href="https://github.com/asf5662004/codex-luma" target="_blank" rel="noopener noreferrer">Codex Luma</a> ${versionLabel}</strong><button id="check-update" type="button">检查更新</button></div>
        <p>由 @asf5662004 独立维护。2026-12-15 修改了阅读排版、配色、设置面板和性能统计。与 OpenAI 或上游作者无官方关联。</p>
        <p>基于 <a href="https://github.com/RecursiveEcho/codex-obsidian-prism" target="_blank" rel="noopener noreferrer">Codex Prism · RecursiveEcho</a>，原作 <a href="https://github.com/RMvdesi/obsidian-prism" target="_blank" rel="noopener noreferrer">Obsidian Prism · © 2026 RMvdesi</a>。感谢 0DNANCY、ATtacK030130、LLYSH-HANNARI、yiheng8023 等贡献者，以及 HeiGe 和 Dynamic Skin。</p>
        <p>GPL-3.0-only · 不提供担保。<a href="https://github.com/asf5662004/codex-luma/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">许可证</a> · <a href="https://github.com/asf5662004/codex-luma/blob/main/theme/THIRD_PARTY_NOTICES.md" target="_blank" rel="noopener noreferrer">完整第三方声明</a></p>
      </div>
    </section>
    <section id="usage-popup" role="dialog" aria-labelledby="usage-heading" hidden>
      <div class="usage-head"><strong id="usage-heading"></strong><button id="usage-refresh" aria-label="刷新">↻</button><button id="usage-close" aria-label="关闭面板">×</button></div>
      <div id="reset-calendar"></div>
    </section>`
  setMessage($('#statLive-note'),'perf.help')
  setMessage($('#stat-speed-label'),'perf.show')
  all('[data-fold]').forEach(mountFold)
  const groups=all('[data-group]')
  for(const group of groups){
    const key='luma-workspace-'+group.dataset.group
    try{const saved=localStorage.getItem(key);if(saved!==null)group.open=saved==='true'}catch{}
    group.ontoggle=()=>{try{localStorage.setItem(key,String(group.open))}catch{}}
  }
  const compact=matchMedia('(max-height:680px)')
  function placeFooter(){
    if(compact.matches)$('#content').append($('footer'))
    else $('#credits').before($('footer'))
  }
  compact.addEventListener('change',placeFooter,{signal});placeFooter()
  const hideHelp=mountPanelHelp($('#content'),signal)
  const view=$('#provider-view'),copy=$('#provider-copy')
  let revealing=false
  function mask(){
    revealing=false
    if(reusable())secret.value=''
    secret.type='password'
  }
  const form=$('#provider-form'),url=$('#provider-url'),secret=$('#provider-key'),model=$('#provider-model')
  const apiName=$('#provider-name')
  setMessage($('#provider-save'),'provider.saveApi')
  setMessage($('#provider-name-label'),'provider.name')
  const info=$('#provider-info'),notice=$('#dev-notice'),submit=$('#provider-save'),refresh=$('#provider-refresh')
  const account=$('#provider-account'),confirmation=$('#mode-confirm')
  const accountAvatar=$('#account-avatar'),accountInitial=$('#account-initial'),accountTitle=$('#account-title'),
    accountSub=$('#account-sub'),accountPill=$('#account-pill'),accountMeta=$('#account-meta'),accountHint=$('#account-hint')
  // Windows replaces this handler with its native tray preference on attachment.
  const restartPreference=$('#provider-restart'),restartKey='local.luma.restart.v1'
  try{restartPreference.checked=localStorage.getItem(restartKey)!=='false'}catch{}
  restartPreference.onchange=e=>{
    if(!e.isTrusted)return
    try{localStorage.setItem(restartKey,String(restartPreference.checked));$('#restart-error').textContent=''}
    catch{restartPreference.checked=!restartPreference.checked;$('#restart-error').textContent='保存重启偏好失败，已恢复原值。'}
  }
  let desired,modeTrigger
  const dirty=()=>initial&&(apiName.value.trim()!==(initial.displayName||'')||editing||!sameAddress()||loaded&&model.value!==(initial.model||''))
  function clearNotice(){notice.textContent='';notice.className=''}
  function dismiss(){desired=null;confirmation.hidden=true}
  function chooseMode(mode){
    if(busy||!initial||initial.mainMode===mode)return
    clearNotice();confirmation.after(notice)
    if(dirty()){notice.textContent='请先保存修改的 API 配置，再切换主对话。';return}
    const login=mode==='chatgpt'&&(account.dataset.action?account.dataset.action==='login':!initial.chatGPT)
    if(mode==='proxy'&&!initial.ready){notice.textContent='请先填写并保存第三方 API 配置。';url.focus();return}
    desired=login?'login':mode
    $('#mode-message').textContent=login?'请先登录 ChatGPT，完成后再选择账号模式。':mode==='chatgpt'?
      '切换后主对话使用 ChatGPT 账号额度。保留第三方 API 配置，供提示词优化使用。':
      '切换后主对话将发送至 '+initial.url+'，使用 '+initial.model+'，由第三方计费。'
    $('#mode-apply').textContent=login?'先登录':'确认切换'
    if(!login)$('#mode-message').textContent+=' 旧会话可能保留原模型，若不可用请重新选择模型或新建会话。'
    if(!login)$('#mode-message').textContent+=' 重启后生效。'
    if(mode==='proxy'&&initial.displayName)setMessage($('#mode-message'),'provider.switch',{name:initial.displayName,url:initial.url,model:initial.model})
    modeTrigger=$('#mode-'+mode)
    confirmation.hidden=false
    $('#mode-cancel').focus()
  }
  let initial,sendRequest,requestKind,busy=false,seq=0,delay,editing=false,loaded=false
  const sameAddress=()=>url.value.trim().replace(/\/+$/,'')===initial.url
  const reusable=()=>initial.saved&&sameAddress()&&!editing
  const planNames={free:'Free',plus:'Plus',pro:'Pro',team:'Team',enterprise:'Enterprise',business:'Business'}
  let accountSignature,accountRevision=0
  // Keep the native account button and its menu. Only decorate a confirmed API session.
  let sidebarButton,sidebarName=null,originalTitle
  function restoreSidebar(){
    if(!sidebarButton)return
    const button=sidebarButton
    if(button.title===button.dataset.lumaProfile){
      if(originalTitle===null)button.removeAttribute('title')
      else button.title=originalTitle
    }
    delete button.dataset.lumaProfile
    delete button.dataset.lumaInitial
    sidebarButton=null
  }
  function placeSidebar(){
    if(sidebarName===null){restoreSidebar();return}
    const button=document.querySelector('aside.app-shell-left-panel .h-toolbar :is(.sidebar-item button[aria-label]:is([class*="data-profile-label-with-subtitle"],[data-uniform][data-icon-size],:has(.text-start)),button:has(.sidebar-footer-label))')
    if(sidebarButton!==button)restoreSidebar()
    if(!button)return
    const name=sidebarName||translateLuma('第三方 API')
    if(sidebarButton===button&&button.dataset.lumaProfile===name)return
    if(!sidebarButton)originalTitle=button.getAttribute('title')
    sidebarButton=button
    button.dataset.lumaProfile=name
    button.dataset.lumaInitial=sidebarName?[...name][0].toUpperCase():'A'
    button.title=name
  }
  window.addEventListener('luma-language',placeSidebar,{signal})
  signal.addEventListener('abort',restoreSidebar,{once:true})
  function defaultQuotaSource(ready=initial?.ready,signedIn=account.dataset.action==='logout'){
    return ready?'proxy':initial?.chatGPT||signedIn?'official':'proxy'
  }
  function renderAccount(info){
    const data=info&&typeof info==='object'?info:{}
    if(data.version!==undefined)usagePage.connectionChanged?.(data.version)
    if(typeof data.signedIn==='boolean'||data.error){
      const signature=JSON.stringify([data.email,data.plan,data.matched,data.workspaceRevision,!!data.error])
      if(accountSignature!==signature){accountSignature=signature;accountRevision++}
      usagePage.accountChanged?.(data.error?undefined:data.signedIn,accountRevision)
      usagePage.startQuota(defaultQuotaSource(data.ready,data.signedIn))
    }
    $('#writing')?.updatePredictionStatus?.(data)
    const pending=data.pending??(data.mainMode&&data.runningMode!==data.mainMode)
    sidebarName=data.signedIn===false&&!data.error&&data.runningMode==='proxy'&&(data.ready??initial?.ready)?
      (pending?data.runningDisplayName:data.displayName??initial?.displayName)||'':null
    placeSidebar()
    function describe(mode,model,host,displayName){
      if(mode==='proxy'){
        const detail=[displayName,host,model].filter(Boolean).join(' · ')
        return translateLuma('第三方 API · 服务商计费')+(detail?'\n'+detail:'')
      }
      if(mode==='chatgpt')return translateLuma('ChatGPT 账号')+' · '+translateLuma(data.signedIn?'账号额度':'需登录')
      return translateLuma(mode==='native'?'Codex 原有配置':'尚未确认')
    }
    const savedHost=data.savedHost||(URL.canParse(initial?.url)?new URL(initial.url).host:'')
    $('#route-summary').hidden=!data.runningMode
    setMessage($('#running-route'),'route.current',()=>({route:describe(data.runningMode,pending?data.runningModel:data.runningModel||data.model,data.runningHost||(!pending&&savedHost),pending?data.runningDisplayName:initial?.displayName)}))
    $('#next-route').hidden=!pending
    if(pending)setMessage($('#next-route'),'route.next',()=>({route:describe(data.mainMode,data.model,savedHost,initial?.displayName)}))
    else $('#next-route').textContent=''
    host.toggleAttribute('data-hide-dot',data.signedIn===true)
    account.disabled=busy||!!dirty()
    const email=typeof data.email==='string'?data.email.trim():''
    const name=typeof data.name==='string'?data.name.trim():''
    if(!data.signedIn){
      accountAvatar.classList.add('muted')
      accountInitial.textContent=''
      accountTitle.translate=true
      accountTitle.textContent='未登录 ChatGPT 账号'
      accountSub.hidden=true
      accountPill.className='account-pill'
      accountPill.textContent=''
      accountMeta.textContent=''
      account.dataset.action='login'
      account.textContent='设备码登录'
      account.classList.add('accent')
      accountHint.className=''
      accountHint.textContent='登录后可在「主对话模式」选择 ChatGPT 账号。'
      accountHint.hidden=false
      return
    }
    accountAvatar.classList.remove('muted')
    const firstLetter=[...(name||email)][0]||'?'
    accountInitial.translate=false
    accountInitial.textContent=firstLetter.toUpperCase()
    accountTitle.translate=!email
    accountTitle.textContent=email||'已登录 ChatGPT 账号'
    const raw=typeof data.plan==='string'?data.plan.trim():''
    const plan=raw?(planNames[raw.toLowerCase()]?planNames[raw.toLowerCase()]+' 订阅':raw):''
    const meta=[name,plan].filter(Boolean).join(' · ')
    accountSub.hidden=false
    accountPill.className=data.matched?'account-pill':'account-pill warn'
    accountPill.textContent=data.matched?'已匹配':'待同步'
    accountMeta.textContent=''
    if(name){const identity=document.createElement('span');identity.translate=false;identity.textContent=name;accountMeta.append(identity)}
    if(plan)accountMeta.append((name?' · ':'')+plan)
    accountMeta.hidden=!meta
    account.dataset.action='logout'
    account.textContent='退出登录'
    account.classList.remove('accent')
    accountHint.className='chip warn'
    accountHint.hidden=!!data.matched
    accountHint.textContent=data.matched?'':'客户端会话尚未同步到该账号，重启客户端后生效。'
  }
  const diagnostic=$('#diagnostic'),diagnose=$('#diagnose'),testRoute=$('#diagnostic-test'),copyReport=$('#diagnostic-copy')
  const diagnosticStatus=$('#diagnostic-status')
  let lastDiagnostic
  function hideDiagnostic(){
    diagnostic.hidden=true
    lastDiagnostic=null
    diagnose.setAttribute('aria-expanded','false')
    diagnose.textContent='运行诊断'
  }
  function showDiagnostic(data){
    lastDiagnostic=data
    diagnostic.hidden=false
    diagnose.setAttribute('aria-expanded','true')
    diagnose.textContent='收起诊断'
    for(const key of ['running','saved','consistency','global']){
      const field=$('#diagnostic-'+key)
      field.translate=!data[key+'Name']
      field.textContent=[data[key+'Name'],data[key]].filter(Boolean).join(' · ')
    }
    $('#diagnostic-connection').textContent=data.connection||(data.canTest?'未测试':'仅在第三方主对话配置一致时可测')
    diagnosticStatus.textContent=''
  }
  diagnose.onclick=e=>{
    if(!e.isTrusted||busy)return
    if(diagnostic.hidden)request('diagnose');else hideDiagnostic()
  }
  $('#diagnostic-refresh').onclick=e=>{if(e.isTrusted)request('diagnose')}
  testRoute.onclick=e=>{
    if(e.isTrusted&&!testRoute.disabled&&lumaConfirm('向当前第三方 API 发送固定测试文本，可能产生费用。继续吗？'))request('diagnoseTest')
  }
  copyReport.onclick=async e=>{
    const data=lastDiagnostic
    if(!e.isTrusted||!data||busy)return
    try{
      await navigator.clipboard.writeText(data.report+'\n连接 '+(data.connection||'未测试'))
      if(data===lastDiagnostic)diagnosticStatus.textContent='已复制，报告不含地址、模型名和密钥。'
    }catch{if(data===lastDiagnostic)diagnosticStatus.textContent='复制失败，请检查剪贴板权限。'}
  }
  function controls(){
    const changed=dirty(),status=$('#provider-dirty')
    diagnose.disabled=busy
    $('#diagnostic-refresh').disabled=copyReport.disabled=busy
    testRoute.disabled=busy||!lastDiagnostic?.canTest
    status.textContent=changed?'有未保存的修改':notice.textContent?'':initial.saved?'配置已保存':'尚未配置第三方 API'
    status.className=changed?'dirty':''
    $('#provider-cancel').disabled=busy||!changed
    model.title=model.value
    const allowed=!busy&&!initial.blocked
    const ready=!!url.value.trim()&&(reusable()||!!secret.value.trim())
    for(const m of ['chatgpt','proxy']){
      const b=$('#mode-'+m)
      b.disabled=!allowed
      b.setAttribute('aria-checked',String(initial.mainMode===m))
    }
    $('#mode-apply').disabled=busy
    $('#imported-route').disabled=!allowed||dirty()
    $('#provider-adopt').disabled=busy
    $('#provider-adopt').hidden=!initial.external
    apiName.disabled=url.disabled=!allowed
    secret.disabled=!allowed
    view.title=secret.type==='password'?'查看密钥':'隐藏密钥'
    view.setAttribute('aria-label',view.title)
    view.disabled=copy.disabled=!allowed||!(reusable()||secret.value.trim())
    secret.placeholder=reusable()?'********':'输入个人密钥'
    refresh.disabled=!allowed||!ready
    model.disabled=!allowed||!loaded
    $('#provider-probe').disabled=!allowed||!ready||!loaded||!model.value
    submit.disabled=$('#provider-probe').disabled||!changed
    account.disabled=busy||!!dirty()
  }
  function choices(ids,preferred,verified=false){
    model.replaceChildren(...ids.map(id=>new Option(id,id)))
    if(!ids.includes(preferred))model.prepend(new Option(ids.length?'请选择模型':'等待获取模型',''))
    model.value=ids.includes(preferred)?preferred:''
    loaded=ids.length>0
    info.textContent=loaded?(verified?'已获取 ':'已缓存 ')+ids.length+' 个模型':'输入地址和密钥后自动获取'
    controls()
  }
  function resetKey(){
    clearTimeout(delay)
    mask()
    secret.value=''
    editing=false
  }
  function providerLabel(element,name,fallback){
    element.translate=!name
    element.title=name||''
    element.textContent=name||fallback
  }
  form.showRoute=(mode,label,detail,state)=>{
    const badge=$('#route-badge'),route=$('#dev-route')
    badge.dataset.mode=mode
    const name=state.displayName
    providerLabel(badge,mode==='proxy'&&name,label)
    if(name&&!state.pending&&(mode==='proxy'||mode==='error'))setMessage(route,'provider.active',{name,url:state.url,model:state.model})
    else if(name&&state.pending&&state.mainMode==='proxy'&&$('#running-route').textContent){
      setMessage(route,'provider.next',()=>({current:$('#running-route').textContent,name,url:state.url,model:state.model}))
    }else route.textContent=detail
  }
  function loadSettings(){
    usagePage.connectionChanged?.(initial.version)
    hideDiagnostic()
    resetKey()
    apiName.value=initial.displayName||''
    providerLabel($('#mode-proxy'),initial.displayName,'第三方 API')
    $('#reset-calendar')?.setProviderName?.(initial.displayName)
    url.value=initial.url
    const imports=(initial.imports||[]).filter(r=>r.id!==initial.selectedId)
    $('#imported-row').hidden=!imports.length
    $('#imported-route').replaceChildren(new Option('选择已迁移的连接…',''),...imports.map(r=>new Option(r.name+' · '+r.model+' · '+r.url,r.id)))
    notice.textContent=''
    notice.className=''
    dismiss()
    $('#provider-scope').textContent=initial.mainMode==='chatgpt'?'仅供辅助 AI 使用。保存不会切换主对话。':'主对话和辅助 AI 可共用此服务，优化模型可在「AI 助手」中单独选择。'
    $('#provider-impact').textContent=initial.issue||(['chatgpt','proxy'].includes(initial.mainMode)?'':'当前沿用 Codex 原有配置。请选择主对话模式。')
    choices(initial.ids,initial.model)
    $('#writing')?.setProvider?.(initial)
    maybeLoad()
  }
  function request(kind,importId){
    if(!sendRequest||busy||kind==='list'&&refresh.disabled)return
    clearTimeout(delay)
    dismiss()
    busy=true;requestKind=kind
    if(['chatgpt','proxy'].includes(kind))confirmation.after(notice)
    else if(['login','logout','account'].includes(kind))$('#provider-account-box').after(notice)
    else if(['diagnose','diagnoseTest'].includes(kind))$('#diagnostic').before(notice)
    else $('#provider-dirty').after(notice)
    if(kind==='diagnose')diagnose.textContent='检查中…'
    if(kind==='diagnoseTest')testRoute.textContent='测试中…'
    if(kind==='probe')$('#provider-probe').textContent='测试中…'
    if(kind==='save')submit.textContent='保存中…'
    if(kind==='list')refresh.textContent='获取中…'
    notice.textContent=''
    notice.className=''
    if(kind==='list')info.textContent='正在获取模型…'
    controls()
    const payload={kind,id:++seq,version:initial.version,importId}
    if(['login','save','adopt','chatgpt','proxy'].includes(kind))payload.restart=$('#provider-restart').checked
    if(kind==='save')payload.displayName=apiName.value.trim()
    if(kind==='reveal'||kind==='copy'){
      revealing=kind==='reveal'
      payload.url=url.value.trim()
      payload.key=reusable()?'':secret.value.trim()
    }
    if(kind==='save'||kind==='list'||kind==='probe')Object.assign(payload,{mode:'proxy',url:url.value.trim(),key:reusable()?'':secret.value.trim(),model:model.value})
    sendRequest(payload)
  }
  function maybeLoad(){
    clearTimeout(delay)
    if(!initial||loaded||busy||refresh.disabled||form.hidden||$('#drawer').hidden)return
    delay=setTimeout(()=>request('list'),550)
  }
  function leaveForm(){
    hideDiagnostic()
    dismiss()
    if(!initial)return
    clearTimeout(delay)
    mask()
    controls()
    if(secret.value||editing){
      resetKey()
      if(!busy)choices(sameAddress()?initial.ids:[],initial.model)
    }
  }
  // Collect only local completions observed after a failed probe. No chat text leaves the page.
  const completed=new Set()
  window.addEventListener('message',({source,data})=>{
    if(!form.failedProbe||source!==window||data?.type!=='mcp-notification'||data.hostId!=='local'||data.method!=='turn/completed')return
    const {turn,threadId}=data.params??{}
    if(turn?.status==='completed'&&!turn.error&&typeof threadId==='string')completed.add(threadId)
  },{signal})
  form.takeCompleted=()=>{const ids=[...completed];completed.clear();return ids}
  form.probeState=(failure,recovered)=>{
    if(form.failedProbe!==failure)completed.clear()
    form.failedProbe=failure
    if(recovered&&notice.classList.contains('provider-error')&&notice.textContent===(typeof translateLuma==='function'?translateLuma(recovered):recovered)){
      notice.className=''
      notice.textContent='主对话已成功回复，连接已恢复。'
    }
  }
  form.renderAccount=renderAccount
  form.connect=(state,send)=>{
    initial=state;sendRequest=send;busy=false
    loadSettings()
  }
  form.receive=(id,result)=>{
    if(id!==seq)return
    busy=false
    $('#provider-probe').textContent='测试连接'
    setMessage(submit,'provider.saveApi')
    refresh.textContent='刷新列表'
    if(requestKind==='diagnose'||requestKind==='diagnoseTest'){
      testRoute.textContent='测试当前连接'
      hideDiagnostic()
      if(!form.hidden&&!$('#drawer').hidden){
        if(result.diagnostic)showDiagnostic(result.diagnostic)
        else{notice.textContent=result.error||'诊断失败，请重试。';notice.className='provider-error'}
      }
      controls()
      return
    }
    if(result.revealed){
      if(revealing&&reusable()&&!form.hidden&&!$('#drawer').hidden){
        secret.type='text'
        secret.value=result.revealed
      }
      revealing=false
      controls()
      if(secret.type==='text')view.focus({preventScroll:true})
      return
    }
    revealing=false
    const resume=afterSave
    afterSave=null
    if(result.state){
      initial=result.state
      loadSettings()
      notice.textContent=result.notice||(result.saved?'已保存，下次启动时生效。':'已重新读取设置。')
      if(result.saved&&requestKind==='save'&&!result.unchanged){
        const restart=initial.mainMode!=='chatgpt'
        notice.className=restart?'dirty':'success'
        if(!result.notice||result.restart===true)notice.textContent=restart?'已保存，主对话重启后生效。':'已保存，AI 助手立即生效。'
      }
    }else{
      if(result.ids)choices(result.ids,model.value||initial.model,true)
      if(result.ids&&!result.error)notice.textContent=initial.model&&!result.ids.includes(initial.model)?
        '此 API 没有原默认模型，请选择可用模型。继续旧对话时也请检查模型选择。':'请选择模型后保存配置。'
      if(result.error)info.textContent=loaded?'保留原模型列表':'未获取模型'
      if(result.error||result.notice)notice.textContent=result.error||result.notice
      notice.classList.toggle('provider-error',!!result.error)
    }
    controls()
    if(resume&&result.error)notice.scrollIntoView({block:'nearest'})
    if(resume&&result.saved&&result.state&&!result.error)resume()
  }
  for(const m of ['chatgpt','proxy'])$('#mode-'+m).onclick=e=>{if(e.isTrusted)chooseMode(m)}
  $('#main-modes').onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
    e.preventDefault()
    all('#main-modes button').find(b=>b!==e.target)?.focus()
  }
  $('#mode-cancel').onclick=()=>{dismiss();modeTrigger?.focus()}
  $('#mode-apply').onclick=e=>{
    if(!e.isTrusted||!desired||confirmation.hidden)return
    request(desired)
  }
  $('#provider-probe').onclick=e=>{
    if(e.isTrusted&&!e.currentTarget.disabled)request('probe')
  }
  apiName.oninput=()=>{dismiss();clearNotice();controls()}
  model.onchange=()=>{dismiss();clearNotice();controls()}
  $('#imported-route').onchange=e=>{
    const route=initial.imports?.find(r=>r.id===e.target.value)
    e.target.value=''
    if(!e.isTrusted||!route||busy||dirty())return
    const impact=initial.mainMode==='chatgpt'?'主对话继续使用 ChatGPT。':'主对话重启后使用此服务，由第三方计费。'
    if(lumaConfirm('使用 '+route.url+' 的 '+route.model+' 替换当前第三方 API 设置？'+impact))request('adopt',route.id)
  }
  $('#provider-adopt').onclick=e=>{if(e.isTrusted&&(initial.mainMode!=='native'||lumaConfirm('导入后主对话将使用第三方 API，由服务商计费。继续吗？')))request('adopt')}
  url.oninput=e=>{
    if(!e.isTrusted)return
    dismiss();clearNotice();resetKey()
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
    dismiss()
    clearNotice()
    editing=!!secret.value
    if(!editing)mask()
    choices(reusable()?initial.ids:[],initial.model)
    if(e.inputType==='insertFromPaste'||e.inputType==='insertReplacementText')maybeLoad()
  }
  function conceal(){if(initial&&(revealing||secret.type==='text')){mask();controls()}}
  $('#key-field').addEventListener('focusout',e=>{if(!e.currentTarget.contains(e.relatedTarget)&&!busy)conceal()})
  root.addEventListener('focusin',e=>{if(!$('#key-field').contains(e.target))conceal()})
  root.addEventListener('pointerdown',e=>{if(!$('#key-field').contains(e.target))conceal()})
  window.addEventListener('blur',conceal,{signal})
  secret.onchange=e=>{if(e.isTrusted)maybeLoad()}
  secret.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){
      e.preventDefault()
      e.stopPropagation()
      if(e.isTrusted&&!refresh.disabled)request('list')
    }
  }
  let afterSave=null
  function saveProvider(resume=null){
    if(submit.disabled)return
    if(initial.mainMode==='native'&&!lumaConfirm('保存后主对话将切换至该第三方 API，由服务商计费。继续吗？'))return
    afterSave=resume
    request('save')
  }
  $('#provider-cancel').onclick=()=>{if(!busy&&initial)loadSettings()}
  submit.onclick=e=>{if(e.isTrusted)saveProvider()}
  for(const [button,kind] of [[refresh,'list'],[account,'account']]){
    button.onclick=e=>{
      if(!e.isTrusted||button.disabled)return
      request(kind==='account'?button.dataset.action:kind)
    }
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
  // A stylesheet in each shadow tree adds work to every host viewport update.
  // Keep the two buttons isolated, but style the always-visible icon from the document.
  icon.part.add('button')
  icon.querySelector('svg').part.add('glyph')
  inline.append(icon)
  const style=document.createElement('style')
  style.textContent=`
    #cp-header-entry{display:inline-flex;flex:none;width:32px;height:32px;-webkit-app-region:no-drag;pointer-events:auto;color-scheme:normal}
    #cp-header-entry::part(button){position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;border-radius:9px;background:transparent;cursor:pointer;transition:background .14s;-webkit-app-region:no-drag}
    #cp-header-entry::part(glyph){width:20px;height:20px}
    #cp-header-entry::part(button):hover{background:var(--color-background-secondary,#8998b52b)}
    #cp-header-entry::part(expanded){background:#7088ff40}
    #cp-header-entry::part(button):focus-visible{outline:2px solid #8297ff;outline-offset:-2px}
    #cp-header-entry[data-update]::part(button)::after{content:"";position:absolute;top:5px;right:5px;width:6px;height:6px;border-radius:50%;background:#ff9b6a;box-shadow:0 0 0 1.5px #1b1716;pointer-events:none}
    @media(prefers-reduced-motion:reduce){#cp-header-entry::part(button){transition:none}}`
  document.head.append(style)
  const drawerStyle=$('style')
  function syncDrawerStyle(){
    if(fallback.hidden&&$('#drawer').hidden&&popup.hidden&&(!perf||perf.panel.hidden))drawerStyle.remove()
    else if(!drawerStyle.isConnected)root.prepend(drawerStyle)
  }
  icon.onclick=()=>open($('#drawer').hidden)
  function placeEntry(){
    if(signal.aborted)return
    placeUsage()
    placeSidebar()
    const toggle=!setup&&[...document.querySelectorAll('button[data-app-shell-workspace-layout-toggle="main"]')]
      .find(b=>b.clientWidth && !b.closest('[hidden],[inert]'))
    if(toggle){
      const group=toggle.closest('[data-control-group]')
      const anchor=group?.parentElement.matches('[data-app-shell-focus-area="main"]')?group:toggle
      if(entry.nextElementSibling!==anchor)anchor.before(entry)
    }else entry.remove()
    fallback.hidden=!!toggle||!$('#drawer').hidden
    syncDrawerStyle()
  }
  let restoreFocus
  const save=(k,v)=>{
    if(setup){if(k==='width')$('#drawer').style.width=v+'px';return}
    const previous=opt[k]
    if(k!=='width')apply(k,v)
    else opt.width=v
    const overrides=Object.fromEntries(Object.keys(defaults).filter(n=>opt[n]!==defaults[n]).map(n=>[n,opt[n]]))
    try{localStorage.setItem('local-reader-prism-v1',JSON.stringify(overrides));$('#saved').textContent=''}
    catch{apply(k,previous);$('#saved').textContent='本机保存失败'}
    reflect()
  }
  const width=attachThreadWidth(opt,save,signal)
  function reflect(){
    host.toggleAttribute('data-light',['crystal','alabaster'].includes(activeTheme()))
    $('#writing')?.syncPalette?.(host.hasAttribute('data-light'))
    $('#appearance-hint').textContent=opt.enabled?'':'主题、壁纸和光效已暂停。'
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
    const available=!!(opt.custom||opt.image),visible=available&&opt.wallpaper
    const white=activeTheme()==='crystal'&&!visible
    $('[name=wallpaper]').parentElement.hidden=!available
    $('#original').disabled=!opt.custom
    $('[name=fit]').parentElement.hidden=!visible
    for(const key of ['opacity','exposure','focalX','focalY','blur'])$(`[name=${key}]`).parentElement.hidden=!visible
    $('[name=grain]').closest('[data-fold]').hidden=white
    $('[name=grain]').closest('label').hidden=white
    $('#source').textContent=visible?(opt.custom?'使用本机选取的媒体':'使用内置壁纸'):(available?'壁纸已关闭 · ':'')+(white?'使用纯白背景':'使用内置渐变背景')
  }
  const leave=$('#leave-config')
  function canLeave(resume){
    if(leave.open)return false
    if(form.hidden||!dirty())return true
    if(busy){notice.textContent='请等待当前操作完成后再离开。';notice.scrollIntoView({block:'nearest'});return false}
    if(submit.disabled)$('#leave-message').textContent='请继续编辑并选择有效模型，或放弃修改。'
    else setMessage($('#leave-message'),'provider.leaveApi')
    $('#save-changes').disabled=submit.disabled
    $('#discard-changes').onclick=()=>{
      leave.close()
      loadSettings()
      resume()
    }
    $('#keep-editing').onclick=()=>leave.close()
    $('#save-changes').onclick=e=>{
      if(!e.isTrusted)return
      leave.close()
      saveProvider(resume)
    }
    leave.showModal()
    return false
  }
  const scrollPositions=new Map()
  const popup=$('#usage-popup'),usagePage=$('#reset-calendar')
  const calendar=mountResetCalendar(usagePage,signal),hideUsageHelp=mountPanelHelp(usagePage,signal)
  usagePage.before(usagePage.querySelector('.q-sources'))
  setMessage($('#usage-heading'),'usage.title')
  const usageButton=document.createElement('button')
  usageButton.id='luma-usage-entry';usageButton.type='button'
  usageButton.setAttribute('aria-haspopup','dialog');usageButton.setAttribute('aria-expanded','false')
  usageButton.innerHTML='<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"/><circle cx="12" cy="12" r="10" opacity=".32"/><circle cx="12" cy="12" r="10" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 12 12)"/></svg>'
  const perf=setup?null:mountPerformance(root,opt,signal,focus=>showPerformance(false,focus))
  function showPerformance(show,focus=false){
    if(!perf||show===!perf.panel.hidden)return
    if(show){
      if(!$('#drawer').hidden){if(!canLeave(()=>showPerformance(true)))return;open(false,false)}
      showUsage(false)
    }
    perf.visible(show);syncDrawerStyle();placeUsage()
    if(!show&&focus)perf.entry.focus({preventScroll:true})
  }
  if(perf)perf.entry.onclick=()=>showPerformance(perf.panel.hidden,true)
  const usageStyle=document.createElement('style')
  usageStyle.textContent=`[data-luma-replaced-usage]{display:none!important}
    :is(#luma-usage-entry,#luma-performance-entry){display:grid;place-items:center;width:36px;height:36px;flex:none;background:transparent;color:inherit;cursor:default;border:0;border-radius:10px;padding:0;-webkit-app-region:no-drag}
    :is(#luma-usage-entry,#luma-performance-entry)[hidden]{display:none}
    :is(#luma-usage-entry,#luma-performance-entry):is(:hover,[aria-expanded=true]){background:color-mix(in srgb,currentColor 9%,transparent)}
    body:has(#luma-writing[data-modal]) #luma-performance-entry[data-floating]{display:none}
    #luma-performance-entry[data-floating]{position:fixed;bottom:8px;left:48px;z-index:999;background:Canvas;color:CanvasText}
    #luma-usage-entry[data-floating]{position:fixed;bottom:8px;left:8px;z-index:999;background:Canvas;color:CanvasText}`
  document.head.append(usageStyle)
  let nativeUsage,lastRing=[null]
  const ringIcons={
    ample:'M12 17V7m-4 4 4-4 4 4',normal:'M7.5 12l3 3 6-6',fast:'M12 7.5v5.5m0 3v.25',
    insufficient:'M12 6.5 18 16.5H6ZM12 10.5v2m0 2v.1',exhausted:'M8 8l8 8m0-8-8 8',
    observing:'M8.5 6.5h7v2L12 12l3.5 3.5v2h-7v-2L12 12 8.5 8.5Z',
    tokens:'M7 17V12M12 17V6M17 17V9',offline:'M6 6l12 12M12 7v3m0 6v1',
    unknown:'M9 10a3 3 0 1 1 4.5 2.6Q12 13.3 12 14m0 2.5v.1',cached:'M12 7.5V12l3 2'
  }
  function updateRing(percent,describe,cached,risk='unknown'){
    lastRing=[percent,describe,cached,risk]
    const state=cached?'cached':Number.isFinite(percent)||['tokens','offline'].includes(risk)?risk:'none'
    usageButton.dataset.risk=state
    const glyph=usageButton.querySelector('path')
    glyph.setAttribute('d',ringIcons[state]||'')
    const arc=usageButton.querySelector('circle:last-child')
    arc.setAttribute('stroke-dasharray',`${percent??0} 100`)
    arc.style.color=glyph.style.color=cached?'GrayText':(state==='unknown'||state==='observing'||state==='offline')?'#888':
      state==='exhausted'||state==='insufficient'?'#cc3845':state==='fast'?'#ce7918':'#168465'
    const key=cached?(cached.failed?'usage.failedRing':'usage.cachedRing'):'usage.ring'
    usageButton.title=Number.isFinite(percent)?formatMessage(key,{percent:percent+'%',date:cached?.updated}):formatMessage('usage.title')
    if(describe)usageButton.title+='\n'+describe()
    usageButton.setAttribute('aria-label',usageButton.title)
  }
  usagePage.refreshing=value=>$('#usage-refresh').setAttribute('aria-busy',String(value))
  usagePage.updateRing=updateRing
  window.addEventListener('luma-language',()=>updateRing(...lastRing),{signal});updateRing(null)
  function placeUsage(){
    const side=document.querySelector('aside.app-shell-left-panel')
    const launcher=side?.querySelector('[data-skydive-launcher]')
    const bar=launcher?.closest('.h-toolbar')||[...side?.querySelectorAll('.h-toolbar:has(button[aria-haspopup="menu"])')||[]].at(-1)
    const native=bar&&[...bar.querySelectorAll('button[aria-haspopup="menu"][data-icon-size]')].find(b=>
      /用量|每周限额|usage|weekly limit/i.test(b.getAttribute('aria-label'))||b.querySelector('svg[viewBox="2.5 2.5 27 27"]'))
    const anchor=native||launcher?.closest('.contents')||launcher
    if(nativeUsage!==native){nativeUsage?.removeAttribute('data-luma-replaced-usage');nativeUsage=native}
    if(anchor){if(usageButton.nextElementSibling!==anchor)anchor.before(usageButton)}
    else if(usageButton.parentElement!==(bar||document.body))(bar||document.body).append(usageButton)
    usageButton.toggleAttribute('data-floating',!anchor&&!bar)
    usageButton.toggleAttribute('hidden',!anchor&&!bar&&!popup.hidden)
    if(perf){
      if(perf.entry.nextElementSibling!==usageButton)usageButton.before(perf.entry)
      perf.entry.toggleAttribute('data-floating',!anchor&&!bar)
      perf.entry.toggleAttribute('hidden',!anchor&&!bar&&(!popup.hidden||!$('#drawer').hidden||!perf.panel.hidden))
      if(!perf.panel.hidden)perf.panel.style.left=Math.max(8,Math.min((side?.getBoundingClientRect().right||0)+10,innerWidth-perf.panel.offsetWidth-10))+'px'
    }
    native?.toggleAttribute('data-luma-replaced-usage',true)
    if(!popup.hidden){
      const left=Math.max(8,Math.min((side?.getBoundingClientRect().right||0)+10,innerWidth-popup.offsetWidth-10))+'px'
      if(popup.style.left!==left)popup.style.left=left
    }
  }
  function showUsage(show,focus=false){
    if(show===!popup.hidden)return
    if(show)showPerformance(false)
    if(show&&!$('#drawer').hidden){
      if(!canLeave(()=>showUsage(true)))return
      open(false,false)
    }
    if(!show)calendar(false)
    popup.hidden=!show;syncDrawerStyle();usageButton.setAttribute('aria-expanded',String(show))
    if(show){
      usagePage.defaultSource??=defaultQuotaSource()
      placeUsage();$('#usage-close').focus({preventScroll:true})
    }else{usageButton.hidden=false;placeUsage();hideUsageHelp();if(focus)usageButton.focus({preventScroll:true})}
    if(show)calendar(true)
  }
  usageButton.onclick=()=>showUsage(popup.hidden,true)
  $('#usage-close').onclick=()=>showUsage(false,true)
  $('#usage-refresh').onclick=()=>{$('#quota-refresh').click();$('#rc-refresh').click()}
  usagePage.openAccount=login=>{
    showUsage(false);tab('account');open(true)
    if(login&&account.dataset.action==='login'&&!account.disabled&&sendRequest)request('login')
    else (login?account:url).focus()
  }
  signal.addEventListener('abort',()=>{nativeUsage?.removeAttribute('data-luma-replaced-usage');usageStyle.remove();usageButton.remove()},{once:true})

  function tab(id){
    if(!Object.hasOwn(tabs,id)||id!==$('article:not([hidden])')?.dataset.page&&!canLeave(()=>tab(id)))return false
    hideHelp()
    const content=$('#content'),previous=$('article:not([hidden])')
    if(previous&&!$('#drawer').hidden)scrollPositions.set(previous.dataset.page,content.scrollTop)
    const nav=$('nav'),active=$(`[data-tab="${id}"]`)
    all('nav button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===id))
    nav.scrollLeft=active.offsetLeft-nav.offsetLeft-(nav.clientWidth-active.offsetWidth)/2
    all('article').forEach(page=>page.hidden=page.dataset.page!==id)
    if(id!=='assistant')$('#writing')?.dismissPrediction?.()
    if(form.hidden)leaveForm();else maybeLoad()
    content.scrollTop=scrollPositions.get(id)||0
    return true
  }
  function open(show,focus=true){
    if(!show){hideHelp();$('#writing')?.dismissPrediction?.()}
    if(!show&&!canLeave(()=>open(false,focus)))return
    const page=$('article:not([hidden])').dataset.page
    if(!show)scrollPositions.set(page,$('#content').scrollTop)
    $('#drawer').hidden=!show
    if(show){showUsage(false);showPerformance(false)}
    placeUsage()
    fallback.hidden=show||entry.isConnected
    syncDrawerStyle()
    icon.part.toggle('expanded',show)
    if(show)$('#content').scrollTop=scrollPositions.get(page)||0
    if(show)maybeLoad();else leaveForm()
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
    if(d.tab!==undefined)tab(d.tab)
    if(d.theme){opt.followSystem=false;save('theme',d.theme);if(!opt.enabled)save('enabled',true)}
    if(b.id==='pick')$('#file').click()
    if(b.id==='original')await choose(null)
    if(b.id==='reset'){
      if(!lumaConfirm('恢复外观、壁纸和工作区默认设置？自选壁纸将移除，账号、模型和 AI 助手设置保留。'))return
      if(opt.custom)await choose(null)
      for(const [k,v] of Object.entries(defaults))if(opt[k]!==v)apply(k,v)
      for(const group of groups)group.open=['layout-help','reading'].includes(group.dataset.group)
      localStorage.removeItem('local-reader-prism-v1')
      reflect()
      $('#saved').textContent='已恢复默认'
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
  root.addEventListener('keydown',e=>e.stopPropagation())
  window.addEventListener('keydown',e=>{
    if(perf&&!perf.panel.hidden&&e.key==='Escape'){e.preventDefault();e.stopPropagation();showPerformance(false,true);return}
    if(!popup.hidden&&e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!hideUsageHelp())showUsage(false,true);return}
    if(leave.open){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();leave.close()}return}
    if(e.isComposing||document.getElementById('luma-writing')?.shadowRoot.querySelector('dialog[open]'))return
    if(e.altKey&&e.shiftKey&&e.code==='KeyP'&&!e.repeat){
      e.preventDefault(); e.stopPropagation(); open($('#drawer').hidden)
    }else if(!$('#drawer').hidden&&e.key==='Escape'){
      e.preventDefault();e.stopPropagation()
      if(hideHelp())return
      else if(!$('#credits').hidden){$('#about').click();$('#about').focus()}
      else if($('#writing')?.dismissPrediction?.(true))return
      else if(!confirmation.hidden)$('#mode-cancel').click()
      else open(false)
    }
  },{capture:true,signal})
  document.addEventListener('pointerdown',e=>{
    if(perf&&!perf.panel.hidden&&!e.composedPath().includes(perf.panel)&&!e.composedPath().includes(perf.entry))showPerformance(false)
    if(!popup.hidden&&!e.composedPath().includes(popup)&&!e.composedPath().includes(usageButton))showUsage(false)
    if(!$('#drawer').hidden&&!e.composedPath().includes(perf?.entry)&&!e.composedPath().includes(usageButton)&&!e.composedPath().includes(host)&&!e.composedPath().includes(entry)&&!e.target.closest('#cp-friends'))open(false,false)
  },{capture:true,signal})
  window.addEventListener('resize',placeEntry,{signal})
  signal.addEventListener('abort',()=>{style.remove();entry.remove();host.remove()},{once:true})
  reflect()
  if(setup){
    host.dataset.setup='true'
    $('footer').hidden=true
    fallback.append('登录与第三方 API')
    fallback.setAttribute('aria-label','Luma 登录与第三方 API')
  }
  if(typeof mountLanguage==='function')mountLanguage(host,root,inline,signal)
  tab(setup?'account':'appearance')
  placeEntry()
  return {close:()=>open(false),paletteCSS:css.split('/* Panel layout */')[0],writing:$('#writing'),showWriting(){if(!tab('assistant'))return false;open(true);return true},reflect,place(){width.place();placeEntry()}}
})
