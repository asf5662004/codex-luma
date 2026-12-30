import test from 'node:test'
import assert from 'node:assert/strict'
import {verify,owner,expectClient,resolvePackage,processQuery,classifyWindows} from '../windows/runtime.mjs'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'

const family='OpenAI.Codex_123456789abcd'
const entry=family+'!App'
const files={Codex:'C:\\WindowsApps\\package\\app\\Codex.exe',ChatGPT:'C:\\WindowsApps\\package\\app\\ChatGPT.exe'}
const pkg={count:1,status:'Ok',family,files,processes:[],apps:[
  {exe:'app/ChatGPT.exe',id:'App'},
  {exe:'app/ChatGPT.exe',id:'Skydive',parameters:'--open-skydive'},
  {exe:'app/resources/codex-command-runner.exe',id:'CodexCoreCommandRunner'}]}

test('同路径无窗口进程不触发重启，隐藏、可见和查询失败分别处理',()=>{
  const app=resolvePackage({...pkg,processes:[7,8].map(pid=>({pid,path:files.ChatGPT}))})
  const empty=classifyWindows(app,()=> 'none')
  assert.equal(empty.running,false);assert.equal(empty.windowless,2);assert.deepEqual(empty.pids,[])
  const hidden=classifyWindows(app,pid=>pid===7?'hidden':'none')
  assert.equal(hidden.hidden,true);assert.deepEqual(hidden.pids,[7])
  const shown=classifyWindows(app,pid=>pid===7?'visible':'hidden')
  assert.equal(shown.hidden,false);assert.equal(shown.running,true);assert.deepEqual(shown.pids,[7,8])
  assert.throws(()=>classifyWindows(app,()=>''),/核对桌面窗口/)
  assert.equal(app.running,true)
})

test('Windows 退出时仅剩辅助进程不阻止重开，保留隐藏主进程及多实例保护',()=>{
  const rows=[{path:files.ChatGPT,pid:7,helper:true},{path:files.Codex,pid:9,helper:false}]
  assert.deepEqual(resolvePackage({...pkg,processes:rows}).pids,[])
  rows.push({path:files.ChatGPT.toLowerCase(),pid:10,helper:false})
  assert.deepEqual(resolvePackage({...pkg,processes:rows}).pids,[10])
  rows.push({path:files.ChatGPT,pid:11,helper:false})
  assert.deepEqual(resolvePackage({...pkg,processes:rows}).pids,[10,11])
})

if(process.platform==='win32')test('真实 Windows 进程查询排除同路径的 Electron 辅助进程',async t=>{
  const root=mkdtempSync(join(tmpdir(),'luma-pids-'))
  const exe=join(root,'ChatGPT.exe')
  copyFileSync(process.execPath,exe)
  const children=[[],['--type=renderer']].map(args=>spawn(exe,['-e','setInterval(()=>{},1000)','--',...args],{stdio:'ignore'}))
  t.after(async()=>{
    for(const child of children)if(child.exitCode===null&&child.signalCode===null){
      const done=once(child,'close');child.kill();await done
    }
    rmSync(root,{force:true,recursive:true,maxRetries:5})
  })
  await Promise.all(children.map(child=>once(child,'spawn')))
  const script=`$ErrorActionPreference='Stop';$files=@{ChatGPT=$env:LUMA_TEST_EXE}
  ${processQuery}
  ConvertTo-Json -InputObject $processes -Compress`
  const rows=JSON.parse(execFileSync('powershell.exe',['-NoProfile','-Command',script],{encoding:'utf8',env:{...process.env,LUMA_TEST_EXE:exe}}))
  assert.equal(rows.length,2)
  assert.equal(rows.find(row=>row.pid===children[0].pid).helper,false)
  assert.equal(rows.find(row=>row.pid===children[1].pid).helper,true)
})

test('Windows 26.1218.6710.0 主入口是 ChatGPT，不启动同路径 Skydive 或 Codex.exe',()=>{
  assert.deepEqual(resolvePackage(pkg),{name:'ChatGPT',appId:entry,exe:files.ChatGPT,pids:[],running:false})
  assert.equal(resolvePackage({...pkg,processes:[{path:files.ChatGPT.toLowerCase(),pid:7}]}).running,true)
  assert.equal(resolvePackage({...pkg,processes:[{path:files.Codex,pid:8},{path:'C:\\Temp\\ChatGPT.exe',pid:9}]}).running,false)
  assert.throws(()=>resolvePackage({...pkg,files:{Codex:files.Codex}}),/缺少清单指定的 ChatGPT/)
})

test('Windows 兼容清单指向 Codex.exe 的旧客户端',()=>{
  for(const exe of ['app/Codex.exe','.\\App\\CODEX.EXE','./app/Codex.exe']){
    const app=resolvePackage({...pkg,apps:[{exe,id:'Desktop'}]})
    assert.equal(app.appId,family+'!Desktop')
    assert.equal(app.exe,files.Codex)
  }
})

test('Windows 区分未安装、清单缺失及歧义，拒绝辅助入口和其他包族',()=>{
  assert.throws(()=>resolvePackage({count:0}),/未检测到/)
  assert.throws(()=>resolvePackage({count:2}),/多个/)
  assert.throws(()=>resolvePackage({...pkg,status:'Modified'}),/状态异常/)
  assert.throws(()=>resolvePackage({...pkg,apps:null}),/无法读取/)
  assert.throws(()=>resolvePackage({...pkg,family:'Other'}),/标识/)
  for(const apps of [[],pkg.apps.slice(1),[...pkg.apps,pkg.apps[0]],
    [{exe:'app/ChatGPT.exe',id:'Skydive'}],[{exe:'app/ChatGPT.exe',id:'Other',parameters:'--open-skydive'}],
    [{exe:'app/resources/codex.exe',id:'App'}],[{exe:'app/Codex.exe',id:'bad id'}]])
    assert.throws(()=>resolvePackage({...pkg,apps}),/入口/)
})

const expected={pid:42,exe:'C:\\Program Files\\Codex.exe',port:'25431'}
const row={...expected,exe:expected.exe.toLowerCase(),address:'127.0.0.1',sameUser:true,started:'100'}
test('Windows 只接受唯一的本机监听和当前用户启动的原进程',()=>{
  assert.equal(verify([row],expected),'100')
  for(const value of [[],[row,row],[{...row,address:'0.0.0.0'}],[{...row,address:'::'}],
    [{...row,pid:12}],[{...row,exe:'C:\\Temp\\Codex.exe'}],[{...row,sameUser:false}],[{...row,started:null}]])
    assert.throws(()=>verify(value,expected),/归属/)
  assert.throws(()=>verify([row],{...expected,started:'101'}),/归属/)
  expectClient(expected)
  for(const p of ['0','25432','65536','25431;exit'])assert.throws(()=>owner(p),/无效端口/)
})

test('Windows 引擎在中文路径下启用、恢复、再次启用并随启动器退出清理',{timeout:15000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'Luma 中文 '))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  mkdirSync(join(root,'theme'))
  copyFileSync('reader.js',join(root,'reader.js'))
  copyFileSync('windows/surface.mjs',join(root,'surface.mjs'))
  copyFileSync('windows/route.mjs',join(root,'route.mjs'))
  const put=(file,text)=>writeFileSync(join(root,file),text)
  // Use an in-process fixture for the Store app. Never start a real client during CI.
  put('account.mjs',`export const account=async()=>({signedIn:process.env.MODE==='official'})`)
  put('panel.mjs',`export async function attachPanel(){}`)
  put('worker.mjs',readFileSync('windows/worker.mjs','utf8')
    .replaceAll("if(process.platform==='win32')report('ui:","if(process.env.MODE==='restart')report('ui:")
    .replace("import {spawn} from 'node:child_process'",`import {EventEmitter} from 'node:events'
      let attempts=0
      function spawn(exe,args){
        if(exe!=='ChatGPT.exe'||!args[1].startsWith('--remote-debugging-port='))throw Error()
        if(++attempts===1)throw Object.assign(Error('private path'),{code:'EPERM'})
        const child=Object.assign(new EventEmitter(),{pid:42,unref(){}});queueMicrotask(()=>child.emit('spawn'));return child}`)
    .replace("process.platform!=='win32'",'false'))
  put('runtime.mjs',`let checks=0,activations=0
    export const discover=()=>{if(++checks<3)throw Error('未找到匹配的桌面启动入口');return {name:'ChatGPT',exe:'ChatGPT.exe',appId:'store!App',running:checks===3}},
      activate=(id,port)=>{if(id!=='store!App'||!Number(port))throw Error();
        if(++activations===1)throw Object.assign(Error(),{code:'ETIMEDOUT'});
        if(activations===2)throw Object.assign(Error('private path'),{status:-2147024891});return process.pid},
      expectClient=({exe})=>{if(exe!=='ChatGPT.exe')throw Error()},confirmServer=()=>false,windowVisible=()=>true,owner=()=>process.pid,verify=()=>{}`)
  put('connection.mjs',`import {appendFileSync} from 'node:fs'
    import {probe,verifySurface} from './surface.mjs'
    export async function connect(){return {evaluate:async s=>s===probe?'codex':s===verifySurface?'enabled':s==='remove'?'removed':s.endsWith('("off")')?'已恢复原样':'ok',
      close(){this.closed=true;appendFileSync('closed','1')}}}`)
  put('theme/bridge.mjs',`export const ensureVisual=async()=>'Codex Luma dark',removeVisual='remove'`)
  put('theme/usage.mjs',`export const monitorUsage=()=>()=>{}`)
  const p=spawn(process.execPath,['worker.mjs','--run'],{cwd:root})
  t.after(()=>p.kill())
  const done=once(p,'close'),lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  assert.match((await lines.next()).value,/未找到匹配/)
  for(const [action,message] of [['start-native',/未找到匹配/],['start-native',/^external:ChatGPT 已在运行/],
    ['start-native',/商店激活超时/],['start-native',/^商店激活失败（0x80070005），直接启动失败（EPERM）/],['start-native',/已启用/],[`wake:${p.pid}:1`,/启动指令无效/],['restore',/^restored:已恢复/],['start-native',/已启用/]]){
    p.stdin.write(action+'\n')
    if(message.source==='已启用')assert.match((await lines.next()).value,/^progress:ChatGPT 窗口已打开/)
    assert.match((await lines.next()).value,message)
  }
  p.stdin.end();assert.equal((await done)[0],0)
  assert.equal(readFileSync(join(root,'closed'),'utf8'),'11')
})

test('主按钮使用统一启动入口，无需登录或调试端口也能单独报告窗口打开',{timeout:15000},async t=>{
  const ui=readFileSync('windows/Program.cs','utf8')
  assert.match(ui,/AcceptButton=start|BuildDashboard\(\)/)
  assert.match(ui,/start\.Click \+= async \(_,\_\) => await Primary\(\)/)
  assert.match(ui,/worker\.StandardInput\.WriteLine\(action\)/)
  const root=mkdtempSync(join(tmpdir(),'Luma 启动 '))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  mkdirSync(join(root,'theme'))
  copyFileSync('reader.js',join(root,'reader.js'))
  copyFileSync('windows/surface.mjs',join(root,'surface.mjs'))
  copyFileSync('windows/route.mjs',join(root,'route.mjs'))
  const put=(file,text)=>writeFileSync(join(root,file),text)
  put('account.mjs',`export const account=async()=>({signedIn:process.env.MODE==='official'})`)
  put('panel.mjs',`export async function attachPanel(){}`)
  put('worker.mjs',readFileSync('windows/worker.mjs','utf8')
    .replace("process.platform!=='win32'",'false').replace('Date.now()+45000','Date.now()+400')
    .replace("import {spawn} from 'node:child_process'",`function spawn(){throw Error('unexpected direct launch')}`))
  put('runtime.mjs',`import {resolvePackage} from '${new URL('../windows/runtime.mjs',import.meta.url).href}'
    let target
    export const discover=()=>resolvePackage(${JSON.stringify(pkg)}),
      activate=(id,port)=>{if(id!==${JSON.stringify(entry)}||Number(port)<1024)throw Error();return process.pid},
      expectClient=client=>{target=client},confirmServer=()=>false,windowVisible=()=>target.pid===process.pid&&target.exe===${JSON.stringify(files.ChatGPT)},
      owner=()=>{throw Error('no debugging port')},verify=()=>{}`)
  put('connection.mjs',`export function connect(){throw Error('no connection expected')}`)
  put('theme/bridge.mjs',`export const ensureVisual=()=>{},removeVisual='remove'`)
  put('theme/usage.mjs',`export const monitorUsage=()=>()=>{}`)
  const p=spawn(process.execPath,['worker.mjs','--run'],{cwd:root})
  t.after(()=>p.kill())
  const done=once(p,'close'),lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  assert.match((await lines.next()).value,/已检测到 ChatGPT 桌面入口/)
  p.stdin.write('start-native\n')
  if(process.platform==='win32')assert.equal((await lines.next()).value,'ui:managed:'+p.pid)
  assert.match((await lines.next()).value,/^progress:ChatGPT 窗口已打开/)
  assert.match((await lines.next()).value,/^ChatGPT 窗口已打开，增强未连接/)
  p.stdin.end();assert.equal((await done)[0],0)
})

test('Windows 严格启动，切页等待、断线重连、登录隔离、拒绝错误进程及取消恢复',{timeout:20000},async t=>{
  const root=mkdtempSync(join(tmpdir(),'Luma 页面 '))
  t.after(()=>rmSync(root,{force:true,recursive:true}))
  mkdirSync(join(root,'theme'))
  copyFileSync('reader.js',join(root,'reader.js'))
  copyFileSync('windows/surface.mjs',join(root,'surface.mjs'))
  copyFileSync('windows/route.mjs',join(root,'route.mjs'))
  const put=(file,text)=>writeFileSync(join(root,file),text)
  put('account.mjs',`export const account=async()=>({signedIn:process.env.MODE==='official'})`)
  put('panel.mjs',`export async function attachPanel(){}`)
  put('worker.mjs',readFileSync('windows/worker.mjs','utf8')
    .replace("process.platform!=='win32'",'false').replace('wait(600)','wait(10)').replace('},3500)','},150)'))
  put('runtime.mjs',`import {readFileSync} from 'node:fs'
    export const discover=()=>({name:'ChatGPT',appId:'store!App',exe:'ChatGPT.exe'}),
    activate=()=>process.pid,expectClient=()=>{},confirmServer=()=>false,windowVisible=()=>false,
    owner=()=>readFileSync('page','utf8')==='wrong-owner'?process.pid+1:process.pid,verify=()=>{}`)
  put('connection.mjs',`import {appendFileSync,readFileSync} from 'node:fs'
    import {probe,verifySurface} from './surface.mjs'
    export async function connect(){
      appendFileSync('connections','C')
      if(readFileSync('page','utf8')==='drop')throw Error('not ready')
      if(readFileSync('page','utf8')==='slow')await new Promise(r=>setTimeout(r,300))
      return {evaluate:async function(s){
      const mode=readFileSync('page','utf8')
      if(s===probe){
        if(mode==='drop'){this.closed=true;throw Error('disconnected')}
        if(mode==='error')throw Error('navigating')
        if(['login','unknown','chatgpt','background'].includes(mode))return mode
        return 'codex'
      }
      if(s===verifySurface)return mode==='ready'?'enabled':mode==='pending'?'pending':'login'
      if(s==='visual'){appendFileSync('calls','V');return mode==='setup'?'登录前设置':'Codex Luma dark'}
      if(s==='remove'){appendFileSync('calls','R');return 'removed'}
      if(s.endsWith('("ensure")'))appendFileSync('calls','E')
      return 'ok'
    },close(){this.closed=true}}}`)
  put('theme/bridge.mjs',`export const ensureVisual=c=>c.evaluate('visual'),removeVisual='remove'`)
  put('theme/usage.mjs',`export const monitorUsage=()=>()=>{}`)
  put('calls','')
  const p=spawn(process.execPath,['worker.mjs','--run'],{cwd:root})
  t.after(()=>p.kill())
  const done=once(p,'close'),lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
  const next=async()=>{
    const line=(await lines.next()).value
    if(line==='ui:managed:'+p.pid)return (await lines.next()).value
    return line
  }
  const start=mode=>{put('page',mode);p.stdin.write('start-native\n');return next()}
  const calls=()=>readFileSync(join(root,'calls'),'utf8')
  assert.match(await next(),/桌面入口/)
  for(const [mode,log] of [['login',''],['login',''],['setup','VR'],['race','VRVER']]){
    assert.match(await start(mode),/登录页.*增强未启用/)
    assert.equal(calls(),log)
  }
  assert.match(await start('ready'),/^enabled:.*增强已启用/)
  const connections=()=>readFileSync(join(root,'connections'),'utf8')
  const original=connections(),removals=()=>calls().split('R').length-1,initialRemovals=removals()
  for(const mode of ['unknown','background','pending','error']){
    put('page',mode);assert.match(await next(),/^waiting:/)
    if(mode==='unknown')await new Promise(r=>setTimeout(r,450))
    assert.equal(removals(),initialRemovals);assert.equal(connections(),original)
    put('page','ready');assert.match(await next(),/^enabled:/)
  }
  for(const page of ['chatgpt','login']){
    put('page',page);assert.match(await next(),/^waiting:/)
    assert.ok(calls().endsWith('R'))
    put('page','ready');assert.match(await next(),/^enabled:/)
  }
  put('page','drop');assert.match(await next(),/^reconnecting:/)
  put('page','ready');assert.match(await next(),/^enabled:/)
  assert.ok(connections().length>original.length)
  put('page','unknown');assert.match(await next(),/^waiting:/)
  p.stdin.write('restore\n');assert.match(await next(),/^restored:/)
  const stopped=calls();put('page','ready');await new Promise(r=>setTimeout(r,400));assert.equal(calls(),stopped)
  assert.match(await start('ready'),/^enabled:.*增强已启用/)
  put('page','drop');assert.match(await next(),/^reconnecting:/)
  put('page','wrong-owner');assert.match(await next(),/端口归属/)
  const blocked=connections();put('page','ready');await new Promise(r=>setTimeout(r,400));assert.equal(connections(),blocked)
  assert.match(await start('ready'),/^enabled:/)
  put('page','drop');assert.match(await next(),/^reconnecting:/)
  const before=connections();put('page','slow')
  while(connections()===before)await new Promise(r=>setTimeout(r,10))
  p.stdin.write('restore\n');assert.match(await next(),/^restored:/)
  put('page','ready');await new Promise(r=>setTimeout(r,400));assert.equal(connections(),before+'C')
  assert.match(await start('login'),/登录页.*增强未启用/)
  p.stdin.end();assert.equal((await done)[0],0)
})

import {launchSettings,serverArguments,prepare} from '../windows/route.mjs'
const revision='b'.repeat(32)
const request={ticket:'a'.repeat(32),url:'https://example.invalid/v1/',model:'demo/test',args:['-c','features.code_mode_host=true','app-server','--analytics-default-enabled','-c','features.windows_sandbox_service=true']}
test('第三方启动保留工作区，桌面进程不继承旧密钥或地址，每次使用独立标识',()=>{
  const env={CODEX_HOME:'原目录',Codex_Tpp_Local_Executor_Cli_Path:'dummy',OpenAI_API_KEY:'dummy',CODEX_API_KEY:'dummy',LUMA_ROUTE_KEY_OLD:'dummy',CODEX_APP_SERVER_OPENAI_BASE_URL:'dummy'}
  const a=launchSettings(revision,'Luma.exe',env)
  assert.equal(a.env.CODEX_HOME,'原目录');assert.equal(a.env.CODEX_CLI_PATH,'Luma.exe')
  assert.equal(a.env.CODEX_APP_SERVER_FORCE_CLI,'1');assert.equal(a.env.LUMA_CONNECTION,revision)
  assert(!JSON.stringify(a).includes('dummy'));assert.notEqual(a.ticket,launchSettings(revision,'Luma.exe',env).ticket)
  assert.throws(()=>launchSettings('invalid','Luma.exe',env))
})
test('第三方启动配置只传变量名，保留原有 shell 排除项并拒绝覆盖参数',()=>{
  const {credential,argv}=serverArguments(request,'中文路径',['OLD'])
  assert(argv.includes('shell_environment_policy.exclude='+JSON.stringify(['OLD',credential])))
  assert(argv.includes('model_providers.luma_windows.requires_openai_auth=false'))
  assert(argv.includes('model_providers.luma_windows.base_url="https://example.invalid/v1"'))
  assert.deepEqual(argv.slice(-request.args.length),request.args)
  for(const data of [{url:'http://localhost'},{url:'https://user@example.invalid'},{url:'https://example.invalid/?key=fake'},{model:'bad\nmodel'},
    {args:['app-server','-c','model_provider="openai"']},{args:['app-server','--listen','ws://localhost:8000']},{args:['login']}])
    assert.throws(()=>serverArguments({...request,...data},'catalog'))
})
test('已有同名供应商时停止准备，不写全局配置',t=>{
  const root=mkdtempSync(join(tmpdir(),'Luma 配置 '));t.after(()=>rmSync(root,{recursive:true,force:true}))
  const config=join(root,'config.toml'),source='[model_providers.luma_windows]\nname="original"\n'
  writeFileSync(config,source);assert.throws(()=>prepare(request,'never',root,root),/同名/);assert.equal(readFileSync(config,'utf8'),source)
})
test('首次配置后走第三方启动，商店拦截、服务未确认、登录页均不得报成功或回退账号',{timeout:15000},async t=>{
  const ui=readFileSync('windows/Program.cs','utf8');assert.match(ui,/if\(connection==null\|\|connection.Id==""\)\{\s*var choice=Configure\(true\)/);assert.match(ui,/action="start:"\+connection.Id/)
  const root=mkdtempSync(join(tmpdir(),'Luma 连接 '));t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,'theme'));mkdirSync(join(root,'Codex Luma Preview07'));writeFileSync(join(root,'Codex Luma Preview07','connection.dat'),'fixture')
  const put=(name,body)=>writeFileSync(join(root,name),body)
  for(const name of ['surface.mjs','route.mjs'])copyFileSync('windows/'+name,join(root,name))
  copyFileSync('reader.js',join(root,'reader.js'))
  put('account.mjs',`export const hasSession=()=>true,account=async()=>({signedIn:process.env.MODE==='official'})`)
  put('theme/quota-service.mjs',`export const launchAccountReady=async cli=>cli==='verified-cli.exe'&&process.env.MODE==='ready'`)
  put('panel.mjs',`export async function attachPanel(){}`)
  put('worker.mjs',readFileSync('windows/worker.mjs','utf8').replace("process.platform!=='win32'",'false').replace('wait(600)','wait(5)').replace('Date.now()+45000','Date.now()+1300').replace('loginSince<10000','loginSince<50')
    .replaceAll("if(process.platform==='win32')report('ui:","if(process.env.MODE==='restart')report('ui:")
    .replace("import {spawn} from 'node:child_process'",`import {EventEmitter} from 'node:events'
    let launches=0
    function spawn(file,args,{env}){
      if(file==='ChatGPT.exe'||process.env.MODE==='blocked')throw Object.assign(Error(),{code:'EPERM'})
      if(env.LUMA_ACCOUNT_READY!==(process.env.MODE==='ready'?'1':'0'))throw Error()
      if(env.CODEX_TPP_LOCAL_EXECUTOR_CLI_PATH!=='verified-cli.exe'||env.LUMA_EXPECTED_RUNTIME!=='verified-cli.exe'||!file.endsWith('chatgpt-desktop.exe')||!args.includes('codex://threads/new')||env.LUMA_CONNECTION!=='${revision}'||!env.CODEX_CLI_PATH.endsWith('CodexLuma.exe'))throw Error()
      if(process.env.MODE!=='missing')writeFileSync(join(local,'Codex Luma Preview07',env.LUMA_LAUNCH+'.pid'),String(process.pid))
      const child=Object.assign(new EventEmitter(),{pid:42+launches++,unref(){}});if(process.env.MODE==='restart'&&launches===1)setTimeout(()=>child.emit('exit'),350);queueMicrotask(()=>child.emit('spawn'));return child
    }`))
  put('runtime.mjs',`export const discover=()=>({name:'ChatGPT',alias:true,exe:'ChatGPT.exe',cli:'verified-cli.exe'}),activate=()=>process.exit(9),expectClient=()=>{},confirmServer=(pid,cli)=>cli==='verified-cli.exe'&&pid===process.pid&&process.env.MODE!=='wrong',windowVisible=()=>false,owner=()=>42,verify=()=>{}`)
  put('connection.mjs',`import {probe,verifySurface} from './surface.mjs'
    let visits=0;export async function connect(){return {evaluate:async s=>s===probe?(process.env.MODE==='login'||(process.env.MODE==='transient'&&visits++===0)?'login':'codex'):s===verifySurface?'enabled':'ok',close(){this.closed=true}}}`)
  put('theme/bridge.mjs',`export const ensureVisual=async()=>'Codex Luma dark',removeVisual='remove'`)
  put('theme/usage.mjs',`export const monitorUsage=()=>()=>{}`)
  await t.test('第三方重启等待旧进程退出，按相同连接重新挂载并更新进程编号',async()=>{
    const p=spawn(process.execPath,['worker.mjs','--run'],{cwd:root,env:{...process.env,MODE:'restart',LOCALAPPDATA:root}})
    t.after(()=>p.kill());const done=once(p,'close'),lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    const next=async()=>(await lines.next()).value
    assert.match(await next(),/桌面入口/)
    for(const pid of [42,43]){
      p.stdin.write('start:'+revision+'\n')
      assert.equal(await next(),'ui:managed:'+pid)
      assert.match(await next(),/工作区，增强已启用/)
      if(pid===42){assert.equal(await next(),'ui:unmanaged');assert.match(await next(),/桌面应用已退出/)}
    }
    p.stdin.end();assert.equal((await done)[0],0)
  })
  for(const [MODE,expected] of [['official',/工作区，增强已启用/],['signedout',/无法确认官方账号.*未自动切换/],['blocked',/启动被阻止.*EPERM/],['missing',/未确认第三方/],['wrong',/未确认第三方/],['login',/仍显示登录页.*增强未启用/],['transient',/工作区，增强已启用/],['ready',/工作区，增强已启用/]]){
    const p=spawn(process.execPath,['worker.mjs','--run'],{cwd:root,env:{...process.env,MODE,LOCALAPPDATA:root}})
    t.after(()=>p.kill());const done=once(p,'close'),lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    assert.match((await lines.next()).value,/桌面入口/);p.stdin.write('start\n');assert.match((await lines.next()).value,/启动指令无效/);p.stdin.write((['official','signedout'].includes(MODE)?'start-chatgpt:':'start:')+revision+'\n');assert.match((await lines.next()).value,expected)
    if(MODE==='ready'){p.stdin.write('start-native\n');assert.match((await lines.next()).value,/连接设置已变化/)}
    p.stdin.end();assert.equal((await done)[0],0)
  }
})

import {createHash} from 'node:crypto'
import {existsSync,symlinkSync} from 'node:fs'
import {resolveCli} from '../windows/cli.mjs'
function runtimeFixture(t){
  const root=mkdtempSync(join(tmpdir(),'Luma 商店 '));t.after(()=>rmSync(root,{recursive:true,force:true}))
  const desktop=join(root,'app','ChatGPT.exe'),resources=join(root,'app','resources')
  mkdirSync(resources,{recursive:true})
  const files=['codex.exe','codex-code-mode-host.exe','codex-windows-sandbox-setup.exe','codex-command-runner.exe']
  const manifest=files.map(name=>{
    const bytes='fixture '+name;writeFileSync(join(resources,name),bytes)
    return `${name}\0${createHash('sha256').update(bytes).digest('hex')}\0`
  }).join('')
  const cache=join(root,'OpenAI','Codex','bin',createHash('sha256').update(manifest).digest('hex').slice(0,16))
  const populate=()=>{mkdirSync(cache,{recursive:true});for(const name of files)copyFileSync(join(resources,name),join(cache,name))}
  return {root,desktop,resources,files,cache,populate}
}
test('Windows 仅使用当前桌面包四个文件均匹配的现有运行时，不创建缓存或回退到商店 exe',t=>{
  const {root,desktop,cache,populate,files,resources}=runtimeFixture(t)
  assert.throws(()=>resolveCli(desktop,root),{runtimeReason:'CACHE_MISSING'});assert(!existsSync(cache))
  populate();assert.equal(resolveCli(desktop,root),join(cache,'codex.exe'))
  for(const name of files){
    writeFileSync(join(cache,name),'different');assert.throws(()=>resolveCli(desktop,root),{runtimeReason:'CACHE_MISMATCH'})
    assert.equal(readFileSync(join(cache,name),'utf8'),'different');populate()
  }
  writeFileSync(join(resources,'codex.exe'),'upgrade');assert.throws(()=>resolveCli(desktop,root),{runtimeReason:'CACHE_MISSING'})
})
test('Windows 拒绝额外 DLL、链接及缺失的辅助程序',t=>{
  const {root,desktop,cache,populate,files,resources}=runtimeFixture(t);populate()
  const dll=join(cache,'bad.dll');writeFileSync(dll,'test');assert.throws(()=>resolveCli(desktop,root),{runtimeReason:'CACHE_UNSAFE'});rmSync(dll)
  const helper=join(cache,files[1]);rmSync(helper);assert.throws(()=>resolveCli(desktop,root),{runtimeReason:'CACHE_MISSING'})
  if(process.platform!=='win32'){symlinkSync(join(resources,files[1]),helper);assert.throws(()=>resolveCli(desktop,root),{runtimeReason:'CACHE_UNSAFE'})}
})
test('官方策略查询参数原样保留，不标记为正式后端，拒绝退出登录和额外配置',()=>{
  const info=JSON.stringify({name:'codex_desktop',title:'Codex Desktop',version:'26.1218.6710'})
  assert.equal(serverArguments(request,'catalog').startup,false)
  for(const method of ['--startup-oauth','--print-startup-config']){
    const args=[...request.args,method,'--startup-client-info',info]
    const plan=serverArguments({...request,args},'catalog');assert.equal(plan.startup,true);assert.deepEqual(plan.argv.slice(-args.length),args)
    for(const more of [['--startup-sign-out'],['-c','model_provider="other"'],[method]])assert.throws(()=>serverArguments({...request,args:[...args,...more]},'catalog'))
  }
})
