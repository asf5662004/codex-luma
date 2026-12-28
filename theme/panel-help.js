function panelHelp(id,label,content){
  return `<button type="button" class="panel-info" aria-label="${label}说明" aria-describedby="${id}" aria-expanded="false"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="M8 7.5v3.6" stroke-linecap="round"/><circle cx="8" cy="4.9" r=".85" fill="currentColor" stroke="none"/></svg></button><div class="panel-tip" role="tooltip" id="${id}" popover="manual">${content}</div>`
}
// One controller for the drawer, including settings mounted after the panel opens.
function mountPanelHelp(content,signal){
  let active,pinned=false,timer
  function hide(){
    clearTimeout(timer)
    if(!active)return false
    active.setAttribute('aria-expanded','false')
    const tip=active.nextElementSibling
    if(tip?.matches(':popover-open'))tip.hidePopover()
    active=null;pinned=false
    return true
  }
  function show(button){
    clearTimeout(timer)
    if(active===button||!button.offsetWidth)return
    hide()
    active=button
    const tip=button.nextElementSibling,rect=button.getBoundingClientRect()
    tip.showPopover()
    button.setAttribute('aria-expanded','true')
    const left=button.closest('article,#reset-calendar').getBoundingClientRect().left
    tip.style.left=Math.max(8,Math.min(left,innerWidth-tip.offsetWidth-8))+'px'
    const top=rect.bottom+tip.offsetHeight+14<innerHeight?rect.bottom+6:rect.top-tip.offsetHeight-6
    tip.style.top=Math.max(8,Math.min(top,innerHeight-tip.offsetHeight-8))+'px'
  }
  const trigger=e=>e.target.closest('.panel-info')
  content.addEventListener('pointerover',e=>{
    if(e.pointerType==='touch'||pinned)return
    const button=trigger(e)
    if(button)show(button)
    else if(e.target.closest('.panel-tip'))clearTimeout(timer)
  },{signal})
  content.addEventListener('pointerout',e=>{
    if(!active||pinned||!e.target.closest('.panel-info,.panel-tip'))return
    clearTimeout(timer);timer=setTimeout(hide,150)
  },{signal})
  content.addEventListener('focus',e=>{const button=trigger(e);if(button)show(button)},{capture:true,signal})
  content.addEventListener('blur',e=>{if(active===e.target)hide()},{capture:true,signal})
  content.addEventListener('click',e=>{
    const button=trigger(e)
    if(!button)return
    if(active===button&&pinned)return hide()
    show(button);pinned=true
  },{signal})
  document.addEventListener('pointerdown',e=>{
    if(active&&!e.composedPath().includes(active)&&!e.composedPath().includes(active.nextElementSibling))hide()
  },{capture:true,signal})
  content.addEventListener('scroll',hide,{signal})
  window.addEventListener('resize',hide,{signal})
  signal.addEventListener('abort',hide,{once:true})
  return hide
}

// Chromium revisits each native <details> shadow tree on viewport changes,
// even inside the hidden drawer. Keep the disclosure in the panel's own tree.
function mountFold(group){
  const title=group.firstElementChild
  const trigger=title.querySelector('.panel-info')?title.firstElementChild:title
  group.setAttribute('data-fold','')
  trigger.setAttribute('role','button')
  trigger.tabIndex=0
  trigger.setAttribute('aria-expanded',String(group.hasAttribute('open')))
  Object.defineProperty(group,'open',{
    get(){return group.hasAttribute('open')},
    set(value){
      if(group.open===value)return
      group.toggleAttribute('open',value)
      trigger.setAttribute('aria-expanded',String(value))
      group.dispatchEvent(new Event('toggle'))
    }
  })
  title.onclick=e=>{
    if(!e.target.closest('.panel-info,.panel-tip'))group.open=!group.open
  }
  trigger.onkeydown=e=>{
    if(e.key!=='Enter'&&e.key!==' ')return
    e.preventDefault()
    if(!e.repeat)trigger.click()
  }
}
