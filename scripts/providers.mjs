// TOML parser: smol-toml 1.9.1, BSD-3-Clause (toml/LICENSE).
import {execFileSync} from 'node:child_process'
import toml from './toml/index.cjs'
import {sortModels} from './model-sort.mjs'
import {isDeepStrictEqual as equal} from 'node:util'
import {readFileSync,writeFileSync,renameSync,unlinkSync,mkdirSync,existsSync,lstatSync,rmSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID} from 'node:crypto'
export const home=process.env.CODEX_HOME||join(homedir(),'.codex')
const names=['.env','cliproxyapi.key','model-catalog.json','luma-provider.json','config.toml']
const keyName='LUMA_CLIPROXY_KEY'
const top=['model','model_provider','model_catalog_json','openai_base_url','experimental_realtime_ws_base_url','experimental_realtime_webrtc_call_base_url']
const read=path=>{
  if(!existsSync(path))return null
  if(!lstatSync(path).isFile())throw Error('配置文件类型不支持')
  return readFileSync(path,'utf8')
}
const snapshot=root=>Object.fromEntries(names.map(n=>[n,read(join(root,n))]))
export function endpoint(value){
  let url
  try{url=new URL(value)}catch{throw Error('API 地址格式错误，请填写完整的 HTTPS 地址。')}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('请使用不含凭据或查询参数的 HTTPS 地址')
  return url.href.replace(/\/+$/,'')
}
export function current(root=home){
  const cfg=toml.parse(read(join(root,'config.toml'))??'')
  const meta=JSON.parse(read(join(root,'luma-provider.json'))??'{}')
  const provider=cfg.model_providers?.cliproxyapi
  const legacy=cfg.model_provider==='cliproxyapi'&&provider?.auth?.command==='/bin/cat'&&provider.auth.args?.[0]===join(root,'cliproxyapi.key')
  const managed=meta.mode==='proxy'&&cfg.model_provider==='cliproxyapi'&&provider?.env_key===keyName&&provider.base_url===meta.endpoint&&provider.requires_openai_auth===(meta.proxyOnly!==true)&&cfg.openai_base_url==='file:///dev/null'
  const official=!cfg.model_provider||cfg.model_provider==='openai'
  // Codex may have been reset independently of Luma's saved provider details.
  const reset=official&&!provider&&!cfg.model_providers?.luma_cliproxyapi&&
    !top.slice(2).some(key=>Object.hasOwn(cfg,key))
  const mode=managed?'proxy':legacy?'legacy':meta.mode==='proxy'&&!reset?'conflict':official?'official':'other'
  return {mode,model:cfg.model,endpoint:provider?.base_url||meta.endpoint,proxyModel:mode==='official'?meta.model:cfg.model,configured:!!meta.mode}
}
function replace(path,text){
  if(text===null){if(existsSync(path))unlinkSync(path);return}
  const tmp=path+'.'+randomUUID()
  try{writeFileSync(tmp,text,{flag:'wx',mode:0o600});renameSync(tmp,path)}
  finally{rmSync(tmp,{force:true})}
}
function commit(root,before,after){
  const folder=join(root,'luma-backups')
  mkdirSync(folder,{recursive:true,mode:0o700})
  let stamp=Date.now(),file
  do{file=join(folder,new Date(stamp++).toISOString().replaceAll(':','-')+'.json')}while(existsSync(file))
  if(!equal(snapshot(root),before))throw Error('配置已变化，请重试')
  writeFileSync(file,JSON.stringify(before),{flag:'wx',mode:0o600})
  const changed=[]
  try{
    for(const name of names)if(after[name]!==before[name]){
      const path=join(root,name)
      if(read(path)!==before[name])throw Error('配置已变化，请重试')
      replace(path,after[name]);changed.push(name)
    }
    const actual=snapshot(root)
    if(!equal(actual,after))throw Error('文件校验失败')
    toml.parse(actual['config.toml']??'')
  }catch(error){
    for(const n of changed.reverse())replace(join(root,n),before[n])
    throw error
  }
  return file
}
export function restore(root=home){
  const folder=join(root,'luma-backups')
  const last=readdirSync(folder).filter(s=>/^\d{4}-.*Z\.json$/.test(s)).sort().at(-1)
  if(!last)throw Error('没有备份')
  const after=JSON.parse(read(join(folder,last)))
  if(!names.every(n=>after[n]===null||typeof after[n]==='string'))throw Error('备份不完整')
  toml.parse(after['config.toml']??'')
  return commit(root,snapshot(root),after)
}
export async function models(url,key){
  if(!/^[A-Za-z0-9._~+\/=:-]+$/.test(key))throw Error('密钥格式错误')
  const address=endpoint(url)+'/models'
  let data,res
  try{
    res=await fetch(address,{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(9000)})
    if(res.ok)data=(await res.json())?.data
  }catch(error){
    const cause=error.cause??error
    const code=cause.code??cause.errors?.[0]?.code??''
    if(error.name==='TimeoutError'||['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT'].includes(code))throw Error('获取模型超时，请检查网络或稍后重试。')
    if(['EHOSTUNREACH','ENETUNREACH'].includes(code))throw Error('无法连接 API。若使用局域网，请在系统设置的「隐私与安全性 → 本地网络」中允许当前 Luma 访问。')
    if(['ENOTFOUND','EAI_AGAIN'].includes(code))throw Error('无法解析 API 域名，请检查地址和 DNS 设置。')
    if(code==='ECONNREFUSED')throw Error('API 拒绝连接，请检查服务是否运行及端口是否正确。')
    if(/CERT|TLS|SSL|ISSUER|SELF_SIGNED/.test(code))throw Error('API 安全连接失败，请检查 HTTPS 证书和域名。')
    if(error instanceof SyntaxError)throw Error('模型列表响应格式错误，请检查 API 地址。')
    throw Error('无法获取模型列表，请检查 API 地址及网络连接。')
  }
  if(!res.ok)throw Error('第三方 API 返回 HTTP '+res.status+([401,403].includes(res.status)?'，请检查密钥和访问权限。':''))
  if(!Array.isArray(data))throw Error('模型列表响应格式错误，请检查 API 地址。')
  const ids=[...new Set(data.map(x=>x?.id).filter(x=>typeof x==='string'&&/^[\w./:-]{1,160}$/.test(x)))]
  if(!ids.length)throw Error('第三方 API 未返回可用模型')
  return sortModels(ids)
}
function thirdPartyModel(entry,slug,priority){
  const model={...entry,slug,display_name:entry?.display_name??slug,description:entry?.description??slug,visibility:'list',priority}
  delete model.tool_mode
  model.use_responses_lite=false
  model.apply_patch_tool_type=null
  return model
}
export function normalizeThirdPartyCatalog(data){
  if(!Array.isArray(data?.models)||!data.models.length)return data
  const slugs=data.models.map(model=>model?.slug).filter(slug=>typeof slug==='string')
  const bySlug=new Map(data.models.map(model=>[model.slug,model]))
  return {...data,models:sortModels(slugs).map((slug,index)=>thirdPartyModel(bySlug.get(slug),slug,100+index))}
}
export function catalog(root,ids){
  const known=new Map()
  for(const name of ['model-catalog.json','models_cache.json','models_cache.codex_work_desktop.json']){
    const list=JSON.parse(read(join(root,name))??'[]')
    for(const entry of list.models??list)if(entry.slug)known.set(entry.slug,entry)
  }
  if(!known.size){
    const cli='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
    const bundled=execFileSync(cli,['debug','models','--bundled'],{encoding:'utf8',timeout:5000,maxBuffer:24*1024*1024,stdio:['ignore','pipe','ignore'],env:{...process.env,CODEX_HOME:root}})
    for(const entry of JSON.parse(bundled).models)known.set(entry.slug,entry)
  }
  const first=known.values().next().value
  if(!first)throw Error('缺少模型目录模板，请检查 Codex 安装')
  return JSON.stringify({models:sortModels(ids).map((slug,index)=>thirdPartyModel(known.get(slug)??{...first,slug,display_name:slug,description:slug},slug,100+index))},null,2)+'\n'
}
// Keep comments, unrelated providers and project settings. Reject unsupported layouts.
export function rewrite(source,values,provider,exclude){
  const expected=toml.parse(source)
  const sections=source.split(/(?=^[ \t]*\[\[?[\w"'])/m)
  let header=true,policy=false,body=''
  for(let section of sections){
    const name=section.match(/^\s*\[([^\]\n]+)\]/)?.[1]?.trim()
    if(name)header=false
    if(/^model_providers\.(?:luma_)?cliproxyapi(?:\.|$)/.test(name))continue
    if(header)section=section.split('\n').filter(line=>!top.includes(line.match(/^\s*(\w+)\s*=/)?.[1])).join('\n')
    if(name==='shell_environment_policy'){
      policy=true
      section=section.replace(/^\s*exclude\s*=.*$/m,'')
      if(exclude)section=section.trimEnd()+'\nexclude = '+JSON.stringify(exclude)+'\n\n'
    }
    body+=section
  }
  for(const k of top)delete expected[k]
  Object.assign(expected,values)
  if(expected.model_providers){delete expected.model_providers.cliproxyapi;delete expected.model_providers.luma_cliproxyapi}
  if(provider)(expected.model_providers??=Object.create(null)).cliproxyapi=Object.assign(Object.create(null),provider)
  if(provider)expected.model_providers.luma_cliproxyapi=expected.model_providers.cliproxyapi
  if(expected.model_providers&&!Object.keys(expected.model_providers).length)delete expected.model_providers
  if(exclude){
    ;(expected.shell_environment_policy??=Object.create(null)).exclude=exclude
    if(!policy)body+='\n[shell_environment_policy]\nexclude = '+JSON.stringify(exclude)+'\n'
  }else if(expected.shell_environment_policy)delete expected.shell_environment_policy.exclude
  const text=toml.stringify(values)+'\n'+body.trim()+'\n'+(provider?'\n'+toml.stringify({model_providers:{cliproxyapi:provider,luma_cliproxyapi:{...provider}}}):'')
  if(!equal(toml.parse(text),expected))throw Error('配置结构不兼容，未写入')
  return text
}
export function applyMode(root,options){
  mkdirSync(root,{recursive:true,mode:0o700})
  const before=snapshot(root),after={...before},state=current(root)
  if(['conflict','other'].includes(state.mode))throw Error('检测到其他供应商或外部改动，已停止接管')
  const source=before['config.toml']??'',cfg=toml.parse(source)
  const meta=JSON.parse(before['luma-provider.json']??'{}')
  if(cfg.model_providers?.luma_cliproxyapi&&(state.mode!=='proxy'||!equal(cfg.model_providers.luma_cliproxyapi,cfg.model_providers.cliproxyapi)))throw Error('旧版对话供应商存在独立设置')
  if(cfg.model_providers?.cliproxyapi&&!['proxy','legacy'].includes(state.mode))throw Error('已有同名自定义供应商')
  const env=before['.env']??''
  const clean=env.replace(/^LUMA_CLIPROXY_KEY=.*(?:\n|$)/gm,'')
  const savedLine=keyName+'='+(before['cliproxyapi.key']??'').trim()
  const remainingKeys=env.split('\n').filter(line=>line.startsWith(keyName+'='))
  const resetKey=state.mode==='official'&&meta.mode==='proxy'&&before['cliproxyapi.key']?.trim()&&
    remainingKeys.length===1&&remainingKeys[0]===savedLine
  if((clean!==env&&state.mode!=='proxy'&&!resetKey)||/^\s*(?:export\s+)?LUMA_CLIPROXY_KEY\s*=/m.test(clean))throw Error('存在外部密钥设置')
  const exclude=cfg.shell_environment_policy?.exclude??[]
  if(state.mode!=='proxy')meta.hadExclude=exclude.includes(keyName)
  const proxy=options.mode==='proxy'
  if(!proxy&&options.mode!=='official')throw Error('模式无效')
  let provider,values={},nextExclude=exclude.filter(x=>x!==keyName)
  if(proxy){
    const {key,ids,model}=options,url=endpoint(options.endpoint)
    if(!ids.includes(model)||!/^[A-Za-z0-9._~+\/=:-]+$/.test(key))throw Error('模型或密钥无效')
    values={model,model_provider:'cliproxyapi',model_catalog_json:join(root,'model-catalog.json'),openai_base_url:'file:///dev/null',experimental_realtime_ws_base_url:'http://127.0.0.1:0/v1',experimental_realtime_webrtc_call_base_url:'http://127.0.0.1:0/v1'}
    provider={name:'Third-party API',base_url:url,wire_api:'responses',requires_openai_auth:!options.proxyOnly,env_key:keyName,request_max_retries:1,stream_max_retries:1}
    after['.env']=clean+(clean&&!clean.endsWith('\n')?'\n':'')+keyName+'='+key+'\n'
    after['cliproxyapi.key']=key+'\n'
    after['model-catalog.json']=catalog(root,ids)
    if(state.mode!=='proxy')meta.original=Object.fromEntries(top.filter(k=>Object.hasOwn(cfg,k)&&(state.mode!=='legacy'||!['model','model_provider','model_catalog_json'].includes(k))).map(k=>[k,cfg[k]]))
    if(options.proxyOnly)meta.proxyOnly=true
    else delete meta.proxyOnly
    meta.endpoint=url;meta.model=model
    nextExclude.push(keyName)
  }else{
    if(state.mode==='official')throw Error('已经是官方模式')
    if(state.mode==='proxy'){
      values=meta.original??{}
      after['.env']=clean||null
    }else{meta.endpoint=state.endpoint;meta.model=state.model;values=Object.fromEntries(top.slice(3).filter(k=>Object.hasOwn(cfg,k)).map(k=>[k,cfg[k]]))}
  }
  after['config.toml']=rewrite(source,values,provider,!proxy&&meta.hadExclude?exclude:nextExclude.length?nextExclude:undefined)
  delete meta.auto
  after['luma-provider.json']=JSON.stringify({...meta,mode:options.mode})
  return commit(root,before,after)
}
export function formState(root=home,defaults={}){
  const state=current(root)
  const stored=['legacy','proxy'].includes(state.mode)||state.mode==='official'&&state.configured
  const url=stored&&state.endpoint?endpoint(state.endpoint):defaults.endpoint||''
  const saved=!!(stored&&state.endpoint&&read(join(root,'cliproxyapi.key'))?.trim())
  let ids=[]
  if(saved)try{
    const list=JSON.parse(read(join(root,'model-catalog.json'))??'[]')
    ids=sortModels((list.models??list).map(entry=>entry.slug).filter(id=>typeof id==='string'))
  }catch{/* Missing or stale catalog is fetched on open. */}
  const first=state.mode==='official'&&!state.configured&&!state.model&&!!defaults.endpoint
  return {mode:state.mode,proxy:first||['legacy','proxy'].includes(state.mode),url,saved,ids,
    model:state.proxyModel||defaults.model||'',blocked:['conflict','other'].includes(state.mode)}
}
export async function prepareProxy(form,root=home){
  const url=endpoint(form.url)
  const state=current(root)
  const key=form.key?.trim()||savedKey(url,root)
  const ids=await models(url,key)
  if(!equal(state,current(root)))throw Error('配置已变化，请重试')
  return {mode:'proxy',endpoint:url,key,ids,model:form.model}
}

export function savedKey(url,root=home){
  const state=current(root)
  if(!state.endpoint||endpoint(state.endpoint)!==endpoint(url)||!['legacy','proxy','official'].includes(state.mode)||
    state.mode==='official'&&!state.configured)throw Error('新地址需要输入密钥')
  const key=read(join(root,'cliproxyapi.key'))?.trim()
  if(!key)throw Error('请输入密钥')
  return key
}

export function ready(state){
  return state.mode==='proxy'&&state.saved&&state.ids.includes(state.model)
}
