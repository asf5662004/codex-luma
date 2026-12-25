import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {connect} from '../connection.mjs'
import {owner,version} from '../runtime.mjs'

// 在主窗口内执行，只返回状态，不传回账号标识或完整配置。
export function inspectSkydive(sdk){
  const clients=Object.values(sdk?.instances??{})
  if(clients.length!==1)return {status:'无法判断',reason:'未找到唯一的功能配置实例'}
  const client=clients[0]
  if(client?.loadingStatus!=='Ready'||typeof client.getContext!=='function'||
     typeof client.getFeatureGate!=='function')return {status:'无法判断',reason:'功能配置未就绪'}
  const {user,values}=client.getContext()
  const gate=client.getFeatureGate('codex-app-skydive',{disableExposureLog:true})
  const source=gate?.details?.reason
  const keys=values?.evaluated_keys
  const userPresent=!!user?.userID
  const accountPresent=!!user?.customIDs?.account_id
  const matched=userPresent&&accountPresent&&user.userID===keys?.userID&&
    user.customIDs.account_id===keys?.customIDs?.account_id
  const recognized=['Cache:Recognized','Network:Recognized','Bootstrap:Recognized'].includes(source)
  const value=recognized&&typeof gate.value==='boolean'?gate.value:null
  const time=values?.time
  const report={status:'无法判断',userPresent,accountPresent,matched,
    source:recognized?source:'未知',value,
    evaluatedAt:Number.isFinite(time)&&time>0&&time<=8.64e15?new Date(time).toISOString():null}
  if(!matched)return {...report,reason:'未能核对当前用户、账号与配置归属'}
  if(source==='Cache:Recognized')return {...report,reason:'仅有缓存'}
  if(value===null)return {...report,reason:'未识别开关或配置来源'}
  return {...report,status:value?'桌面页面开关已开启':'桌面页面开关已关闭'}
}

async function main(){
  const port=readFileSync(new URL('../.port',import.meta.url),'utf8').trim()
  const clientVersion=version()
  const session=await connect(port,owner(port))
  try{
    const result=await session.evaluate(`JSON.stringify((${inspectSkydive})(window.__STATSIG__))`)
    console.log(JSON.stringify({clientVersion,...JSON.parse(result)},null,2))
  }finally{session.close()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(error=>{
    console.error('Skydive 诊断失败',error.code==='ENOENT'?'未找到 Luma DEV 会话':error.message)
    process.exitCode=1
  })
}
