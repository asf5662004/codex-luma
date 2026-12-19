(function reader(action, options) {
  const key = Symbol.for('local.codex.reading.v1')
  const root = ':is([data-local-conversation-final-assistant=true],[data-turn-transcript] [data-response-update-host]) ' +
    '[data-markdown-text-style=assistant-message]:not([data-markdown-text-tone=user-message],[data-markdown-text-tone=user-message] *,[data-conversation-role=user],[data-conversation-role=user] *,[data-user-message-bubble],[data-user-message-bubble] *)'
  if (action === 'selector') return root
  if (action === 'off') {
    window[key]?.stop()
    return '已恢复原样'
  }
  const count = document.querySelectorAll(root).length
  if (!count && action === 'check') throw Error('未找到助手正文，请打开已有回复的 Codex 对话，或检查版本兼容性')
  if (!CSS.supports('color', 'light-dark(black, white)')) throw Error('当前版本不支持明暗配色')
  if (action === 'check') {
    const marks = document.querySelectorAll(root + ' [data-cr-mark]').length + (window[key]?.rangeCount?.() || 0)
    return '匹配助手正文 ' + count + ' 处，' +
      (window[key]?.healthy?.() ? '阅读引擎已启用，重点标记 ' + marks + ' 处' : '排版未生效')
  }
  if (action === 'ensure') {
    if (window[key]?.healthy?.()) return '增强正常'
    action = 'on'
  }
  if (action !== 'on') throw Error('不支持的操作')
  window[key]?.stop()
  const {readLayout=true,readMeaning=true,readLead=true,readTable=true} =
    options ?? JSON.parse(localStorage.getItem('local-reader-prism-v1')||'{}')
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
  ${root} {
    --cr-blue:light-dark(#194f9e,#96c1ff);
    --cr-ok:light-dark(#086943,#74deb2);
    --cr-error:light-dark(#b32935,#ff949b);
    --cr-warn:light-dark(#955006,#ffbf73);
    --cr-pick:light-dark(#6941b2,#c7aeff);
    --cr-rule:light-dark(#dfe4ed,#414957);
    & td[data-cr-mark] {font-weight:600}
    ${['blue','ok','error','warn','pick'].map(kind=>`
      & [data-cr-mark="${kind}"] {color:var(--cr-${kind})}
      &::highlight(luma-${kind}), & *::highlight(luma-${kind}) {color:var(--cr-${kind});text-shadow:.25px 0 currentColor}
    `).join('')}
  }
  html[data-cp-prism] ${root} {font-size:var(--cp-size)!important;color-scheme:dark!important;text-shadow:none!important}
  html:is([data-cp-prism=crystal],[data-cp-prism=alabaster]) ${root} {color-scheme:light!important}
  ${readLayout ? `
  ${root} {
    --markdown-line-height:1.74em;
    line-height:1.74;
    & :is(h1,h2,h3) {color:var(--cr-blue);font-size:1.15em;line-height:1.45;font-weight:650;margin:1.35em 0 .56em}
    & h1 {font-size:1.4em}
    & h2 {font-size:1.28em}
    & :is(p,li) {line-height:1.74}
    & :is(table,th,td) {line-height:1.6}
    & :is(h1,h2,h3,h4,h5,h6) {line-height:1.45}
    & :is(h4,h5,h6) {font-weight:650;font-size:1.08em}
    & p {margin:.65em 0}
    & li+li {margin-top:.55em}
    & :is(ol,ul)>li::marker {color:var(--cr-blue);font-weight:650}
    & blockquote {border-inline-start:3px solid var(--cr-rule);padding:.5em 1em}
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
    & h1 {font-size:calc(var(--cp-size) * 1.4)!important}
    & h2 {font-size:calc(var(--cp-size) * 1.28)!important}
    & h3 {font-size:calc(var(--cp-size) * 1.15)!important}
    & :is(h4,h5,h6) {font-size:calc(var(--cp-size) * 1.08)!important}
  }
  ` : ''}
  /* Match the native layer: its important transparent background beats unlayered rules. */
  @layer components {
    ${readLayout ? `${root} blockquote {background-color:light-dark(#f6f8fb,#292d35)!important}` : ''}
    ${root} > [data-cr-lead] {background-color:light-dark(#edf4ff,#233650)!important}
  }
  ${root} > [data-cr-lead] {
    border:0;border-inline-start:3px solid #5285dc;border-radius:.55em;padding:.8em 1em;
  }
  ${root} > blockquote[data-cr-lead] p {margin:0}
  html.dark ${root}, html[data-theme=dark] ${root} {color-scheme:dark}
  html.light ${root}, html[data-theme=light] ${root} {color-scheme:light}
  `)
  if (!sheet.cssRules.length) throw Error('样式解析失败')
  const colors = {'🔵':'blue','🟢':'ok','🔴':'error','🟠':'warn','🟣':'pick'}
  const excluded='pre,code,a,button,[contenteditable]:not([contenteditable=false]),math,.katex,[data-code-block],[data-code-block-source],[data-diff],[data-conversation-role=user],[data-markdown-text-tone=user-message]'
  const rules=[
    ['blue',/^(?:核心结论|最终结论|结论|关键结论|总体判断|关键变化|重点调整)(?=[：:\s，。]|$)/],
    ['warn',/^(?:尚未完成|未完成|未验证|未经验证|待确认|未实测|未执行|未部署|暂未部署|暂缓|暂不建议|当前不建议|不建议|尚未|注意|提醒)/],
    ['error',/^(?:存在风险|严重问题|风险|错误|执行失败|验证失败|测试失败|已失败|未通过|失败|阻塞)/],
    ['pick',/^(?:推荐方案|建议采用|建议将|优先选择|首选方案|推荐)/],
    ['ok',/^(?:已完成|已修复|已通过|验证通过|测试通过|已验证|已生效)/]
  ]
  function meaning(text) {
    if (/[?？]|^(?:测试通过率|验证通过率|失败率|风险评估|已完成率)/.test(text)) return
    for(const [kind,re] of rules){
      const match=text.match(re)
      if(match)return {kind,length:match[0].length}
    }
  }
  function resultKind(text){
    const passed=text.match(/^(?:(\d+)\s*\/\s*\1\s*)?(?:通过|已通过|验证通过|测试通过)$/u)
    if(passed && (!passed[1] || Number(passed[1])>0))return 'ok'
    if(/^(?:失败|未通过|验证失败|测试失败)$/.test(text))return 'error'
    if(/^(?:未验证|待确认|未执行|未测试)$/.test(text))return 'warn'
  }
  // Use browser highlight ranges so React retains ownership of every text node.
  const highlights=new Map()
  const ranges=new Map()
  if(readMeaning && CSS.highlights){
    for(const kind of Object.values(colors)){
      const group=new Highlight()
      CSS.highlights.set('luma-'+kind,group)
      highlights.set(kind,group)
    }
  }
  function clearRanges(el){
    for(const [group,range] of ranges.get(el)||[])group.delete(range)
    ranges.delete(el)
  }
  function mark(el,node,match){
    const group=highlights.get(match.kind)
    if(!group)return
    const start=node.data.length-node.data.trimStart().length
    const range=new Range()
    range.setStart(node,start)
    range.setEnd(node,start+match.length)
    group.add(range)
    if(!ranges.has(el))ranges.set(el,[])
    ranges.get(el).push([group,range])
  }
  // Codex wraps plain text in spans, including inside strong and list items.
  function firstText(block){
    let node=block.firstChild
    while(node){
      if(node.nodeType===3 && node.data.trim())return node
      if(node.nodeType===1){
        if(!node.matches('span') || node.matches(excluded))return
        node=node.firstChild
      }else node=node.nextSibling
    }
  }
  function clearMarks(el){
    clearRanges(el)
    for(const n of el.querySelectorAll('[data-cr-lead]'))n.removeAttribute('data-cr-lead')
    for(const n of el.querySelectorAll('[data-cr-mark]'))n.removeAttribute('data-cr-mark')
  }
  function scan(el){
    clearMarks(el)
    if(!el.isConnected || !el.matches(root) || el.closest(excluded))return
    if(readTable)for(const cell of el.querySelectorAll('td')){
      if(cell.closest(excluded)||cell.querySelector(excluded))continue
      const kind=resultKind(cell.textContent.trim())
      if(kind)cell.dataset.crMark=kind
    }
    if(!readMeaning && !readLead)return
    const lead=el.firstElementChild
    const intro=lead?.matches('p,blockquote') && lead.textContent.length<=200 && !/[?？]/.test(lead.textContent)
    let leadKind=intro && meaning(lead.textContent.trim())?.kind
    for(const strong of el.querySelectorAll('strong')){
      if(strong.closest(excluded)||strong.querySelector(excluded))continue
      let before=strong.previousSibling
      while(before?.nodeType===3 && !before.data.trim())before=before.previousSibling
      const prefix=before?.nodeType===3?before.data:before?.matches?.('span')?before.textContent:''
      const label=strong.textContent.trim()
      const marker=label.match(/^[🔵🟢🔴🟠🟣]/u)?.[0] || prefix.trim().match(/[🔵🟢🔴🟠🟣]$/u)?.[0]
      const explicit=colors[marker]
      if(intro && strong===lead.querySelector('strong') && explicit && lead.textContent.trim().startsWith(marker))leadKind=explicit
      if(!readMeaning || (strong.closest('td,th') && !explicit))continue
      if(explicit){strong.dataset.crMark=explicit;continue}
      const block=strong.closest('p,li,blockquote')
      if(block && (/[?？]/.test(block.textContent)||/(?:如果|是否|假如|若|未|没有|并非)\s*$/.test(prefix)))continue
      const match=meaning(label)
      if(!match)continue
      if(match.length===label.length)strong.dataset.crMark=match.kind
      else {
        const node=firstText(strong)
        if(node && node.data.trimStart().length>=match.length)mark(el,node,match)
      }
    }
    if(readLead && leadKind==='blue' && !lead.closest(excluded) && !lead.firstElementChild?.matches(excluded))lead.dataset.crLead=''
    if(!readMeaning)return
    for(const block of el.querySelectorAll('p,li,blockquote')){
      if(block.closest(excluded+',td,th'))continue
      const node=firstText(block)
      if(!node || /[?？]/.test(block.textContent))continue
      const match=meaning(node.data.trimStart())
      if(match)mark(el,node,match)
    }
  }
  document.adoptedStyleSheets = [...document.adoptedStyleSheets,sheet]
  document.querySelectorAll(root).forEach(scan)
  const observer = new MutationObserver(records => {
    const changed = new Set()
    for (const record of records) {
      const node = record.target.nodeType === 1 ? record.target : record.target.parentElement
      if(record.type==='attributes' && !node.closest(root) && !node.querySelector(root)){
        clearMarks(node)
        for(const n of node.querySelectorAll('[data-markdown-text-style]'))clearRanges(n)
      }
      const block = node?.closest(root)
      if (block) changed.add(block)
      else for (const el of record.type === 'attributes' ? [node] : record.addedNodes) {
        if (el?.nodeType !== 1) continue
        if (el.matches(root)) changed.add(el)
        el.querySelectorAll(root).forEach(item => changed.add(item))
      }
    }
    if(records.some(r=>r.type==='attributes'||r.removedNodes.length)){
      for(const el of ranges.keys())if(!el.isConnected || !el.matches(root))clearRanges(el)
    }
    changed.forEach(scan)
  })
  const body = document.body
  observer.observe(body,{subtree:true,childList:true,characterData:true,attributeFilter:['data-local-conversation-final-assistant','data-markdown-text-style','data-markdown-text-tone','data-turn-transcript','data-response-update-host','data-conversation-role','data-user-message-bubble']})
  window[key] = {
    configure(opt){
      reader('on',opt)
    },
    rangeCount:()=>[...highlights.values()].reduce((n,g)=>n+g.size,0),
    healthy(){
      const sample = document.querySelector(root)
      return document.body === body && document.adoptedStyleSheets.includes(sheet)
        && !sheet.disabled && sheet.cssRules.length > 0
        && (!sample || !!getComputedStyle(sample).getPropertyValue('--cr-blue'))
    },
    stop(){
      observer.disconnect()
      for(const kind of highlights.keys())CSS.highlights.delete('luma-'+kind)
      ranges.clear()
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet)
      document.querySelectorAll('[data-cr-lead]').forEach(el => el.removeAttribute('data-cr-lead'))
      document.querySelectorAll('[data-cr-mark]').forEach(el => el.removeAttribute('data-cr-mark'))
      delete window[key]
    }
  }
  if (!window[key].healthy()) {
    window[key].stop()
    throw Error('正文样式未生效，已撤销')
  }
  return '已启用重点增强'
})
