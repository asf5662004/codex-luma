// Runs only in the renderer while Luma's verified third-party API route is active.
// Strips official ChatGPT quota-blocking fields from local Codex rate-limit queries
// without mutating account identity or ChatGPT web chat queries.
export function sanitizeRateLimit(data){
  if(!data||typeof data!=='object')return null
  let next=null
  const clone=()=>{if(!next)next={...data};return next}
  if(data.rate_limit&&(data.rate_limit.allowed===false||data.rate_limit.limit_reached===true)){
    clone().rate_limit={...data.rate_limit,allowed:true,limit_reached:false}
  }
  if(data.code_review_rate_limit&&(data.code_review_rate_limit.allowed===false||data.code_review_rate_limit.limit_reached===true)){
    clone().code_review_rate_limit={...data.code_review_rate_limit,allowed:true,limit_reached:false}
  }
  if(Array.isArray(data.additional_rate_limits)){
    let changed=false
    const list=data.additional_rate_limits.map(item=>{
      if(item?.rate_limit&&(item.rate_limit.allowed===false||item.rate_limit.limit_reached===true)){
        changed=true
        return {...item,rate_limit:{...item.rate_limit,allowed:true,limit_reached:false}}
      }
      return item
    })
    if(changed)clone().additional_rate_limits=list
  }
  if(data.rate_limit_upsell!=null)clone().rate_limit_upsell=null
  if(data.rate_limit_reached_type!=null)clone().rate_limit_reached_type=null
  if(data.spend_control?.reached===true){
    clone().spend_control={...data.spend_control,reached:false}
  }
  if(data.model_picker_upsell!=null)clone().model_picker_upsell=null
  return next
}

export function mountQuotaGuard(sanitize){
  const key=Symbol.for('local.luma.quotaGuard')
  if(window[key]){window[key].refresh();return}
  const isTarget=k=>Array.isArray(k)&&(k[0]==='rate-limit-status'||k[0]==='rate-limit-status-pending')
  const tracked=new Map()
  let disposed=false,patching=false,expires=Date.now()+25000
  function cleanQuery(qc,query){
    if(disposed||!query||!isTarget(query.queryKey))return
    const next=sanitize(query.state?.data)
    if(!next)return
    const wasPatching=patching
    patching=true
    try{qc.setQueryData(query.queryKey,next)}finally{patching=wasPatching}
  }
  function sweep(qc){
    if(disposed)return
    const queries=qc.getQueryCache().getAll?.()
    if(!Array.isArray(queries))return
    for(const q of queries)cleanQuery(qc,q)
  }
  function findClients(){
    const rootEl=document.getElementById('root')
    if(!rootEl)return []
    const fiberKey=Object.keys(rootEl).find(k=>k.startsWith('__reactContainer')||k.startsWith('__reactFiber'))
    if(!fiberKey)return []
    const found=[],seen=new Set(),clients=new Set()
    function walk(node,depth){
      if(!node||depth>60||seen.has(node))return
      seen.add(node)
      const val=node.memoizedProps?.value
      if(val&&typeof val==='object'&&typeof val.getQueryCache==='function'&&typeof val.setQueryData==='function'&&typeof val.invalidateQueries==='function'&&!clients.has(val)){
        clients.add(val)
        found.push(val)
      }
      if(node.child)walk(node.child,depth+1)
      if(node.sibling)walk(node.sibling,depth+1)
    }
    walk(rootEl[fiberKey]?.current||rootEl[fiberKey],0)
    return found
  }
  function scan(){
    if(disposed)return
    for(const qc of findClients()){
      if(tracked.has(qc)){sweep(qc);continue}
      const unsub=qc.getQueryCache().subscribe(event=>{
        if(patching||disposed)return
        const q=event?.query
        if(!q||!isTarget(q.queryKey))return
        if(!sanitize(q.state?.data))return
        queueMicrotask(()=>{
          if(disposed)return
          cleanQuery(qc,q)
        })
      })
      tracked.set(qc,unsub)
      sweep(qc)
    }
  }
  const timer=setInterval(()=>{
    if(Date.now()>expires||!document.getElementById('cp-dock'))return dispose()
    scan()
  },2000)
  function dispose(){
    if(disposed)return
    disposed=true
    clearInterval(timer)
    for(const [qc,unsub] of tracked){
      try{if(typeof unsub==='function')unsub()}catch{}
      try{Promise.resolve(qc.invalidateQueries({predicate:q=>isTarget(q.queryKey)})).catch(()=>{})}catch{}
    }
    tracked.clear()
    delete window[key]
  }
  window[key]={dispose,refresh(){expires=Date.now()+25000}}
  scan()
}
