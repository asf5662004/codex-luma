import {execFileSync} from 'node:child_process'
import {endpoint,models} from './providers.mjs'
import {routeForm,routeKey,selectRoute} from './route-profiles.mjs'
export async function configure(kind,form){
  if(kind==='reload')return {state:routeForm()}
  if(['restore','adopt','detach','native','chatgpt','proxy'].includes(kind)){
    selectRoute(kind,form.version,{importId:form.importId})
    return {saved:true}
  }
  if(kind==='reveal')return {revealed:routeKey(form.url)}
  if(kind==='copy'){
    const key=form.key.trim()||routeKey(form.url)
    try{execFileSync('/usr/bin/pbcopy',[],{input:key,stdio:['pipe','ignore','ignore']})}
    catch{throw Error('复制失败，请重试')}
    return {notice:'API Key 已复制到剪贴板'}
  }
  if((kind==='save'||kind==='list'||kind==='probe')&&form.mode==='proxy'){
    const initial=routeForm()
    if(form.version!==undefined&&form.version!==initial.version)throw Error('配置已变化，请重新加载设置')
    const url=endpoint(form.url),entered=form.key?.trim()
    const sameBinding=initial.selectedId&&url===initial.url
    const saved=sameBinding?routeKey(url):null
    const key=entered||saved||routeKey(url)
    if(kind==='probe'){
      await probeConnection(url,key,form.model)
      return {notice:'连接正常 · '+form.model}
    }
    const cached=kind==='save'&&key===saved&&initial.ids.includes(form.model)
    const displayName=(form.displayName??(sameBinding?initial.displayName:'')).trim()
    if(displayName.length>64||/[\r\n]/.test(displayName))throw Error('API 名称限 64 个字符。')
    if(cached&&initial.ready&&form.model===initial.model){
      if(displayName===initial.displayName)return {saved:true,unchanged:true,notice:'配置未变化，无需重启。'}
      selectRoute('rename',form.version,{displayName})
      return {saved:true,unchanged:true,notice:'API 名称已保存，无需重启。'}
    }
    const ids=cached?initial.ids:await models(url,key)
    const options={url,key,ids,model:form.model,displayName}
    if(kind==='list')return {ids:options.ids}
    if(!options.ids.includes(form.model))return {ids:options.ids,error:'所选模型已下架，请重新选择'}
    selectRoute('save',form.version,options)
  }else throw Error('操作无效')
  return {saved:true}
}

export async function probeConnection(url,key,model,send=fetch){
  const signal=AbortSignal.timeout(45000)
  let res,data
  try{
    res=await send(url+'/responses',{method:'POST',redirect:'error',signal,
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({model,input:'Reply OK.',store:false})})
    data=await res.json().catch(error=>{if(res.ok||signal.aborted)throw error})
  }catch(error){
    if(signal.aborted||error.name==='TimeoutError')throw Error('连接测试超时（45 秒），请稍后重试')
    if(error instanceof SyntaxError)throw Error('服务返回的响应不是有效的 JSON，请检查 API 地址和协议')
    throw Error('网络连接失败，请检查服务地址、网络或证书')
  }
  const code=data?.error?.code??data?.error?.type
  const quota=res.status===402||['insufficient_quota','quota_exceeded','billing_hard_limit_reached'].includes(code)
  if(!res.ok||data?.error||data?.status==='failed'){
    const reason=quota?'额度不足，请检查服务商余额或配额':({401:'密钥无效或已过期',403:'服务拒绝访问，请检查权限',404:'未找到接口或模型',408:'服务端请求超时',429:'请求受限，请稍后重试',504:'网关超时'})[res.status]||'连接测试失败'
    throw Error(reason+(res.ok?'':'（HTTP '+res.status+'）'))
  }
  const text=data?.output_text?.trim?.()||Array.isArray(data?.output)&&data.output.some(o=>
    Array.isArray(o?.content)&&o.content.some(c=>c?.type==='output_text'&&c.text?.trim?.()))
  if(data?.status==='incomplete'||!text)throw Error('模型未返回完整有效的文本')
}
