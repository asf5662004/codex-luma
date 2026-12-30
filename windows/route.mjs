import {execFileSync} from 'node:child_process'
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync,renameSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {createRequire} from 'node:module'

const identifier=/^[a-f0-9]{32}$/
export function launchSettings(id,launcher,env=process.env){
  if(!identifier.test(id))throw Error('无效的连接编号')
  const ticket=randomUUID().replaceAll('-','')
  const childEnv={...env,CODEX_CLI_PATH:launcher,CODEX_APP_SERVER_FORCE_CLI:'1',LUMA_CONNECTION:id,LUMA_LAUNCH:ticket}
  for(const name of Object.keys(childEnv))if(/^(CODEX_TPP_LOCAL_EXECUTOR_CLI_PATH|OPENAI_API_KEY|CODEX_API_KEY|OPENAI_BASE_URL|CODEX_APP_SERVER_(OPENAI|CHATGPT)_BASE_URL|LUMA_ROUTE_KEY_.*)$/i.test(name))delete childEnv[name]
  return {id,ticket,env:childEnv}
}
export function serverArguments({url,model,ticket,args,official=false,signedIn=false},catalog,exclude=[]){
  const {normal,startup}=splitStartup(args)
  const parsed=new URL(official?"https://chatgpt.com":url)
  if(!identifier.test(ticket)||parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash||
     (!official&&!/^[\w./:-]{1,160}$/.test(model))||!Array.isArray(exclude)||exclude.some(v=>typeof v!=='string'))throw Error('无效的连接设置')
  let server=false
  for(let i=0;i<normal.length;i++){
    const a=normal[i]
    if(a==='-c'||a==='--config'){
      if(!/^(features\.[\w-]+|plugins\.[\w@-]+\.mcp_servers\.[\w-]+\.enabled)=(true|false)$/.test(normal[++i]))throw Error('不支持的启动配置')
    }else if(a==='app-server'&&!server)server=true
    else if(!['--analytics-default-enabled','--listen','stdio://','--listen=stdio://'].includes(a))throw Error('不支持的启动参数')
  }
  if(!server)throw Error('仅支持桌面 app-server')
  if(official){
    const flags={model_provider:'openai',forced_login_method:'chatgpt',model_catalog_json:catalog,
      openai_base_url:'https://chatgpt.com/backend-api/codex',chatgpt_base_url:'https://chatgpt.com/backend-api/'}
    return {startup,credential:'',argv:[...Object.entries(flags).flatMap(([k,v])=>['-c',k+'='+JSON.stringify(v)]),...args]}
  }
  const credential='LUMA_ROUTE_KEY_'+ticket
  const provider='luma_windows'
  const settings={model,model_provider:provider,model_catalog_json:catalog,
    [`model_providers.${provider}.name`]:'Third-party API',
    [`model_providers.${provider}.base_url`]:parsed.href.replace(/\/+$/,''),
    [`model_providers.${provider}.wire_api`]:'responses',
    [`model_providers.${provider}.requires_openai_auth`]:signedIn===true,
    [`model_providers.${provider}.env_key`]:credential,
    'shell_environment_policy.exclude':[...new Set([...exclude,credential])],
    openai_base_url:'file:///dev/null',experimental_realtime_ws_base_url:'http://127.0.0.1:0/v1',
    experimental_realtime_webrtc_call_base_url:'http://127.0.0.1:0/v1'}
  return {startup,credential,argv:[...Object.entries(settings).flatMap(([key,value])=>['-c',key+'='+JSON.stringify(value)]),...args]}
}
export function prepare(input,cli,dir,home=process.env.CODEX_HOME||join(homedir(),'.codex'),mark=()=>{}){
  mark('CONFIG')
  const config=join(home,'config.toml')
  const toml=createRequire(import.meta.url)(existsSync(join(import.meta.dirname,'scripts/toml/index.cjs'))?'./scripts/toml/index.cjs':'../scripts/toml/index.cjs')
  const cfg=existsSync(config)?toml.parse(readFileSync(config,'utf8')):{}
  if(!input.official&&cfg.model_providers?.luma_windows)throw Error('已有同名供应商')
  const catalog=join(dir,'models-'+input.ticket+'.json')
  mark('ARGUMENTS')
  const result=serverArguments(input,catalog,cfg.shell_environment_policy?.exclude)
  mark('TEMP_DIR')
  const isolated=mkdtempSync(join(dir,'catalog-'))
  try{
    mark('BUNDLED_MODELS')
    const data=execFileSync(cli,['debug','models','--bundled'],{encoding:'utf8',timeout:12000,windowsHide:true,
      cwd:isolated,env:{...process.env,CODEX_HOME:isolated},maxBuffer:24000000,stdio:['ignore','pipe','ignore']})
    mark('MODEL_JSON')
    const {models}=JSON.parse(data)
    mark('MODEL_TEMPLATE')
    const base=models.find(m=>m.slug===input.model)??models[0]
    if(!base)throw Error('客户端没有内置模型模板')
    const selected={...base,slug:input.model,display_name:input.model,description:input.model,visibility:'list',priority:100,use_responses_lite:false,apply_patch_tool_type:null}
    delete selected.tool_mode
    const tmp=join(isolated,'catalog.json')
    mark('CATALOG_WRITE')
    if(input.official)result.argv.unshift('-c','model='+JSON.stringify((models.find(m=>m.visibility==='list')??models[0]).slug))
    writeFileSync(tmp,input.official?data:JSON.stringify({models:[selected]}))
    mark('CATALOG_MOVE')
    renameSync(tmp,catalog)
  }finally{try{rmSync(isolated,{recursive:true,force:true})}catch(e){mark('TEMP_CLEANUP');throw e}}
  return {cli,...result,signedIn:!input.official&&input.signedIn===true}
}
// Keep desktop policy probes separate from a long-running app-server.
export function splitStartup(args){
  const index=args.findIndex(a=>a==='--print-startup-config'||a==='--startup-oauth')
  if(index<0)return {normal:args,startup:false}
  if(!args.slice(0,index).includes('app-server')||args[index+1]!=='--startup-client-info')throw Error('启动检查参数不完整')
  const client=JSON.parse(args[index+2])
  if(client.name!=='codex_desktop'||client.title!=='Codex Desktop'||typeof client.version!=='string'||
    !/^[\w.+-]{1,80}$/.test(client.version)||Object.keys(client).length!==3)throw Error('未知启动检查客户端')
  return {normal:[...args.slice(0,index),...args.slice(index+3)],startup:true}
}
