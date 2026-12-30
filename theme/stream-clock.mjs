// Match only stream boundaries. Never copy log messages, tool arguments or text.
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {existsSync} from 'node:fs'

const query=`SELECT ts,ts_nanos,
  instr(feedback_log_body,'handle_output_item_done:') AS done,
  instr(feedback_log_body,'ToolCall:') AS tool,
  CASE WHEN instr(feedback_log_body,'Output item item_type=') THEN
    substr(feedback_log_body,instr(feedback_log_body,'Output item item_type=')+22,24) END AS kind
  FROM logs WHERE thread_id=? AND ts BETWEEN ? AND ? AND target='codex_core::stream_events_utils'
  AND substr(ltrim(substr(feedback_log_body,instr(feedback_log_body,'turn_id=')+8),'"'),1,36)=?
  ORDER BY ts,ts_nanos,id`
// Each request owns its time interval. A broken pair must not shift later matches.
function interval(events,begin,end,lower,s){
  if(!s.items.length||end-begin!==2*s.items.length||events[begin].us<lower)return null
  for(const [j,item] of s.items.entries()){
    const a=events[begin+j*2],b=events[begin+j*2+1]
    if(a.done||!b.done||a.type!==item.type||b.type!==item.type&&!(b.tool&&item.type.endsWith('_call')))return null
    const lag=item.at*1000-b.us
    if(!Number.isFinite(lag)||lag< -100000)return null
    // Late writes need corroboration at both edges of this exact output item.
    if(lag>100000&&!(Math.abs(item.start*1000-a.us)<=5000&&Math.abs(item.end*1000-b.us)<=5000))return null
  }
  const first=events[begin].us,us=events[end-1].us-first
  if(!Number.isSafeInteger(us)||us<=0)return null
  return [us,Math.max(0,Math.round(first/1000-s.ready))]
}
function pair(events,start,samples){
  let i=0,lower=start*1000
  return samples.map(s=>{
    const upper=(s.end+1)*1000,begin=i
    while(i<events.length&&events[i].us<upper)i++
    const time=s.compaction||s.ms!=null?null:interval(events,begin,i,lower,s)
    lower=upper
    return time
  })
}
export function streamClock(home){
  const path=join(home,'logs_2.sqlite'),file=join(home,'luma-stream-times.sqlite')
  let logs,cache,read,timer
  function close(){logs?.close();cache?.close();logs=cache=read=null}
  return (turn,samples)=>{
    const thread=samples[0].thread
    if(!thread||turn.items.length||!Number.isFinite(turn.start)||samples.some((s,i)=>s.thread!==thread||!Number.isFinite(s.end)||s.end<=(i?samples[i-1].end:turn.start)))return
    const key=createHash('sha256').update(JSON.stringify([turn.id,turn.start,[...turn.requests]])).digest('hex')
    clearTimeout(timer);timer=setTimeout(close,2000).unref()
    let previous
    const complete=times=>times.every((v,i)=>v||samples[i].compaction||samples[i].ms!=null)
    try{
      const {DatabaseSync}=process.getBuiltinModule('node:sqlite')
      // Cache failures must not prevent a read-only lookup in Codex logs.
      try{
        if(!cache&&(existsSync(file)||existsSync(path))){
          cache=new DatabaseSync(file)
          cache.exec('CREATE TABLE IF NOT EXISTS timings (id TEXT PRIMARY KEY, times TEXT NOT NULL)')
        }
        const saved=cache?.prepare('SELECT times FROM timings WHERE id=?').get(key)
        if(saved){
          const times=JSON.parse(saved.times)
          if(Array.isArray(times)&&times.length===samples.length&&times.every(v=>v===null||
            Array.isArray(v)&&Number.isSafeInteger(v[0])&&v[0]>0&&Number.isSafeInteger(v[1])&&v[1]>=0)){
            if(complete(times))return times
            previous=times
          }
        }
      }catch{cache?.close();cache=null}
      if(!read){
        if(!existsSync(path))return previous
        logs=new DatabaseSync(path,{readOnly:true})
        read=logs.prepare(query)
      }
      const events=read.all(thread,Math.floor(turn.start/1000),Math.floor(samples.at(-1).end/1000),turn.id)
        .map(e=>({us:e.ts*1000000+Math.floor(e.ts_nanos/1000),done:e.done,tool:e.tool,type:e.kind?.match(/^"?(\w+)/)?.[1]}))
      const times=pair(events,turn.start,samples)
      // Preserve verified intervals after log rotation, but retry gaps on later reads.
      if(previous)for(const [i,time] of previous.entries())if(time&&!times[i])times[i]=time
      if(times.some((v,i)=>v&&!previous?.[i])){
        try{cache?.prepare('INSERT OR REPLACE INTO timings VALUES (?,?)').run(key,JSON.stringify(times))}catch{}
      }
      return times
    }catch{close();return previous}
  }
}
