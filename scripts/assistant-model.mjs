import {routeForm,routeKey} from './route-profiles.mjs'
import {endpoint} from './providers.mjs'

import {roleMemory} from './role-memory.mjs'
import {projectContext} from './project-context.mjs'

export function assistantService(root,send=fetch,timeout=45000){
  let job
  return async function handle(form){
    const {kind,id}=form
    if(kind==='cancel'){
      if(job&&job.id===id)job.controller.abort()
      return {}
    }
    if(kind==='role')return roleMemory(form,root)
    if(kind==='project')return projectContext(form,root)
    if(job)return {error:'请等待上一项操作结束'}
    const controller=new AbortController()
    job={id,controller}
    let network=false,timer
    try{
      if(!['test','optimize'].includes(kind))return {error:'不支持的操作'}
      const config=routeForm(root)
      if(!config.ready||config.version!==form.version||!config.ids.includes(form.model))
        return {error:'第三方 API 已变化，请在设置中重新加载并选择模型'}
      const url=endpoint(config.url)
      const key=routeKey(url,root)
      if(!key)return {error:'第三方 API 凭据不可用'}
      const test=kind==='test'
      const prompt=test?'Reply OK.':form.template,text=test?'OK':form.text
      if(![prompt,text].every(s=>typeof s==='string'&&s.trim())||text.length>32000||prompt.length>8000)return {error:'请检查输入长度（草稿最多 32000 字符，模板最多 8000 字符）'}
      const body={model:form.model,instructions:prompt,input:text,store:false}
      network=true
      controller.signal.throwIfAborted()
      timer=setTimeout(()=>controller.abort(),timeout)
      const res=await send(url+'/responses',{method:'POST',redirect:'error',signal:controller.signal,
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)})
      if(!res.ok)return {error:({401:'密钥无效',403:'服务拒绝访问',429:'请求受限或额度不足'})[res.status]||'辅助服务请求失败'}
      const data=await res.json()
      const value=data.output_text??data.output?.flatMap(o=>o.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('')
      if(data.status==='incomplete'||typeof value!=='string'||!value.trim()||value.length>64000)return {error:'模型未返回完整有效的文本'}
      return test?{tested:true}:{text:value.trim()}
    }catch{
      return {error:controller.signal.aborted?'请求已取消或超时':network?'辅助服务连接失败，请检查地址和协议':'无法读取已保存的第三方 API 配置'}
    }finally{clearTimeout(timer);job=null}
  }
}
