import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {state} from '../paths.mjs'
import {connect} from '../connection.mjs'

export async function activity(rpc){
  const list=await rpc('thread/loaded/list',{limit:100})
  if(!Array.isArray(list?.data)||list.nextCursor||list.data.length>100)return 'unknown'
  const statuses=await Promise.all(list.data.map(async threadId=>{
    const result=await rpc('thread/read',{threadId,includeTurns:false})
    return result?.thread?.status?.type
  }))
  if(statuses.includes('active'))return 'busy'
  if(!statuses.every(s=>s==='idle'))return 'unknown'
  const again=await rpc('thread/loaded/list',{limit:100})
  return !again?.nextCursor&&JSON.stringify(again?.data)===JSON.stringify(list.data)?'idle':'unknown'
}

async function inspect(check){
  const draft=()=>[...document.querySelectorAll('main [data-composer-surface-variant]')].some(box=>box.querySelector('.ProseMirror')?.textContent.trim()||box.querySelector('[data-attachment-id],[data-file-chip]'))
  if(draft())return 'draft'
  const script=[...document.scripts].find(s=>/^app:\/\/-\/assets\/348410\.[\da-f]+\.js$/.test(s.src))
  const load=(await import(script.src)).__webpack_require__
  const service=load('J3me').appServices.appServer,request=load('YT6X').Y
  const pending=new Map()
  function receive({source,data}){
    if(source===window&&data?.hostId==='local'&&data.type==='mcp-response')
      pending.get(data.message?.id)?.(data.message.result)
  }
  window.addEventListener('message',receive)
  const rpc=(method,params)=>new Promise(resolve=>{
    const id=crypto.randomUUID()
    pending.set(id,resolve)
    request(service,{hostId:'local',request:{id,method,params},priority:'background',timeoutMs:2000}).catch(()=>resolve(null))
  })
  let timer
  try{
    const result=await Promise.race([check(rpc),new Promise(resolve=>{timer=setTimeout(()=>resolve('unknown'),2600)})])
    return draft()?'draft':result
  }finally{clearTimeout(timer);window.removeEventListener('message',receive)}
}

export async function taskStatus(pid){
  let c
  try{
    c=await connect(readFileSync(join(state,'.port'),'utf8').trim(),String(pid))
    return await c.evaluate('('+inspect+')('+activity+')')
  }catch{return 'unknown'}
  finally{c?.close()}
}
