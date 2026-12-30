// Read only public data. Do not attach account or workspace settings.
const time=value=>typeof value==='string'&&Date.parse(value)||null
const text=value=>typeof value==='string'?value.trim().slice(0,5000):''
const pacific=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',hourCycle:'h23'})
function localParts(ms){
  return Object.fromEntries(pacific.formatToParts(ms).map(p=>[p.type,Number(p.value)]))
}

// Pacific midnight is 07:00 or 08:00 UTC. Resolve each boundary independently across DST.
function relativeDay(body,posted){
  if(!/\b(today|tomorrow)\b/i.test(body)||/\bday after tomorrow\b/i.test(body))return null
  const {year,month,day}=localParts(posted)
  const midnight=n=>{
    const eight=Date.UTC(year,month-1,day+n,8)
    return eight-localParts(eight).hour*3600000
  }
  const offset=Number(/\btomorrow\b/i.test(body))
  return {matchStart:midnight(offset),matchEnd:midnight(offset+1)}
}
function schedule(body,posted,window,effective){
  const explicit=postTime(body,posted)
  const day=relativeDay(body,posted)
  if(explicit.at)return day&&explicit.qualifier==='前'?{...explicit,...day,matchEnd:explicit.at+1}:explicit
  const target=time(window?.target_at),start=time(window?.start_at),end=time(window?.end_at)
  const range=start&&end>start&&window.target_kind!=='deadline'
  const at=range?start:target||effective
  if(day){
    // A date can identify a later confirmation without creating a forecast deadline.
    const conflict=!!at&&(at<day.matchStart||at>=day.matchEnd||(range&&end>day.matchEnd))
    if(conflict||!range)return {...day,at:null,conflict}
    return {...day,at:start,end:Math.min(end,day.matchEnd-1),dateOnly:true}
  }
  if(range)return {at:start,end,qualifier:''}
  if(at>posted)return {at,qualifier:window?.target_kind==='deadline'?'前':''}
  return {at:null}
}
function postTime(body,posted){
  const match=body.match(/\b(?:(by|before|around|about|at)\s+)?(1[0-2]|[1-9])(?::([0-5]\d))?\s*([ap])\.?m\.?\s*(PST|PDT|PT)\b/i)
  if(!match||/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|day after tomorrow)\b/i.test(body))return {at:null}
  const [,prefix,h,m,period,zone]=match
  const {year,month,day}=localParts(posted)
  const hour=Number(h)%12+(/p/i.test(period)?12:0)
  const base=Date.UTC(year,month-1,day+Number(/\btomorrow\b/i.test(body)),hour,Number(m||0))
  const offset={PST:8,PDT:7}[zone.toUpperCase()]
  const at=(offset?[offset]:[7,8]).map(n=>base+n*3600000).find(t=>offset||localParts(t).hour===hour)
  if(!at||at<=posted)return {at:null}
  return {at,qualifier:/by|before/i.test(prefix)?'前':/around|about/i.test(prefix)?'左右':''}
}
function isPlan(body){
  if(/\b(how about|maybe|should we|no reset|not resetting|won't reset|will not reset|cancelled|canceled)\b/i.test(body))return false
  return /\breset(?:s|ting)?\b/i.test(body)&&/\b(tomorrow|will reset|going to reset|reset (?:is )?(?:landing|lands|coming|scheduled)|next reset|reset later today)\b/i.test(body)
}
function summary(body,banked,pending){
  if(banked)return pending?'已预告发放备用重置额度。':'备用重置额度相关公告，不计入全局重置。'
  if(!pending){
    const reason=/\b(incident|outage|slowdowns|disruption)\b/i.test(body)?'服务异常补偿':/\b(holiday|holidays|christmas)\b/i.test(body)?'节日活动':''
    return (reason?reason+' · ':'')+'已记录一次 Codex 全局额度重置。'
  }
  const prior=/\bplus reset\b.*\bdone now\b/i.test(body)?'上一次 Plus 额度重置已完成。':''
  return prior+'Tibo 预告将再次重置 Codex 额度。'
}

export function parseTimeline(timeline,feed){
  const hasFeed=feed?.profile?.handle==='thsottiaux'&&Array.isArray(feed.tweets)&&feed.tweets.length>0&&!feed.stale
  const tweets=new Map()
  if(hasFeed)for(const t of feed.tweets){
    if(t?.url===`https://x.com/thsottiaux/status/${t.id}`&&time(t.at)&&text(t.text))tweets.set(t.id,t)
  }
  const history=[],plans=[],seen=new Set()
  const hasTimeline=Array.isArray(timeline?.events)&&timeline.events.some(r=>r?.type==='reset'&&r.confirmed===true)
  function add(row,tweet){
    const url=text(row?.url||tweet?.url)
    const source=/^https:\/\/(?:x|twitter)\.com\/(thsottiaux|OpenAIDevs)\/status\/(\d+)(?:[?#].*)?$/.exec(url)
    if(!source||seen.has(source[2]))return
    const id=source[2],en=text(tweet?.text)||text(row?.summary)
    if(row&&row.id!==id)return
    const observed=time(row?.observed_at),effective=time(row?.effective_at)
    const posted=time(tweet?.at)||(observed&&id.length===19?Number(BigInt(id)>>22n)+1288834974657:time(row?.announced_at))
    if(!posted||!en)return
    const banked=row?.type==='credits'||row?.reset_kind==='banked'||(!row&&/\bbanked\b/i.test(en))
    const pending=row?.confirmed!==true
    if(pending&&!row?.official_window&&row?.announcement_state!=='announced'&&!isPlan(en))return
    const event={id,url,author:source[1],en,posted,banked,pending,zh:summary(en,banked,pending),
      basis:pending?'预告':effective?'生效':observed?'观察':'公告',at:effective||observed||posted}
    if(pending){
      Object.assign(event,schedule(en,posted,row?.official_window,effective))
      plans.push(event)
    }else history.push(event)
    seen.add(id)
  }
  const rows=hasTimeline?timeline.events:hasFeed&&Array.isArray(feed.events)?feed.events:[]
  for(const row of rows){
    if(!['reset','credits'].includes(row?.type)||row.source==='observed')continue
    add(row,tweets.get(row.id))
  }
  for(const tweet of tweets.values())add(null,tweet)
  const hasHistory=history.some(r=>!r.banked)
  if(!hasHistory&&!tweets.size)throw Error('Missing reset data')
  return {history,plans,updated:time(timeline?.updated_at),feedAt:time(feed?.fetched_at),
    warning:!hasTimeline||!hasHistory?'历史记录同步失败':!tweets.size?'最新帖子同步失败':''}
}

async function fetchPublic(path){
  const response=await fetch('https://codex-reset.com/api/'+path,{redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{'User-Agent':'Codex-Luma (https://github.com/asf5662004/codex-luma)'}})
  if(!response.ok)throw Error('Calendar unavailable')
  return response.json()
}
export async function sendCalendar(connection,id){
  if(typeof id!=='string'||!/^[-a-f0-9]{36}$/.test(id))return
  let result
  try{
    const [timeline,feed]=await Promise.all(['timeline','feed'].map(path=>fetchPublic(path).catch(()=>null)))
    result=parseTimeline(timeline,feed)
  }catch{result=null}
  if(!connection.closed)await connection.evaluate(`(()=>{document.getElementById('cp-dock')?.shadowRoot?.getElementById('reset-calendar')?.receive?.(${JSON.stringify(id)},${JSON.stringify(result)});return 'ok'})()`).catch(()=>{})
}
