import {spawn} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {request} from 'node:https'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

// Desktop creates the call itself. Only the v3 existingCall control socket needs
// authentication here. Never forward a provider's headers or accept a target URL.
export function voiceRelay(home,key,connect=request){
  const server=createServer((req,res)=>{res.writeHead(403,{Connection:'close'});res.end()})
  server.on('upgrade',(req,client,head)=>{
    const h=req.headers,id=req.url.match(/^\/v1\/live\/((?:rtc|live)_[A-Za-z0-9_-]{1,200})$/)?.[1]
    // Desktop supplies a separate realtimeSessionId. CLI defaults it to the call ID.
    const session=h['x-session-id']
    const validSession=session===id||/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(session)
    const fail=()=>client.destroy()
    client.on('error',fail)
    if(!id||req.method!=='GET'||h.upgrade?.toLowerCase()!=='websocket'||h.origin||
       h.authorization!=='Bearer '+key||!validSession||h['sec-websocket-version']!=='13'||
       !/^[A-Za-z0-9+/]{22}==$/.test(h['sec-websocket-key']))return fail()
    try{
      const auth=JSON.parse(readFileSync(join(home,'auth.json'),'utf8'))
      const {account_id,access_token}=auth.tokens??{}
      if(auth.auth_mode!=='chatgpt'||typeof access_token!=='string'||!access_token.trim()||
         typeof account_id!=='string'||!account_id.trim())return fail()
      const headers={Connection:'Upgrade',Upgrade:'websocket',Authorization:'Bearer '+access_token,
        'ChatGPT-Account-ID':account_id}
      for(const name of ['sec-websocket-key','sec-websocket-version','user-agent','originator','thread-id',
        'session-id','version','openai-alpha','x-session-id'])if(h[name])headers[name]=h[name]
      const upstream=connect('https://api.openai.com'+req.url,{headers,agent:false})
      client.once('close',()=>upstream.destroy())
      upstream.on('error',fail).on('response',res=>{res.destroy();fail()})
      upstream.setTimeout(15000,()=>upstream.destroy())
      upstream.on('upgrade',(res,socket,first)=>{
        if(client.destroyed||res.statusCode!==101||!res.headers['sec-websocket-accept']){socket.destroy();return fail()}
        socket.setTimeout(0)
        socket.on('error',fail).once('close',fail)
        client.once('close',()=>socket.destroy())
        client.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+res.headers['sec-websocket-accept']+'\r\n\r\n')
        if(first.length)client.write(first)
        if(head.length)socket.write(head)
        socket.pipe(client).pipe(socket)
      })
      upstream.end()
    }catch{fail()}
  })
  return server
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const [cli,home,credential,...args]=process.argv.slice(2)
  const key=process.env[credential]
  if(!key)process.exit(78)
  const server=voiceRelay(home,key)
  server.listen(0,'127.0.0.1',()=>{
    const base='http://127.0.0.1:'+server.address().port+'/v1'
    // Keep the provider credential on loopback even with a system HTTP proxy.
    const bypass=[process.env.NO_PROXY,process.env.no_proxy,'127.0.0.1'].filter(Boolean).join(',')
    const child=spawn(cli,['-c',`experimental_realtime_ws_base_url="${base}"`,...args],{stdio:['inherit','pipe','inherit'],
      env:{...process.env,NO_PROXY:bypass,no_proxy:bypass}})
    // Desktop can temporarily stop reading after hangup. A timed-out write to
    // its socket permanently stops the CLI's stdout task. Give the CLI a fresh
    // blocking pipe and let Node handle backpressure without parsing messages.
    child.stdout.pipe(process.stdout,{end:false})
    process.stdout.once('error',()=>{child.stdout.destroy();child.kill()})
    for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.on(signal,()=>child.kill(signal))
    child.once('error',()=>process.exit(78))
    child.once('close',(code,signal)=>{
      const finish=()=>process.exit(code??(signal==='SIGTERM'?0:1))
      if(process.stdout.destroyed)finish()
      else process.stdout.write('',finish)
    })
  })
}
