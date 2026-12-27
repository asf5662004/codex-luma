function composerBlocker(editor){
  const box=editor?.isConnected&&editor.closest('[data-composer-surface-variant]')
  if(!box)return '输入框已切换，请重试。'
  if(box.querySelector('[aria-label*="移除附件"],[aria-label*="Remove attachment" i],[data-attachment-id],[data-file-chip],[data-testid*="attachment-preview"],[data-testid*="file-preview"]')||
    [...box.querySelectorAll('input[type=file]')].some(input=>input.files?.length))return '检测到附件，请移除附件后再优化。'
  if(box.querySelector('[aria-label*="移除引用"],[aria-label*="Remove reference" i]')||
    editor.querySelector('[contenteditable=false],[data-mention],[data-file-id],[data-node-view-wrapper]'))return '检测到引用或嵌入内容，请移除后再优化。'
  if(editor.querySelector(':not(p,br,span,strong,b,em,i,u,s,del,mark,code,a,pre,div,ol,ul,li,blockquote,h1,h2,h3,h4,h5,h6),[hidden],[aria-hidden=true]'))return '输入框含特殊内容，请粘贴为纯文本再优化。'
  return ''
}
function composerRow(editor){
  const main=editor?.closest('main')
  return main&&[...main.querySelectorAll('[data-response-update-thread]')].findLast(n=>n.offsetWidth)
}
function composerSnapshot(editor){
  if(composerBlocker(editor))return null
  // Formatted drafts can be read, but replacing them would discard formatting.
  const copyOnly=!!editor.querySelector(':not(p,br,span),span:not(:empty)[style]')||
    [...editor.childNodes].some(n=>n.nodeName!=='P')
  function inline(node){
    if(node.nodeType===3)return node.data
    if(node.nodeName==='BR')return node.classList.contains('ProseMirror-trailingBreak')?'':'\n'
    return [...node.childNodes].map(inline).join('')
  }
  // Chromium inserts a bare <br> in an empty paragraph before ProseMirror marks it.
  function paragraph(p){
    const line=inline(p)
    return line==='\n'&&p.querySelectorAll('br').length===1?'':line
  }
  const text=copyOnly?editor.innerText:[...editor.childNodes].map(paragraph).join('\n')
  const row=composerRow(editor)
  return {editor,text,copyOnly,thread:row?.dataset.responseUpdateThread,turn:row?.dataset.responseUpdateTurn,route:location.href}
}
function sameDraft(a,b){
  return !!a&&!!b&&a.editor===b.editor&&a.thread===b.thread&&a.turn===b.turn&&a.route===b.route&&a.text===b.text&&a.copyOnly===b.copyOnly
}
function writeDraft(snapshot,value){
  if(snapshot.copyOnly)return false
  const {editor}=snapshot
  if(!sameDraft(snapshot,composerSnapshot(editor)))return false
  editor.focus({preventScroll:true})
  if(!sameDraft(snapshot,composerSnapshot(editor)))return false
  const selection=getSelection(),range=document.createRange()
  range.selectNodeContents(editor)
  selection.removeAllRanges()
  selection.addRange(range)
  if(!document.execCommand('insertText',false,value))return false
  if(composerSnapshot(editor)?.text===value)return true
  // Undo only our synchronous insertion if the editor normalized it unexpectedly.
  if(document.activeElement===editor)document.execCommand('undo')
  return false
}
