// Run in the verified desktop page. Check structure only, never read login or conversation text.
export function surface(document,checkEngine=false){
  const visible=node=>!node.closest('[hidden],[inert],[aria-hidden="true"],[data-codex-inactive-chat-pane]')&&
    node.getClientRects().length>0&&node.checkVisibility({opacityProperty:true,visibilityProperty:true})
  const has=(root,selector)=>Array.from(root.querySelectorAll(selector)).some(visible)
  if(has(document,'[data-desktop-login-surface]'))return 'login'
  const main=Array.from(document.querySelectorAll('#root main[data-app-shell-main-surface]')).find(visible)
  if(main&&has(main,'[data-chatgpt-composer], [data-chatgpt-conversation-turn]'))return 'chatgpt'
  if(document.hidden)return 'background'
  if(!main||
    !has(main,'[data-codex-composer-root] [data-codex-composer="true"], [data-local-conversation-final-assistant="true"]'))return 'unknown'
  if(!checkEngine)return 'codex'
  const dock=document.getElementById('cp-dock')
  const world=document.getElementById('cp-world')
  if(!dock||dock.dataset.setup||!dock.shadowRoot?.querySelector('#prism')||!world?.dataset.readerPrism||
    !document.getElementById('cp-styles')?.sheet||!document.getElementById('cp-options')||
    !window[Symbol.for('local.codex.reading.v1')]?.healthy?.())return 'pending'
  return world.hidden?'reader':'enabled'
}
export const probe=`(${surface})(document)`
export const verifySurface=`(${surface})(document,true)`
