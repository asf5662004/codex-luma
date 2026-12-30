import {createServer} from 'node:https'
import {randomUUID} from 'node:crypto'
import {execFileSync,spawn} from 'node:child_process'
import {mkdirSync,writeFileSync,readdirSync,readFileSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'
import {zstdDecompressSync} from 'node:zlib'

const host='127.0.0.1',port=18765,model='demo-local-test',key='local-test-only-invalid'
export function createMock({cert,key:privateKey},log=console.log){
  const server=createServer({cert,key:privateKey,minVersion:'TLSv1.2',requestTimeout:15000},async(req,res)=>{
    const reject=status=>{log(`REJECT ${status}`);res.writeHead(status,{'Connection':'close'});res.end()}
    try{
      if(req.socket.remoteAddress!==host||req.headers.host!==`${host}:${port}`)return reject(403)
      if(req.headers.authorization!=='Bearer '+key)return reject(401)
      if(req.method==='GET'&&req.url==='/v1/models'){
        res.writeHead(200,{'Content-Type':'application/json'})
        res.end(JSON.stringify({object:'list',data:[{id:model,object:'model'}]}));log('MODELS 200 demo-local-test');return
      }
      if(req.method!=='POST'||req.url!=='/v1/responses')return reject(404)
      const limit=8*1024*1024,chunks=[];let length=0
      for await(const chunk of req){if((length+=chunk.length)>limit)return reject(413);chunks.push(chunk)}
      let body=Buffer.concat(chunks)
      if(req.headers['content-encoding']==='zstd')body=zstdDecompressSync(body,{maxOutputLength:limit})
      else if(![undefined,'identity'].includes(req.headers['content-encoding']))return reject(415)
      const data=JSON.parse(body)
      if(data?.model!==model||!data.input?.length)return reject(400)
      const id=randomUUID().replaceAll('-',''),response={id:'resp_'+id,object:'response',model,status:'in_progress',output:[]}
      const message={id:'msg_'+id,type:'message',role:'assistant',status:'completed',content:[{type:'output_text',text:'LOCAL_OK',annotations:[]}]}
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
      let sequence_number=0
      const event=(type,payload)=>res.write(`event: ${type}\ndata: ${JSON.stringify({type,sequence_number:sequence_number++,...payload})}\n\n`)
      event('response.created',{response})
      event('response.output_item.added',{output_index:0,item:{...message,content:[],status:'in_progress'}})
      event('response.output_text.delta',{item_id:message.id,output_index:0,content_index:0,delta:'LOCAL_OK'})
      event('response.output_item.done',{output_index:0,item:message})
      event('response.completed',{response:{...response,status:'completed',output:[message],usage:{input_tokens:10,output_tokens:2,total_tokens:12}}})
      res.end();log('RESPONSES 200 LOCAL_OK')
    }catch{if(!res.headersSent)reject(400);else res.destroy()}
  })
  server.on('tlsClientError',()=>log('TLS ERROR'))
  return server
}
export async function listen(tls,log){
  const server=createMock(tls,log)
  server.listen({host,port,exclusive:true});await once(server,'listening');return server
}
export function session(root){
  const id=randomUUID().replaceAll('-',''),dir=join(root,'mock-data',id)
  mkdirSync(join(root,'mock-data'),{recursive:true});mkdirSync(dir)
  for(const name of ['codex','desktop','workspace'])mkdirSync(join(dir,name))
  writeFileSync(join(dir,'codex','config.toml'),'cli_auth_credentials_store = "file"\n',{flag:'wx'})
  const env={LUMA_MOCK_SESSION:id,CODEX_HOME:join(dir,'codex'),CODEX_ELECTRON_USER_DATA_PATH:join(dir,'desktop')}
  for(const name of ['SystemRoot','SystemDrive','WINDIR','PATH','PATHEXT','ComSpec','TEMP','TMP','USERPROFILE','HOMEDRIVE','HOMEPATH','LOCALAPPDATA','APPDATA','ProgramData','ProgramFiles','ProgramFiles(x86)','ProgramW6432','CommonProgramFiles','CommonProgramFiles(x86)','USERNAME','USERDOMAIN','COMPUTERNAME','PROCESSOR_ARCHITECTURE','PSModulePath','PUBLIC']){
    if(process.env[name])env[name]=process.env[name]
  }
  return {id,dir,env}
}
async function run(){
  const root=import.meta.dirname,exe=join(root,'CodexLuma.exe'),{id,dir,env}=session(root)
  const tls=JSON.parse(execFileSync(exe,['--mock-issue'],{env,windowsHide:true,stdio:['ignore','pipe','ignore']}))
  const server=await listen(tls)
  writeFileSync(join(dir,'leaf.pem'),tls.cert,{flag:'wx'});writeFileSync(join(dir,'ca.pem'),tls.ca,{flag:'wx'})
  if(['--diagnose','--check'].includes(process.argv[2])){
    console.log('CHECK ONLY - no desktop')
    for(const name of Object.keys(process.env))if(!Object.hasOwn(env,name))delete process.env[name]
    Object.assign(process.env,env)
    const {check}=await import(process.argv[2]==='--diagnose'?'./diagnostic.mjs':'./check.mjs')
    const ok=await check({dir,env})
    server.close();server.closeAllConnections();process.exitCode=ok?0:1;return
  }
  console.log(`READY https://${host}:${port}/v1\nSESSION mock-data\\${id}\nKeep this window open. Press Ctrl+C to stop.`)
  setInterval(traceReader(dir),500)
  const launcher=spawn(exe,[],{env,cwd:join(dir,'workspace'),stdio:'ignore',windowsHide:false})
  await once(launcher,'spawn')
  launcher.on('exit',code=>console.log(`Luma exited (${code}). Close desktop, then Ctrl+C.`))
  process.once('SIGINT',()=>{server.close();server.closeAllConnections();process.exit(0)})
}
if(process.argv[1]&&import.meta.url.toLowerCase()===pathToFileURL(process.argv[1]).href.toLowerCase())run().catch(e=>{
  console.error(e.code==='EADDRINUSE'?'STOP: 127.0.0.1:18765 already in use.':'STOP: failed to start mock. Check files and write permissions.')
  process.exit(1)
})

export function traceReader(dir,log=console.log){
  const seen=new Map()
  return ()=>{
    try{
      for(const file of readdirSync(dir)){
        const match=/^bridge-(\d{1,10})-(RPC|PRINT|MAIN|OTHER)\.trace$/.exec(file)
        if(!match)continue
        const path=join(dir,file),stat=lstatSync(path)
        if(!stat.isFile()||stat.size>2048)continue
        const lines=readFileSync(path,'utf8').split('\n').slice(0,-1)
        for(const label of lines.slice(seen.get(file)??0)){
          if(/^(?:CLEANUP_)?(?:BEGIN|PROFILE|PREPARE|PLAN|SERVER|WAIT_OUTPUT|FIRST_OUTPUT|FORWARD|STREAM|TIMEOUT|EMPTY|(?:HELPER|EMPTY_EXIT|CHILD_EXIT|IO|ACCESS|ERROR)_-?\d{1,10})$/.test(label))log(`BRIDGE ${match[1]} ${match[2]} ${label}`)
        }
        seen.set(file,lines.length)
      }
    }catch{} // A trace can be locked briefly during append. Retry on the next poll.
  }
}
