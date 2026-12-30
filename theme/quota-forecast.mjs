// Also embedded in the panel by rebuild.mjs. Keep the calculation self-contained.
export function quotaForecast(w,stamp,target){
  const hour=3600000,weekly=w.type==='weekly',s=w.stats,R=w.remainingPercent,U=w.usedPercent
  const hours=(target-stamp)/hour,age=(stamp-s.start)/hour,unit=weekly?24:1
  if(s.invalid||!(hours>0&&Number.isFinite(hours)&&Number.isFinite(R)&&Number.isFinite(U)))return {risk:'unknown'}
  if(!R)return {risk:'exhausted'}
  const days=s.days||0,history=weekly&&Number.isFinite(s.average)&&days>0
  const rate=age>0&&Number.isFinite(s.base)&&U>=s.base?(U-s.base)/age:null
  const threshold=weekly?1:.25
  const soon=s.r1>0&&R/s.r1<hours&&R/s.r1<=threshold
  const low=R<=5,urgent=soon&&(low||s.confirmed)
  const cooling=!soon&&s.wasUrgent&&Number.isFinite(s.r1)
  const result={risk:urgent||cooling?'insufficient':low?'fast':'unknown',observing:true,limit:R/Math.max(1,hours/unit),
    rate,low,cooling,urgent:urgent?stamp+R/s.r1*hour:null,sustained:s.r3>0&&R/s.r3<hours&&R/s.r3<=3,
    confidence:weekly?(age>=24&&history&&days>=7?'high':age>=12||history&&days>=3?'medium':'low'):age>=1?'medium':'low'}
  if(s.unavailable||rate===null||age>(w.durationSeconds/3600)+.01||age<(weekly?1:.5)||weekly&&age<6&&(!history||days<3))return result
  const weight=history?(age<6 ? .9 : age<12 ? .8 : age<24 ? .7 : age<48 ? .5 : age<96 ? .3 : .1)*(days<3 ? .5 : 1):0
  const combined=weight*(s.average||0)/24+(1-weight)*rate
  const projected=U+hours*combined,early=combined>0?hours-R/combined:-Infinity
  const insufficient=weekly?age>=6&&result.confidence!=='low'&&early>=24:age>=1&&early>=.5
  const risk=urgent||cooling||insufficient?'insufficient':low||projected>100?'fast':projected<=80?'ample':'normal'
  return {...result,risk,observing:false,weight,combined,projected,exhaust:projected>100&&combined>0?stamp+hour*R/combined:null}
}
