import {languageScript} from '../locales/catalog.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {runInNewContext} from 'node:vm'
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const read=name=>readFileSync(new URL('../theme/'+name,import.meta.url),'utf8')
test('预测仅接受单条短消息，过滤空结果、敏感信息及代替用户授权',()=>{
  const clean=runInNewContext(read('predictions.js')+';predictionText')
  for(const value of [null,'','NONE','NONE。','确认执行','可以执行','可以直接发布吗？','好的按推荐执行','直接发布','git push','sk-fake','token=secret','第一步\n第二步','a'.repeat(101)])assert.equal(clean(value),'')
  assert.equal(clean('可以先检查一下吗？'),'可以先检查一下吗？')
  assert.equal(clean(' 请列出仍未覆盖的测试。 '),'请列出仍未覆盖的测试。')
})
test('第三方预测按轮次请求，保护草稿、原生预测和输入法，释放过期任务',{skip:!existsSync(chrome)},t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-predict-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'test.html')
  writeFileSync(file,`<!doctype html><meta charset="utf-8"><style>${read('theme.css')}</style>
  <main><div data-response-update-thread="a" data-response-update-turn="1">模拟</div>
  <div data-composer-surface-variant><div class="ProseMirror" contenteditable="true"><p class="placeholder"><br></p></div></div></main>
  <article></article><output></output><script>${languageScript()}
${['panel-help','composer','predictions','role-memory','prompt-optimize','metrics'].map(n=>read(n+'.js')).join('\n')}
  ;(async()=>{
    const check=(v,m)=>{if(!v)throw Error(m)}
    const page=document.querySelector('article'),editor=document.querySelector('.ProseMirror'),row=document.querySelector('main>div'),box=editor.parentNode
    const controller=new AbortController(),ui=mountWriting({writing:page},controller.signal),api=ui.predictions
    const toggle=page.querySelector('#apiPrediction'),mode=runningMode=>page.updatePredictionStatus({runningMode,signedIn:false})
    const visible=()=>editor.dataset.lumaPrediction
    let calls=0,disposed=0,resolve,params,provider='cliproxyapi',fail=false
    const manager={getCachedConversationMetadata:async()=>({threadSource:'user',latestTurnId:row.dataset.responseUpdateTurn,modelProvider:provider}),
      sendRequest(method,p){calls++;params=p;if(fail)throw Error('offline');const req=new Promise(r=>resolve=r);req[Symbol.dispose]=()=>disposed++;return req}}
    const finish=async(id,answer='请列出待测项',sourceTurnId=id)=>{
      row.dataset.responseUpdateTurn=id
      const task=api.completed(manager,'a',{id,status:'completed'})
      await Promise.resolve();resolve?.({sourceTurnId,text:answer});await task
    }
    const confirm=page.querySelector('#prediction-confirm'),accept=()=>page.querySelector('#prediction-enable').onclick({isTrusted:true})
    const cancel=()=>page.querySelector('#prediction-cancel').click()
    mode('proxy');toggle.click();check(!confirm.hidden&&!toggle.checked&&confirm.previousElementSibling.contains(toggle),'预测确认位于开关下方')
    page.querySelector('#prediction-enable').click();check(!toggle.checked,'合成点击不得授权')
    cancel();await finish('1');check(!calls&&!toggle.checked,'取消授权不启用预测')
    toggle.click();accept()
    const catchUp=page.querySelector('#catchUp');check(!catchUp.checked&&!page.querySelector('#catch-up-setting').hidden,'补算默认关闭且入口随主开关显示')
    catchUp.click();check(!confirm.hidden&&confirm.previousElementSibling.contains(catchUp)&&confirm.textContent.includes('24'),'补算确认位于对应开关下方')
    cancel();check(!catchUp.checked&&confirm.hidden,'取消补算不启用')
    catchUp.click();mode('chatgpt');accept();check(!catchUp.checked&&confirm.hidden,'模式变化后旧确认失效');mode('proxy')
    catchUp.click();accept();check(JSON.parse(localStorage.getItem('local.luma.writing.v1')).catchUp,'补算单独保存');catchUp.click()
    check(JSON.parse(localStorage.getItem('local.luma.writing.v1')).apiPrediction,'保存开关')
    mode('chatgpt');await finish('2');mode('proxy');provider='openai';await finish('3');check(!calls,'账号与旧会话保护')
    provider='luma_windows';await finish('4');check(calls===1&&visible()&&!editor.textContent&&getComputedStyle(editor,'::before').content.includes('列出'),'建议不入稿')
    check(params.threadId==='a'&&params.expectedTurnId==='4'&&params.disableMcp&&params.interruptOnCancel&&!('model'in params),'继承模型')
    await finish('4');check(calls===1,'重复通知')
    const sidebar=document.createElement('aside'),preview=document.createElement('div')
    sidebar.className='app-shell-left-panel';sidebar.innerHTML='<div data-sidebar-archive-thread-id="b">另一会话</div>'
    document.body.append(sidebar);preview.textContent='会话预览';document.body.append(preview)
    for(const role of ['dialog','menu','listbox']){
      preview.setAttribute('role',role);sidebar.firstChild.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));ui.refresh()
      check(visible()==='请列出待测项'&&calls===1&&!editor.textContent,'侧栏悬停保留预测 '+role)
    }
    preview.remove();sidebar.remove();ui.refresh()
    editor.removeAttribute('data-luma-prediction');ui.refresh()
    check(visible()==='请列出待测项'&&calls===1,'刷新恢复预测且不重复请求')
    editor.dispatchEvent(new CompositionEvent('compositionstart'));check(!visible(),'输入法取消');editor.dispatchEvent(new CompositionEvent('compositionend'))
    const chip=document.createElement('i');box.append(chip)
    for(const attr of ['data-attachment-id','data-cumberbatch','aria-label']){chip.setAttribute(attr,'移除引用');await finish('5');chip.removeAttribute(attr)}
    check(calls===1,'附件、原生预测和引用保护');chip.remove()
    const status=()=>page.querySelector('#api-status').textContent
    await finish('6','NONE');check(!visible()&&status().includes('未能预测'),'无结果')
    row.dataset.responseUpdateThread='b';ui.refresh();check(!status().includes('未能预测'),'会话状态隔离')
    row.dataset.responseUpdateThread='a';ui.refresh();check(status().includes('未能预测'),'返回原会话')
    await finish('7','迟到','6');check(!visible()&&status().includes('轮次不匹配'),'轮次校验')
    row.dataset.responseUpdateTurn='8';const pending=api.completed(manager,'a',{id:'8',status:'completed'});await Promise.resolve()
    editor.firstChild.textContent='原稿';editor.dispatchEvent(new Event('input',{bubbles:true}));resolve({sourceTurnId:'8',text:'迟到'});await pending
    await finish('9');check(disposed===1&&!visible()&&editor.textContent==='原稿'&&calls===4,'输入取消和保护草稿')
    editor.innerHTML='<p><br></p>';await finish('10');row.dataset.responseUpdateThread='b';ui.refresh();check(!visible(),'切换会话')
    const countA=calls
    const switchTo=(id,turn='10')=>{row.dataset.responseUpdateThread=id;row.dataset.responseUpdateTurn=turn;ui.refresh()}
    switchTo('a');check(visible()==='请列出待测项'&&calls===countA,'回到原会话恢复预测且不重新请求')
    switchTo('b');check(!visible(),'同轮次不同会话不能串用')
    const taskB=api.completed(manager,'b',{id:'10',status:'completed'});await Promise.resolve()
    resolve({sourceTurnId:'10',text:'请说明第二个方案'});await taskB
    check(visible()==='请说明第二个方案','第二个会话单独预测')
    window.dispatchEvent(new PopStateEvent('popstate'));editor.remove();ui.refresh()
    const replacement=document.createElement('div');replacement.className='ProseMirror';replacement.contentEditable='true';replacement.innerHTML='<p><br></p>'
    box.append(replacement);switchTo('a')
    check(replacement.dataset.lumaPrediction==='请列出待测项'&&!visible(),'输入框重建后仅绑定新节点')
    replacement.replaceWith(editor);switchTo('b');check(visible()==='请说明第二个方案'&&calls===countA+1,'来回切换保留各自结果')
    api.started('a');switchTo('a');check(!visible(),'后台新轮废弃已保存预测')
    switchTo('b','11');check(!visible(),'不同轮次不恢复')
    switchTo('a');editor.firstChild.textContent='已有草稿';switchTo('b');check(!visible()&&editor.textContent==='已有草稿','返回时保护已有草稿')
    editor.innerHTML='<p><br></p>';ui.refresh();check(!visible(),'清空草稿不复活旧预测')
    row.dataset.responseUpdateThread='a';fail=true;await finish('11');check(page.querySelector('#prediction-error').textContent.includes('失败'),'失败状态直接显示');fail=false
    await finish('12');check(!page.querySelector('#prediction-error').textContent,'恢复成功清除错误');api.started('a');check(!visible(),'新轮取消')
    await finish('13');toggle.click();check(!visible(),'关闭即时生效')
    toggle.click();accept();await finish('14',null);check(!visible()&&status().includes('没有返回'),'空文本')
    await finish('15','确认执行');check(!visible()&&status().includes('安全检查'),'拒绝代授权')
    editor.style.width='24px';await finish('16');check(!visible()&&status().includes('宽度'),'窄屏')
    editor.style.width='600px';ui.refresh();check(visible()==='请列出待测项','宽度恢复后重新显示');api.started('a');const before=calls
    await api.completed(manager,'a',{id:'17',status:'completed'})
    await new Promise(r=>setTimeout(r,450));row.dataset.responseUpdateTurn='17';ui.refresh()
    await new Promise(r=>setTimeout(r,200));check(calls===before+1,'延迟绘制后仅请求一次')
    resolve({sourceTurnId:'17',text:'可以先检查一下吗？'});await Promise.resolve()
    check(visible()==='可以先检查一下吗？'&&status().includes('已显示'),'正常追问显示')
    const menu=document.createElement('div');menu.setAttribute('role','menu');menu.textContent='菜单';box.append(menu);ui.refresh()
    check(!visible(),'输入框菜单暂时隐藏预测');menu.remove();ui.refresh()
    check(visible()==='可以先检查一下吗？'&&calls===before+1,'关闭菜单恢复原预测')
    switchTo('b');toggle.click();toggle.click();accept();switchTo('a','17')
    check(!visible(),'关闭功能清空后台会话预测')
    await finish('18');check(visible(),'新轮可再次预测');const route={ready:true,version:'v1',url:'https://example.test/v1',ids:['main','other'],model:'main'}
    page.setProvider(route);page.updatePredictionStatus({runningMode:'proxy',runningHost:'example.test',runningModel:'main'})
    const picker=page.querySelector('#prediction-model'),select=m=>{picker.value=m;picker.onchange()}
    check(picker.value===''&&picker.options.length===3,'默认跟随会话模型')
    select('other');check(!visible()&&page.querySelector('#model').value==='','新模型隔离旧预测，优化模型不变')
    page.setProvider(route);check(picker.value==='other','刷新服务保留已选预测模型')
    await finish('20');check(params.model==='other'&&visible(),'第三方预测使用独立模型')
    const previous=calls
    page.setProvider({...route,ids:['main']});await finish('21');check(!visible()&&calls===previous&&!page.querySelector('#prediction-unavailable').hidden,'模型下架暂停，不能静默改用主模型')
    page.setProvider(route);await finish('22');check(params.model==='other'&&calls===previous+1,'模型恢复')
    page.updatePredictionStatus({runningMode:'proxy',runningHost:'old.test',runningModel:'main'});await finish('23');check(calls===previous+1,'切换连接待重启时不把新模型发送给旧服务')
    mode('chatgpt');check(page.querySelector('#api-options').hidden,'官方预测不显示第三方模型')
    mode('proxy');select('');await finish('24');check(!('model' in params)&&visible(),'恢复跟随')
    controller.abort();check(!visible(),'热加载清理')
    document.querySelector('output').textContent='pass'
  })().catch(e=>document.querySelector('output').textContent=e.message)</script>`)
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'profile'),'--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:8000000,stdio:['ignore','pipe','pipe']})
  assert.equal(html.match(/<output>(.*?)<\/output>/)?.[1],'pass')
})

function simulation(){
  const store=new Map(),events={},timers=new Set(),calls=[]
  let now=1800000000000,api,controller
  const editor={dataset:{},offsetWidth:600,clientWidth:600,closest:()=>({querySelector:()=>null,querySelectorAll:()=>[]}),removeAttribute(){delete this.dataset.lumaPrediction},contains:()=>true}
  const state={account:'A',provider:'luma_windows',model:'one',age:1000,attached:true,answer:'请列出待测项目',status:'completed',thread:'a',turn:'first',text:''}
  const prefs={apiPrediction:true,catchUp:false},status={dataset:{}}
  const document={hidden:false,createElement:()=>({getContext:()=>({measureText:()=>({width:10})})}),addEventListener:(type,fn)=>events[type]=fn}
  const manager={
    getCachedConversationMetadata:async()=>({threadSource:'user',latestTurnId:state.turn,modelProvider:state.provider,latestModel:state.model,historyAttached:state.attached}),
    listThreadTurns:async(id,args)=>{assert.equal(args.itemsView,'notLoaded');assert.equal(args.limit,1);return {response:{data:[{id:state.turn,status:state.status,completedAt:(now-state.age)/1000}]}}},
    sendRequest:async(method,args)=>{calls.push(args);if(state.fail)throw Error('offline');return {text:state.answer,sourceTurnId:args.expectedTurnId}}
  }
  const setTimeout=(fn,delay)=>{const t={fn,at:now+delay};timers.add(t);return t}
  const mount=runInNewContext(read('composer.js')+'\n'+read('predictions.js')+';mountPredictions',{
    setTimeout,clearTimeout:t=>timers.delete(t),setInterval:()=>0,clearInterval(){},document,window:document,Date:{now:()=>now},
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},navigator:{locks:{request:async(k,fn)=>fn()}},
    getComputedStyle:()=>({paddingLeft:'0',paddingRight:'0'}),titleShell:()=>({account:state.account,router:{state:{location:{pathname:'/local/'+state.thread}}}})
  })
  function start(){
    controller?.abort();controller=new AbortController()
    api=mount({signal:controller.signal,prefs,status,snapshot:()=>({editor,thread:state.thread,turn:state.turn,text:state.text,route:state.thread})})
    api.mode(true,'example.test',state.model,state.override);api.connected(true,manager)
  }
  async function tick(ms=850){
    const end=now+ms
    while(true){
      const t=[...timers].sort((a,b)=>a.at-b.at)[0]
      if(!t||t.at>end)break
      now=t.at;timers.delete(t);await t.fn();await new Promise(resolve=>setImmediate(resolve))
    }
    now=end
  }
  start()
  return {state,prefs,calls,status,store,start,tick,visible:()=>editor.dataset.lumaPrediction,
    change(data){Object.assign(state,data);api.mode(true,'example.test',state.model,state.override);api.refresh()},hide(value){document.hidden=value;api.refresh()},
    escape(){events.keydown({key:'Escape',isTrusted:true,preventDefault(){},stopImmediatePropagation(){}})},
    finish:()=>api.completed(manager,state.thread,{id:state.turn,status:'completed'})}
}
test('补算默认关闭，等待稳定会话和上下文，仅请求最新一轮，重载恢复，忽略后不再出现',async()=>{
  const s=simulation();await s.tick();assert.equal(s.calls.length,0)
  s.prefs.catchUp=true;s.change({});await s.tick(650);s.change({thread:'b',attached:false});await s.tick(900);assert.equal(s.calls.length,0)
  s.change({attached:true});await s.tick();assert.equal(s.calls.length,1);assert.equal(s.calls[0].threadId,'b');assert.equal(s.visible(),s.state.answer)
  await s.finish();s.start();await s.tick();assert.equal(s.visible(),s.state.answer);assert.equal(s.calls.length,1)
  s.escape();s.start();await s.tick();assert.equal(s.visible(),undefined);assert.equal(s.calls.length,1)
  s.prefs.apiPrediction=false;s.change({});assert.equal(s.store.size,0)
})
test('补算按独立预测模型隔离缓存，重载复用，切回跟随时省略模型',async()=>{
  const s=simulation();s.prefs.catchUp=true
  s.change({override:'fast'});await s.tick();assert.equal(s.calls[0].model,'fast');assert.ok(s.visible())
  s.start();await s.tick();assert.equal(s.calls.length,1);assert.ok(s.visible())
  s.change({override:'other',answer:'请核查结果'});assert.ok(!s.visible());await s.tick()
  assert.equal(s.calls[1].model,'other');assert.equal(s.visible(),'请核查结果')
  s.change({override:''});assert.ok(!s.visible());await s.tick();assert.equal('model' in s.calls[2],false)
  assert.equal(s.state.model,'one')
})
test('后台完成只在恢复后补算，过期、进行中、草稿、未知时间及未加载不发送',async()=>{
  const s=simulation();s.prefs.catchUp=true;s.hide(true);await s.finish();await s.tick();assert.equal(s.calls.length,0)
  s.hide(false);await s.tick();assert.equal(s.calls.length,1)
  for(const item of [{turn:'2',age:86400001},{turn:'3',age:NaN},{turn:'4',age:1,status:'inProgress'},{turn:'5',status:'completed',text:'draft'},{turn:'6',text:'',attached:false}]){s.change(item);await s.tick(12000)}
  assert.equal(s.calls.length,1);assert.match(s.status.textContent,/未同步/)
})
test('隔离账号和模型，失败与 NONE 不自动重试，缓存过期不恢复',async()=>{
  const s=simulation();await s.finish();assert.ok(s.visible());s.change({account:'B'});await s.tick();assert.ok(!s.visible())
  s.change({account:'A',model:'two'});await s.tick();assert.ok(!s.visible())
  s.change({model:'one'});await s.tick();assert.ok(s.visible());s.hide(true);await s.tick(86400001);s.hide(false);await s.tick();assert.ok(!s.visible())
  s.prefs.catchUp=true
  for(const fail of [false,true]){s.change({turn:String(fail),fail,answer:'NONE'});await s.tick();s.start();await s.tick();assert.ok(!s.visible())}
  assert.equal(s.calls.length,3)
})
test('补算与完成通知竞争时只发一次，缓存限制为最近 100 个会话',async()=>{
  const s=simulation();s.prefs.catchUp=true;s.change({});await s.tick(799);await Promise.all([s.finish(),s.finish()]);await s.tick();assert.equal(s.calls.length,1)
  for(let i=0;i<101;i++){s.change({thread:'demo-'+i});await s.finish()}
  const rows=JSON.parse([...s.store.values()][0]);assert.equal(rows.length,100);assert.equal(rows.some(r=>r.key.includes('demo-0')),false)
})
