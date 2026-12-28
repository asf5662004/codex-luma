import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import toml from './toml/index.cjs'

function address(value){
  try{
    const url=new URL(value)
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)return ''
    return url.href.replace(/\/+$/,'')
  }catch{return ''}
}

// Do not send TOML content, provider names or untrusted addresses to the page.
function inspectGlobal(root,target){
  let cfg
  try{cfg=toml.parse(readFileSync(join(root,'config.toml'),'utf8'))}
  catch(e){return e.code==='ENOENT'?'未找到全局配置':'无法读取或解析全局配置'}
  const providers=cfg.model_providers??{},profile=cfg.profiles?.[cfg.profile]
  const name=profile?.model_provider??cfg.model_provider
  const legacy=['cliproxyapi','luma_cliproxyapi']
  const issues=[]
  if(legacy.includes(name)||legacy.some(key=>Object.hasOwn(providers,key)))issues.push('存在 CLIProxy 配置，未必正在使用')
  if(name&&name!=='openai'&&!Object.hasOwn(providers,name))issues.push('缺少默认供应商定义')
  for(const [label,value] of [['默认供应商',providers[name]?.base_url],['全局地址',profile?.openai_base_url??cfg.openai_base_url]]){
    if(!value||value==='file:///dev/null')continue
    const endpoint=address(value)
    if(!endpoint)issues.push(label+'地址无法核对')
    else if(endpoint!==target){
      const local=['localhost','127.0.0.1','[::1]'].includes(new URL(endpoint).hostname)
      issues.push(label+(local?'指向本机代理地址':target?'与已保存地址不同':'另有地址配置'))
    }
  }
  return issues.join('。')||'未发现旧版标记或默认地址冲突'
}

export function diagnose(saved,running,root){
  const mode=saved.mainMode,current=running?.id==='chatgpt'?'chatgpt':running?.id?'proxy':'unknown'
  const target=mode==='proxy'?address(saved.url):''
  const describe=(type,data)=>type==='chatgpt'?'ChatGPT 账号':type==='native'?'客户端原有配置':
    type==='proxy'&&address(data.url)&&data.model?address(data.url)+' · '+data.model:'未确认'
  const comparable=!saved.blocked&&current!=='unknown'&&['chatgpt','proxy'].includes(mode)&&
    (mode!=='proxy'||saved.ready&&target&&saved.selectedId)&&
    (current!=='proxy'||address(running.url)&&running.model)
  const same=comparable&&current===mode&&(mode==='chatgpt'||running.id===saved.selectedId&&address(running.url)===target&&running.model===saved.model)
  const consistency=!comparable?'无法确认':same?'一致':'不一致，重启客户端后再检查'
  const global=inspectGlobal(root,target)
  // The export is built exclusively from fixed labels, never display values or server errors.
  const labels={proxy:'第三方 API',chatgpt:'ChatGPT 账号',native:'原有配置',unknown:'未确认'}
  const report=['Codex Luma 运行诊断',process.platform==='win32'?'Windows':'macOS',
    '运行模式 '+labels[current],'保存模式 '+(Object.hasOwn(labels,mode)?labels[mode]:labels.unknown),
    '配置版本 '+consistency,'config.toml '+global]
  if(comparable&&current==='proxy'&&mode==='proxy')report.push('地址 '+(address(running.url)===target?'一致':'不同'),'默认模型 '+(running.model===saved.model?'一致':'不同'))
  const runningName=current==='proxy'?(running.id===saved.selectedId?saved.displayName:saved.runningDisplayName||running.displayName):''
  return {running:describe(current,running),saved:describe(mode,saved),global,consistency,
    runningName:runningName||'',savedName:mode==='proxy'?saved.displayName||'':'',
    canTest:!!same&&current==='proxy',report:report.join('\n')}
}

export async function runDiagnostic(form,root,snapshot,probe){
  const read=async()=>{
    const {saved,running}=await snapshot()
    return {version:saved.version,result:diagnose(saved,running,root)}
  }
  const {version,result}=await read()
  if(form.kind==='diagnose')return {diagnostic:result}
  if(!result.canTest||!version||version!==form.version)return {error:'配置已变化或未确认，请重新检查。'}
  let connection='连接正常，已收到模型回复'
  try{await probe()}
  catch(e){
    const status=e.message?.match(/HTTP (\d{3})\b/)?.[1]
    connection=status?'连接失败（HTTP '+status+'）':/超时/.test(e.message)?'连接超时':
      /网络|证书/.test(e.message)?'网络或证书错误':'测试失败，请检查连接设置和模型响应'
  }
  const next=await read()
  if(next.version!==version||!next.result.canTest)return {error:'测试期间配置已变化，请重新检查。'}
  return {diagnostic:{...next.result,connection}}
}
