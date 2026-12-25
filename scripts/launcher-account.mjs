import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {home} from './providers.mjs'
import {configure} from './provider-settings.mjs'

import {routeForm} from './route-profiles.mjs'
function state(){
  let auth
  try{auth=JSON.parse(readFileSync(join(home,'auth.json')))}catch{}
  const form=routeForm()
  const signed=!!(auth?.tokens?.access_token||auth?.OPENAI_API_KEY)
  return {...form,signed}
}

async function request({action,url,key,model,pid,version}){
  if(action==='activity'&&Number.isSafeInteger(pid)&&pid>1){
    const {taskStatus}=await import('./activity.mjs')
    return {status:await taskStatus(pid)}
  }
  if(action==='state'){
    const result=state()
    if(Number.isSafeInteger(pid)&&pid>1){
      const {runningRoute,routeLabel}=await import('./dev-route.mjs')
      result.status=routeLabel(runningRoute(pid),result)
    }
    return result
  }
  if(['list','save','restore','adopt'].includes(action))
    return configure(action,{mode:'proxy',url,key,model,version})
  throw Error('未知操作')
}
try{
  const result=await request(JSON.parse(readFileSync(0,'utf8')))
  process.stdout.write(JSON.stringify(result))
}catch(error){
  process.stdout.write(JSON.stringify({error:/^[一-龥]/.test(error.message)?error.message.slice(0,90):'操作失败，请检查API 地址、网络和本机配置。'}))
}
