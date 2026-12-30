// Only numeric turn metrics and explicit historical labels enter the local index.
import {readdir,stat,readFile,writeFile,rename,rm} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {join,relative} from 'node:path'
import {streamClock} from './stream-clock.mjs'
import {randomUUID} from 'node:crypto'

const rollout=/^rollout-.*-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:_.*)?\.jsonl$/
const label=value=>typeof value==='string'&&value.length<=128&&!/[\x00-\x1f]|:\/\/|^sk-/i.test(value)?value:''
async function* files(dir,depth=0){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const path=join(dir,entry.name)
    if(depth<3&&entry.isDirectory()&&/^\d+$/.test(entry.name))yield* files(path,depth+1)
    const match=entry.isFile()&&entry.name.match(rollout)
    if(match)yield {path,thread:match[1]}
  }
}
// Work in bytes so a partially written line or CRLF never shifts the next offset.
async function scan(path,thread,info,old,record,signal,clock){
  if(old?.rateVersion!==2||old.retry||old?.ino!==info.ino||old.size>info.size||old.size===info.size&&old.modified!==info.mtimeMs)old=null
  if(old?.size===info.size)return old
  const result={rateVersion:2,ino:info.ino,size:info.size,modified:info.mtimeMs,offset:old?.offset||0,desktop:old?.desktop,provider:old?.provider||'',rows:[...old?.rows||[]]}
  result.profiles=structuredClone(old?.profiles||{})
  const state={clock,rows:new Map(),profiles:result.profiles,previous:old?.previous},contexts=new Map()
  let tail=[],offset=result.offset
  if(offset>=info.size)return result
  for await(const part of createReadStream(path,{start:offset,end:info.size-1,signal})){
    const chunk=part
    let start=0,end
    while((end=chunk.indexOf(10,start))!==-1){
      const piece=chunk.subarray(start,end),pos=offset
      const line=tail.length?Buffer.concat([...tail,piece]):piece
      tail=[]
      offset+=line.length+1;start=end+1
      if(!/"type":\s*"(?:response_item|session_meta|token_usage_record|compacted|turn_context|task_started|task_complete|turn_aborted|token_count|item_completed)"/.test(line.toString('utf8',0,256)))continue
      let event
      try{event=JSON.parse(line.toString())}catch{result.incomplete=true;continue}
      const b=event.payload
      if(!b)continue
      if(event.type==='session_meta'){
        result.desktop=['codex_desktop','codex_app','Codex Desktop'].includes(b.originator)&&!b.forked_from_id
        result.provider=label(b.model_provider)
        continue
      }
      if(event.type!=='event_msg'){record(state,event)}
      if(event.type==='turn_context'){
        contexts.set(b.turn_id,{desktop:result.desktop,model:label(b.model),effort:label(b.effort),provider:label(b.model_provider)||result.provider,tier:label(b.service_tier)})
        continue
      }
      if(event.type!=='event_msg')continue
      if(b.type==='task_started'){result.offset=pos;result.previous=state.previous}
      record(state,event)
      if(b.type!=='task_complete')continue
      const row=state.rows.get(b.turn_id)
      if(!row||!Number.isFinite(row.at)||b.error||['failed','cancelled','canceled','interrupted'].includes(b.status))continue
      if(row.retry)result.retry=true
      const a=row.answers?.[0]
      delete row.answers
      result.rows.push({...row,thread,...contexts.get(row.id),tokens:a?.tokens,body:a?.ms,estimated:a?.estimated})
      state.rows.delete(row.id)
      contexts.delete(row.id)
    }
    if(start<chunk.length)tail.push(chunk.subarray(start))
    if(!state.turn){result.offset=offset;result.previous=state.previous}
  }
  return result
}
export function performanceIndex(home,record,{persist=true}={}){
  const clock=streamClock(home)
  const root=join(home,'sessions'),cache=join(home,'luma-performance-v5.json')
  let index
  return async function load({from,rebuild,signal}){
    if(persist&&!index&&!rebuild){
      try{index=JSON.parse(await readFile(cache,'utf8'))}catch{index={}}
    }
    const next={},unique=new Map()
    let skipped=0,changed=!!rebuild
    for await(const {path,thread} of files(root)){
      signal?.throwIfAborted()
      const key=relative(root,path),old=rebuild?null:index?.[key]
      try{
        const info=await stat(path)
        if(info.mtimeMs<from&&!old)continue
        const file=await scan(path,thread,info,old,record,signal,clock)
        if(file!==old)changed=true
        if(file.incomplete)skipped++
        for(const row of file.rows)if(row.at>=from)unique.set(row.id,row)
        next[key]=file
      }catch(e){if(signal?.aborted)throw e;skipped++}
    }
    signal?.throwIfAborted()
    let volatile=false
    if(persist&&(changed||Object.keys(next).length!==Object.keys(index||{}).length)){
      const temp=cache+'.'+randomUUID()
      try{
        await writeFile(temp,JSON.stringify(next),{mode:0o600,flag:'wx'})
        await rename(temp,cache)
      }catch{volatile=true;await rm(temp,{force:true}).catch(()=>{})}
    }
    index=next
    return {rows:[...unique.values()].sort((a,b)=>b.at-a.at),skipped,volatile}
  }
}
