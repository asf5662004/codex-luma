// Public Codex Reset timeline. Never forward account, provider or workspace data.
const endpoint='https://codex-reset.opentunnel.asia/api/timeline'
const time=value=>typeof value==='string'&&Date.parse(value)||null
const text=value=>typeof value==='string'?value.trim().slice(0,5000):''
const day=86400000

function announcement(row){
  const posted=time(row.announced_at)||time(row.at)
  const banked=row.kind==='banked',pending=row.state!=='confirmed'
  const observed=time(row.observed_at),effective=time(row.effective_at)
  const url=text(row.quote_source_url||row.source_url)
  const source=/^https:\/\/(?:x|twitter)\.com\/([\w]+)\/status\/\d+(?:[?#].*)?$/.exec(url)
  const event={id:text(row.id),banked,pending,posted,at:effective||observed||time(row.at)||posted,
    basis:effective?'生效':observed?'观察':banked||posted===time(row.at)?'公告':'记录',
    zh:text(row.quote_zh),en:text(row.quote_en)||text(row.quote),url:source?url:'',author:source?.[1]||'',
    scope:Array.isArray(row.plans)?row.plans.map(text).map(p=>p==='paid'?'付费用户':p).join('、'):''}
  if(!posted||!event.id||!(event.zh||event.en))throw Error('Invalid announcement')
  if(pending){
    // A post timestamp is never a deadline. Ambiguous mentions stay in the original text.
    const mentions=(row.mentioned_times||[]).filter(t=>time(t.iso)&&time(t.iso)>posted)
    const hint=mentions.length===1?mentions[0]:null
    event.at=effective||time(hint?.iso)
    event.end=time(hint?.end_iso)>event.at?time(hint.end_iso):null
    event.dateOnly=!effective&&['day','date','week','month'].includes(hint?.precision)
    event.qualifier=/\b(by|before)\b/i.test(hint?.raw)?'前':/\b(around|about)\b/i.test(hint?.raw)?'左右':''
    event.basis='预告'
  }
  return event
}

export function parseTimeline(data){
  if(!Array.isArray(data?.events)||!data.events.length)throw Error('Missing timeline')
  const history=[],plans=[]
  const rows=data.events.filter(e=>['reset','banked'].includes(e.kind)&&['confirmed','announced','preview'].includes(e.state))
    .map(announcement).sort((a,b)=>a.at-b.at)
  let last=0
  const gaps=[]
  for(const row of rows){
    if(row.pending){plans.push(row);continue}
    if(!row.banked){
      // Codex Reset counts confirmations less than six hours apart as one wave.
      if(last&&row.at-last<day/4)continue
      if(last)gaps.push((row.at-last)/day)
      last=row.at
    }
    history.push(row)
  }
  if(!last)throw Error('Incomplete timeline')
  gaps.sort((a,b)=>a-b)
  const n=gaps.length
  const stats={last,total:n+1,average:n?(gaps.reduce((a,b)=>a+b,0)/n).toFixed(1):null,
    median:n?((gaps[Math.floor((n-1)/2)]+gaps[Math.floor(n/2)])/2).toFixed(1):null}
  return {stats,history:history.reverse(),plans:plans.filter(r=>r.banked||r.posted>last||(r.end||r.at)>last)
    .sort((a,b)=>(a.at||Infinity)-(b.at||Infinity)),updated:time(data.updated_at)}
}

export async function sendCalendar(connection,id){
  if(typeof id!=='string'||!/^[-a-f0-9]{36}$/.test(id))return
  let result
  try{
    const response=await fetch(endpoint,{redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!response.ok)throw Error('Timeline unavailable')
    result=parseTimeline(await response.json())
  }catch{result=null}
  if(!connection.closed)await connection.evaluate(`(()=>{document.getElementById('cp-dock')?.shadowRoot?.getElementById('reset-calendar')?.receive?.(${JSON.stringify(id)},${JSON.stringify(result)});return 'ok'})()`).catch(()=>{})
}
