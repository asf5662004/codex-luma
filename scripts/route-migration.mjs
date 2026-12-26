import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import toml from './toml/index.cjs'
import {endpoint} from './providers.mjs'

const fields=new Set(['name','base_url','wire_api','env_key','requires_openai_auth','request_max_retries','stream_max_retries','experimental_bearer_token','auth'])
const official=url=>['api.openai.com','chatgpt.com'].includes(new URL(endpoint(url)).hostname)
function credential(root,p){
  if([p.auth,p.experimental_bearer_token,p.env_key].filter(x=>x!=null).length!==1)return
  if(p.auth){
    const file=join(root,'cliproxyapi.key')
    if(p.auth.command==='/bin/cat'&&p.auth.args?.length===1&&p.auth.args[0]===file&&existsSync(file))return readFileSync(file,'utf8').trim()
    return
  }
  if(p.experimental_bearer_token)return p.experimental_bearer_token
  const name=p.env_key
  if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name??''))return
  const file=join(root,'.env')
  const lines=existsSync(file)?readFileSync(file,'utf8').split(/\r?\n/).filter(s=>s.startsWith(name+'=')):[]
  return process.env[name]??(lines.length===1?lines[0].slice(name.length+1):undefined)
}
function models(file){
  if(!file||!existsSync(file))return []
  const data=JSON.parse(readFileSync(file,'utf8'))
  return (data.models??data).map(item=>item.slug).filter(Boolean)
}
// Preserve unrelated comments and formatting where possible. Verify the full parsed result.
function cleaned(text,cfg,removed){
  let section='',skip=false
  const output=text.split(/(?<=\n)/).filter(line=>{
    const header=line.match(/^\s*\[+\s*([^\]]+)/)?.[1]?.trim()
    if(header){section=header;skip=/^model_providers(?:\.|$)/.test(header)}
    const key=line.match(/^\s*([\w-]+)\s*=/)?.[1]
    return !skip&&!removed.get(section)?.has(key)
  }).join('')
  try{if(isDeepStrictEqual(toml.parse(output),cfg))return output}catch{}
  const normalized=toml.stringify(cfg)
  if(!isDeepStrictEqual(toml.parse(normalized),cfg))throw Error('无法完整保留其他配置')
  return normalized
}
export function migrationPlan(root,text){
  const cfg=toml.parse(text),providers=cfg.model_providers??{},profiles=cfg.profiles??{}
  const selected=profiles[cfg.profile]?.model_provider??cfg.model_provider
  const removed=new Map(),routes=[]
  const remove=(obj,section,...keys)=>{
    if(!removed.has(section))removed.set(section,new Set())
    for(const key of keys){removed.get(section).add(key);delete obj[key]}
  }
  const base=cfg.openai_base_url
  const customBase=base&&base!=='file:///dev/null'&&!official(base)
  if(customBase&&!Object.values(providers).some(p=>endpoint(p.base_url)===endpoint(base))){
    let name='openai_compatible'
    while(Object.hasOwn(providers,name))name+='_'
    providers[name]={base_url:base,env_key:'OPENAI_API_KEY'}
  }
  if(!Object.keys(providers).length&&!customBase)return
  if(selected&&selected!=='openai'&&!Object.hasOwn(providers,selected))throw Error('找不到当前供应商定义')
  for(const [name,p] of Object.entries(providers)){
    if(name==='openai'||!p||Object.keys(p).some(k=>!fields.has(k))||p.wire_api&&p.wire_api!=='responses')throw Error('供应商包含无法迁移的请求参数。')
    let key=credential(root,p)
    if(!key&&p.env_key==='OPENAI_API_KEY'&&existsSync(join(root,'auth.json'))){
      const auth=JSON.parse(readFileSync(join(root,'auth.json'),'utf8'))
      if(auth.auth_mode==='apikey')key=auth.OPENAI_API_KEY
    }
    if(p.env_key==='LUMA_CLIPROXY_KEY'&&existsSync(join(root,'luma-provider.json'))){
      const meta=JSON.parse(readFileSync(join(root,'luma-provider.json'),'utf8'))
      if(meta.endpoint&&endpoint(meta.endpoint)!==endpoint(p.base_url))throw Error('旧版密钥对应的地址不一致。')
    }
    if(!key)throw Error('无法读取供应商的 API Key。')
    const profile=Object.values(profiles).find(v=>v.model_provider===name)
    const active=selected===name||((!selected||selected==='openai')&&customBase&&endpoint(p.base_url)===endpoint(base))
    const preferred=active?profiles[cfg.profile]??cfg:profile??cfg
    const ids=models(preferred.model_catalog_json??(active?cfg.model_catalog_json:null))
    const model=preferred.model??cfg.model??ids[0]
    if(!model)throw Error('供应商缺少默认模型。')
    routes.push({name,active,url:endpoint(p.base_url),key,model,ids:[...new Set([model,...ids])],env:p.env_key})
  }
  remove(cfg,'','model_providers')
  for(const [section,obj] of [['',cfg],...Object.entries(profiles).map(([name,v])=>['profiles.'+name,v])]){
    const address=obj.openai_base_url
    const external=address&&address!=='file:///dev/null'&&!official(address)
    if(external&&!routes.some(r=>r.url===endpoint(address)))throw Error('发现未关联的第三方地址。')
    if(external||obj.model_provider&&Object.hasOwn(providers,obj.model_provider)){
      remove(obj,section,'model_provider','model','model_catalog_json')
    }
    if(external||address==='file:///dev/null')remove(obj,section,'openai_base_url')
    for(const key of ['experimental_realtime_ws_base_url','experimental_realtime_webrtc_call_base_url']){
      if(obj[key]&&!['chatgpt.com','api.openai.com'].includes(new URL(obj[key]).hostname))remove(obj,section,key)
    }
  }
  const output=cleaned(text,cfg,removed)
  return {routes,output:output.trim()?output:'# Codex 基础配置\n'}
}
