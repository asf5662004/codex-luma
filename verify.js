async function verify(reader){
  if(!location.href.startsWith('app://-/')) throw Error('页面已切换')
  const check=reader('check')
  const settings=JSON.parse(localStorage.getItem('local-reader-prism-v1')||'{}')
  const selector='[data-local-conversation-final-assistant="true"] [data-markdown-text-style="assistant-message"]:not([data-markdown-text-tone="user-message"])'
  const roots=[...document.querySelectorAll(selector)].filter(e=>e.getClientRects().length)
  if(!roots.length)throw Error('没有可见最终回复')
  const el=roots.at(-1)
  const size=()=>document.adoptedStyleSheets.length
  reader('off')
  const before=size(),line=getComputedStyle(el).lineHeight
  let probe
  try{
    reader('on')
    if(size()!==before+1 || !getComputedStyle(el).getPropertyValue('--cr-blue'))throw Error('样式未生效')
    const after=getComputedStyle(el).lineHeight
    const marks=roots.reduce((n,r)=>n+r.querySelectorAll('strong[data-cr-mark]').length,0)
    if(settings.readMeaning!==false && !marks && roots.some(r=>[...r.querySelectorAll('strong')].some(n=>/^[🔵🟢🔴🟠🟣]$/u.test(n.previousSibling?.textContent?.trim()))))throw Error('真实圆点未能匹配')
    const cells=roots.reduce((n,r)=>n+r.querySelectorAll('td[data-cr-mark]').length,0)
    const phrases=['blue','ok','warn','error','pick'].reduce((n,k)=>n+
      [...(CSS.highlights?.get('luma-'+k)||[])].filter(range=>roots.some(r=>r.contains(range.startContainer))).length,0)
    const colors=[...new Set(roots.flatMap(r=>[...r.querySelectorAll('[data-cr-mark]')].map(n=>n.dataset.crMark+' '+getComputedStyle(n).color)))]
    const box=roots.map(r=>r.querySelector('[data-cr-lead]')).find(Boolean)
    if(box && getComputedStyle(box).backgroundColor==='rgba(0, 0, 0, 0)')throw Error('结论背景仍然透明')
    const result='元素标记颜色 '+(colors.join('、')||'无匹配')+'，结论背景 '+(box?getComputedStyle(box).backgroundColor:'无匹配')
    probe=document.createElement('div')
    probe.hidden=true
    probe.dataset.localConversationFinalAssistant='true'
    const part=document.createElement('div'),bold=document.createElement('strong')
    part.dataset.markdownTextStyle='assistant-message'
    bold.textContent='示例'
    const dot=document.createElement('span')
    dot.textContent='🟢 '
    const plain=document.createElement('p'),table=document.createElement('table')
    plain.textContent='已完成检查'
    const cell=table.insertRow().insertCell()
    cell.textContent='23/23 通过'
    part.append(dot,bold,plain,table)
    probe.append(part)
    document.body.append(probe)
    await Promise.resolve()
    if(settings.readTable!==false && cell.dataset.crMark!=='ok')throw Error('表格状态识别失败')
    if(settings.readMeaning!==false && ![...CSS.highlights.get('luma-ok')].some(r=>r.startContainer===plain.firstChild))throw Error('普通文本识别失败')
    if(settings.readMeaning!==false && bold.dataset.crMark!=='ok')throw Error('新增节点识别失败')
    dot.firstChild.data='🔴 '
    await Promise.resolve()
    if(settings.readMeaning!==false && bold.dataset.crMark!=='error')throw Error('动态颜色切换失败')
    probe.remove()
    reader('off')
    if(size()!==before || el.querySelector('[data-cr-mark],[data-cr-lead]') || getComputedStyle(el).lineHeight!==line)throw Error('恢复验证未通过')
    reader('on')
    if(size()!==before+1||!getComputedStyle(el).getPropertyValue('--cr-blue'))throw Error('再次启用失败')
    return check+'，有布局的正文 '+roots.length+' 处，短语 '+phrases+' 处，加粗 '+marks+' 处，表格 '+cells+' 处。'+result+'。根节点行高 '+line+' → '+after+'。样式加载、已开启的样例检查、恢复、重新启用通过。未发送新消息。'
  }catch(e){reader('off');throw e}finally{probe?.remove()}
}
