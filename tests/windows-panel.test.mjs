import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {randomUUID} from 'node:crypto'
import {attachPanel} from '../windows/panel.mjs'
import {readFileSync} from 'node:fs'

function fixture(){
  const nodes={},window={},calls=[],results=[]
  for(const [,id] of readFileSync('theme/panel.js','utf8').matchAll(/id="([\w-]+)"/g))nodes[id]={dataset:{},style:{}}
  const root={getElementById:id=>nodes[id]}
  const document={getElementById:id=>id==='cp-dock'?{shadowRoot:root}:null}
  const form=nodes['provider-form'],writing=nodes.writing
  nodes['provider-restart'].closest=()=>({})
  form.showRoute=(mode,label,detail,state)=>{form.route={mode,label,detail,state}}
  form.renderAccount=profile=>{form.account=profile}
  form.connect=(state,send)=>{form.state=state;form.send=send}
  writing.connectAssistant=send=>{writing.send=send}
  form.receive=writing.receive=(id,result)=>results.push([id,result])
  const c={send:async(method,{name})=>{assert.equal(method,'Runtime.addBinding');window[name]=payload=>c.onBinding({name,payload})},
    evaluate:async code=>runInNewContext(code,{window,document,setTimeout,clearTimeout})}
  const state={version:'A',saved:true,ready:true,url:'https://example.invalid/v1',model:'main',ids:['main','aux']}
  const invoke=async data=>{calls.push(data);return data.kind==='state'?{state}:data.kind==='save'?{state:{...state,version:'B'}}:{tested:true}}
  return {c,calls,nodes,form,writing,invoke,results,window,state,document}
}
test('Windows panel uses real element IDs, attaches once, and labels pending changes',async()=>{
  const {c,calls,nodes,form,writing,invoke,results}=fixture()
  const named=async data=>{const result=await invoke(data);if(result.state)result.state.displayName=data.kind==='save'?'Next':'Current';return result}
  await attachPanel(c,'A',named);await attachPanel(c,'A',named)
  assert.equal(calls.length,1);assert.equal(form.state.pending,false)
  for(const id of ['provider-view','provider-copy','main-modes','provider-account-box','check-update','startup-group'])assert(!nodes[id].hidden)
  assert.match(nodes['layout-note'].textContent,/Alt\+Shift\+P/)
  assert.match(nodes['startup-note'].textContent,/Windows 托盘/)
  assert.match(nodes['restart-label'].textContent,/询问是否重启/)
  assert.match(nodes['restart-note'].textContent,/请先保存任务/)
  assert.equal(form.route.label,'第三方 API')
  assert.equal(form.route.state.displayName,'Current')
  await form.send({id:1,kind:'save',version:'A'})
  assert.equal(form.route.label,'待重启')
  assert.equal(form.route.state.runningDisplayName,'Current')
  assert.equal(form.route.state.displayName,'Next')
  assert.equal(results[0][1].state.pending,true)
  assert.equal(results[0][1].state.runningModel,'main')
  assert.equal(results[0][1].state.runningHost,'example.invalid')
  await writing.send({kind:'test',version:'B',id:randomUUID()});assert(results[1][1].tested)
  delete form.binding;await attachPanel(c,'B',invoke);assert.equal(form.state.pending,true)
})
test('Windows panel rejects unknown actions, wrong channels and untrusted bindings',async()=>{
  const {c,calls,form,writing,invoke}=fixture();await attachPanel(c,'',invoke)
  for(const kind of ['delete','execute','optimize','state'])await form.send({id:2,kind,version:'A'})
  await writing.send({kind:'save',id:randomUUID(),version:'A'})
  await c.onBinding({name:c.panelName,payload:'untrusted/provider/{"id":1,"kind":"list","version":"A"}'})
  assert.equal(calls.length,1)
})
test('Windows assistant cancellation drops stale replies',async()=>{
  const {c,writing,invoke,results}=fixture()
  let aborted=false
  await attachPanel(c,'A',(data,signal)=>data.kind==='state'?invoke(data):new Promise(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve({text:'stale'})})))
  const id=randomUUID(),result=writing.send({id,kind:'optimize',version:'A'})
  await writing.send({id,kind:'cancel'});await result;assert(aborted);assert.equal(results.length,0)
})
test('Windows 账号卡、双模式和敏感动作接收应答，重启默认询问',async()=>{
  const {c,nodes,form,invoke,results}=fixture()
  await attachPanel(c,'A',async data=>{
    if(data.kind==='state')return invoke(data)
    if(data.kind==='login'||data.kind==='logout')return {profile:{signedIn:data.kind==='login'}}
    return {notice:data.kind}
  })
  assert.equal(nodes['provider-restart'].checked,true)
  for(const [id,kind] of ['login','chatgpt','proxy','copy','reveal','logout'].entries()){
    await form.send({id,kind,version:'A'})
    if(kind==='login'||kind==='logout')assert.equal(form.account.signedIn,kind==='login')
    else assert.equal(results[id][1].notice,kind)
  }
})
test('重启偏好保存后重载生效，拒绝合成事件，写入失败回滚',async()=>{
  const {c,invoke,nodes,form,state}=fixture();let writes=0
  const request=async data=>{
    if(data.kind!=='restartPreference')return invoke(data)
    if(++writes>1)throw Error('read-only')
    return {askRestart:state.askRestart=data.enabled}
  }
  await attachPanel(c,'A',request)
  const toggle=nodes['provider-restart'];assert.equal(toggle.checked,true)
  await toggle.onchange({isTrusted:false});assert.equal(writes,0)
  toggle.checked=false;await toggle.onchange({isTrusted:true});assert.equal(writes,1)
  delete form.binding;await attachPanel(c,'A',request);assert.equal(toggle.checked,false)
  toggle.checked=true;await toggle.onchange({isTrusted:true});assert.equal(toggle.checked,false)
  assert.equal(toggle.disabled,false);assert.match(nodes['restart-error'].textContent,/保存失败/)
})
test('登录成功后只询问一次，拒绝授权、关闭开关均不询问，保留第三方主对话',async t=>{
  const {c,invoke,nodes,form,state}=fixture();state.mainMode='proxy'
  const log=t.mock.method(console,'log',()=>{})
  await attachPanel(c,'A',async data=>data.kind==='login'?(data.id===1?{error:'取消'}:{state,profile:{signedIn:true},restart:true}):invoke(data))
  for(const [id,restart] of [[1,true],[2,false],[3,true]])await form.send({kind:'login',version:'A',id,restart})
  assert.deepEqual(log.mock.calls.map(i=>i.arguments),[['ui:profile'],['ui:profile'],['ui:restart']]);assert.equal(form.route.label,'第三方 API');assert.equal(form.current.pending,false)
})
test('同一面板持续刷新延迟的页面身份，身份失配恢复待同步，不重复请求账号',async()=>{
  const {c,invoke,nodes,form,window,calls}=fixture()
  await attachPanel(c,'A',invoke);form.updateAccount({signedIn:true,email:'test@example.invalid'})
  const pill=nodes['account-pill'];assert.equal(pill.textContent,'待同步')
  const user={userID:'fixture',customIDs:{account_id:'one'},email:'test@example.invalid'}
  window.__STATSIG__={instances:{one:{loadingStatus:'Ready',getContext:()=>({user,values:{evaluated_keys:structuredClone(user)}})}}}
  await attachPanel(c,'A',invoke);assert.equal(pill.textContent,'页面身份已就绪')
  user.email='other@example.invalid';await attachPanel(c,'A',invoke);assert.equal(pill.textContent,'待同步')
  assert.equal(calls.length,1);c.stopPanel();assert.equal(c.refreshProfile,null)
})
test('较早的账号查询不得覆盖后完成的设备码登录',async()=>{
  const {c,invoke,form}=fixture();let release
  await attachPanel(c,'A',data=>data.kind==='profile'?new Promise(r=>{release=r}):data.kind==='login'?{profile:{signedIn:true}}:invoke(data))
  const stale=c.refreshProfile();await form.send({id:1,kind:'login',version:'A'})
  release({profile:{signedIn:false}});await stale;assert.equal(form.account.signedIn,true)
})

test('Windows 运行诊断核对进程与启动副本，只向本机助手传递版本进行测试',async t=>{
  const {mkdtempSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const previous=process.env.CODEX_HOME,dir=mkdtempSync(join(tmpdir(),'win-diagnostic-'))
  process.env.CODEX_HOME=dir
  t.after(()=>{if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous;rmSync(dir,{recursive:true,force:true})})
  const {c,invoke,form,state,results}=fixture()
  state.mainMode='proxy'
  let verified=true,active={...state},tests=0
  await attachPanel(c,'A',async data=>{
    if(data.kind==='diagnose')return {saved:state,active}
    if(data.kind==='diagnoseTest'){tests++;assert.deepEqual(data,{kind:'diagnoseTest',version:'A'});return {tested:true}}
    return invoke(data)
  },false,()=>verified)
  const check=async(kind='diagnose')=>{
    await form.send({kind,id:results.length+1,version:'A',url:'https://ignored.invalid',key:'ignored'})
    return results.at(-1)[1].diagnostic
  }
  assert.ok((await check()).canTest);assert.equal(tests,0)
  assert.match((await check('diagnoseTest')).connection,/正常/);assert.equal(tests,1)
  verified=false;assert.equal((await check()).running,'未确认')
  verified=true;active.version='B';assert.equal((await check()).running,'未确认')
  active.version='A';state.version='B';state.model='new'
  const changed=await check();assert.match(changed.running,/main/);assert.match(changed.saved,/new/);assert.equal(changed.canTest,false)
})

test('Windows 日历绑定从公开时间线读取，不向账号助手转发',async t=>{
  const {c,calls,nodes,invoke}=fixture()
  const page=nodes['reset-calendar']
  let send,result
  page.connect=fn=>send=fn
  page.receive=(id,data)=>result=data
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({events:[{id:'123',type:'reset',announced_at:'2026-12-01T00:00:00Z',summary:'reset',url:'https://x.com/thsottiaux/status/123',confirmed:true}]})}))
  await attachPanel(c,'A',invoke);await send(randomUUID())
  assert.equal(result.history.length,1);assert.equal(calls.length,1)
})

test('Windows 额度绑定仅使用查询通道，拒绝错误类型和过大请求',async()=>{
  const {c,calls,nodes,invoke}=fixture(),page=nodes['reset-calendar']
  let send
  page.connectQuota=fn=>send=fn
  await attachPanel(c,'A',invoke)
  const requests=[]
  const binding=c.onBinding
  c.onBinding=event=>{requests.push(event.payload);return binding(event)}
  await send({id:randomUUID(),kind:'save',source:'proxy'})
  await send({id:randomUUID(),kind:'load',source:'proxy',endpoint:'x'.repeat(9000)})
  assert.equal(requests.length,2);assert.equal(calls.length,1)
  assert.match(requests[0],/\/control\/\{"kind":"quota"/)
})

test('Windows 项目审阅请求仅走本地读取，不调用模型进程',async t=>{
  const {mkdtempSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const dir=mkdtempSync(join(tmpdir(),'luma-panel-')),old=process.env.CODEX_HOME
  t.after(()=>{if(old===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=old;rmSync(dir,{recursive:true,force:true})})
  process.env.CODEX_HOME=dir
  const {c,writing,invoke,results,calls}=fixture()
  await attachPanel(c,'A',invoke)
  const id=randomUUID()
  await writing.send({id,kind:'project',version:'A',thread:'missing'})
  assert.equal(calls.length,1);assert.equal(results[0][0],id);assert.equal(results[0][1].project,'')
})

function languageFixture(){
  const context=fixture()
  const layers={'72216192':{},other:{}}
  const original=function(name){
    const values=layers[name]
    return {name,__value:values,get:(key,fallback)=>values[key]??fallback}
  }
  const client={getLayer:original,getContext:()=>({user:{}})}
  const value={client,renderVersion:0,isLoading:false}
  let translation=false
  const hook={memoizedState:0,queue:{dispatch:update=>{
    hook.memoizedState=value.renderVersion=update(value.renderVersion)
    translation=client.getLayer('72216192').get('enable_i18n',false)
  }}}
  const parent={memoizedProps:{client},memoizedState:hook}
  const main={__reactFiber$test:{memoizedProps:{value},return:parent}}
  context.document.querySelector=()=>main
  const display=locale=>translation&&locale==='zh-CN'?'设置':'Settings'
  return {...context,display,client,original,layers,value,main}
}
test('Windows 第三方免登录仅补全缺失的界面翻译默认值，跟随 Codex 选择并在登录后撤销',async()=>{
  const {c,form,invoke,client,original,layers,value,display}=languageFixture()
  await attachPanel(c,'A',invoke)
  assert.equal(client.getLayer('72216192').get('enable_i18n',true),true)
  assert.equal(display('zh-CN'),'Settings')
  form.updateAccount({signedIn:false})
  assert.equal(display('zh-CN'),'设置');assert.equal(display('en-US'),'Settings')
  assert.equal(client.getLayer('other').get('enable_i18n',false),false)
  assert.equal(client.getLayer('72216192').get('locale_source','IDE'),'IDE')
  assert.deepEqual(layers['72216192'],{})
  await attachPanel(c,'A',invoke);assert.equal(value.renderVersion,1)
  layers['72216192'].enable_i18n=false
  assert.equal(client.getLayer('72216192').get('enable_i18n',true),false)
  form.updateAccount({signedIn:true});assert.equal(client.getLayer,original)
  assert.equal(display('zh-CN'),'Settings')
})
test('Windows 官方模式、未知账号、已登录、明确配置或不兼容页面均不干预翻译',async()=>{
  for(const [id,official,profile,explicit] of [['',false,{}],['A',true,{}],['A',false,{error:true}],['A',false,{signedIn:true}],['A',false,{},false],['A',false,{},true],['A',false,{},null]]){
    const {c,form,invoke,client,original,layers,value}=languageFixture()
    if(explicit!==undefined)layers['72216192'].enable_i18n=explicit
    await attachPanel(c,id,invoke,official);form.updateAccount({signedIn:false,...profile})
    assert.equal(client.getLayer,original);assert.equal(value.renderVersion,0)
  }
})

test('Windows 语言补充等待兼容的匿名页面，收到配置、登录或失去增强连接时撤销',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {c,form,invoke,client,original,layers,value,main}=languageFixture()
  const parent=main.__reactFiber$test.return
  main.__reactFiber$test.return=null
  await attachPanel(c,'A',invoke);form.updateAccount({signedIn:false})
  assert.equal(client.getLayer,original)
  main.__reactFiber$test.return=parent
  const user={userID:'signed-in'};client.getContext=()=>({user})
  await attachPanel(c,'A',invoke);assert.equal(client.getLayer,original)
  delete user.userID
  await attachPanel(c,'A',invoke);assert.notEqual(client.getLayer,original)
  layers['72216192'].enable_i18n=false
  await attachPanel(c,'A',invoke);assert.equal(client.getLayer,original)
  delete layers['72216192'].enable_i18n
  await attachPanel(c,'A',invoke);assert.notEqual(client.getLayer,original)
  for(let i=0;i<10;i++){t.mock.timers.tick(3500);form.keepLanguage()}
  assert.notEqual(client.getLayer,original)
  t.mock.timers.tick(21000);assert.equal(client.getLayer,original);assert.equal(value.renderVersion,4)
})

test('Windows 仅刷新翻译组件的语言缓存，登录后撤销临时补充',async()=>{
 const {c,form,invoke,main,client,original}=languageFixture()
 const node=main.__reactFiber$test,layer=original('72216192')
 const row=[1,2,3,4,client,'72216192',undefined,layer],other=[...row];other[5]='other'
 const flag=[layer,false],alt=[...row]
 node.memoizedProps.localeOverride='zh-CN';node.updateQueue={memoCache:{data:[flag,row,other]}}
 node.alternate={updateQueue:{memoCache:{data:[flag,alt]}}}
 await attachPanel(c,'A',invoke);form.updateAccount({signedIn:false})
 try{
 assert.equal(row[4],null);assert.equal(alt[4],null);assert.equal(other[4],client)
 assert.deepEqual(flag,[layer,false]);row[4]=client
 const pending=client.getLayer('72216192');assert.equal(pending.get('enable_i18n',false),true)
 form.syncLanguage();assert.equal(row[4],client)
 form.updateAccount({signedIn:true});assert.equal(row[4],null);assert.equal(client.getLayer,original);assert.equal(pending.get('enable_i18n',false),false)
 }finally{form.clearLanguage()}
})

test('Windows 翻译缓存延迟挂载时重试，已读取后不重复刷新',async()=>{
  const {c,form,invoke,main,client,original,value}=languageFixture()
  const node=main.__reactFiber$test,layer=original('72216192')
  const row=[1,2,3,4,client,'72216192',undefined,layer]
  const hook=node.return.memoizedState
  hook.queue.dispatch=update=>{hook.memoizedState=value.renderVersion=update(value.renderVersion)}
  await attachPanel(c,'A',invoke);form.updateAccount({signedIn:false})
  try{
    node.memoizedProps.localeOverride='zh-CN'
    node.updateQueue={memoCache:{data:[[layer,false],row]}}
    form.syncLanguage();assert.equal(row[4],null);assert.equal(value.renderVersion,2)
    row[4]=client
    assert.equal(client.getLayer('72216192').get('enable_i18n',false),true)
    form.syncLanguage();assert.equal(row[4],client);assert.equal(value.renderVersion,2)
  }finally{form.clearLanguage()}
})

test('Windows 角色存储只经本地桥接，不转给模型或账号服务',async t=>{
  const {mkdtempSync,rmSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path')
  const old=process.env.CODEX_HOME,home=mkdtempSync(join(tmpdir(),'luma-role-bridge-'))
  process.env.CODEX_HOME=home
  t.after(()=>{if(old===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=old;rmSync(home,{recursive:true,force:true})})
  const {c,writing,invoke,results,calls}=fixture();await attachPanel(c,'A',invoke)
  const send=operation=>writing.send({id:randomUUID(),kind:'role',operation,version:'A',account:'a',thread:'t',turnId:'1',clientUserMessageId:'m',scope:0,role:'设计师',revision:0})
  await send('commit');await send('read');await send('clear');await send('read')
  assert.equal(results[1][1].role,'设计师');assert.equal(results[3][1].role,'');assert.equal(calls.length,1)
})

test('Windows 完成通知只唤醒统计，不调用账号服务',async()=>{
  const {c,calls,window,invoke}=fixture()
  let wake,count=0
  window[Symbol.for('local.reader.usage')]={connect(fn){wake=fn}}
  c.refreshUsage=()=>count++
  await attachPanel(c,'A',invoke);await wake()
  assert.equal(count,1);assert.equal(calls.length,1)
})
