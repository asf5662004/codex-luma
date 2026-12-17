// Use only the identity returned by the launch request we own.
// NSWorkspace notification fields alone cannot prove a plain Dock launch.
export function startupDecision({mode,existing,busy,exempt,instances,enhanced,ownedLaunch}){
  if(!['auto','ask'].includes(mode)||existing||busy||exempt||instances!==1)return 'keep'
  if(enhanced)return 'keep'
  return mode==='auto'&&ownedLaunch?'switch':'ask'
}

export async function switchOnce(client,actions){
  const decision=startupDecision(client)
  if(decision==='keep')return 'keep'
  if(decision==='ask'&&!await actions.confirm())return 'keep'
  if(!actions.sameInstance())return 'changed'
  await actions.quit()
  if(!actions.empty())return 'changed'
  await actions.start()
  return 'started'
}
