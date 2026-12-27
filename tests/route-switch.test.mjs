import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn,execFileSync,spawnSync} from 'node:child_process'
import {createServer} from 'node:https'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'

const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
test('外部配置启动、稍后重启、切换供应商和恢复使用真实 Codex app-server', {skip:!existsSync(cli),timeout:90000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'luma-route-test-'))
 process.env.CODEX_HOME=root
 process.env.LUMA_TEST_VENDOR_A='fixture-A'
 t.after(()=>{delete process.env.LUMA_TEST_VENDOR_A;delete process.env.CODEX_HOME;rmSync(root,{recursive:true,force:true})})
 const key=join(root,'tls.key'),cert=join(root,'cert.pem')
 writeFileSync(join(root,'openssl.cnf'),'[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n')
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-config',join(root,'openssl.cnf'),'-keyout',key,'-out',cert],{stdio:'ignore'})
 const leaf=join(root,'leaf.pem'),leafKey=join(root,'leaf.key'),csr=join(root,'leaf.csr')
 writeFileSync(join(root,'leaf.ext'),'subjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n')
 execFileSync('openssl',['req','-new','-newkey','rsa:2048','-nodes','-subj','/CN=localhost','-keyout',leafKey,'-out',csr],{stdio:'ignore'})
 execFileSync('openssl',['x509','-req','-in',csr,'-CA',cert,'-CAkey',key,'-CAcreateserial','-days','1','-extfile',join(root,'leaf.ext'),'-out',leaf],{stdio:'ignore'})
 const calls=[]
 let failB=false
 const server=createServer({key:readFileSync(leafKey),cert:readFileSync(leaf)},async(req,res)=>{
   let body=''
   for await(const data of req)body+=data
   const [,vendor,method]=req.url.split('/')
   const authorized=req.headers.authorization==='Bearer fixture-'+vendor
   calls.push({vendor,method,authorized,model:body&&JSON.parse(body).model})
   if(!authorized||vendor==='B'&&failB){res.writeHead(401);return res.end('{"error":{"message":"fixture rejected"}}')}
   if(method==='models'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({data:[{id:'gpt-5.5'}]}))}
   if(method==='responses'&&JSON.parse(body).input==='Reply OK.'){
     res.setHeader('content-type','application/json');return res.end(JSON.stringify({status:'completed',output_text:'OK'}))
   }
   res.writeHead(200,{'content-type':'text/event-stream'})
   const response={id:'resp_1',object:'response',status:'completed',output:[],usage:{input_tokens:1,output_tokens:1,total_tokens:2}}
   for(const type of ['response.created','response.completed'])res.write('event: '+type+'\ndata: '+JSON.stringify({type,response})+'\n\n')
   res.end()
 })
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>{server.closeAllConnections();server.close()})
 const base='https://127.0.0.1:'+server.address().port
 const config=join(root,'config.toml')
 const source='model_provider="custom"\nmodel="gpt-5.5"\n[model_providers.custom]\nname="User A"\nwire_api="responses"\nbase_url="'+base+'/A"\nenv_key="LUMA_TEST_VENDOR_A"\n'
 writeFileSync(config,source)
 writeFileSync(join(root,'.env'),'LUMA_CLIPROXY_KEY=unrelated-old-key\n')
 const {routeForm,selectRoute,markLoaded}=await import('../scripts/route-profiles.mjs')
 const {launchOptions,runningRoute,routeLabel,devPanel}=await import('../scripts/dev-route.mjs')
 const state=()=>routeForm(root)
 const request=(action,form={})=>new Promise((ok,no)=>{
   const p=spawn(process.execPath,['scripts/launcher-account.mjs'],{env:{...process.env,HOME:root,NODE_EXTRA_CA_CERTS:cert}})
   let out=''
   p.stdout.on('data',d=>out+=d)
   p.on('error',no);p.on('close',()=>{try{ok(JSON.parse(out))}catch(e){no(e)}})
   p.stdin.end(JSON.stringify({action,...form}))
 })
 assert.equal((await request('state')).external,true)
 assert.equal((await request('startup')).adopted,true)
 assert.equal((await request('startup')).adopted,undefined)
 assert.equal(readFileSync(config,'utf8').trim(),'# Codex 基础配置')
 const updated='# user changed this after setup\nmodel_reasoning_effort="medium"\n'+source

 let originalThread
 const servers=new Set()
 t.after(()=>{for(const p of servers){p.stdin.destroy();p.kill('SIGKILL')}})
 async function launch(expected,plain=false){
   const options=plain?[]:launchOptions(),env={...process.env,HOME:root,CODEX_CA_CERTIFICATE:cert,SSL_CERT_FILE:cert,NO_PROXY:'127.0.0.1',HTTPS_PROXY:'http://127.0.0.1:1'}
   for(let i=1;i<options.length;i+=2){const a=options[i],n=a.indexOf('=');env[a.slice(0,n)]=a.slice(n+1)}
   const p=spawn(plain?cli:resolve('scripts/managed-codex'),['app-server','--stdio'],{env,cwd:root})
   servers.add(p)
   const pending=new Map();let seq=0,err=''
   p.stderr.on('data',d=>err=(err+d).slice(-1500))
   createInterface({input:p.stdout}).on('line',line=>{
     const msg=JSON.parse(line)
     if(msg.id!=null&&pending.has(msg.id))pending.get(msg.id)(msg)
     if(msg.method==='turn/completed')pending.get('turn')?.(msg.params)
   })
   const rpc=(method,params)=>new Promise((ok,no)=>{
     const id=++seq
     const timer=setTimeout(()=>no(Error('timeout '+method+' '+err)),9000)
     pending.set(id,msg=>{clearTimeout(timer);pending.delete(id);msg.error?no(Error(JSON.stringify(msg.error))):ok(msg.result)})
     p.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
   })
   await rpc('initialize',{clientInfo:{name:'luma_test',version:'1'},capabilities:{experimentalApi:true}})
   const running=runningRoute(p.pid)
   if(expected==='chatgpt')assert.equal(running?.id,'chatgpt')
   else if(!plain)assert.equal(running?.url,base+'/'+expected)
   const label=()=>routeLabel(runningRoute(p.pid),state())
   async function turn(resume=false){
     const params={cwd:root,approvalPolicy:'never',sandbox:'read-only'}
     const thread=resume?await rpc('thread/resume',{...params,threadId:originalThread}):
       await rpc('thread/start',{...params,ephemeral:plain||!!originalThread})
     if(!plain)originalThread??=thread.thread.id
     const done=new Promise(ok=>pending.set('turn',ok))
     await rpc('turn/start',{threadId:thread.thread.id,input:[{type:'text',text:'reply OK'}]})
     const completed=await done
     return completed.turn.status
   }
   async function diagnostic(){
     let reply
     const c={evaluate:async source=>{reply=JSON.parse(source.match(/receive\(1,(.*)\)/)[1])}}
     await devPanel(p.pid,()=>c).action('diagnose',{id:1,version:state().version})
     return reply.diagnostic
   }
   return {id:running?.id,turn,label,rpc,diagnostic,stop:async()=>{const done=once(p,'close');p.kill();await done;servers.delete(p)}}
 }
 const plain=await launch('openai',true)
 const clean=(await plain.rpc('config/read',{includeLayers:false})).config
 assert.ok(!clean.model_provider||clean.model_provider==='openai')
 assert.ok(!clean.model_providers?.custom)
 await plain.stop()
 const a=await launch('A')
 assert.ok((await a.diagnostic()).canTest)
 assert.equal(await a.turn(),'completed')
 writeFileSync(config,updated)
 assert.equal((await request('state')).ready,true)
 markLoaded(a.id)
 const version=state().version
 const edit={version,url:base+'/B',key:'fixture-B',model:'gpt-5.5'}
 failB=true
 assert.match((await request('save',edit)).error,/401/)
 assert.equal(state().selectedId,a.id)
 failB=false
 assert.equal((await request('save',edit)).saved,true)
 const pendingRoute=await a.diagnostic()
 assert.ok(pendingRoute.running.includes(base+'/A')&&pendingRoute.saved.includes(base+'/B'))
 assert.equal(pendingRoute.canTest,false)
 assert.match(a.label(),/当前默认 API：.*\/A .*下次启动：.*\/B /)
 assert.equal(await a.turn(),'completed')
 assert.match((await request('save',edit)).error,/配置已变化/)
 assert.equal(calls.filter(c=>c.method==='responses').at(-1).vendor,'A')
 await a.stop()
 assert.equal(readFileSync(config,'utf8'),updated)
 // The ordinary CLI must still call A after Luma has switched to B.
 const global=await launch('A',true)
 assert.equal(await global.turn(),'completed')
 await global.stop()
 assert.equal(calls.at(-1).vendor,'A')
 assert.ok(calls.at(-1).authorized)
 calls.pop()
 const b=await launch('B')
 markLoaded(b.id)
 assert.match(b.label(),/当前默认 API：.*\/B /)
 assert.equal(await b.turn(true),'completed')
 assert.equal(calls.filter(c=>c.method==='responses').at(-1).vendor,'B')
 // A new process loaded B, but inference can still fail after the model list was valid.
 failB=true
 assert.equal(await b.turn(),'failed')
 assert.equal((await request('restore',{version:state().version})).saved,true)
 await b.stop()
 const restored=await launch('A')
 assert.equal(await restored.turn(),'completed')
 await restored.stop()
 assert.match(calls.filter(c=>c.method==='responses').map(c=>c.vendor).join(''),/^AAB{2,}A$/)
 assert.ok(calls.every(c=>c.authorized))
 markLoaded(a.id)
 const broken=selectRoute('save',state().version,{url:base+'/B',key:'fixture-B',model:'gpt-5.5',ids:['gpt-5.5']})
 rmSync(join(broken.dir,'model-catalog.json'))
 const failed=spawnSync(resolve('scripts/managed-codex'),['app-server','--stdio'],{env:{...process.env,LUMA_ROUTE_ID:broken.id},input:''})
 assert.equal(failed.status,78)
 assert.equal((await request('restore',{version:state().version})).saved,true)
 assert.equal(state().selectedId,a.id)
 assert.equal(readFileSync(config,'utf8'),updated)
 const auth=join(root,'auth.json')
 writeFileSync(auth,JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:'sample'}}))
 const mixed=await launch('A')
 assert.equal(await mixed.turn(),'completed')
 assert.equal(calls.at(-1).vendor,'A');assert.ok(calls.at(-1).authorized)
 await mixed.stop()
 assert.ok((await request('chatgpt',{version:state().version})).saved)
 const before=calls.length
 const official=await launch('chatgpt')
 const resumed=await official.rpc('thread/resume',{threadId:originalThread,cwd:root})
 // Codex pins the old provider name. Its effective URL and auth must now point to ChatGPT.
 const effective=(await official.rpc('config/read',{includeLayers:false})).config
 const alias=effective.model_providers[resumed.modelProvider]
 assert.equal(alias.base_url,'https://chatgpt.com/backend-api/codex')
 assert.equal(alias.requires_openai_auth,true);assert.equal(alias.env_key,null)
 assert.equal(effective.model_providers.custom.base_url,'file:///dev/null')
 await official.stop()
 assert.equal(calls.length,before)
 const tested=await request('probe',{version:state().version,url:state().url,key:'',model:state().model})
 assert.match(tested.notice,/连接正常/);assert.equal(calls.at(-1).vendor,'A');assert.ok(calls.at(-1).authorized)
 assert.equal(state().mainMode,'chatgpt');assert.equal(state().selectedId,a.id)
 assert.ok((await request('proxy',{version:state().version})).saved)
 rmSync(auth)
 assert.equal((await request('detach',{version:state().version})).saved,true)
 assert.equal(readFileSync(config,'utf8'),updated)
 assert.equal(readFileSync(join(root,'.env'),'utf8'),'LUMA_CLIPROXY_KEY=unrelated-old-key\n')
 assert.equal((await request('startup')).native,true)
})

test('用户编辑配置与两个设置窗口交错时，保留外部修改并识别过期表单',async t=>{
 const root=mkdtempSync(join(tmpdir(),'luma-route-edit-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const {routeForm,selectRoute,markLoaded}=await import('../scripts/route-profiles.mjs')
 const config=join(root,'config.toml')
 const source='model="old"\nmodel_provider="outside"\n'
 writeFileSync(config,source)
 writeFileSync(join(root,'models_cache.json'),'[{"slug":"one"},{"slug":"two"}]')
 const edit={url:'https://example.invalid/v1',model:'one',ids:['one','two'],key:'fixture'}
 const inspect=()=>routeForm(root)
 assert.match(inspect().issue,/找不到/)
 const first=inspect().version
 writeFileSync(config,'# user comment\nmodel_reasoning_effort="low"\n'+source)
 const a=selectRoute('save',first,edit,root)
 markLoaded(a.id,root)
 const opened=inspect().version
 const b=selectRoute('save',opened,{...edit,key:'rotated'},root)
 assert.notEqual(a.id,b.id)
 assert.throws(()=>selectRoute('save',opened,edit,root),/配置已变化/)
 const c=selectRoute('save',inspect().version,{...edit,model:'two'},root)
 assert.notEqual(c.id,b.id)
 assert.equal(inspect().good,edit.url)
 writeFileSync(config,'model_provider="replacement"\n')
 assert.equal(inspect().selectedId,c.id)
 assert.equal(selectRoute('restore',inspect().version,{},root).id,a.id)
 assert.equal(readFileSync(config,'utf8'),'model_provider="replacement"\n')
 writeFileSync(config,'model_provider = [\n')
 assert.equal(inspect().blocked,true)
 assert.match(inspect().issue,/第 \d+ 行/)
 writeFileSync(config,source)
 assert.equal(inspect().blocked,false)
})

test('外部地址和密钥变更不能覆盖独立绑定，解除后需手动导入',async t=>{
 const root=mkdtempSync(join(tmpdir(),'luma-route-external-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const {routeForm,selectRoute}=await import('../scripts/route-profiles.mjs')
 writeFileSync(join(root,'models_cache.json'),'[{"slug":"demo"}]')
 writeFileSync(join(root,'.env'),'MY_PROVIDER=fixture-one\n')
 const source='model="demo"\nmodel_provider="cliproxyapi"\n[model_providers.cliproxyapi]\nname="Mine"\nbase_url="https://a.invalid/v1"\nenv_key="MY_PROVIDER"\n'
 writeFileSync(join(root,'config.toml'),source)
 assert.ok(routeForm(root).external)
 const a=selectRoute('adopt',routeForm(root).version,{},root)
 assert.notEqual(a.provider,'cliproxyapi')
 writeFileSync(join(root,'config.toml'),source.replace('a.invalid','b.invalid'))
 assert.equal(routeForm(root).external,false)
 assert.equal(routeForm(root).selectedId,a.id)
 writeFileSync(join(root,'.env'),'MY_PROVIDER=fixture-two\n')
 assert.equal(routeForm(root).url,'https://a.invalid/v1')
 assert.equal(routeForm(root).external,false)
 selectRoute('detach',routeForm(root).version,{},root)
 writeFileSync(join(root,'.env'),'MY_PROVIDER=fixture-three\n')
 assert.equal(routeForm(root).native,true)
 assert.equal(routeForm(root).external,true)
 const b=selectRoute('adopt',routeForm(root).version,{},root)
 assert.equal(b.url,'https://b.invalid/v1')
 assert.equal(readFileSync(join(b.dir,'cliproxyapi.key'),'utf8'),'fixture-three')
})
