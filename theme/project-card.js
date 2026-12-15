// Codex Luma, 2026-12-15. Native sidebar project card positioning. GPL-3.0-only.
function attachProjectCards(signal) {
  const rowSelector='aside.app-shell-left-panel [data-app-action-sidebar-project-row][data-native-hover-card-trigger]'
  let hovered,entered=0,active
  const listen=(type,fn)=>document.addEventListener(type,fn,{capture:true,signal})
  listen('pointerover',event=>{
    const row=event.target.closest?.(rowSelector)
    if(row!==hovered){hovered=row;entered=performance.now()}
  })
  listen('pointerout',event=>{
    if(hovered?.contains(event.target)&&!hovered.contains(event.relatedTarget))hovered=null
  })
  function release(){
    if(!active)return
    const {card,controller,observer,show,leave}=active
    controller.abort()
    observer.disconnect()
    clearTimeout(show)
    clearTimeout(leave)
    delete card.dataset.crProject
    for(const key of ['x','y','width','height','bridge'])card.style.removeProperty('--cr-card-'+key)
    active=null
  }
  signal.addEventListener('abort',release,{once:true})
  listen('beforetoggle',event=>{
    if(event.newState!=='open'){
      if(event.target===active?.host)release()
      return
    }
    const row=event.source?.closest?.(rowSelector)
    const host=event.target,card=host.firstElementChild
    if(!row||!host.matches('[popover]')||!card?.matches('[data-placement][data-anchor-positioning]'))return
    release()
    const controller=new AbortController()
    const options={signal:controller.signal,capture:true}
    const sidebar=row.closest('aside.app-shell-left-panel')
    const set=(key,n)=>card.style.setProperty('--cr-card-'+key,Math.round(n)+'px')
    const position=()=>{
      if(!row.isConnected||!card.isConnected){release();return}
      const r=row.getBoundingClientRect(), edge=sidebar.getBoundingClientRect().right
      const minY=(document.querySelector('[data-app-shell-titlebar]')?.getBoundingClientRect().bottom||46)+8
      const maxY=innerHeight-8
      const x=Math.max(8,Math.min(edge+8,innerWidth-248))
      set('width',Math.min(336,innerWidth-x-8))
      set('height',Math.max(40,maxY-minY))
      set('x',x)
      set('bridge',Math.max(0,x-r.right)+1)
      const height=card.getBoundingClientRect().height
      set('y',Math.max(minY,Math.min(maxY-height,r.top+height>maxY?r.bottom-height:r.top)))
    }
    const observer=new ResizeObserver(position)
    const state=active={host,card,row,controller,observer}
    card.dataset.crProject='waiting'
    const delay=hovered===row?Math.max(0,400-(performance.now()-entered)):0
    const pointerOpen=hovered===row
    state.show=setTimeout(()=>{
      if(state!==active)return
      if(pointerOpen&&hovered!==row&&!row.contains(document.activeElement))return
      position()
      if(state===active&&host.matches(':popover-open'))card.dataset.crProject='shown'
    },delay)
    observer.observe(row);observer.observe(card);observer.observe(sidebar)
    window.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||e.isComposing||!host.matches(':popover-open'))return
      // Let the app release its component first, then close any remaining top layer.
      setTimeout(()=>{if(host.matches(':popover-open'))host.hidePopover()},0)
    },options)
    window.addEventListener('resize',position,options)
    sidebar.addEventListener('scroll',position,options)
    // The native component waits 100 ms after pointerout. Add 100 ms only for
    // an actual departure, preserving native clicks, keyboard and focus handling.
    document.addEventListener('pointerout',e=>{
      if(!e.isTrusted||e.pointerType!=='mouse'||e.buttons||card.dataset.crProject!=='shown')return
      const inside=node=>node instanceof Node&&(row.contains(node)||host.contains(node))
      if(!inside(e.target)||inside(e.relatedTarget)||!e.relatedTarget||e.relatedTarget.closest?.(rowSelector))return
      const from=e.target,to=e.relatedTarget
      e.stopPropagation()
      clearTimeout(state.leave)
      state.leave=setTimeout(()=>{
        if(active!==state||hovered===row||card.matches(':hover')||!from.isConnected)return
        from.dispatchEvent(new PointerEvent('pointerout',{bubbles:true,composed:true,pointerType:'mouse',relatedTarget:to,clientX:e.clientX,clientY:e.clientY}))
      },100)
    },options)
    const removed=new MutationObserver(()=>{if(!host.isConnected||!row.isConnected)release()})
    removed.observe(host.parentElement,{childList:true})
    controller.signal.addEventListener('abort',()=>removed.disconnect(),{once:true})
  })
}
