import {owner} from './runtime.mjs'
import {classifyCodexTarget} from './vendor/target.mjs'

export async function connect(port,pid) {
  const host='127.0.0.1:'+port
  const res=await fetch('http://'+host+'/json/list',{redirect:'error',signal:AbortSignal.timeout(3000)})
  if(!res.ok)throw Error('无法读取调试页面列表')
  const pages=(await res.json()).filter(p=>classifyCodexTarget(p)==='main')
  if(pages.length!==1)throw Error('等待唯一的 Codex 主窗口，当前匹配 '+pages.length+' 个')
  const page=pages[0]
  if(!/^[a-z0-9_-]+$/i.test(page.id)||page.webSocketDebuggerUrl!=='ws://'+host+'/devtools/page/'+page.id) throw Error('调试地址不匹配，已停止')
  if(owner(port)!==pid)throw Error('调试进程发生变化')
  const socket=new WebSocket(page.webSocketDebuggerUrl)
  const pending=new Map()
  let seq=0
  const connection={
    closed:false,
    close(){socket.close()},
    send(method,params={}){
      return new Promise((resolve,reject)=>{
        if(socket.readyState!==1)return reject(Error('调试连接已断开'))
        const id=++seq
        const timer=setTimeout(()=>{pending.delete(id); reject(Error('调试响应超时'))},4000)
        pending.set(id,{resolve,reject,timer})
        socket.send(JSON.stringify({id,method,params}))
      })
    },
    async evaluate(code){
      const expression='(()=>{if(location.href!=="app://-/index.html"&&location.href!=="app://-/index.html?restoreLastRoute=1")throw Error("页面已切换");return '+code+'})()'
      const data=await connection.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})
      if(data.exceptionDetails)throw Error(data.exceptionDetails.exception?.description?.split('\n')[0]||'客户端执行失败')
      if(typeof data.result?.value!=='string')throw Error('未收到预期结果')
      return data.result.value
    }
  }
  socket.onmessage=({data})=>{
    let msg
    try{msg=JSON.parse(data)}catch{return}
    if(msg.method==='Runtime.bindingCalled')connection.onBinding?.(msg.params)
    if(msg.method==='Page.loadEventFired')connection.wake?.()
    const request=pending.get(msg.id)
    if(!request)return
    pending.delete(msg.id)
    clearTimeout(request.timer)
    if(msg.error)request.reject(Error('客户端不支持此操作'))
    else request.resolve(msg.result)
  }
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{socket.close();reject(Error('连接超时'))},3000)
    socket.onopen=()=>{clearTimeout(timer);resolve()}
    socket.onerror=socket.onclose=()=>{
      clearTimeout(timer)
      connection.closed=true
      const err=Error('调试连接中断')
      reject(err)
      for(const request of pending.values()){clearTimeout(request.timer);request.reject(err)}
      pending.clear()
      connection.wake?.()
    }
  })
  return connection
}
