import {tokenUsage,storeUsage,quotaState,sameReset,oldCycle,cycleOrigin} from './quota-store.mjs'
// Local, read-only account limits. Credentials never cross the renderer bridge.
import {execFile,spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,renameSync,writeFileSync,rmSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {promisify} from 'node:util'

const home=process.env.CODEX_HOME||join(homedir(),'.codex')
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const errors={unconfigured:'请先在「账号与模型」保存第三方 API 连接。',signed_out:'请先登录 ChatGPT 账号。',
  changed:'账号或连接已变化，请刷新后重试。',invalid:'请填写 HTTPS 服务地址或完整的 /luma/v1/quota 地址。',
  confirm:'请确认是否允许向此地址发送当前连接的 API Key。',cancelled:'已取消授权，未发送 API Key。',
  auth:'API Key 无效或没有该账号池的查询权限，请检查当前连接。',unsupported:'此连接未提供兼容的只读额度服务。',
  timeout:'额度查询超时，请稍后重试。',unavailable:'暂时无法读取额度，请检查连接后重试。',limited:'额度查询过于频繁，请稍后重试。'}
const fail=code=>{throw Object.assign(Error(),{reason:code})}
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null
const number=value=>Number.isFinite(value)&&value>=0?value:null
const percent=value=>number(value)!==null&&value<=100?value:null
const validId=s=>typeof s==='string'&&/^[a-z0-9_-]{1,96}$/i.test(s)
const period=type=>/^(five_hour|weekly|monthly|unknown|period_\d+)$/.test(type)
const plan=s=>typeof s==='string'&&/^[A-Za-z0-9 _+.-]{1,40}$/.test(s)?s:'Unknown'
const statuses=['available','exhausted','abnormal','disabled','unknown']
const levels=['ample','normal','fast','insufficient','exhausted','unknown']

// Only accept complete mailbox values from dedicated account fields.
function mailbox(value){
  const text=typeof value==='string'?value.trim():''
  return text.length<=254&&/^[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u.test(text)&&!/^(?:sk[-_]|eyJ)/i.test(text)?text:''
}
function displayName(value){
  const text=typeof value==='string'?value.trim():''
  if(!/^[\p{L}\p{M}\p{N} _·.’'()（）+-]{1,64}$/u.test(text)||/^(?:sk[-_]|bearer |eyJ)|[A-Za-z0-9_-]{24,}/i.test(text))return ''
  return text
}

// Allowlist protocol fields so unrelated upstream metadata never reaches the UI or its cache.
const millis=v=>Number.isFinite(v)&&v>0&&v<4102444800?Math.round(v*1000):null
function sharedPrediction(w){
  const p=w.prediction,s=p?.stats,stamp=Date.parse(w.updatedAt),reset=Date.parse(w.resetAt)
  const target=millis(p?.target),start=millis(s?.start)
  if(!levels.includes(p?.risk)||!start||!(start<=stamp&&stamp<target&&target<=reset))return null
  const stats={start,remote:true,days:Number.isInteger(s.days)&&s.days>=0&&s.days<=28?s.days:0,
    average:number(s.average),r1:number(s.r1),r3:number(s.r3)}
  const risk=p.risk,observing=p.observing===true,projected=number(p.projected),limit=percent(p.limit)
  if((observing||!['unknown','exhausted'].includes(risk))&&(limit===null||!observing&&projected===null))return null
  let plan=null
  if(target<reset){
    const at=millis(p.plan?.at),end=millis(p.plan?.end)
    if(!at||(end||at)!==target||at>target)return null
    plan={at,end,qualifier:p.plan.qualifier==='by'?'前':p.plan.qualifier==='around'?'左右':''}
  }
  return {stats,stamp,target,plan,waiting:p.waiting===true,calendarAvailable:p.calendarAvailable===true,
    risk,observing,projected,limit,rate:number(p.rate),combined:number(p.combined),weight:p.weight<=1?number(p.weight):null,
    exhaust:millis(p.exhaust),urgent:millis(p.urgent),cooling:p.cooling===true,low:p.low===true,sustained:p.sustained===true,
    confidence:['high','medium'].includes(p.confidence)?p.confidence:'low',short:w.durationSeconds<=86400}
}
function sharedHistory(rows,windows){
  if(!Array.isArray(rows))return []
  return rows.filter(d=>millis(d?.at)&&windows.some(w=>w.type===d.type)&&percent(d.used)!==null&&
    Number.isFinite(d.coverage)&&d.coverage>=0&&d.coverage<=1&&Number.isInteger(d.resets)&&d.resets>=0)
    .slice(0,windows.length*7).map(d=>({at:millis(d.at),type:d.type,used:d.used,amount:number(d.amount),
      coverage:d.coverage,resets:d.resets,valid:d.valid===true}))
}
function sanitize(data,proxy=false){
  const supported=proxy&&data?.predictionVersion===1
  if(data?.version!=='1'||!Array.isArray(data.accounts)||!data.pool||typeof data.stale!=='boolean')fail('unsupported')
  const accounts=data.accounts.map((a,i)=>{
    if(!validId(a.id)||!Array.isArray(a.windows))fail('unsupported')
    const stale=data.stale||a.stale===true
    const windows=a.windows.filter(w=>period(w.type)).map(w=>{
      const f=w.forecast||{},outdated=stale||w.stale===true
      const forecast={status:outdated||!levels.includes(f.status)?'unknown':f.status}
      for(const field of ['estimatedHoursLeft','recommendedDailyPercent','recommendedHourlyPercent','projectedUsedPercent','hourlyPercent'])forecast[field]=outdated?null:number(f[field])
      return {type:w.type,updatedAt:iso(w.updatedAt),usedPercent:percent(w.usedPercent),remainingPercent:percent(w.remainingPercent),elapsedPercent:percent(w.elapsedPercent),
        durationSeconds:number(w.durationSeconds),resetAt:iso(w.resetAt),stale:outdated,forecast,
        ...(proxy?{prediction:supported&&!outdated?sharedPrediction(w):null}:{})}
    })
    // v1 emits UTC seconds. Reject local dates and invalid dates normalized by Date.parse.
    const until=!stale&&iso(a.subscriptionActiveUntil)
    const validUntil=until&&until.replace('.000Z','Z')===a.subscriptionActiveUntil
    return {id:a.id,...(supported?{history:sharedHistory(a.daily,windows)}:{}),...(validUntil?{subscriptionActiveUntil:until}:{}),name:mailbox(a.email)||displayName(a.name)||'账号 '+String(i+1).padStart(2,'0'),plan:plan(a.plan),
      status:statuses.includes(a.status)?a.status:'unknown',updatedAt:iso(a.updatedAt),stale,windows}
  })
  const ids=new Set(accounts.map(a=>a.id)),p=data.pool
  if(ids.size!==accounts.length||p.total!==accounts.length)fail('unsupported')
  const pool={total:accounts.length,nextRecoveryAt:iso(p.nextRecoveryAt),groups:[]}
  for(const key of statuses)pool[key]=accounts.filter(a=>a.status===key).length
  if(Array.isArray(p.groups))pool.groups=p.groups.filter(g=>period(g.type)).map(g=>({plan:plan(g.plan),type:g.type,durationSeconds:number(g.durationSeconds),remainingPercent:percent(g.remainingPercent),count:number(g.count)}))
  const resets=(Array.isArray(data.resets)?data.resets:[]).filter(r=>ids.has(r?.accountId)&&iso(r.at)&&period(r.type)).map(r=>{
    const reason=['cycle','recovery'].includes(r.reason)?r.reason:'unknown'
    const start=Date.parse(iso(r.cycleStart))
    const evidence=supported&&reason==='recovery'&&Math.abs(start-Date.parse(r.at))<=3600000
    return {id:validId(r.id)?r.id:hash([r.accountId,r.at,r.type]),accountId:r.accountId,at:iso(r.at),type:r.type,reason,...(evidence?{cycleStart:start}:{})}
  })
  return {version:'1',...(proxy?{predictionSupported:supported}:{}),updatedAt:iso(data.updatedAt),stale:data.stale,partial:data.partial===true,accounts,pool,resets}
}
function address(value){
  if(typeof value!=='string'||value.length>2048||/[\\?#\s]/.test(value))fail('invalid')
  let url
  try{url=new URL(value)}catch{fail('invalid')}
  const loopback=['127.0.0.1','[::1]','localhost'].includes(url.hostname)
  if(url.username||url.password||!(url.protocol==='https:'||loopback&&url.protocol==='http:'))fail('invalid')
  return url
}
function quotaURL(value){
  const url=address(value)
  if(!['','/','/v1','/luma','/luma/v1','/luma/v1/quota'].includes(url.pathname.replace(/\/+$/,'')))fail('invalid')
  return url.origin+'/luma/v1/quota'
}
function readLocal(root,file){try{return JSON.parse(readFileSync(join(root,'luma-quota',file),'utf8'))}catch{return null}}
function writeLocal(root,file,data){
  const dir=join(root,'luma-quota'),tmp=join(dir,randomUUID())
  mkdirSync(dir,{recursive:true,mode:0o700})
  try{writeFileSync(tmp,JSON.stringify(data),{mode:0o600,flag:'wx'});renameSync(tmp,join(dir,file))}
  finally{rmSync(tmp,{force:true})}
}
function withCycleStarts(data,root,scope){
  const file=hash(['cycle-starts',scope])+'.json',starts={}
  let known
  try{known=quotaState(root,scope,file,undefined,'starts')||{}}catch{known=readLocal(root,file)||{}}
  for(const r of data.resets){
    if(r.reason!=='recovery')continue
    const key=hash([r.accountId,r.type,r.at]),account=data.accounts.find(a=>a.id===r.accountId)
    const w=account?.windows.find(w=>w.type===r.type&&w.durationSeconds>=86400)
    const start=Date.parse(w?.resetAt)-w?.durationSeconds*1000
    if(Number.isFinite(known[key]))starts[key]=known[key]
    else if(!account?.stale&&!w?.stale&&Math.abs(start-Date.parse(r.at))<=3600000)starts[key]=start
    if(starts[key])r.cycleStart=starts[key]
  }
  if(Object.keys(starts).some(key=>starts[key]!==known[key])){
    const cutoff=Date.parse(data.updatedAt)-90*86400000
    for(const [key,start] of Object.entries(known))if(start>=cutoff&&!starts[key])starts[key]=start
    try{quotaState(root,scope,file,starts,'starts')}catch{/* Current readings still work without local history. */}
  }
  return data
}
async function askMac(origin,target){
  const script=`on run argv
    display dialog ("允许将 " & item 1 of argv & " 的 API Key 用于以下额度服务？" & return & item 2 of argv & return & "仅在你信任该服务时允许。") with title "Codex Luma" buttons {"取消", "允许"} default button "取消" cancel button "取消" with icon caution giving up after 45
    return button returned of result
  end run`
  try{return (await promisify(execFile)('/usr/bin/osascript',['-e',script,origin,target],{timeout:50000})).stdout.trim()==='允许'}catch{return false}
}
const noEndpoint=Symbol('no quota endpoint')
async function requestJSON(send,url,key,resetAt){
  const headers=key?{Authorization:'Bearer '+key}:{}
  if(key&&resetAt)headers['X-Luma-Reset-At']=String(resetAt)
  const response=await send(url,{method:'GET',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(9000),headers})
  if(response.status===429){
    const value=response.headers?.get('retry-after')
    const retry=Number(value)>0?Number(value)*1000:Date.parse(value)-Date.now()
    throw Object.assign(Error(),{reason:'limited',retry})
  }
  if(!key&&[404,405].includes(response.status))return noEndpoint
  if(!response.ok)fail(response.status===404?'unsupported':key&&[401,403].includes(response.status)?'auth':'unavailable')
  if(Number(response.headers?.get('content-length'))>4194304)fail('unsupported')
  try{
    if(!response.body?.getReader)return await response.json()
    const reader=response.body.getReader(),chunks=[]
    let size=0
    while(true){
      const {done,value}=await reader.read();if(done)break
      size+=value.length
      if(size>4194304){await reader.cancel();fail('unsupported')}
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }catch{fail('unsupported')}
}
function panel(request){
  return new Promise((resolve,reject)=>{
    const child=execFile(join(import.meta.dirname,'..','..','CodexLuma.exe'),['--panel'],{windowsHide:true,timeout:70000,maxBuffer:4194304},(error,out)=>{
      if(error)return reject(error)
      try{resolve(JSON.parse(out))}catch{reject(Error())}
    })
    child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(request)+'\n')
  })
}
async function macConnection(root){
  const {routeForm,routeKey}=await import('../scripts/route-profiles.mjs')
  const config=routeForm(root)
  return {...config,readKey:()=>routeKey(config.url,root)}
}

// Use Desktop's verified bundled app-server and only account read methods, never login or switch modes.
// Optional identity must never gate a third-party launch. Read once per desktop,
// so its startup probes and long-lived app servers use the same decision.
export async function launchAccountReady(cli,root=home,timeout=4000){
  try{
    await readOfficial(false,root,cli,timeout)
    return true
  }catch{return false}
}
async function readOfficial(load,root,verifiedCli,timeout=15000){
  const cli=verifiedCli??(process.platform==='win32'?(await import('../runtime.mjs')).discover({runtime:true}).cli:
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex')
  const env={...process.env,CODEX_HOME:root}
  for(const k of Object.keys(env))if(/^(OPENAI_|CODEX_API_KEY|CODEX_CLI_PATH|LUMA_|CODEX_APP_SERVER_)/i.test(k))delete env[k]
  const child=spawn(cli,['app-server','-c','model_provider="openai"'],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','ignore']})
  const rpc=(id,method,params)=>child.stdin.write(JSON.stringify({id,method,params})+'\n')
  let expired=false,profile,limits
  const timer=setTimeout(()=>{expired=true;child.kill('SIGKILL')},timeout)
  child.on('error',()=>child.stdout.destroy());child.stdin.on('error',()=>{})
  try{
    rpc(1,'initialize',{clientInfo:{name:'codex_luma',version:JSON.parse(readFileSync(new URL(process.platform==='win32'?'../../package.json':'../package.json',import.meta.url))).version}})
    for await(const line of createInterface({input:child.stdout})){
      const {id,result,error}=JSON.parse(line)
      if(!id)continue
      if(error)fail(error.code===-32601?'unsupported':'unavailable')
      if(id===1){rpc(undefined,'initialized',{});rpc(2,'account/read',{refreshToken:false})}
      if(id===2||id===4){
        const a=result?.account
        if(a?.type!=='chatgpt')fail('signed_out')
        if(!result.userId&&!a.email)fail('unavailable')
        const identity=hash(['official',result.userId||a.email,a.workspaceName,a.planType])
        if(id===4){
          if(profile.identity!==identity)fail('changed')
          return {...profile,limits,userId:result.userId,name:a.name,email:a.email}
        }
        profile={identity,plan:a.planType}
        if(!load)return profile
        rpc(3,'account/rateLimits/read',{excludeResetCreditDetails:true})
      }
      if(id===3){limits=result;rpc(4,'account/read',{refreshToken:false})}
    }
    fail(expired?'timeout':'unavailable')
  }finally{clearTimeout(timer);child.stdin.end();child.kill()}
}
// The local identity snapshot is optional. Never use token expiry or a quota reset as a billing date.
function officialSubscriptionUntil(root,profile){
  try{
    const auth=JSON.parse(readFileSync(join(root,'auth.json'),'utf8'))
    if(auth.auth_mode!=='chatgpt')return
    const {account_id,id_token}=auth.tokens
    const claims=JSON.parse(Buffer.from(id_token.split('.')[1],'base64url').toString('utf8'))
    const info=claims['https://api.openai.com/auth']
    if(!account_id||info?.chatgpt_account_id!==account_id)return
    const {accountId}=profile.limits
    if(accountId&&accountId!==account_id)return
    if(profile.userId&&info.user_id&&profile.userId!==info.user_id)return
    if(!accountId&&!(profile.userId&&profile.userId===info.user_id)&&!(profile.email&&profile.email===claims.email))return
    const value=info.chatgpt_subscription_active_until
    if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value))return
    const day=value.slice(0,10)
    if(iso(day)?.slice(0,10)!==day)return
    return iso(value)?.replace(/\.\d{3}Z$/,'Z')
  }catch{return undefined}
}
function localUsage(profile,root,now){
  const limits=profile.limits,quota=limits?.rateLimitsByLimitId?.codex??limits?.rateLimits
  if(!quota)fail('unsupported')
  const stamp=new Date(now).toISOString(),id='official',file=hash([profile.identity,limits.accountId])+'.json'
  let previous
  try{previous=quotaState(root,file,file)}catch{previous=readLocal(root,file)}
  const resets=(Array.isArray(previous?.resets)?previous.resets:[]).filter(r=>r&&Date.parse(r.at)>now-90*86400000)
  const samples={}
  const windows=[quota.primary,quota.secondary].filter(Boolean).map(w=>{
    const durationSeconds=number(w.windowDurationMins)>0?w.windowDurationMins*60:null
    const type=({18000:'five_hour',604800:'weekly'})[durationSeconds]||(durationSeconds>=2419200&&durationSeconds<=2678400?'monthly':durationSeconds?`period_${durationSeconds}`:'unknown')
    const usedPercent=percent(w.usedPercent),remainingPercent=usedPercent===null?null:100-usedPercent
    const resetAt=number(w.resetsAt)>0?new Date(w.resetsAt*1000).toISOString():null
    const left=resetAt?(Date.parse(resetAt)-now)/3600000:null
    const stale=left!==null&&left<=0
    const elapsedPercent=durationSeconds&&left>0?percent(100-left*360000/durationSeconds):null
    const prior=previous?.samples?.[type],forecast={status:'unknown'}
    if(stale||usedPercent===null){
      if(prior)samples[type]=prior
    }else{
      const boundary=Date.parse(prior?.resetAt)
      const last=prior&&{at:prior.lastAt,used:prior.lastUsed,reset:boundary}
      const reset=Date.parse(resetAt),duration=durationSeconds*1000
      if(last&&reset>now&&oldCycle(last,now,usedPercent,reset,duration))fail('unavailable')
      const cycle=prior&&boundary<=now&&Date.parse(resetAt)>boundary
      const recovered=prior&&(prior.lastUsed-usedPercent>=2||prior.lastUsed>0&&usedPercent===0)
      if(cycle||recovered)resets.push({id:hash([file,type,stamp]),accountId:id,at:stamp,type,reason:cycle?'cycle':'recovery'})
      const anchor=prior?.anchor??boundary
      const same=prior&&!cycle&&!recovered&&sameReset(anchor,Date.parse(resetAt))
      const origin=last&&!same&&usedPercent===0?cycleOrigin(last,now,reset,duration):null
      // Older caches saved the first zero reading instead of the new boundary.
      const nominal=anchor-duration
      const legacy=same&&prior.originVersion===undefined&&prior.base===0&&prior.start>nominal&&prior.start-nominal<=3600000
      const start=same?(legacy?nominal:prior.start):prior?(origin??now):reset-duration
      const base=same?prior.base:prior&&origin===null?usedPercent:0
      samples[type]={originVersion:1,resetAt,anchor:same?anchor:Date.parse(resetAt),start,base,lastUsed:usedPercent,lastAt:now}
      const interval=now-prior?.lastAt
      if(same&&interval>=60000&&interval<=3600000&&usedPercent>=prior.lastUsed){
        forecast.recentHourlyPercent=(usedPercent-prior.lastUsed)*3600000/interval
      }
      if(!remainingPercent)forecast.status='exhausted'
      else if(elapsedPercent!==null&&now-start>=Math.min(3600000,durationSeconds*100)&&usedPercent>=base){
        const hourlyPercent=(usedPercent-base)*3600000/(now-start)
        const projectedUsedPercent=usedPercent+left*hourlyPercent
        Object.assign(forecast,{hourlyPercent,projectedUsedPercent,estimatedHoursLeft:hourlyPercent?remainingPercent/hourlyPercent:null,
          recommendedHourlyPercent:remainingPercent/left,recommendedDailyPercent:Math.min(remainingPercent,remainingPercent*24/left),
          status:projectedUsedPercent>125?'insufficient':projectedUsedPercent>100?'fast':projectedUsedPercent>=80?'normal':'ample'})
      }
    }
    return {type,usedPercent,remainingPercent,durationSeconds,resetAt,stale,elapsedPercent,forecast}
  })
  if(!windows.length)fail('unsupported')
  try{quotaState(root,file,file,{samples,resets})}catch{/* Never withhold the live result if storage is unavailable. */}
  const stale=windows.every(w=>w.stale)
  const status=stale?'unknown':windows.some(w=>!w.stale&&w.remainingPercent===0)?'exhausted':
    limits.ordinaryUsageAllowed===false?'abnormal':limits.ordinaryUsageAllowed===true?'available':'unknown'
  const account={id,plan:plan(quota.planType||profile.plan),status,stale,updatedAt:stamp,windows,
    subscriptionActiveUntil:officialSubscriptionUntil(root,profile)}
  const data=sanitize({version:'1',accounts:[account],updatedAt:stamp,stale,pool:{total:1},resets})
  data.accounts[0].name=mailbox(profile.email)||displayName(profile.name)||'ChatGPT'
  // Local hourlyPercent measures the full cycle. Keep recent observations separate.
  for(const [i,w] of data.accounts[0].windows.entries()){
    w.cycleStart=samples[w.type]?.start
    w.forecast.cycleHourlyPercent=w.forecast.hourlyPercent
    w.forecast.recentHourlyPercent=number(windows[i].forecast.recentHourlyPercent)
  }
  return {data:withCycleStarts(data,root,file),scope:file}
}

export function createQuotaService({root=home,proxy,official=readOfficial,send=fetch,confirm=askMac,windows=process.platform==='win32'&&!proxy?panel:null,clock=Date.now}={}){
  const connection=proxy||(windows?async()=>{const reply=await windows({kind:'state'});return reply.state}:()=>macConnection(root))
  const sessions=new Map(),known=new Map()
  let loadTokens
  const identityFor=config=>hash(['proxy',config.version,address(config.url).href])
  function grant(identity,scope,data,source){
    const token=randomUUID()
    if(sessions.size>=24)sessions.delete(sessions.keys().next().value)
    sessions.set(token,{identity,scope,source,mode:data.mode})
    data.historyToken=token
  }
  function finishLocal(identity,scope,data,form){
    const plan=Number.isSafeInteger(form.plan)&&form.plan>clock()?form.plan:null
    if(storeUsage(root,scope,data,clock(),{plan}))grant(identity,scope,data,form.source)
    return {identity,data}
  }
  async function clearLocal(form){
    const ctx=sessions.get(form.token)
    if(!form.confirm||!form.token||ctx&&ctx.source!==form.source)fail('invalid')
    if(!ctx||ctx.identity!==form.identity)fail('changed')
    const current=ctx.source==='official'?(await official(false,root)).identity:identityFor(await connection())
    if(current!==ctx.identity||!sessions.has(form.token))fail('changed')
    const ok=ctx.mode==='tokens'?tokenUsage(root,ctx.scope,clock(),[],true):storeUsage(root,ctx.scope,null,clock(),{action:'clear'})
    if(!ok)fail('unavailable')
    for(const [token,c] of sessions)if(hash(c.scope)===hash(ctx.scope))sessions.delete(token)
    return {identity:ctx.identity,updated:true}
  }
  async function localTokens(config,identity,form){
    const scope=['tokens',identity],now=clock(),route=form.route?.()
    const active=!!route?.id&&route.id===(config.selectedId||config.version)&&!!route.provider&&Number.isFinite(route.since)
    let rows=[],partial=false
    if(active){
      try{
        loadTokens??=(await import('./usage.mjs')).desktopTokens(root)
        const result=await loadTokens(route,now)
        rows=result.rows;partial=!!result.skipped
      }catch{partial=true}
      if(form.route?.()?.id!==route.id)fail('changed')
    }
    if(identityFor(await connection())!==identity)fail('changed')
    const tokens=tokenUsage(root,scope,now,rows)
    const data={mode:'tokens',tokens:{...tokens,active,partial,name:displayName(config.displayName)},updatedAt:new Date(now).toISOString(),accounts:[],resets:[],pool:{total:0},stale:false}
    grant(identity,scope,data,'proxy')
    return {identity,data}
  }
  return async function request(form){
    let identity='',previous
    try{
      if(form?.kind==='clear')return await clearLocal(form)
      if(!['state','load'].includes(form?.kind)||!['proxy','official'].includes(form.source))fail('invalid')
      const load=form.kind==='load'
      if(form.source==='official'){
        const profile=await official(load,root)
        identity=profile.identity
        if(form.identity&&form.identity!==identity)fail('changed')
        if(!load)return {identity,defaultEndpoint:''}
        const {scope,data}=localUsage(profile,root,clock())
        data.mode='official'
        return finishLocal(identity,scope,data,form)
      }
      const config=await connection()
      if(!config?.ready||!config.version)fail('unconfigured')
      const base=address(config.url),defaultEndpoint=base.origin+'/luma/v1/quota'
      identity=identityFor(config)
      if(!load)return {identity,defaultEndpoint}
      if(form.identity&&form.identity!==identity)fail('changed')
      const target=quotaURL(form.endpoint||defaultEndpoint)
      if(!target.startsWith('https:')&&target!==defaultEndpoint)fail('invalid')
      const age=Math.floor(clock()/1000)-form.resetAt
      const resetAt=Number.isSafeInteger(form.resetAt)&&age>=0&&age<=300?form.resetAt:null
      const scope=[identity,target],marker='capability-'+hash(scope)+'.json'
      previous=known.get(marker)||readLocal(root,marker)
      const missing=()=>{
        if(previous)fail('unavailable')
        if(target!==defaultEndpoint)fail('unsupported')
        return localTokens(config,identity,form)
      }
      let payload
      if(windows){
        const reply=await windows({kind:'quota',version:config.version,endpoint:target,confirm:form.confirm===true,...(resetAt?{resetAt}:{})})
        if(reply.code==='missing')return await missing()
        if(reply.code)fail(Object.hasOwn(errors,reply.code)?reply.code:'unavailable')
        if(reply.error)fail('unavailable')
        payload=reply.data
      }else{
        if(target!==defaultEndpoint){
          const grant=hash([identity,target])
          if(readLocal(root,'trusted.json')!==grant){
            if(form.confirm!==true)fail('confirm')
            if(!await confirm(base.origin,target))fail('cancelled')
            writeLocal(root,'trusted.json',grant)
          }
        }
        const health=await requestJSON(send,target.replace(/quota$/,'health'))
        if(health===noEndpoint)return await missing()
        if(health?.service!=='cpa-quota-api'||health.version!=='1'||health.status!=='ok')fail('unsupported')
        const key=config.readKey?config.readKey():config.key
        if(!key)fail('unconfigured')
        if((await connection())?.version!==config.version)fail('changed')
        payload=await requestJSON(send,target,key,resetAt)
        if(Array.isArray(payload?.accounts)&&payload.accounts.some(a=>[a?.name,a?.email].some(v=>typeof v==='string'&&v.includes(key))))fail('unsupported')
      }
      if((await connection())?.version!==config.version)fail('changed')
      const data=sanitize(payload,true)
      // A previously verified service must not silently downgrade during an outage.
      if(previous==='server'&&!data.predictionSupported||payload.predictionVersion!=null&&!data.predictionSupported)fail('unavailable')
      let basic=false
      if(!data.predictionSupported)for(const account of data.accounts)for(const w of account.windows){
        if(w.remainingPercent===null&&w.usedPercent!==null)w.remainingPercent=100-w.usedPercent
        if(w.usedPercent===null&&w.remainingPercent!==null)w.usedPercent=100-w.remainingPercent
        if(['weekly','five_hour'].includes(w.type)&&w.durationSeconds>0&&w.usedPercent!==null&&
          Date.parse(w.resetAt)>Date.parse(w.updatedAt||account.updatedAt||data.updatedAt))basic=true
      }
      data.mode=data.predictionSupported?'server':basic?'local':'readings'
      if(data.mode!==previous&&data.mode!=='readings'){
        known.set(marker,data.mode)
        try{writeLocal(root,marker,data.mode)}catch{/* Read-only profiles still keep the session guard. */}
      }
      if(data.mode==='server')for(const [token,c] of sessions)if(c.identity===identity)sessions.delete(token)
      const connectionName=displayName(config.displayName)||(config.selectedId&&displayName(config.imports?.find(item=>item.id===config.selectedId)?.name))
      for(const account of data.accounts){
        // A local note may only fill in an anonymous label, never override upstream identity.
        if(!/^账号\s*(?:\d+|[A-F0-9]{6})$/.test(account.name))continue
        account.aliasId=hash([...scope,account.id])
        if(connectionName&&target===defaultEndpoint){
          account.name=connectionName+' · '+account.name.replace(/^账号\s*/,'')
        }
      }
      if(basic)return finishLocal(identity,['basic',...scope],withCycleStarts(data,root,['basic',...scope]),form)
      return {identity,data}
    }catch(error){
      const code=previous&&error?.reason==='unsupported'?'unavailable':error?.reason||(error?.name==='TimeoutError'?'timeout':'unavailable')
      return {identity,code,error:errors[code]||errors.unavailable}
    }
  }
}
export const quotaRequest=createQuotaService()
