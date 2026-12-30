// Run explicitly against the local desktop CLI. Never use a user's config or a remote model.
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {createServer} from 'node:http'
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
const cli=process.argv[2]||'/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const dir=mkdtempSync(join(tmpdir(),'luma-role-server-'))
let behavior='ok',hits=0
const server=createServer((req,res)=>{
  req.resume();hits++
  if(behavior==='fail'){res.writeHead(400,{'content-type':'application/json'});return res.end('{"error":{"message":"fixture"}}')}
  res.writeHead(200,{'content-type':'text/event-stream'})
  for(const type of ['response.created','response.completed']){
    res.write(`event: ${type}\ndata: ${JSON.stringify({type,response:{id:'r'+hits,status:type.split('.')[1],output:[]}})}\n\n`)
    if(behavior==='hang')return
    if(behavior==='partial'){
      res.write('event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"partial"}\n\n')
      break
    }
  }
  res.end()
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
writeFileSync(join(dir,'config.toml'),`model_provider="fixture"
model="fixture-model"
[model_providers.fixture]
name="fixture"
base_url="http://127.0.0.1:${server.address().port}/v1"
wire_api="responses"
request_max_retries=0
stream_max_retries=0
`)
const env={HOME:dir,CODEX_HOME:dir,PATH:'/usr/bin:/bin',HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',NO_PROXY:'127.0.0.1'}
if(process.platform==='win32')Object.assign(env,{USERPROFILE:dir,APPDATA:dir,LOCALAPPDATA:dir,TEMP:dir,TMP:dir,SystemRoot:process.env.SystemRoot,PATH:process.env.SystemRoot+'\\System32'})
const receipts=runInNewContext(readFileSync(new URL('../theme/role-memory.js',import.meta.url),'utf8')+';roleReceipts')
const writes=[],ledger=receipts(row=>writes.push(row)),events=[]
let proc,rpc
async function start(){
  const child=proc=spawn(cli,['app-server','--stdio'],{cwd:dir,env,stdio:['pipe','pipe','ignore']})
  const calls=new Map();let sequence=0
  rpc=(method,params)=>new Promise((resolve,reject)=>{
    const id=++sequence
    calls.set(id,{resolve,reject});child.stdin.write(JSON.stringify({id,method,params})+'\n')
  })
  createInterface({input:child.stdout}).on('line',line=>{
    const data=JSON.parse(line),request=calls.get(data.id)
    if(request){calls.delete(data.id);return data.error?request.reject(Error(data.error.message)):request.resolve(data.result)}
    if(data.method==='turn/completed'||data.method==='item/completed')events.push(data)
  })
  await rpc('initialize',{clientInfo:{name:'luma-test',version:'1'},capabilities:{experimentalApi:true}})
}
async function stop(){
  if(!proc||proc.exitCode!==null||proc.signalCode)return
  const done=once(proc,'exit');proc.kill();await done
}
async function wait(condition){
  for(let i=0;i<250;i++){if(condition())return;await new Promise(resolve=>setTimeout(resolve,40))}
  throw Error('No matching local receipt')
}
async function send(thread,withId=true){
  const message=withId?crypto.randomUUID():undefined,prior=hits
  const submitted=ledger.submit({thread,account:'fixture',role:'Analyst',revision:0,scope:0},message,thread)
  assert.equal(submitted,withId)
  const {turn}=await rpc('turn/start',{threadId:thread,clientUserMessageId:message,input:[{type:'text',text:'Identical fixture draft',text_elements:[]}]})
  if(withId)ledger.update(message,thread,turn.id,'native')
  if(behavior==='hang'){
    await wait(()=>hits>prior);await rpc('turn/interrupt',{threadId:thread,turnId:turn.id})
  }
  const completed=()=>events.find(e=>e.method==='turn/completed'&&e.params.turn.id===turn.id&&e.params.threadId===thread)
  await wait(completed)
  const matched=events.filter(e=>e.params.threadId===thread&&(e.params.turnId===turn.id||e.params.turn?.id===turn.id))
  const user=matched.find(e=>e.params.item?.type==='userMessage')
  assert.ok(user);assert.equal(user.params.item.clientId,message??null)
  for(const e of matched)ledger.event(e)
  const status=completed().params.turn.status
  assert.equal(writes.filter(row=>row.turnId===turn.id).length,Number(withId&&status==='completed'))
  return status
}
const timeout=setTimeout(()=>{proc?.kill();process.exitCode=1;server.closeAllConnections()},60000)
try{
  await start()
  const create=async()=> (await rpc('thread/start',{cwd:dir,ephemeral:false})).thread.id
  const [a,b]=await Promise.all([create(),create()]);assert.notEqual(a,b);assert.equal(writes.length,0)
  assert.deepEqual(await Promise.all([send(a),send(b)]),['completed','completed'])
  assert.deepEqual(new Set(writes.map(x=>x.thread)),new Set([a,b]))
  console.log('S01 concurrent identical drafts passed')
  assert.equal(await send(a,false),'completed');assert.equal(writes.length,2);console.log('S02 missing ID passed')
  behavior='fail';assert.equal(await send(b),'failed')
  behavior='ok';assert.equal(await send(b),'completed')
  behavior='hang';assert.equal(await send(b),'interrupted');console.log('S03 failure, retry, stalled request and interrupt passed')
  const count=writes.length
  await stop();ledger.reset();await start()
  const resumed=await rpc('thread/resume',{threadId:a});assert.equal(resumed.thread.id,a)
  for(const e of events)ledger.event(e)
  assert.equal(writes.length,count);console.log('S04 reconnect and replay passed')
  behavior='partial';assert.notEqual(await send(a),'completed');assert.equal(writes.length,count)
  console.log('S05 empty successful output and interrupted partial stream passed',hits,'local requests')
}finally{
  clearTimeout(timeout);await stop();server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true})
}
