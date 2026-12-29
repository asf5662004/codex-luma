// Each Desktop launch pins one immutable revision, even while the global defaults change.
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'
import {lstatSync,existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,rmSync,readdirSync,chmodSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {migrationPlan} from './route-migration.mjs'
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
  if(create)db.exec(`
    CREATE TABLE IF NOT EXISTS selection (slot INTEGER PRIMARY KEY CHECK(slot=1), chosen TEXT, basis TEXT, good TEXT, previous TEXT);
    CREATE TABLE IF NOT EXISTS route_names (id TEXT PRIMARY KEY, display_name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS imports (name TEXT PRIMARY KEY, id TEXT NOT NULL);
    INSERT OR IGNORE INTO selection(slot) VALUES(1);
  `)
  if(create){
    db.exec('BEGIN IMMEDIATE')
    try{
      const columns=db.prepare('PRAGMA table_info(selection)').all().map(c=>c.name)
      for(const key of ['main_mode','previous_mode'])if(!columns.includes(key))db.exec('ALTER TABLE selection ADD COLUMN '+key+' TEXT')
      db.exec('COMMIT')
    }catch(e){db.close();throw e}
  }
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
function imported(db){
  if(!db?.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='imports'").get())return []
  return db.prepare('SELECT name,id FROM imports ORDER BY name').all()
}
function routeLabels(root,selectedId,runningId){
  const db=database(root)
  try{
    const names=db?.prepare("SELECT 1 FROM sqlite_master WHERE name='route_names'").get()&&
      db.prepare('SELECT display_name FROM route_names WHERE id=?')
    const label=id=>id&&names?.get(id)?.display_name||''
    const imports=[]
    for(const {name,id} of imported(db)){
      try{
        const {url,model}=revision(id,root)
        imports.push({name:label(id)||name,id,url,model})
      }catch{/* A stale optional import must not block the launcher. */}
    }
    return {displayName:label(selectedId),runningDisplayName:label(runningId),imports}
  }finally{db?.close()}
}
// Commit the private copies before replacing TOML. On interruption a retry reuses verified copies.
export function migrateRoutes(root=home){
  const file=join(root,'config.toml'),text=read(file)
  if(!text.trim())return false
  const plan=migrationPlan(root,text)
  if(!plan)return false
  if(!lstatSync(file).isFile())throw Error('不支持替换链接配置文件。')
  const db=database(root,true),tmp=file+'.'+randomUUID(),created=[]
  let committed=false
  try{
    db.exec('BEGIN IMMEDIATE')
    const row=db.prepare('SELECT * FROM selection WHERE slot=1').get()
    const existing=new Map(imported(db).map(r=>[r.name,r.id]))
    const exclude=[...new Set(['LUMA_CLIPROXY_KEY',...plan.routes.map(r=>r.env).filter(Boolean)])]
    let chosen
    for(const route of plan.routes){
      if(!route.ids.every(validModel)||!validKey(route.key))throw Error('模型或 API Key 格式无效。')
      const matches=r=>r.url===route.url&&r.model===route.model&&route.ids.every(id=>r.ids.includes(id))&&
        read(join(r.dir,'cliproxyapi.key')).trim()===route.key&&existsSync(join(r.dir,'model-catalog.json'))
      let saved
      for(const id of [existing.get(route.name),row.chosen].filter(Boolean)){
        const candidate=revision(id,root)
        if(matches(candidate)){saved=candidate;break}
      }
      if(!saved){
        saved=create(root,{...route,provider:'cliproxyapi',exclude})
        created.push(saved.dir)
      }
      const catalog=JSON.parse(read(join(saved.dir,'model-catalog.json')))
      if(!matches(revision(saved.id,root))||!route.ids.every(id=>catalog.models.some(m=>m.slug===id)))throw Error('迁移回读校验失败。')
      db.prepare('INSERT OR REPLACE INTO imports(name,id) VALUES(?,?)').run(route.name,saved.id)
      if(route.active)chosen=saved.id
    }
    const adopt=!!chosen&&!row.chosen&&row.basis!=='detached'
    if(adopt)db.prepare('UPDATE selection SET chosen=?,basis=NULL WHERE slot=1').run(chosen)
    writeFileSync(tmp,plan.output,{flag:'wx',mode:0o600,flush:true})
    const unchanged=()=>lstatSync(file).isFile()&&read(file)===text
    if(!unchanged())throw Error('配置已变化，请重新检查。')
    db.exec('COMMIT');committed=true
    if(!unchanged())throw Error('配置已变化，请重新检查。')
    renameSync(tmp,file)
    return adopt
  }finally{
    db.close();rmSync(tmp,{force:true})
    if(!committed)for(const dir of created)rmSync(dir,{recursive:true,force:true})
  }
}
const basicFields=new Set(['name','base_url','wire_api','env_key','requires_openai_auth','request_max_retries','stream_max_retries'])
const basicProvider=p=>!!p&&Object.keys(p).every(k=>basicFields.has(k))&&(!p.wire_api||p.wire_api==='responses')
function readConfig(root){
  try{return toml.parse(read(join(root,'config.toml')))}catch(e){
    const line=e.line??e.message.match(/line (\d+)/i)?.[1]
    throw Error('config.toml 语法错误'+(line?'，第 '+line+' 行':'')+'。请修正后重新检查。')
  }
}
function privateProvider(cfg,preferred='cliproxyapi'){
  const providers=cfg.model_providers
  if(!providers?.[preferred]&&!(preferred==='cliproxyapi'&&providers?.luma_cliproxyapi))return preferred
  let name='luma_session'
  while(providers[name])name+='_'
  return name
}
function source(root,cfg=readConfig(root)){
  const selected=cfg.model_provider,p=cfg.model_providers?.[selected]
  const envKey=p?.env_key
  // An unreadable credential source should allow manual setup, not block the launcher.
  function optional(name){
    try{return read(join(root,name))}catch{return ''}
  }
  const env=optional('.env'),metaText=optional('luma-provider.json'),keyText=optional('cliproxyapi.key')
  let externalKey=null
  if(typeof envKey==='string'&&/^[A-Za-z_][A-Za-z0-9_]*$/.test(envKey)){
    const entries=env.split(/\r?\n/).filter(line=>line.startsWith(envKey+'='))
    externalKey=process.env[envKey]??(entries.length===1?entries[0].slice(envKey.length+1):null)
  }
  const basis=digest([selected,p,cfg.model,cfg.profile,cfg.openai_base_url,cfg.model_catalog_json,
    cfg.model_providers?.cliproxyapi,cfg.model_providers?.luma_cliproxyapi,
    cfg.model_providers?.luma_session,env.split(/\r?\n/).filter(line=>line.startsWith('LUMA_CLIPROXY_KEY=')),
    metaText,keyText,externalKey])
  let legacy
  try{legacy=formState(root)}catch{legacy={mode:'other',saved:false}}
  const alias=cfg.model_providers?.luma_cliproxyapi
  const managed=legacy.mode==='proxy'&&basicProvider(p)&&(!alias||basicProvider(alias)&&alias.base_url===p.base_url&&alias.env_key===p.env_key)
  const provider=managed?'cliproxyapi':privateProvider(cfg)
  const exclude=['LUMA_CLIPROXY_KEY',...(externalKey?[envKey]:[])]
  let external=null
  if(!cfg.profile&&p&&selected!=='openai'&&basicProvider(p)&&
    !p.requires_openai_auth&&(!p.wire_api||p.wire_api==='responses')&&validKey(externalKey)&&validModel(cfg.model)){
    try{external={url:endpoint(p.base_url),key:externalKey,model:cfg.model,ids:[cfg.model],provider}}catch{}
  }
  if(!cfg.profile&&legacy.mode==='legacy'&&p.auth.args.length===1&&validModel(cfg.model)){
    const key=keyText.trim()
    if(validKey(key)&&legacy.url)external={url:legacy.url,key,model:cfg.model,ids:[...new Set([cfg.model,...legacy.ids])],provider}
  }
  if(external&&envKey==='LUMA_CLIPROXY_KEY'){
    let meta
    try{meta=JSON.parse(metaText||'{}')}catch{}
    if(meta?.endpoint&&meta.endpoint!==external.url&&external.key===keyText.trim())external=null
  }
  let old=null
  if(managed&&!cfg.profile&&legacyReady({...legacy,ids:legacy.ids??[]})&&validModel(legacy.model)){
    const key=keyText.trim()
    if(validKey(key)&&env.split(/\r?\n/).includes('LUMA_CLIPROXY_KEY='+key))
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
  const row=stored(root),cfg=readConfig(root)
  // Only import credentials when there is no private selection. Codex still parses the TOML.
  if(!row.chosen){
    const input=source(root,cfg)
    return {input,row,version:digest([input.basis,row.basis,row.main_mode]),active:null}
  }
  let active=null
  try{
    const selected=revision(row.chosen,root)
    if(validKey(read(join(selected.dir,'cliproxyapi.key')).trim())&&existsSync(join(selected.dir,'model-catalog.json')))active=selected
  }catch{/* A broken binding must not silently switch providers. */}
  const provider=privateProvider(cfg,active?.provider)
  const exclude=(active?.exclude??['LUMA_CLIPROXY_KEY']).filter(key=>!key.startsWith('LUMA_ROUTE_KEY_'))
  return {row,active,version:digest([row.chosen,row.main_mode]),input:{provider,exclude,legacy:{}}}
}
function authState(root){
  try{return JSON.parse(readFileSync(join(root,'auth.json'),'utf8'))}catch(error){return error.code==='ENOENT'?undefined:null}
}
function chatGPTAuthed(auth){
  return !!auth&&auth.auth_mode==='chatgpt'&&typeof auth.tokens?.access_token==='string'&&!!auth.tokens.access_token.trim()
}
const claimText=(value,limit)=>{
  if(typeof value!=='string')return ''
  return value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,limit)
}
export function chatGPTProfile(root=home,observeWorkspace){
  const auth=authState(root)
  if(auth===null)return {signedIn:false,error:true,email:'',name:'',plan:''}
  if(!chatGPTAuthed(auth))return {signedIn:false,email:'',name:'',plan:''}
  let claims={}
  try{
    const part=typeof auth.tokens.id_token==='string'?auth.tokens.id_token.split('.')[1]:''
    if(part)claims=JSON.parse(Buffer.from(part,'base64url').toString('utf8'))||{}
  }catch{}
  const subscription=claims['https://api.openai.com/auth']
  observeWorkspace?.(digest([auth.tokens.account_id,subscription?.chatgpt_account_id,subscription?.user_id,claims.sub]))
  return {signedIn:true,
    email:claimText(claims.email,254),
    name:claimText(claims.name,80),
    plan:claimText(subscription&&typeof subscription==='object'?subscription.chatgpt_plan_type:'',40)}
}
export function chatGPTAccount(root=home){
  return chatGPTAuthed(authState(root))
}
export function routeForm(root=home,runningId){
  try{
    const {input,row,version,active}=inspect(root)
    const native=!row.chosen&&(row.main_mode==='chatgpt'||row.basis==='detached'||row.basis===input.basis)
    const managed=!!row.chosen
    const saved=active??(!row.chosen&&!native&&input.old)
    const recovery=row.good===row.chosen?row.previous:row.good
    const candidate=saved??input.external
    const fallback=input.legacy
    const mainMode=row.main_mode||(managed||saved?'proxy':'native')
    return {version,native,managed,...routeLabels(root,active?.id,runningId),mainMode,previousMode:row.previous_mode,chatGPT:chatGPTAccount(root),ready:!!saved,mode:managed||saved?'proxy':fallback.mode,external:!managed&&!saved&&!!(input.external||input.old),
      url:candidate?.url||(input.suggestedURL||fallback.url||''),model:candidate?.model??fallback.model??'',ids:sortModels(saved?.ids??[]),
      saved:!!saved||(!input.external&&fallback.mode==='official'&&fallback.saved&&(!input.suggestedURL||input.suggestedURL===fallback.url)),blocked:false,
      selectedId:active?.id,good:recovery?revision(recovery,root).url:null,
      issue:active?'':managed?'Luma 保存的供应商配置不完整，请重新配置或切换到账号模式。':input.issue}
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
    if(action==='chatgpt'||action==='proxy'){
      if(action==='chatgpt'&&!chatGPTAccount(root))throw Error('请先登录 ChatGPT 账号')
      if(action==='proxy'&&!active)throw Error('请先保存可用的第三方 API 配置')
      const prior=row.main_mode||(row.chosen?'proxy':null)
      if(action!==prior)db.prepare('UPDATE selection SET main_mode=?,previous_mode=? WHERE slot=1').run(action,prior)
      db.exec('COMMIT')
      return
    }
    if(action==='launch'&&row.main_mode==='chatgpt')throw Error('主对话模式已变化，请重新启动')
    if(action==='detach'||action==='native'){
      if(action==='detach'&&!row.chosen)throw Error('没有已绑定的第三方 API。')
      if(action==='native'&&row.chosen)throw Error('请先解除绑定。')
      // An explicit detach stays in native mode even if the external API changes.
      db.prepare('UPDATE selection SET chosen=NULL,basis=?,good=NULL,previous=NULL,main_mode=NULL,previous_mode=NULL').run(action==='detach'?'detached':input.basis)
      db.exec('COMMIT')
      return
    }
    let next
    if(action==='rename'&&active)next=active
    else if(action==='adopt'&&options.importId){
      if(!imported(db).some(r=>r.id===options.importId))throw Error('该连接已变化，请重新加载设置。')
      next=revision(options.importId,root)
    }else if(action==='restore'){
      const recovery=row.good===row.chosen?row.previous:row.good
      if(!recovery)throw Error('没有上次可用配置')
      next=revision(recovery,root)
    }else if(action==='launch'&&active){
      ensureNormalizedCatalog(active)
      next=active
    }
    else{
      const route=action==='adopt'?input.old??input.external:action==='launch'?input.old:options
      if(!route||action==='launch'&&(row.chosen||row.basis==='detached'||row.basis===input.basis))throw Error('需要重新选择第三方 API')
      next=create(root,{...route,provider:input.provider,exclude:input.exclude})
    }
    if(!row.chosen&&input.basis!==source(root).basis)throw Error('配置已变化，请重新检查')
    if(!validKey(read(join(next.dir,'cliproxyapi.key')).trim())||!existsSync(join(next.dir,'model-catalog.json')))throw Error('配置缺少密钥或模型目录，请重新设置。')
    if(action==='save'||action==='rename'){
      if(options.displayName)db.prepare('INSERT OR REPLACE INTO route_names VALUES(?,?)').run(next.id,options.displayName)
      else db.prepare('DELETE FROM route_names WHERE id=?').run(next.id)
    }
    if(action!=='rename')db.prepare('UPDATE selection SET chosen=?,basis=NULL WHERE slot=1').run(next.id)
    db.exec('COMMIT')
    return next
  }finally{db.close()}
}
export function markLoaded(id,root=home){
  if(id!=='chatgpt')revision(id,root)
  const db=database(root,true)
  try{
    db.exec('BEGIN IMMEDIATE')
    db.prepare("UPDATE selection SET previous_mode=NULL WHERE (main_mode='chatgpt' AND ?='chatgpt') OR (main_mode='proxy' AND chosen=?)").run(id,id)
    if(id==='chatgpt'){db.exec('COMMIT');return}
    db.prepare('UPDATE selection SET previous=good,good=? WHERE slot=1 AND chosen=? AND good IS NOT ?').run(id,id,id)
    db.exec('COMMIT')
    db.exec('BEGIN IMMEDIATE')
    const row=db.prepare('SELECT chosen,good,previous FROM selection WHERE slot=1').get()
    // Only called after verifying the sole freshly launched Desktop process.
    const keep=new Set([id,row.chosen,row.good,row.previous,...imported(db).map(r=>r.id)])
    for(const name of readdirSync(directory(root)))if(uuid.test(name)&&!keep.has(name)){
      rmSync(join(directory(root),name),{recursive:true,force:true})
      db.prepare('DELETE FROM route_names WHERE id=?').run(name)
    }
    db.exec('COMMIT')
  }finally{db.close()}
}

// Resumed chats keep their original provider ID. Never merge a third-party env_key
// or custom authentication headers into an alias pointed at ChatGPT.
function officialOverrides(root){
  const cfg=readConfig(root),providers=cfg.model_providers??{}
  const aliases=new Set(['cliproxyapi','luma_cliproxyapi','luma_session'])
  const chosen=stored(root).chosen
  if(chosen)try{aliases.add(revision(chosen,root).provider)}catch{}
  const args=[]
  for(const name of new Set([...aliases,...Object.keys(providers)])){
    if(!/^[A-Za-z0-9_-]+$/.test(name)||name==='openai')throw Error('存在不兼容的自定义供应商，请检查 config.toml')
    const prefix='model_providers.'+name
    if(!providers[name]){
      args.push(prefix+'={name="OpenAI",base_url="https://chatgpt.com/backend-api/codex",wire_api="responses",requires_openai_auth=true}')
    }else{
      // External chats cannot safely share the official account's credentials.
      args.push(prefix+'.base_url="file:///dev/null"')
      for(const field of ['model_catalog_url','usage_url'])if(providers[name][field])args.push(prefix+'.'+field+'="file:///dev/null"')
    }
  }
  return args.join('\n')
}

// The wrapper reads the latest shell policy while retaining the pinned endpoint and credential.
if(process.argv[1]===fileURLToPath(import.meta.url)){
  try{
    if(process.env.LUMA_ROUTE_ID==='chatgpt')process.stdout.write(officialOverrides(home))
    else{
      const route=revision(process.env.LUMA_ROUTE_ID),cfg=readConfig(home)
      const aliases=route.provider==='cliproxyapi'?['cliproxyapi','luma_cliproxyapi']:[route.provider]
      if(aliases.some(name=>cfg.model_providers?.[name]&&!basicProvider(cfg.model_providers[name])))
        throw Error('供应商认证设置已变化，请重新选择第三方 API')
      const exclude=cfg.shell_environment_policy?.exclude??[]
      if(!Array.isArray(exclude)||!exclude.every(key=>typeof key==='string'))throw Error('终端环境排除列表无效')
      process.stdout.write(JSON.stringify([...new Set([...exclude,...route.exclude])]))
    }
  }catch(error){
    process.stderr.write(/^[一-龥]/.test(error.message)?error.message:'无法加载启动配置')
    process.exitCode=78
  }
}
