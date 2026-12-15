(function reader(action) {
  const key = Symbol.for('local.codex.reading.v1')
  const root = '[data-local-conversation-final-assistant="true"] [data-markdown-text-style="assistant-message"]:not([data-markdown-text-tone="user-message"])'
  if (action === 'off') {
    window[key]?.stop()
    return '已恢复原样'
  }
  const count = document.querySelectorAll(root).length
  if (!count && action === 'ensure') {
    if (document.querySelector('[data-local-conversation-final-assistant="true"]')) {
      window[key]?.stop()
      return '等待匹配助手正文，暂不应用'
    }
    return '等待最终回复'
  }
  if ([...document.querySelectorAll(root)].some(el=>el.closest('[data-conversation-role="user"],[data-markdown-text-tone="user-message"]'))) {
    window[key]?.stop()
    throw Error('助手正文与用户消息重叠，停止应用')
  }
  if (!count) throw Error('未找到最终回复，请打开已有回复的 Codex 对话，或检查版本兼容性')
  if (!CSS.supports('color', 'light-dark(black, white)')) throw Error('当前版本不支持明暗配色')
  if (action === 'check') return '匹配最终回复正文 ' + count + ' 处'
  if (action === 'ensure') {
    if (window[key]?.healthy?.()) return '增强正常'
    action = 'on'
  }
  if (action !== 'on') throw Error('不支持的操作')
  window[key]?.stop()
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
  ${root} {
    --cr-blue:light-dark(#194f9e,#96c1ff);
    --cr-ok:light-dark(#086943,#74deb2);
    --cr-error:light-dark(#b32935,#ff949b);
    --cr-warn:light-dark(#955006,#ffbf73);
    --cr-pick:light-dark(#6941b2,#c7aeff);
    --cr-rule:light-dark(#dfe4ed,#414957);
    --markdown-line-height:1.74em;
    line-height:1.74;
    & :is(h1,h2,h3) {font-size:1.22em;line-height:1.45;font-weight:650;margin:1.35em 0 .56em}
    & :is(h1,h2) {font-size:1.34em}
    & :is(p,li) {line-height:1.74}
    & :is(table,th,td) {line-height:1.6}
    & :is(h1,h2,h3,h4,h5,h6) {line-height:1.45}
    & :is(h4,h5,h6) {font-weight:650;font-size:1.08em}
    & p {margin:.65em 0}
    & li+li {margin-top:.55em}
    & ol>li::marker {color:var(--cr-blue);font-weight:650}
    & blockquote:has([data-cr-mark="blue"]) {border:0;border-inline-start:3px solid #5285dc;border-radius:.55em;padding:.88em 1.1em;margin:0 0 1.1em}
    & blockquote:has([data-cr-mark="blue"]) p {margin:0}
    & [data-cr-mark=blue] {color:var(--cr-blue);font-size:1.1em}
    & [data-cr-mark=ok] {color:var(--cr-ok)}
    & [data-cr-mark=error] {color:var(--cr-error)}
    & [data-cr-mark=warn] {color:var(--cr-warn)}
    & [data-cr-mark=pick] {color:var(--cr-pick)}
    & code:not(pre *,button *,[data-code-block] *,[data-code-block-source] *,[data-language]) {font: .91em ui-monospace,Menlo,monospace;background:light-dark(#eff1f5,#323843);border-radius:5px;padding:.15em .38em;overflow-wrap:anywhere}
    & :is(td,th) {padding:.52em .8em;border-bottom:1px solid var(--cr-rule);text-align:start}
    & th {background:light-dark(#f3f6fa,#2b3039);font-weight:600}
  }
  html[data-cp-prism] ${root} {
    & [data-code-block-source] code[data-language="text"] {
      font-size:var(--cp-size);line-height:1.55;font-family:var(--cp-code);
    }
    & :is(p,li,ol,ul,table,td,th,blockquote):not(pre *,code *,button *,[contenteditable=true] *) {
      font-size:var(--cp-size)!important;
    }
    & :is(h1,h2) {font-size:calc(var(--cp-size) * 1.34)!important}
    & h3 {font-size:calc(var(--cp-size) * 1.22)!important}
    & :is(h4,h5,h6) {font-size:calc(var(--cp-size) * 1.08)!important}
  }
  ${root} > p[data-cr-lead] {
    border-inline-start:3px solid #5285dc;border-radius:.55em;padding:.8em 1em;
    background-color:light-dark(#edf4ff,#233650);
  }
  @layer base {
    ${root} blockquote:has([data-cr-mark="blue"]) {background-color:light-dark(#edf4ff,#233650) !important}
  }
  html.dark ${root}, html[data-theme=dark] ${root} {color-scheme:dark}
  html.light ${root}, html[data-theme=light] ${root} {color-scheme:light}
  `)
  if (!sheet.cssRules.length) throw Error('样式解析失败')
  const colors = {'🔵':'blue','🟢':'ok','🔴':'error','🟠':'warn','🟣':'pick'}
  // Infer only existing emphasis. Never rewrite Markdown, links or message text.
  function meaning(text) {
    if (/[?？]/.test(text)) return
    if (/^(?:风险|错误|失败|已失败|阻塞|严重问题|存在风险|未通过|验证失败|测试失败)/.test(text)) return 'error'
    if (/^(?:注意|提醒|待确认|尚未|未经验证|未验证|暂缓|建议暂缓|暂不建议|未完成|未实测|未执行)/.test(text)) return 'warn'
    if (/^(?:推荐|建议采用|建议将|优先选择|首选方案)/.test(text)) return 'pick'
    if (/^(?:已完成|已修复|已通过|验证通过|测试通过|已验证|已生效)(?:[，。！、：:\s]|$)/.test(text)) return 'ok'
    if (/^(?:核心结论|结论|关键结论|总体判断|关键变化|重点调整)(?:[：:\s，。]|$)/.test(text)) return 'blue'
  }
  function scan(el) {
    const lead=el.firstElementChild
    for (const p of el.querySelectorAll('[data-cr-lead]')) p.removeAttribute('data-cr-lead')
    const intro=lead?.matches('p') && lead.textContent.length<=200 && !/[?？]/.test(lead.textContent)
    const first=intro && lead.querySelector('strong')

    for (const strong of el.querySelectorAll('strong')) {
      let before = strong.previousSibling
      while (before?.nodeType === 3 && !before.data.trim()) before = before.previousSibling
      const prefix = before?.nodeType === 3 ? before.data : before?.matches?.('span') ? before.textContent : ''
      const marker = strong.textContent.trim().match(/^[🔵🟢🔴🟠🟣]/u)?.[0]
        || prefix.trim().match(/[🔵🟢🔴🟠🟣]$/u)?.[0]
      const label=strong.textContent.trim()
      const context=strong===first && (meaning(lead.textContent.trim()) ||
        (/重点调整了?$/.test(prefix.trim()) ? 'blue' : undefined))
      const kind=colors[marker] || meaning(label) || context
      if (kind && !strong.closest('pre,code,button,a,[contenteditable=true]')) {
        strong.dataset.crMark=kind
        if (strong===first && kind==='blue') lead.setAttribute('data-cr-lead','')
      }
      else strong.removeAttribute('data-cr-mark')
    }
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets,sheet]
  document.querySelectorAll(root).forEach(scan)
  const observer = new MutationObserver(records => {
    const changed = new Set()
    for (const record of records) {
      const node = record.target.nodeType === 1 ? record.target : record.target.parentElement
      const block = node?.closest(root)
      if (block) changed.add(block)
      else for (const el of record.type === 'attributes' ? [node] : record.addedNodes) {
        if (el?.nodeType !== 1) continue
        if (el.matches(root)) changed.add(el)
        el.querySelectorAll(root).forEach(item => changed.add(item))
      }
    }
    changed.forEach(scan)
  })
  const body = document.body
  observer.observe(body,{subtree:true,childList:true,characterData:true,attributeFilter:['data-local-conversation-final-assistant','data-markdown-text-style','data-markdown-text-tone']})
  window[key] = {healthy(){
    const sample = document.querySelector(root)
    return document.body === body && document.adoptedStyleSheets.includes(sheet)
      && !sheet.disabled && sheet.cssRules.length > 0
      && !!sample && !!getComputedStyle(sample).getPropertyValue('--cr-blue')
  },stop(){
    observer.disconnect()
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet)
    document.querySelectorAll('[data-cr-lead]').forEach(el => el.removeAttribute('data-cr-lead'))
    document.querySelectorAll('[data-cr-mark]').forEach(el => el.removeAttribute('data-cr-mark'))
    delete window[key]
  }}
  if (!window[key].healthy()) {
    window[key].stop()
    throw Error('正文样式未生效，已撤销')
  }
  return '已启用重点增强'
})
