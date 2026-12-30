// Local, read-only Codex turn metrics. Keep message bodies out of metrics.
// Voice history uses only spoken segments and IDs of explicitly promoted Markdown.
import {streamClock} from './stream-clock.mjs'
import {performanceIndex} from './performance.mjs'
import {homedir} from 'node:os'
import {join,basename,sep} from 'node:path'
import {execFileSync} from 'node:child_process'
import {realpathSync,statSync,createReadStream,readdirSync} from 'node:fs'
import {createInterface} from 'node:readline'
const home=process.env.CODEX_HOME||join(homedir(),'.codex')
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const count=n=>Number.isSafeInteger(n)&&n>=0
const cache=new Map(),clock=streamClock(home)
function messageText(item){
  if(Array.isArray(item?.content))return item.content.map(part=>typeof part?.text==='string'?part.text:'').join('')
  return typeof item?.text==='string'?item.text:''
}
function estimateTokens(text){
  let tokens=0
  for(const char of text)tokens+=char.codePointAt(0)<128?.25:1
  return Math.round(tokens)
}
function threadField(id,field){
  const db=readdirSync(home).filter(f=>/^state_\d+\.sqlite$/.test(f)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).at(-1)
  if(!db||!uuid.test(id))return
  if(process.platform==='win32'){
    const {DatabaseSync}=process.getBuiltinModule('node:sqlite')
    const database=new DatabaseSync(join(home,db),{readOnly:true})
    try{return database.prepare(`SELECT ${field} AS value FROM threads WHERE id=? LIMIT 1`).get(id)?.value}
    finally{database.close()}
  }
  return execFileSync('/usr/bin/sqlite3',['-readonly',join(home,db),"select "+field+" from threads where id='"+id+"' limit 1"],{encoding:'utf8',timeout:1500,stdio:['ignore','pipe','ignore']}).trim()
}
export function threadProvider(id){
  try{return threadField(id,'model_provider')}catch{return null}
}
function locate(id){
  const path=threadField(id,'rollout_path')
  if(!path)return
  const file=realpathSync(path)
  if(!file.startsWith(realpathSync(join(home,'sessions'))+sep)||!basename(file).endsWith('.jsonl')||!basename(file).includes(id))return
  return file
}
export function recordVoice(state,event){
  const b=event.payload
  if(event.type==='realtime_item'&&b.type==='realtime_session_started'){
    state.voice={session:b.realtime_session_id,seen:new Set(),items:[]}
    return
  }
  const v=state.voice
  if(!v)return
  if(event.type==='event_msg'&&b.type==='task_started'){
    if(!v.turn){
      v.turn=b.turn_id
      state.voices??=new Map()
      state.voices.set(v.turn,v.items)
    }
    return
  }
  if(event.type!=='realtime_item'||b.realtime_session_id!==v.session)return
  if(b.type==='realtime_session_closed'){state.voice=null;return}
  if(!b.id||v.seen.has(b.id))return
  v.seen.add(b.id)
  if(b.type==='bem_item_promoted'&&b.presentation?.type==='inline_markdown'&&typeof b.item_id==='string'){
    v.items.push({markdown:b.item_id})
  }
  if(b.type!=='transcript_segment'||!['user','assistant'].includes(b.role)||typeof b.text!=='string'||!b.text.trim())return
  const last=v.items.at(-1)
  if(last?.role===b.role)last.text+=b.text
  else v.items.push({role:b.role,text:b.text})
}
// The request record and token_count describe the same usage. Keep totals separate
// from decode timing so rejected samples never remove the other footer metrics.
function requestUsage(t,b,end){
  const id=b.response_id||b.message_id,u=b.usage
  if(!id||!u){t.conflict=true;return}
  const sample={thread:b.thread_id,output:u.output_tokens,reason:u.reasoning_output_tokens??0,input:u.input_tokens,
    ms:b.streaming_duration_ms,first:b.time_to_first_token_ms,model:b.model,toolOnly:b.tool_only===true}
  const prev=t.requests.get(id)
  if(prev){
    if(Object.keys(sample).some(k=>prev[k]!==sample[k])||t.items.length)t.conflict=true
    return
  }
  t.requests.set(id,{...sample,end,ready:t.ready,items:t.items})
  t.items=[];t.ready=end;t.completion=null
}
function median(values){
  const sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2)
  return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2
}
function reliableRate(s,history){
  const rate=s.output*1000/s.ms
  if(!Number.isFinite(rate)||rate<=0)return false
  if(s.ms>=1000)return true
  if(rate>800||s.ms<500&&s.ms*10<s.ms+s.first)return false
  if(s.toolOnly&&s.first>=2000&&s.first>=20*s.ms)return false
  if(history.length<5)return true
  const center=median(history),mad=median(history.map(v=>Math.abs(v-center)))
  return rate<=Math.max(8*center,center+12*mad)
}
function decodeTiming(state,t,row,answer){
  if(t.conflict||t.invalid||!row.output)return
  const samples=[...t.requests.values()]
  if(!samples.length&&row.calls===1)samples.push({output:row.output,reason:row.reason})
  if(samples.length!==row.calls||samples.some(s=>!count(s.output)||!count(s.reason)||s.reason>s.output))return
  if(samples.reduce((n,s)=>n+s.output,0)!==row.output||samples.reduce((n,s)=>n+s.reason,0)!==row.reason)return
  if(answer?.tokens&&answer.tokens+row.reason>row.output)return
  // Keep compression in turn usage and as a time boundary, never in decode speed.
  const normal=samples.filter(s=>!s.compaction)
  if(!normal.length||new Set(normal.map(s=>s.model).filter(Boolean)).size>1)return
  const single=samples.length===1
  const missing=normal.some(s=>s.ms==null)
  const times=missing?state.clock?.(t,samples):null
  const incomplete=samples.some((s,i)=>!s.compaction&&s.ms==null&&!times?.[i])
  if(incomplete&&state.clock&&t.start&&samples.some(s=>s.items?.length)&&row.at<=Date.now()&&row.at+10000>Date.now()){
    row.retry=true
  }
  const estimate=single&&!row.retry&&!t.tool&&!normal[0].toolOnly&&!normal[0].items?.some(item=>item.type.endsWith('_call'))&&
    count(row.first)&&row.ms>row.first?row.ms-row.first:null
  const timed=[]
  for(const [i,s] of samples.entries()){
    if(s.compaction||s.ms!=null&&(!count(s.ms)||!s.ms)||s.first!=null&&!count(s.first))continue
    const time=times?.[i],ms=s.ms??(time?time[0]/1000:estimate)
    if(!Number.isFinite(ms)||ms<=0)continue
    timed.push({output:s.output,ms,first:s.first??(i===0?row.first:null)??time?.[1]??0,
      toolOnly:s.toolOnly||!!s.items?.length&&s.items.every(item=>item.type.endsWith('_call'))})
  }
  if(!timed.length||timed.reduce((n,s)=>n+s.ms,0)>row.ms)return
  const profile=JSON.stringify([normal[0].model||t.model,t.effort,t.tier])
  state.profiles??={}
  const history=state.profiles[profile]??=[]
  let us=0,tokens=0,calls=0
  for(const s of timed){
    if(!reliableRate(s,history))continue
    if(!row.retry&&s.ms>=1000)history.push(s.output*1000/s.ms)
    us+=Math.round(s.ms*1000);tokens+=s.output;calls++
  }
  if(!us){if(!row.retry)row.filtered=true;return}
  // Keep partial observations out of the model comparison and trend inputs.
  if(calls<normal.length){
    row.partial={tokens,ms:us/1000,calls}
    return
  }
  row.decodeMs=us/1000
  row.decodeTokens=tokens
  row.decodeCalls=calls
  row.approximate=missing
  if(times?.some(Boolean))row.reconstructed=true
}
export function record(state,event){
  const b=event.payload
  if(b)recordVoice(state,event)
  if(!b)return
  const active=state.turn
  if(event.type==='compacted'&&active){
    const id=b.compaction_response_id,sample=active.requests.get(id)
    if(!sample||sample.compaction||b.latest_token_usage_record?.response_id&&b.latest_token_usage_record.response_id!==id)active.conflict=true
    else sample.compaction=true
    active.ready=Date.parse(event.timestamp)
  }
  if(active&&event.type==='response_item'){
    const at=Date.parse(event.timestamp)
    if(['reasoning','function_call','custom_tool_call','web_search_call'].includes(b.type)||b.type==='message'&&b.role==='assistant'){
      const item={type:b.type,at},done=active.completion
      // A rollout can be written well after the stream ended. Keep independent
      // timing only for delayed items, preserving the usual cache signature.
      if(done&&done.id===b.id&&done.type===b.type&&at-done.end>=100){
        item.start=done.start;item.end=done.end
      }
      active.completion=null
      active.items.push(item)
    }else if(['function_call_output','custom_tool_call_output'].includes(b.type)){
      active.ready=at;active.tool=true
    }
  }
  if(active&&active.id===b.turn_id){
    if(event.type==='token_usage_record')requestUsage(active,b,Date.parse(event.timestamp))
    if(event.type==='turn_context')Object.assign(active,{model:b.model,effort:b.effort,tier:b.service_tier})
  }
  if(event.type!=='event_msg')return
  if(b.type==='task_started'){
    const start=Date.parse(event.timestamp)
    state.turn={start,ready:start,items:[],id:b.turn_id,input:0,output:0,reason:0,calls:0,requests:new Map()}
    return
  }
  const t=state.turn
  if(b.type==='token_count'){
    const usage=b.info?.last_token_usage,total=b.info?.total_token_usage
    if(!usage)return
    const key=total&&[total.input_tokens,total.output_tokens,total.reasoning_output_tokens].join('/')
    if(key&&key===state.previous)return
    state.previous=key
    if(!t)return
    if(![usage.input_tokens,usage.output_tokens,usage.reasoning_output_tokens].every(count)){t.invalid=true;return}
    t.input+=usage.input_tokens;t.output+=usage.output_tokens;t.reason+=usage.reasoning_output_tokens;t.calls++
  }
  if(!t||b.turn_id!==t.id)return
  if(b.type==='item_completed'){
    const {item,started_at_ms:start,completed_at_ms:end}=b
    const type=item?.type==='Reasoning'?'reasoning':item?.type==='AgentMessage'?'message':null
    t.completion=type&&typeof item.id==='string'&&item.id&&count(start)&&count(end)&&end>start?
      {type,id:item.id,start,end}:null
  }
  if(b.type==='item_completed'&&!['AgentMessage','Reasoning','UserMessage'].includes(b.item?.type))t.tool=true
  if(b.type==='item_completed'&&b.item?.type==='AgentMessage'){
    const {started_at_ms:start,completed_at_ms:end}=b
    if(typeof b.item.id==='string'&&count(start)&&start>0&&count(end)&&end>start){
      const tokens=count(b.content_token_count)&&b.content_token_count>0?b.content_token_count:
        count(b.item.content_token_count)&&b.item.content_token_count>0?b.item.content_token_count:null
      t.messages??=[]
      t.messages.push({item:b.item.id,phase:b.item.phase,text:messageText(b.item),tokens,ms:end-start})
    }
    return
  }
  if(b.type==='turn_aborted')state.turn=null
  if(b.type!=='task_complete')return
  state.turn=null
  const row={id:t.id,at:Date.parse(event.timestamp)}
  if(count(b.duration_ms))row.ms=b.duration_ms
  if(count(b.time_to_first_token_ms))row.first=b.time_to_first_token_ms
  if(!t.calls&&!t.conflict&&!t.invalid){
    for(const s of t.requests.values()){
      if(![s.input,s.output,s.reason].every(count)){t.invalid=true;break}
      t.input+=s.input;t.output+=s.output;t.reason+=s.reason;t.calls++
    }
  }
  if(t.calls&&!t.invalid&&t.output>=t.reason){
    Object.assign(row,{input:t.input,output:t.output,reason:t.reason,calls:t.calls})
  }
  const messages=t.messages??[]
  let answer=messages.findLast(message=>message.phase==='final_answer')
  if(!answer&&typeof b.last_agent_message==='string')answer=messages.findLast(message=>message.text===b.last_agent_message)
  if(!answer&&messages.length===1)answer=messages[0]
  if(answer){
    const exact=answer.tokens
    const tokens=exact??estimateTokens(answer.text)
    if(tokens>0)row.answers=[{item:answer.item,tokens,ms:answer.ms,...(exact===null?{estimated:true}:{})}]
  }
  if(!b.error&&!['failed','interrupted','cancelled','canceled'].includes(b.status)){
    const body=row.answers?.[0]
    if(body&&answer.phase!=='commentary'&&(!row.ms||body.ms<=row.ms)&&
      (body.estimated||row.output==null||body.tokens<=row.output)&&reliableRate({output:body.tokens,ms:body.ms,first:0},[]))row.bodyRate=true
    decodeTiming(state,t,row,answer)
  }
  if(row.retry&&state.pending){
    delete t.messages
    state.pending.set(t.id,t)
  }
  state.rows.set(t.id,row)
}
export async function lookup(id,turns){
  if(!uuid.test(id))return []
  let state=cache.get(id)
  if(!state||Date.now()-state.checked>30000){
    const path=locate(id)
    if(!path)return []
    if(state?.path!==path)state={path}
    state.checked=Date.now()
    if(cache.size>=4&&!cache.has(id))cache.delete(cache.keys().next().value)
    cache.set(id,state)
  }
  await append(state)
  for(const [id,t] of state.pending){
    const row=state.rows.get(id)
    delete row.retry
    delete row.partial
    decodeTiming(state,t,row)
    if(!row.retry)state.pending.delete(id)
  }
  // Resumed sessions may split into multiple rollouts. Search only the same UUID.
  if(!state.historyChecked&&turns.some(t=>!state.rows.has(t))&&basename(state.path).includes(id+'_')){
    const root=realpathSync(join(home,'sessions'))
    const dirs=(path)=>readdirSync(path,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^\d+$/.test(e.name)).map(e=>join(path,e.name))
    const files=[]
    for(const year of dirs(root))for(const month of dirs(year))for(const day of dirs(month)){
      for(const f of readdirSync(day,{withFileTypes:true})){
        if(f.isFile()&&f.name.endsWith('.jsonl')&&(f.name.endsWith('-'+id+'.jsonl')||f.name.includes('-'+id+'_'))&&join(day,f.name)!==state.path)files.push(join(day,f.name))
      }
    }
    for(const path of files.sort().reverse()){
      const older={path}
      await append(older)
      for(const [k,v] of older.voices??[])if(!state.voices.has(k))state.voices.set(k,v)
      for(const [k,v] of older.pending)if(!state.rows.has(k))state.pending.set(k,v)
      for(const [k,v] of older.rows)if(!state.rows.has(k))state.rows.set(k,v)
    }
    state.historyChecked=true
  }
  return turns.map(k=>state.rows.get(k)).filter(Boolean)
}
async function append(state){
  const info=statSync(state.path)
  if(info.ino!==state.ino||info.size<state.offset)Object.assign(state,{clock,pending:new Map(),ino:info.ino,offset:0,rows:new Map(),voices:new Map(),voice:null,turn:null,previous:null,profiles:{},historyChecked:false})
  if(info.size>state.offset){
    const stream=createReadStream(state.path,{start:state.offset,end:info.size-1})
    const lines=createInterface({input:stream,crlfDelay:Infinity})
    for await(const line of lines){
      const len=Buffer.byteLength(line)
      if(state.offset+len>=info.size)break // incomplete trailing line
      if(/"type":\s*"(?:response_item|realtime_item|token_usage_record|turn_context|compacted|task_started|task_complete|turn_aborted|token_count|item_completed)"/.test(line.slice(0,256))){
        try{record(state,JSON.parse(line))}catch{if(state.turn)state.turn.invalid=true}
      }
      state.offset+=len+1
    }
  }
}
export function monitorUsage(connection,log){
  let pending=false,queued=false,stopped=false,lastError=''
  const api="window[Symbol.for('local.reader.usage')]"
  const voice="window[Symbol.for('local.luma.voiceHistory')]"
  const performance="window[Symbol.for('local.luma.performance')]"
  const load=performanceIndex(home,record)
  let job
  async function report(c,request){
    const controller=new AbortController()
    job=controller
    const send=async data=>{
      if(c!==connection()||controller.signal.aborted)return false
      return await c.evaluate(`String(${performance}?.receive(${request.id},${JSON.stringify(data)}))`)==='true'
    }
    try{
      const {rows,...status}=await load({from:request.from,rebuild:request.rebuild,signal:controller.signal})
      for(let i=0;i<rows.length;i+=500)if(!await send({rows:rows.slice(i,i+500)}))return
      await send({done:true,...status})
    }catch{await send({error:true}).catch(()=>{})}
    finally{if(job===controller)job=null}
  }
  async function tick(fast=false){
    const c=connection()
    if(stopped||!c||c.closed)return
    if(pending){if(fast)queued=true;return}
    pending=true
    try{
      const [req,page,query]=JSON.parse(await c.evaluate(fast?`JSON.stringify([${api}?.request(true)])`:
        `JSON.stringify([${api}?.request(),${voice}?.request(),${performance}?.request()])`))
      if(stopped||c!==connection())return
      if(!fast&&!query)job?.abort()
      else if(query&&!job&&Number.isSafeInteger(query.id)&&Number.isSafeInteger(query.from))void report(c,query)
      if(page&&uuid.test(page.id)&&Array.isArray(page.turns)){
        const turns=page.turns.filter(t=>uuid.test(t)).slice(0,100)
        await lookup(page.id,turns)
        const state=cache.get(page.id)
        const groups=turns.flatMap(turn=>{
          const items=state?.voices?.get(turn)
          return items?.length?[{turn,items,closed:state.voice?.turn!==turn}]:[]
        })
        if(groups.length&&c===connection())await c.evaluate(`String(${voice}?.receive(${JSON.stringify(page.id)},${JSON.stringify(groups)}))`)
      }
      if(!req||!uuid.test(req.id)||!Array.isArray(req.turns))return
      const rows=await lookup(req.id,req.turns.filter(t=>uuid.test(t)).slice(0,100))
      if(!stopped&&rows.length&&c===connection())await c.evaluate("String("+api+"?.receive("+JSON.stringify(req.id)+","+JSON.stringify(rows)+"))")
      lastError=''
    }catch(e){
      if(lastError!==e.name)log('统计暂不可用 · '+e.name)
      lastError=e.name
    }finally{
      pending=false
      if(queued){queued=false;void tick(true)}
    }
  }
  const timer=setInterval(tick,1500)
  function stop(){stopped=true;queued=false;clearInterval(timer);job?.abort()}
  stop.refresh=()=>tick(true)
  return stop
}

// Separate in-memory index. Only completed desktop turns within the verified
// route lifetime can contribute to the connection's local Token totals.
export function desktopTokens(root){
  const load=performanceIndex(root,(state,event)=>{
    const b=event.payload
    if(event.type==='token_usage_record'&&state.turn&&state.turn.id===b.turn_id){
      const key=b.response_id||b.message_id,u=b.usage
      if(!key||!count(u?.input_tokens)||!count(u.output_tokens)){state.invalid=true;return}
      const old=state.requests.get(key)
      if(old&&(old.input!==u.input_tokens||old.output!==u.output_tokens))state.invalid=true
      state.requests.set(key,{input:u.input_tokens,output:u.output_tokens})
      return
    }
    if(event.type!=='event_msg'||!['task_started','task_complete','turn_aborted','token_count'].includes(b?.type))return
    if(b.type==='task_started'){
      state.started=Date.parse(event.timestamp);state.requests=new Map();state.invalid=false;state.totals=new Set()
    }
    if(b.type==='token_count'&&state.turn){
      const total=b.info?.total_token_usage
      if(!total)return
      const key=[total.input_tokens,total.output_tokens,total.reasoning_output_tokens].join('/')
      if(state.totals.has(key))return
      state.totals.add(key)
    }
    if(b.type==='token_count'&&b.turn_id&&state.turn?.id!==b.turn_id)return
    record(state,event)
    if(b.type==='task_complete'){
      const row=state.rows.get(b.turn_id)
      if(!row)return
      row.started=state.started
      // Some clients emit both events for one request. Use one source per turn.
      if(!row.calls&&state.requests.size&&!state.invalid){
        row.input=row.output=0
        for(const r of state.requests.values()){row.input+=r.input;row.output+=r.output}
      }
    }
  },{persist:false})
  return async (route,now)=>{
    const from=Math.max(route.since,now-7*86400000)
    const {rows,skipped}=await load({from,signal:AbortSignal.timeout(12000)})
    return {skipped,rows:rows.filter(r=>r.desktop&&r.provider===route.provider&&r.started>=from&&r.started<=r.at&&r.at<=now)}
  }
}
