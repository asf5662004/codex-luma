// Local, read-only Codex turn metrics. Keep message bodies out of metrics.
// Voice history uses only spoken segments and IDs of explicitly promoted Markdown.
import {performanceIndex} from './performance.mjs'
import {homedir} from 'node:os'
import {join,basename,sep} from 'node:path'
import {execFileSync} from 'node:child_process'
import {realpathSync,statSync,createReadStream,readdirSync} from 'node:fs'
import {createInterface} from 'node:readline'
const home=process.env.CODEX_HOME||join(homedir(),'.codex')
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const count=n=>Number.isSafeInteger(n)&&n>=0
const cache=new Map()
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
export function record(state,event){
  const b=event.payload
  if(b)recordVoice(state,event)
  if(event.type!=='event_msg'||!b)return
  if(b.type==='task_started'){
    state.turn={id:b.turn_id,input:0,output:0,reason:0,calls:0}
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
      for(const [k,v] of older.rows)if(!state.rows.has(k))state.rows.set(k,v)
    }
    state.historyChecked=true
  }
  return turns.map(k=>state.rows.get(k)).filter(Boolean)
}
async function append(state){
  const info=statSync(state.path)
  if(info.ino!==state.ino||info.size<state.offset)Object.assign(state,{ino:info.ino,offset:0,rows:new Map(),voices:new Map(),voice:null,turn:null,previous:null,historyChecked:false})
  if(info.size>state.offset){
    const stream=createReadStream(state.path,{start:state.offset,end:info.size-1})
    const lines=createInterface({input:stream,crlfDelay:Infinity})
    for await(const line of lines){
      const len=Buffer.byteLength(line)
      if(state.offset+len>=info.size)break // incomplete trailing line
      if(/"type":"(?:realtime_item|task_started|task_complete|turn_aborted|token_count|item_completed)"/.test(line.slice(0,256))){
        try{record(state,JSON.parse(line))}catch{if(state.turn)state.turn.invalid=true}
      }
      state.offset+=len+1
    }
  }
}
export function monitorUsage(connection,log){
  let pending=false,lastError=''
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
  async function tick(){
    const c=connection()
    if(!c||c.closed||pending)return
    pending=true
    try{
      const [req,page,query]=JSON.parse(await c.evaluate(`JSON.stringify([${api}?.request(),${voice}?.request(),${performance}?.request()])`))
      if(!query)job?.abort()
      else if(!job&&Number.isSafeInteger(query.id)&&Number.isSafeInteger(query.from))void report(c,query)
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
      if(rows.length&&c===connection())await c.evaluate("String("+api+"?.receive("+JSON.stringify(req.id)+","+JSON.stringify(rows)+"))")
      lastError=''
    }catch(e){
      if(lastError!==e.name)log('统计暂不可用 · '+e.name)
      lastError=e.name
    }finally{pending=false}
  }
  const timer=setInterval(tick,1500)
  return ()=>{clearInterval(timer);job?.abort()}
}
