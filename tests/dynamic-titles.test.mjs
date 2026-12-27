import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=readFileSync(new URL('../theme/dynamic-titles.js',import.meta.url),'utf8')
const {evaluateTitle,titleMatches,titleRound}=runInNewContext(source+';({evaluateTitle,titleMatches,titleRound})')
const id='00000000-0000-0000-0000-000000000001'
function fixture(){
  const records={},writes=[],requests=[],turns=[]
  const meta={title:'整理 MES 需求',threadSource:'user'}
  const manager={getCachedConversationMetadata:async()=>({...meta}),listThreadTurns:async(_,options)=>({response:{data:turns.slice(0,options.limit)}}),
    setThreadTitleWithResult:async(...args)=>{writes.push(args);meta.title=args[1];return 'applied'}}
  const job={manager,records,id,active:()=>true,save:()=>{},generate:async request=>{requests.push(request);return {title:'配置网络代理',description:'UPDATE'}}}
  async function add(n){
    for(let i=0;i<n;i++){
      const last=String(turns.length+1)
      turns.unshift({id:last,status:'completed',items:[{type:'userMessage',content:[{type:'text',text:'问题'+last+' token=private'}]},{type:'commandExecution',command:'private'},{type:'agentMessage',phase:'commentary',text:'private'},{type:'agentMessage',phase:'final_answer',text:'回复'+last}]})
      meta.latestTurnId=job.last=last
      await evaluateTitle(job)
    }
  }
  return {job,meta,writes,requests,records,turns,add}
}
test('第 3、6 轮各评估一次，只传脱敏提问和最终回复，重复事件不触发',async()=>{
  const {add,job,requests,writes,records}=fixture()
  await add(2);assert.equal(requests.length,0)
  await add(1);await evaluateTitle(job);await add(3)
  assert.equal(requests.length,2);assert.equal(writes.length,1)
  assert.doesNotMatch(requests[0].prompt,/private/);assert.match(requests[0].prompt,/问题1.*回复3/)
  assert.doesNotMatch(requests[1].prompt,/问题1/)
  assert.equal(writes[0][2].expectedTitle,'整理 MES 需求');assert.equal(writes[0][2].expectedServerTitles[0],'整理 MES 需求');assert.ok(writes[0][2].requireAcknowledgement)
  assert.equal(titleMatches(JSON.parse(JSON.stringify(records)),'mes')[0][0],id)
  assert.equal(titleMatches(records,'无关').length,0)
})
test('话题不变、短暂偏移、异常输出、内容缺失均保留标题',async()=>{
  for(const result of [{description:'KEEP',title:'临时提问'},{description:'BRIEF',title:'临时提问'},{description:'UPDATE',title:'错\n行'},{description:'UPDATE',title:'token=private'},null]){
    const {job,add,writes}=fixture();job.generate=async()=>result
    await add(3)
    assert.equal(writes.length,0)
  }
  const {add,turns,requests}=fixture();await add(2);turns[0].items=[];await add(1);assert.equal(requests.length,0)
})
test('手动锁定、服务端拒绝及生成中改名、追加消息、关闭开关不会留下虚假历史',async()=>{
  for(const action of ['protected','skipped','rename','new','stop']){
    const {job,meta,records,add,writes}=fixture()
    let enabled=true
    job.active=()=>enabled
    job.manager.setThreadTitleWithResult=async()=>action
    job.generate=async()=>{
      if(action==='rename')meta.title='手动标题'
      if(action==='new')meta.latestTurnId='6'
      if(action==='stop')enabled=false
      return {description:'UPDATE',title:'新话题'}
    }
    if(['rename','new','stop'].includes(action))job.manager.setThreadTitleWithResult=async()=>writes.push(1)
    await add(3);assert.equal(writes.length,0);assert.equal(records[id].history,undefined)
    if(action==='protected')assert.ok(records[id].locked)
  }
})
test('首次加载跨页计数，排除中断、失败，回滚后重新计数',async()=>{
  const manager={listThreadTurns:async(_,o)=>({response:o.cursor?{data:[{id:'a',status:'completed'},{id:'b',status:'failed'}]}:{data:[{id:'d',status:'completed'},{id:'c',status:'interrupted'}],nextCursor:'x'}})}
  assert.equal(await titleRound(manager,id,'d',{last:'removed',count:42}),2)
  assert.equal(await titleRound(manager,id,'d',{last:'a',count:12}),13)
})

test('面板按账号检索历史，点击跳转原会话，切换账号后不能打开旧结果',async()=>{
  const nodes={},storage=new Map(),routes=[]
  const element=()=>({addEventListener(){},replaceChildren(){this.items=[]},append(button){this.items.push(button)}})
  const root={getElementById:key=>nodes[key]??=element(),querySelector:element}
  const account={accountId:'one',router:{navigate:url=>routes.push(url)}}
  const main={__reactFiberMock:{memoizedProps:{value:account}}}
  const document={scripts:[],querySelector:()=>main,createElement:element}
  const mount=runInNewContext(source+';mountDynamicTitles',{document,localStorage:{getItem:key=>storage.get(key)}})
  storage.set('luma-title-history-v1/one',JSON.stringify({[id]:{title:'当前标题',history:['旧项目']}}))
  let closed=false
  mount(root,{},new AbortController().signal,()=>{closed=true})
  const search=nodes['title-search'],list=nodes['title-results']
  search.value='旧项目';search.oninput();assert.equal(list.items.length,1)
  const [button]=list.items
  await button.onclick();assert.deepEqual(routes,['/local/'+id]);assert.ok(closed)
  account.accountId='two';await button.onclick();assert.equal(routes.length,1)
  search.oninput();assert.equal(list.items.length,0)
})


test('共享构建包实际包含动态标题注册和历史搜索入口',()=>{
  const bundle=readFileSync(new URL('../theme/visual.js',import.meta.url),'utf8')
  assert.match(bundle,/function mountDynamicTitles\(/)
  assert.match(bundle,/mountDynamicTitles\(panel\.writing\.getRootNode\(\)/)
  assert.match(bundle,/id="title-search"/)
})

test('连续两轮已有完整问答即可评估，保留旧计数，拒绝缺失的最近一轮',async()=>{
  const {job,records,requests,turns,add}=fixture()
  await add(2);turns[1].items=[];await add(1)
  assert.equal(requests.length,1)
  assert.match(requests[0].prompt,/最近连续两轮/)
  assert.match(requests[0].prompt,/同一项目/)
  assert.match(records[id].checks[0].reason,/已更新/)
  records[id]={count:13,last:'3',history:['旧标题']}
  await add(1);assert.equal(requests.length,1)
  turns[0].items=[];await add(1)
  assert.equal(records[id].count,15);assert.equal(requests.length,1)
  assert.match(records[id].checks[0].reason,/缺少两轮/)
  assert.deepEqual(records[id].history,['旧标题'])
})
test('逐轮保留最近五次结果及原因，不记录模型原文或错误详情',async()=>{
  const {job,records,add}=fixture()
  job.generate=async()=>({description:'KEEP'});await add(6)
  job.generate=async()=>({description:'BRIEF'});await add(3)
  job.generate=async()=>{throw Error('private')};await add(3)
  job.generate=async()=>({description:'private'});await add(3)
  job.generate=async()=>({description:'UPDATE',title:'新标题'})
  job.manager.setThreadTitleWithResult=async()=>{throw Error('private')};await add(3)
  const checks=records[id].checks
  assert.deepEqual(Array.from(checks,c=>c.count),[18,15,12,9,6])
  assert.doesNotMatch(JSON.stringify(checks),/private|问题|回复/)
  for(const [i,re] of [/写入/,/格式异常/,/模型调用失败/,/稳定任务/,/仍能概括/].entries())assert.match(checks[i].reason,re)
})
test('按当前路由与账号展示评估，切换会话清理记录和展开状态',()=>{
  const nodes={},other=id.replace(/1$/,'2'),location={pathname:'/local/'+id}
  const account={accountId:'one',router:{state:{location},navigate(){}}}
  const main={__reactFiberMock:{memoizedProps:{value:account}}}
  const element=()=>({addEventListener(){},replaceChildren(){this.items=[]},append(line){this.items.push(line)}})
  const root={getElementById:key=>nodes[key]??=element(),querySelector:element}
  const document={scripts:[],querySelector:()=>main,createElement:element}
  const localStorage={getItem:key=>key.endsWith('/one')?JSON.stringify({[id]:{count:7,checks:[{count:6,reason:'保留'}]},[other]:{count:13}}):null}
  const mount=runInNewContext(source+';mountDynamicTitles',{document,localStorage})
  const refresh=mount(root,{dynamicTitles:true},new AbortController().signal,()=>{})
  const log=nodes['title-checks'],entries=nodes['title-entries']
  assert.equal(log.hidden,false);assert.match(entries.items[0].textContent,/第 6 轮 · 保留/)
  log.open=true;location.pathname='/local/'+other;refresh()
  assert.equal(log.hidden,true);assert.equal(log.open,false);assert.equal(entries.items.length,0)
  location.pathname='/local/'+id;refresh();assert.equal(log.hidden,false)
  account.accountId='two';refresh();assert.equal(log.hidden,true)
  const progress=runInNewContext(source+';titleProgress')
  assert.match(progress({count:13}),/第 15 轮/)
  assert.match(progress({count:6,checks:[{count:6,reason:'保留'}]}),/第 9 轮评估。第 6 轮保留/)
  assert.match(progress({locked:true}),/手动命名/)
})
