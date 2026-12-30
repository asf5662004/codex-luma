import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {runInNewContext} from 'node:vm'
import {roleMemory} from '../scripts/role-memory.mjs'
import {assistantService} from '../scripts/assistant-model.mjs'
const source=readFileSync(new URL('../theme/role-memory.js',import.meta.url),'utf8')
const {roleReceipts,roleProposal,sameRoleText}=runInNewContext(source+';({roleReceipts,roleProposal,sameRoleText})')
const initial={account:'test',thread:'',role:'纺织 MES 产品经理',revision:0,scope:3}
const item=(clientId,threadId='thread',turnId='turn')=>({method:'item/completed',params:{threadId,turnId,item:{type:'userMessage',clientId}}})
const finish=(status='completed',threadId='thread',id='turn')=>({method:'turn/completed',params:{threadId,turn:{id,status}}})
const fixture=()=>{
  let now=0
  const writes=[],r=roleReceipts(data=>writes.push(data),()=>now)
  return {r,writes,expire:()=>{now+=600001;r.prune()}}
}
test('U01 U07 R01 新会话必须同时具备原生映射、消息、轮次与成功结果，乱序只确认一次',()=>{
  for(const sequence of ['nmif','inmf','nifm','imfn','mnif']){
    const {r,writes}=fixture()
    assert.equal(r.submit(initial,'msg','','client'),true)
    const actions={n:()=>r.update('msg','thread','turn','native'),m:()=>r.update('msg','thread',null,'mapped'),i:()=>r.event(item('msg')),f:()=>r.event(finish())}
    for(const key of sequence){assert.equal(writes.length,0);actions[key]()}
    for(const action of Object.values(actions))action()
    assert.equal(writes.length,1);assert.equal(writes[0].thread,'thread');assert.equal(writes[0].clientUserMessageId,'msg')
    assert.equal('document' in writes[0],false)
  }
})
test('R02 R03 未知消息、缺少映射、冲突回执、工具消息、停止生成和清理均不得写入',()=>{
  for(const invalid of ['account','empty','map','wrong','thread','turn','tool','interrupted','unknown','disposed','expired','missing']){
    const {r,writes,expire}=fixture()
    r.submit({...initial,account:invalid==='account'?'':'test'},invalid==='empty'?null:'msg','',invalid==='missing'?null:'client')
    if(invalid!=='map')r.update('msg','thread',null,'mapped')
    r.update('msg',invalid==='thread'?'x':'thread',invalid==='turn'?'other':'turn','native')
    const event=item(invalid==='wrong'?'other':'msg')
    if(invalid==='tool')event.params.item.type='commandExecution'
    r.event(event)
    if(invalid==='disposed')r.reset()
    if(invalid==='expired')expire()
    r.event(finish(['unknown','interrupted'].includes(invalid)?invalid:'completed'))
    assert.equal(writes.length,0,invalid)
  }
})
test('Q2 R05 失败后须有原生重试关系和同一文档版本，旧成功不复活，过期不重试',()=>{
  for(const expired of [false,true]){
    const {r,writes,expire}=fixture(),document={}
    r.submit({...initial,document,thread:'thread'},'msg','thread')
    r.update('msg','thread','turn','native');r.event(item('msg'));r.event(finish('failed'));r.event(finish())
    assert.equal(writes.length,0)
    assert.equal(r.retry('msg','retry','thread',{}),false)
    if(expired)expire()
    assert.equal(r.retry('msg','retry','thread',document),!expired)
    r.update('retry','thread','retry-turn','native');r.event(item('retry','thread','retry-turn'));r.event(finish('completed','thread','retry-turn'))
    assert.equal(writes.length,expired?0:1)
  }
})
test('U03 U10 P04 临时视角、长期切换、手填、代码缩进、畸形提议及明确清除',()=>{
  const set={roleAction:'set',role:'数据库架构师'}
  assert.equal(roleProposal('排程',set,'产品经理',''),'产品经理')
  assert.equal(roleProposal('排程',set,'',''),set.role)
  assert.equal(roleProposal('这次作为专家',set,'','产品经理'),null)
  assert.equal(roleProposal('那插单呢',set,'数据库架构师','产品经理'),null)
  assert.equal(roleProposal('从现在起改为数据库架构师',set,'','产品经理'),set.role)
  assert.equal(roleProposal('排程',{...set,threadId:'x'},'',''),null)
  assert.equal(roleProposal('不要清除角色',{roleAction:'clear'},'','产品经理'),null)
  assert.equal(roleProposal('以后不要设定角色',{roleAction:'clear'},'','产品经理'),'')
  assert.ok(sameRoleText(' 检查表格','检查表格'))
  assert.ok(!sameRoleText('   foo()','foo()'));assert.ok(!sameRoleText('a\n  b','a\nb'))
})
test('U05 U06 U08 本地库按身份及会话隔离，拒绝旧版本、重复消息、损坏和清空后迟到写入',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'luma-role-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const base={...initial,thread:'thread',turnId:'turn',clientUserMessageId:'message',operation:'commit'}
  const store=changes=>roleMemory({...base,...changes},dir)
  const handle=assistantService(dir,()=>assert.fail('本地操作不能调用模型'))
  assert.equal((await handle({...base,kind:'role'})).revision,1)
  assert.equal(store({operation:'read'}).role,initial.role)
  assert.equal(store({operation:'read',account:'other'}).role,'')
  assert.equal(store({operation:'read',thread:'fork'}).role,'')
  assert.ok(store({turnId:'new',clientUserMessageId:'next'}).conflict)
  assert.ok(store({revision:1}).conflict)
  assert.equal(store({operation:'clear'}).revision,2)
  assert.ok(store({revision:1}).conflict)
  assert.equal(store({operation:'read'}).role,'')
  assert.ok(store({role:'token=secret'}).unavailable)
  const file=join(dir,'luma/roles.sqlite');writeFileSync(file,'invalid database')
  assert.ok(store({}).unavailable);assert.equal(readFileSync(file,'utf8'),'invalid database')
})
test('U02 U04 R04 R06 隔离桌面适配器核验编辑器对象、同步提交来源、原生消息 ID 并可完整卸载',()=>{
  const {r,writes}=fixture(),ac=new AbortController(),doc={},view={state:{doc}},editor={__reactFiberTest:{memoizedProps:{composerController:{view,getComputerUseAppMentions(){return []}}}}}
  view.dom=editor
  const owner=editor.__reactFiberTest.memoizedProps.composerController,tracker={start(){return 42},bindConversation(){},markTurnStarted(){}}
  const original=tracker.start,read=owner.getComputerUseAppMentions
  const env={tracker,owner,queueMicrotask,setInterval,clearInterval,composerSnapshot:()=>({editor,text:'同文'})}
  const observe=runInNewContext(source+';observeRoleSubmissions',env)
  const observer=observe(r,ac.signal,()=>initial.account,()=>{})
  observer.attach(()=>({j:tracker}));observer.connected(true)
  const submit=runInNewContext(`(message=>{owner.getComputerUseAppMentions();return tracker.start(message,'new_thread',null,'client')})`,env,{filename:'app://-/assets/async/647747.abcdef.js'})
  for(const id of ['undo','changed','other','valid']){
    observer.arm({editor,text:'同文'},{...initial,valid:()=>true})
    if(id==='undo')observer.clear()
    if(id==='changed')view.state.doc={}
    if(id==='other')tracker.start(id,'new_thread',null,'client');else assert.equal(submit(id),42)
    tracker.bindConversation(id,'thread');tracker.markTurnStarted(id,'thread',id)
    observer.event(item(id,'thread',id));observer.event(finish('completed','thread',id))
  }
  ac.abort();assert.equal(tracker.start,original);assert.equal(owner.getComputerUseAppMentions,read)
  assert.deepEqual(writes.map(x=>x.clientUserMessageId),['valid'])
})
