import {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {home} from './providers.mjs'
import {configure} from './provider-settings.mjs'

import {routeForm,migrateRoutes} from './route-profiles.mjs'

const defaults=`# Codex 基础配置
model_reasoning_effort = "medium"
approval_policy = "on-request"
sandbox_mode = "workspace-write"
web_search = "cached"
`
function initializeConfig(){
  const file=join(home,'config.toml')
  try{
    const info=lstatSync(file,{throwIfNoEntry:false})
    if(!info){
      mkdirSync(home,{recursive:true,mode:0o700})
      try{
        writeFileSync(file,defaults,{flag:'wx',mode:0o600})
        return
      }catch(error){if(error.code!=='EEXIST')throw error}
    }else if(!info.isFile()||readFileSync(file,'utf8').trim())return
    // Recheck the opened file before filling it, without truncating a replacement.
    const fd=openSync(file,constants.O_RDWR|constants.O_NOFOLLOW)
    try{
      if(fstatSync(fd).isFile()&&!readFileSync(fd,'utf8').trim())writeFileSync(fd,defaults)
    }finally{closeSync(fd)}
  }catch{throw Error('无法初始化 config.toml，请检查 Codex 配置目录和文件权限后重新检查。')}
}

function state(){
  let auth
  try{auth=JSON.parse(readFileSync(join(home,'auth.json')))}catch{}
  const form=routeForm()
  const signed=!!(auth?.tokens?.access_token||auth?.OPENAI_API_KEY)
  return {...form,signed}
}

async function request({action,url,key,displayName,model,pid,version}){
  if(action==='activity'&&Number.isSafeInteger(pid)&&pid>1){
    const {taskStatus}=await import('./activity.mjs')
    return {status:await taskStatus(pid)}
  }
  if(action==='state'||action==='startup'){
    if(action==='startup')initializeConfig()
    let result=state()
    if(action==='startup'&&!result.blocked){
      try{
        const adopted=migrateRoutes()
        result={...state(),...(adopted?{adopted:true}:{})}
      }catch(error){
        const reason=/^[一-龥]/.test(error.message)?error.message:'请检查配置和文件权限。'
        return {...result,blocked:true,issue:'未完成第三方 API 迁移，原配置未删除。'+reason}
      }
    }
    if(Number.isSafeInteger(pid)&&pid>1){
      const {runningRoute,routeLabel}=await import('./dev-route.mjs')
      result.status=routeLabel(runningRoute(pid),result)
    }
    return result
  }
  if(['probe','list','save','restore','adopt','detach','native','chatgpt','proxy'].includes(action))
    return configure(action,{mode:'proxy',url,key,displayName,model,version})
  throw Error('未知操作')
}
try{
  const result=await request(JSON.parse(readFileSync(0,'utf8')))
  process.stdout.write(JSON.stringify(result))
}catch(error){
  process.stdout.write(JSON.stringify({error:/^[一-龥]/.test(error.message)?error.message.slice(0,90):'操作失败，请检查API 地址、网络和本机配置。'}))
}
