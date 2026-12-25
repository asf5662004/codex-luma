// Saved selections are private to Luma. Each Desktop launch pins one immutable revision.
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,readdirSync,chmodSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import toml from './toml/index.cjs'
import {sortModels} from './model-sort.mjs'
import {home,formState,endpoint,catalog,normalizeThirdPartyCatalog,ready as legacyReady} from './providers.mjs'

const directory=root=>join(root,'luma-routes')
const read=file=>existsSync(file)?readFileSync(file,'utf8'):''
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const validModel=model=>typeof model==='string'&&/^[\w./:-]{1,160}$/.test(model)
const validKey=key=>typeof key==='string'&&/^[A-Za-z0-9._~+\/=:-]+$/.test(key)
function database(root,create=false){
  const dir=directory(root),file=join(dir,'selection.sqlite')
  if(!create&&!existsSync(file))return null
  mkdirSync(dir,{recursive:true,mode:0o700})
  const db=new DatabaseSync(file)
  chmodSync(file,0o600)
  db.exec('PRAGMA busy_timeout=4000')
  if(create)db.exec("CREATE TABLE IF NOT EXISTS selection (slot INTEGER PRIMARY KEY CHECK(slot=1), chosen TEXT, basis TEXT, good TEXT, previous TEXT); INSERT OR IGNORE INTO selection(slot) VALUES(1)")
  return db
}
function stored(root){
  const db=database(root)
  if(!db)return {}
  try{return db.prepare('SELECT * FROM selection WHERE slot=1').get()??{}}finally{db.close()}
}
export function revision(id,root=home){
  if(!uuid.test(id))throw Error('配置版本无效')
  const dir=join(directory(root),id)
  return {...JSON.parse(read(join(dir,'route.json'))),id,dir}
}
function create(root,options){
  const id=randomUUID(),dir=join(directory(root),id)
  const {url,model,key,ids,provider,exclude}=options
  if(!validKey(key)||!validModel(model)||!ids.includes(model))throw Error('密钥或模型无效')
  const record={url:endpoint(url),model,ids,provider,exclude:[...exclude,'LUMA_ROUTE_KEY_'+id.replaceAll('-','_')]}
  const modelCatalog=catalog(root,ids)
  mkdirSync(dir,{mode:0o700})
  writeFileSync(join(dir,'route.json'),JSON.stringify(record),{mode:0o600})
  writeFileSync(join(dir,'cliproxyapi.key'),key,{mode:0o600})
  writeFileSync(join(dir,'model-catalog.json'),modelCatalog,{mode:0o600})
  return revision(id,root)
}
const basicFields=new Set(['name','base_url','wire_api','env_key','requires_openai_auth','request_max_retries','stream_max_retries'])
const basicProvider=p=>!!p&&Object.keys(p).every(k=>basicFields.has(k))&&(!p.wire_api||p.wire_api==='responses')
function readConfig(root){
  try{return toml.parse(read(join(root,'config.toml')))}catch(e){
    const line=e.line??e.message.match(/line (\d+)/i)?.[1]
    throw Error('config.toml 语法错误'+(line?'，第 '+line+' 行':'')+'。请修正后重新检查。')
  }
}
function source(root){
  const cfg=readConfig(root)
  const selected=cfg.model_provider,p=cfg.model_providers?.[selected]
  const envKey=p?.env_key
  const env=read(join(root,'.env'))
  let externalKey=null
  if(typeof envKey==='string'&&/^[A-Za-z_][A-Za-z0-9_]*$/.test(envKey)){
    const entries=env.split(/\r?\n/).filter(line=>line.startsWith(envKey+'='))
    externalKey=process.env[envKey]??(entries.length===1?entries[0].slice(envKey.length+1):null)
  }
  const basis=digest([selected,p,cfg.model,cfg.profile,cfg.openai_base_url,cfg.model_catalog_json,
    cfg.model_providers?.cliproxyapi,cfg.model_providers?.luma_cliproxyapi,
    cfg.model_providers?.luma_session,env.split(/\r?\n/).filter(line=>line.startsWith('LUMA_CLIPROXY_KEY=')),
    read(join(root,'luma-provider.json')),read(join(root,'cliproxyapi.key')),externalKey])
  let legacy
  try{legacy=formState(root)}catch{legacy={mode:'other',saved:false}}
  let provider='cliproxyapi'
  const alias=cfg.model_providers?.luma_cliproxyapi
  const managed=legacy.mode==='proxy'&&basicProvider(p)&&(!alias||basicProvider(alias)&&alias.base_url===p.base_url&&alias.env_key===p.env_key)
  if((cfg.model_providers?.cliproxyapi||alias)&&!managed){
    provider='luma_session'
    while(cfg.model_providers?.[provider])provider+='_'
  }
  const exclude=['LUMA_CLIPROXY_KEY',...(externalKey?[envKey]:[])]
  let external=null
  if(!cfg.profile&&p&&selected!=='openai'&&basicProvider(p)&&
    !p.requires_openai_auth&&(!p.wire_api||p.wire_api==='responses')&&validKey(externalKey)&&validModel(cfg.model)){
    try{external={url:endpoint(p.base_url),key:externalKey,model:cfg.model,ids:[cfg.model],provider}}catch{}
  }
  if(!cfg.profile&&legacy.mode==='legacy'&&p.auth.args.length===1&&validModel(cfg.model)){
    const key=read(join(root,'cliproxyapi.key')).trim()
    if(validKey(key)&&legacy.url)external={url:legacy.url,key,model:cfg.model,ids:[...new Set([cfg.model,...legacy.ids])],provider}
  }
  if(external&&envKey==='LUMA_CLIPROXY_KEY'){
    let meta
    try{meta=JSON.parse(read(join(root,'luma-provider.json'))||'{}')}catch{}
    if(meta?.endpoint&&meta.endpoint!==external.url&&external.key===read(join(root,'cliproxyapi.key')).trim())external=null
  }
  let old=null
  if(managed&&!cfg.profile&&legacyReady({...legacy,ids:legacy.ids??[]})&&validModel(legacy.model)){
    const key=read(join(root,'cliproxyapi.key')).trim()
    if(validKey(key)&&read(join(root,'.env')).split(/\r?\n/).includes('LUMA_CLIPROXY_KEY='+key))
      old={url:legacy.url,key,model:legacy.model,ids:legacy.ids,provider}
  }
  let issue='',suggestedURL=''
  if(!external&&!old){
    try{
      const configured=p?.base_url??cfg.openai_base_url
      if(configured)suggestedURL=endpoint(configured)
    }catch{}
    if(cfg.profile)issue='当前配置指定了 profile，请选择 Luma 使用的第三方 API。'
    else if(selected&&selected!=='openai'){
      if(!p)issue='找不到当前供应商的定义：'+selected
      else if(!basicProvider(p)||p.requires_openai_auth)issue='当前供应商使用了独立认证或请求参数，请配置 Luma 使用的第三方 API。'
      else if(!validKey(externalKey))issue='无法读取当前供应商的 API Key，请填写地址和密钥。'
      else if(!validModel(cfg.model))issue='当前供应商缺少可用的默认模型，请选择模型。'
      else issue='当前供应商的地址无效，请填写 HTTPS 地址。'
    }
  }
  return {basis,legacy,external,old,provider,exclude,issue,suggestedURL}
}
function inspect(root){
  const input=source(root),row=stored(root)
  const version=digest([input.basis,row.chosen,row.basis])
  if(input.external&&row.chosen){
    let previous
    try{previous=revision(row.chosen,root)}catch{}
    if(previous&&previous.url!==input.external.url&&read(join(previous.dir,'cliproxyapi.key')).trim()===input.external.key){
      input.external=null
      input.issue='API 地址已变化，请为新地址输入密钥。'
    }
  }
  let active=null
  if(row.basis===input.basis&&row.chosen){
    try{active=revision(row.chosen,root)}catch{input.issue='已选的 Luma 配置损坏，请恢复上次可用配置或重新配置。'}
  }
  return {input,row,version,active}
}
export function routeForm(root=home){
  try{
    const {input,row,version,active}=inspect(root)
    const saved=active??(!row.chosen&&input.old)
    const recovery=row.good===row.chosen?row.previous:row.good
    const candidate=saved??input.external
    const fallback=input.legacy
    return {version,ready:!!saved,mode:saved?'proxy':fallback.mode,external:!saved&&!!input.external,
      url:candidate?.url||(input.suggestedURL||fallback.url||''),model:candidate?.model??fallback.model??'',ids:sortModels(saved?.ids??[]),
      saved:!!saved||(!input.external&&fallback.mode==='official'&&fallback.saved&&(!input.suggestedURL||input.suggestedURL===fallback.url)),blocked:false,
      selectedId:active?.id,good:recovery?revision(recovery,root).url:null,
      issue:active?'':input.issue||(row.chosen?'供应商配置已在外部修改，请重新确认。':'')}
  }catch(e){return {mode:'invalid',blocked:true,ready:false,saved:false,ids:[],url:'',model:'',issue:e.message.startsWith('config.toml')?e.message:'无法读取 Luma 配置，请检查文件权限和内容。'}}
}
export function routeKey(url,root=home){
  const {active,input}=inspect(root)
  if(active&&active.url===endpoint(url))return read(join(active.dir,'cliproxyapi.key')).trim()
  if(!active&&input.legacy.saved&&input.legacy.url===endpoint(url))return read(join(root,'cliproxyapi.key')).trim()
  throw Error('新地址需要输入密钥')
}
function ensureNormalizedCatalog(route){
  const file=join(route.dir,'model-catalog.json')
  try{
    const raw=readFileSync(file,'utf8')
    const data=JSON.parse(raw)
    if(!Array.isArray(data?.models)||!data.models.length)return
    const next=normalizeThirdPartyCatalog(data)
    const output=JSON.stringify(next,null,2)+'\n'
    if(raw===output)return
    const tmp=file+'.'+randomUUID()
    try{writeFileSync(tmp,output,{flag:'wx',mode:0o600});renameSync(tmp,file)}
    finally{rmSync(tmp,{force:true})}
  }catch{}
}
export function selectRoute(action,expected,options={},root=home){
  const db=database(root,true)
  try{
    db.exec('BEGIN IMMEDIATE')
    const {input,row,version,active}=inspect(root)
    if(expected!==version)throw Error('配置已变化，请重新加载设置后再保存')
    let next
    if(action==='restore'){
      const recovery=row.good===row.chosen?row.previous:row.good
      if(!recovery)throw Error('没有上次可用配置')
      next=revision(recovery,root)
    }else if(action==='launch'&&active){
      ensureNormalizedCatalog(active)
      next=active
    }
    else{
      const route=action==='adopt'?input.external:action==='launch'?input.old:options
      if(!route||action==='launch'&&row.chosen)throw Error('需要重新选择第三方 API')
      next=create(root,{...route,provider:input.provider,exclude:input.exclude})
    }
    if(input.basis!==source(root).basis)throw Error('配置已变化，请重新检查')
    db.prepare('UPDATE selection SET chosen=?,basis=? WHERE slot=1').run(next.id,input.basis)
    db.exec('COMMIT')
    return next
  }finally{db.close()}
}
export function markLoaded(id,root=home){
  revision(id,root)
  const db=database(root,true)
  try{
    db.exec('BEGIN IMMEDIATE')
    db.prepare('UPDATE selection SET previous=good,good=? WHERE slot=1 AND chosen=? AND good IS NOT ?').run(id,id,id)
    db.exec('COMMIT')
    db.exec('BEGIN IMMEDIATE')
    const row=db.prepare('SELECT chosen,good,previous FROM selection WHERE slot=1').get()
    // Only called after verifying the sole freshly launched Desktop process.
    const keep=new Set([id,row.chosen,row.good,row.previous])
    for(const name of readdirSync(directory(root)))if(uuid.test(name)&&!keep.has(name))rmSync(join(directory(root),name),{recursive:true,force:true})
    db.exec('COMMIT')
  }finally{db.close()}
}

// The wrapper reads the latest shell policy while retaining the pinned endpoint and credential.
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    const route=revision(process.env.LUMA_ROUTE_ID),cfg=readConfig(home)
    const aliases=route.provider==='cliproxyapi'?['cliproxyapi','luma_cliproxyapi']:[route.provider]
    if(aliases.some(name=>cfg.model_providers?.[name]&&!basicProvider(cfg.model_providers[name])))
      throw Error('供应商认证设置已变化，请重新选择第三方 API')
    const exclude=cfg.shell_environment_policy?.exclude??[]
    if(!Array.isArray(exclude)||!exclude.every(key=>typeof key==='string'))throw Error('终端环境排除列表无效')
    process.stdout.write(JSON.stringify([...new Set([...exclude,...route.exclude])]))
  }catch(error){
    process.stderr.write(/^[一-龥]/.test(error.message)?error.message:'无法加载启动配置')
    process.exitCode=78
  }
}
