import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer,request} from 'node:http'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,copyFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {voiceRelay} from '../scripts/voice-relay.mjs'

const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const session='00000000-0000-4000-8000-000000000001'
const call='rtc_u2_fixture',path='/v1/live/'+call
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'luma-voice-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const auth=join(root,'auth.json')
  writeFileSync(auth,JSON.stringify({auth_mode:'chatgpt',tokens:{account_id:'account',access_token:'account-token'}}))
  return {root,auth}
}
async function listen(t,server){
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(()=>server.close())
  return 'http://127.0.0.1:'+server.address().port
}
function accept(req,socket){
  const hash=createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
  socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: '+hash+'\r\n\r\n')
}
test('语音转发只接收指定通话，替换凭据，双向透传，退出后拒绝连接',{timeout:6000},async t=>{
  const {root,auth}=fixture(t)
  const target=createServer(),url=await listen(t,target)
  let calls=0
  target.on('upgrade',(req,socket)=>{
    calls++;assert.equal(req.headers.authorization,'Bearer account-token')
    assert.equal(req.headers['chatgpt-account-id'],'account')
    assert.ok(!JSON.stringify(req.headers).includes('third-key'))
    accept(req,socket);socket.pipe(socket)
  })
  const base=await listen(t,voiceRelay(root,'third-key',(dest,opts)=>{
    assert.equal(dest,'https://api.openai.com'+path);return request(url+path,opts)
  }))
  function open(route=path,key='third-key',sessionId=call){
    const req=request(base+route,{headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13',
      'Sec-WebSocket-Key':'AAAAAAAAAAAAAAAAAAAAAA==',Authorization:'Bearer '+key,'x-session-id':sessionId,'x-extra':'third-key'}})
    const ready=once(req,'upgrade');req.end();return ready
  }
  await assert.rejects(open('/v1/responses'));await assert.rejects(open(path,'wrong'))
  await assert.rejects(open(path,'third-key','invalid'))
  const [,socket]=await open();t.after(()=>socket.destroy())
  socket.write('voice');assert.equal(String((await once(socket,'data'))[0]),'voice');socket.destroy()
  rmSync(auth);await assert.rejects(open());assert.equal(calls,1)
})

test('真实 app-server 使用第三方供应商，v3 通话经本机转发连续启停两次，退出后释放端口',{skip:!existsSync(cli),timeout:15000},async t=>{
  const {root}=fixture(t)
  const previous=process.env.CODEX_HOME
  process.env.CODEX_HOME=root
  t.after(()=>{if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous})
  const {selectRoute,routeForm}=await import('../scripts/route-profiles.mjs')
  const {runningRoute}=await import('../scripts/dev-route.mjs')
  const route=selectRoute('save',routeForm(root).version,{url:'https://example.invalid/v1',key:'third-key',model:'gpt-5.5',ids:['gpt-5.5']},root)
  const target=createServer(),url=await listen(t,target)
  // Run a private copy with only the upstream HTTPS transport replaced by a loopback fixture.
  copyFileSync('scripts/managed-codex',join(root,'managed-codex'))
  const source=readFileSync('scripts/voice-relay.mjs','utf8').replace("import {request} from 'node:https'",`import {request as local} from 'node:http'
    const request=(dest,opts)=>local('${url}'+new URL(dest).pathname,opts)`)
  writeFileSync(join(root,'voice-relay.mjs'),source)
  const wrapper=readFileSync('scripts/managed-codex','utf8').replaceAll('${0:A:h}/route-profiles.mjs',process.cwd()+'/scripts/route-profiles.mjs')
  writeFileSync(join(root,'managed-codex'),wrapper)
  const p=spawn(join(root,'managed-codex'),['app-server','--stdio'],{cwd:root,env:{HOME:root,CODEX_HOME:root,PATH:process.env.PATH,LUMA_ACCOUNT_READY:'1',LUMA_ROUTE_ID:route.id,HTTPS_PROXY:'http://127.0.0.1:1'}})
  t.after(()=>p.kill());p.stderr.resume()
  const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  const events=[]
  let id=0
  async function rpc(method,params){
    p.stdin.write(JSON.stringify({id:++id,method,params})+'\n')
    for(;;){const {value,done}=await lines.next();assert.ok(!done);const m=JSON.parse(value);if(m.method)events.push(m.method);if(m.id===id){assert.ok(!m.error,JSON.stringify(m.error));return m.result}}
  }
  await rpc('initialize',{clientInfo:{name:'luma_test',version:'1'},capabilities:{experimentalApi:true}})
  const {config}=await rpc('config/read',{includeLayers:false})
  assert.equal(config.openai_base_url,'file:///dev/null')
  assert.equal(config.model_provider,route.provider)
  assert.equal(config.model_providers[route.provider].base_url,route.url)
  assert.equal(runningRoute(p.pid)?.id,route.id)
  const {thread}=await rpc('thread/start',{cwd:root,ephemeral:true})
  for(const realtimeSessionId of [session,'00000000-0000-4000-8000-000000000002']){
    events.length=0
    const upgraded=once(target,'upgrade')
    await rpc('thread/realtime/start',{threadId:thread.id,realtimeSessionId,version:'v3',outputModality:'audio',transport:{type:'existingCall',callId:call}})
    const [req,socket]=await upgraded
    t.after(()=>socket.destroy())
    assert.equal(req.headers['x-session-id'],realtimeSessionId)
    assert.equal(req.url,path);assert.equal(req.headers.authorization,'Bearer account-token')
    accept(req,socket)
    const ended=once(socket,'end')
    socket.resume()
    async function waitFor(method){
      while(!events.includes(method)){
        const {value,done}=await lines.next();assert.ok(!done)
        const msg=JSON.parse(value)
        if(msg.method==='thread/realtime/error')throw Error(msg.params.message)
        events.push(msg.method)
      }
    }
    await waitFor('thread/realtime/started')
    await rpc('thread/realtime/stop',{threadId:thread.id})
    await waitFor('thread/realtime/closed')
    await ended
    socket.end()
    assert.equal((await rpc('config/read',{includeLayers:false})).config.model_provider,route.provider)
  }
  const done=once(p,'close');p.kill();await done
  await assert.rejects(fetch(config.experimental_realtime_ws_base_url),e=>e.cause?.code==='ECONNREFUSED')
})

test('桌面短暂停读时服务仍能完整回传大消息和后续语音状态',{skip:!existsSync('/usr/bin/python3'),timeout:10000},async t=>{
  const {root}=fixture(t)
  // Simulate a desktop socket with a short send timeout. The CLI stops its
  // stdout writer permanently on EAGAIN, even if stdin remains connected.
  const writer=join(root,'writer')
  writeFileSync(writer,`#!/usr/bin/python3
import os
for i in range(256):
    data=b'x'*8192
    while data: data=data[os.write(1,data):]
os.write(1,b'closed\\nstarted\\n')
`,{mode:0o700})
  const p=spawn('/usr/bin/python3',['-c',`import os,socket,struct,sys
s=socket.socket(fileno=1)
s.setsockopt(socket.SOL_SOCKET,socket.SO_SNDTIMEO,struct.pack('ll',0,20000))
os.execv(sys.argv[1],sys.argv[1:])`,process.execPath,'scripts/voice-relay.mjs',writer,root,'HOME'])
  t.after(()=>p.kill())
  const done=once(p,'close'),chunks=[],errors=[]
  p.stderr.on('data',b=>errors.push(b))
  await once(p.stdout,'readable')
  await new Promise(resolve=>setTimeout(resolve,180))
  for await(const chunk of p.stdout)chunks.push(chunk)
  assert.equal((await done)[0],0,Buffer.concat(errors).toString())
  assert.deepEqual(Buffer.concat(chunks),Buffer.concat([Buffer.alloc(256*8192,120),Buffer.from('closed\nstarted\n')]))
})
