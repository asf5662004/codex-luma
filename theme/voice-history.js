// Rebuild only voice turns. Codex virtualizes the timeline and reuses turn containers.
function attachVoiceHistory(signal){
  const key=Symbol.for('local.luma.voiceHistory')
  const native='[data-transcript-key*="realtime-transcript:"]'
  const cards=new Map()
  function visible(){
    const main=document.querySelector('main [data-app-action-timeline-scroll]')
    if(!main||document.hidden)return []
    const rows=[...main.querySelectorAll('[data-content-search-turn-key]')]
    return rows.filter(row=>row.querySelector(native)||row.querySelector('[data-turn-transcript="live"]')||
      /^\[(STATUS|COMPLETE)\]/.test(row.querySelector('[data-markdown-text-style="assistant-message"]')?.textContent.trim()||''))
  }
  function thread(row){
    return row.querySelector('[data-response-update-thread]')?.dataset.responseUpdateThread||
      document.querySelector('[data-sidebar-active-conversation=true] [data-sidebar-archive-thread-id]')?.dataset.sidebarArchiveThreadId
  }
  function clear(row){
    cards.get(row)?.card.remove()
    cards.delete(row)
    row.querySelectorAll('[data-cp-voice-original]').forEach(n=>n.removeAttribute('data-cp-voice-original'))
  }
  // Keep the original, interactive Markdown in the disclosure. Copy only inert
  // formatting into the conversation, never embedded controls, URLs or HTML.
  function rich(node,parent){
    if(node.nodeType===3){parent.append(node.data);return}
    if(node.nodeType!==1||node.matches('button,svg,script,style,iframe,[aria-hidden=true],[hidden]'))return
    if(/^(H[1-6]|P|UL|OL|LI|STRONG|EM|B|I|DEL|BR|HR|PRE|CODE|BLOCKQUOTE|TABLE|THEAD|TBODY|TR|TH|TD)$/.test(node.tagName)){
      const child=document.createElement(node.localName)
      parent.append(child);parent=child
    }
    for(const child of node.childNodes)rich(child,parent)
  }
  function render(row,turn,items,closed){
    const box=row.querySelector('[data-turn-transcript]')
    if(!box||!items.some(item=>item.role))return
    const originals=[...box.querySelectorAll(native)]
    const markdown=new Map()
    for(const node of box.querySelectorAll('[data-history-message-id]')){
      const body=node.querySelector('[data-markdown-text-style="assistant-message"]')
      if(body)markdown.set(node.dataset.historyMessageId,body)
    }
    for(const node of box.querySelectorAll('[data-transcript-key]')){
      const body=node.querySelector('[data-markdown-text-style="assistant-message"]')
      if(!node.matches(native)&&body&&/^\[(STATUS|COMPLETE)\]/.test(body.textContent.trim()))originals.push(node)
    }
    const parts=items.map(item=>{
      if(!item.markdown)return item
      const body=markdown.get(item.markdown)
      return body&&!body.getClientRects().length?body:null
    })
    const stamp=JSON.stringify(parts.map(p=>p?.textContent??p))
    const prior=cards.get(row)
    if(prior?.card.isConnected&&prior.stamp===stamp&&prior.turn===turn&&originals.every(n=>n.hasAttribute('data-cp-voice-original'))){
      prior.closed=closed
      return
    }
    clear(row)
    const card=document.createElement('section')
    card.className='cp-voice-history'
    for(const part of parts){
      if(!part)continue
      const line=document.createElement('div')
      line.className='cp-voice-'+(part.role||'document')
      if(!part.nodeType){
        line.textContent=part.text.trim()
      }else{
        rich(part,line)
      }
      card.append(line)
    }
    originals.forEach(n=>n.setAttribute('data-cp-voice-original',''))
    labels(card)
    box.prepend(card)
    cards.set(row,{card,stamp,turn,items,closed})
  }
  function labels(card){
    const label=text=>typeof translateLuma==='function'?translateLuma(text):text
    card.setAttribute('aria-label',label('语音对话'))
    for(const line of card.querySelectorAll(':scope > .cp-voice-user,:scope > .cp-voice-assistant'))line.setAttribute('aria-label',label(line.classList.contains('cp-voice-user')?'你说':'助手回复'))
  }
  window.addEventListener('luma-language',()=>{for(const {card} of cards.values())labels(card)},{signal})
  window[key]={
    request(){
      for(const [row,entry] of cards)if(!row.isConnected||row.dataset.contentSearchTurnKey!==entry.turn)clear(row)
      const rows=visible()
      const id=rows.length&&thread(rows.at(-1))
      if(!id)return null
      const turns=[]
      for(const row of rows){
        if(thread(row)!==id)continue
        const prior=cards.get(row)
        if(prior?.closed)render(row,prior.turn,prior.items,true)
        else turns.push(row.dataset.contentSearchTurnKey)
      }
      return turns.length?{id,turns}:null
    },
    receive(id,groups){
      for(const row of visible()){
        if(thread(row)!==id)continue
        const group=groups.find(g=>g.turn===row.dataset.contentSearchTurnKey)
        if(group)render(row,group.turn,group.items,group.closed)
      }
    }
  }
  signal.addEventListener('abort',()=>{delete window[key];for(const row of cards.keys())clear(row)},{once:true})
}
