// Codex Luma, GPL-3.0-only.
function attachThreadWidth(opt,save,signal){
  const root=document.documentElement
  const button=document.createElement('button')
  if(typeof watchLanguage==='function')watchLanguage(button,signal)
  button.type='button'
  button.id='cp-thread-width'
  button.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5v14M22 5v14"/><path/></svg>'
  button.addEventListener('click',()=>save('wideThread',!opt.wideThread),{signal})
  signal.addEventListener('abort',()=>{
    button.remove()
    root.removeAttribute('data-cp-wide-thread')
  },{once:true})

  function place(){
    if(signal.aborted)return
    const first=[...document.querySelectorAll('[data-app-shell-header-toolbar] [data-control-group] .conversation-header-control')]
      .find(el=>el.id!==button.id&&el.clientWidth)
    if(!first){button.remove();return}
    if(button.nextElementSibling!==first){
      button.className=first.className
      first.before(button)
    }
  }
  function reflect(){
    const wide=opt.wideThread
    button.title=button.ariaLabel=wide?'切换至窄屏':'切换至宽屏'
    button.querySelector('path:last-child').setAttribute('d',wide?
      'M5 9l3 3-3 3m14-6-3 3 3 3M5 12h3m8 0h3':'M8 9l-3 3 3 3m8-6 3 3-3 3M5 12h14')
    if(wide===root.hasAttribute('data-cp-wide-thread'))return
    const scroll=[...document.querySelectorAll('.thread-scroll-container')].find(el=>el.clientHeight)
    const bottom=scroll&&scroll.scrollHeight-scroll.clientHeight-scroll.scrollTop<3
    const top=scroll?.getBoundingClientRect().top
    const anchor=!bottom&&scroll&&[...scroll.querySelectorAll('[data-content-search-turn-key]')]
      .find(el=>el.getBoundingClientRect().bottom>top+48)
    const y=anchor&&anchor.getBoundingClientRect().top
    root.toggleAttribute('data-cp-wide-thread',wide)
    if(bottom)scroll.scrollTo({top:scroll.scrollHeight,behavior:'instant'})
    else if(anchor)scroll.scrollBy({top:anchor.getBoundingClientRect().top-y,behavior:'instant'})
  }
  if(!signal.aborted)document.querySelectorAll('#cp-thread-width').forEach(el=>el.remove())
  place()
  return {place,reflect}
}
