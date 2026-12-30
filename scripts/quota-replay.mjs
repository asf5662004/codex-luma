// Read-only evaluation of predictions as originally issued. No account identifiers in output.
import {DatabaseSync} from 'node:sqlite'
import {pathToFileURL} from 'node:url'
const hour=3600000
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null
function median(a){
  if(!a.length)return null
  a.sort((x,y)=>x-y)
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2
}
export function evaluateQuota(rows){
  const cycles=new Map()
  for(const row of rows){
    const input=JSON.parse(row.inputs),result=JSON.parse(row.result),actual=JSON.parse(row.actual)
    const key=[row.series,input.start,row.target].join('/')
    if(!cycles.has(key))cycles.set(key,[])
    cycles.get(key).push({...row,input,result,actual})
  }
  const reports=[]
  for(const type of ['weekly','five_hour'])for(const model of ['cycle','adaptive']){
    const lead=[],timeErrors=[],balanceErrors=[]
    let evaluated=0,excluded=0,missed=0,empty=0,red=0,falseRed=0,observing=0,total=0,switches=0
    for(const cycle of cycles.values()){
      const {input,actual,target}=cycle[0]
      if(input.window!==type)continue
      if(!actual||typeof actual!=='object'||!actual.emptyAt&&!Number.isFinite(actual.remaining)){excluded++;continue}
      evaluated++
      let first,initialRed=false,last
      for(const [index,row] of cycle.entries()){
        const {at,input:i,result:r}=row
        const age=(at-i.start)/hour,rate=age>0?(i.used-i.base)/age:0
        const projected=i.used+rate*(target-at)/hour
        const risk=model==='adaptive'?r.risk:age<=0?'unknown':projected>125?'insufficient':projected>100?'fast':projected<80?'ample':'normal'
        const weight=Math.min(900000,(cycle[index+1]?.at??actual.emptyAt??target)-at)
        total+=weight
        if(model==='adaptive'?r.observing:risk==='unknown')observing+=weight
        if(last&&last!==risk)switches++
        last=risk
        if(age<(type==='weekly'?6:.5)&&risk==='insufficient')initialRed=true
        if(!first&&['fast','insufficient'].includes(risk))first=at
      }
      if(initialRed){red++;if(!actual.emptyAt)falseRed++}
      if(actual.emptyAt){empty++;if(first)lead.push((actual.emptyAt-first)/hour);else missed++}
      // Same fixed horizon for both models. Skip gaps rather than picking a later forecast.
      const checkpoint=target-(type==='weekly'?24:1)*hour
      const point=cycle.findLast(r=>r.at<=checkpoint&&r.at>=checkpoint-900000)
      if(!point)continue
      const {input:i,result:r,at}=point
      const rate=model==='adaptive'?r.combined:(i.used-i.base)*hour/(at-i.start)
      if(!Number.isFinite(rate)||rate<0)continue
      if(actual.emptyAt&&rate>0)timeErrors.push(Math.abs((actual.emptyAt-at)/hour-i.remaining/rate))
      else if(!actual.emptyAt)balanceErrors.push(Math.abs(actual.remaining-Math.max(0,i.remaining-rate*(target-at)/hour)))
    }
    if(evaluated+excluded)reports.push({type,model,evaluated,excluded,earlyRed:red,falseRed,earlyFalseRate:red?falseRed/red:null,
      falseRedPer100:evaluated?100*falseRed/evaluated:null,empty,missed,missRate:empty?missed/empty:null,medianLeadHours:median(lead),
      observationShare:total?observing/total:null,switches,timeSamples:timeErrors.length,meanTimeErrorHours:mean(timeErrors),
      balanceSamples:balanceErrors.length,meanBalanceError:mean(balanceErrors)})
  }
  return reports
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])throw Error('Specify the path to a quota.sqlite database')
  const db=new DatabaseSync(process.argv[2],{readOnly:true})
  try{console.log(JSON.stringify(evaluateQuota(db.prepare('SELECT * FROM quota_forecasts ORDER BY at').all()),null,2))}finally{db.close()}
}
