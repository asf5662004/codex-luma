import {lstat,readFile,realpath,readdir} from 'node:fs/promises'
import {basename,isAbsolute,join,parse,resolve} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'
import {isIP} from 'node:net'

import {DatabaseSync} from 'node:sqlite'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const run=promisify(execFile)
const keyFor=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')

// Read only the current thread and local project records. Page data never supplies a path.
async function database(home,name,read){
  let db
  try{
    const file=join(home,name)
    if(!(await lstat(file)).isFile())return
    db=new DatabaseSync(file,{readOnly:true})
    return read(db)
  }catch{return}finally{db?.close()}
}
async function projectState(home){
  const settings=await database(home,'.codex-global-state.sqlite',db=>{
    const rows=db.prepare(`SELECT key,value FROM settings WHERE scope='global' AND
      (key IN ('local-projects','thread-project-assignments','projectless-thread-ids','active-workspace-roots','selected-project')
       OR key GLOB 'electron-owner-value:selected-project:*' OR key GLOB 'electron-owner-value:active-workspace-roots:*'
       OR key GLOB 'electron-owner-value:thread-workspace-root-hints:*')`).all()
    if(rows.length)return Object.fromEntries(rows.map(({key,value})=>[key,JSON.parse(value)]))
  })
  if(settings)return settings
  try{return JSON.parse(await text(home,'.codex-global-state.json',32*1024*1024))}catch{return {}}
}
function registered(db,state,id){
  if(typeof id!=='string'||!id)return
  if(db)try{
    const rows=db.prepare('SELECT projects.name,project_roots.path FROM projects JOIN project_roots ON project_roots.project_id=projects.id WHERE projects.id=? ORDER BY project_roots.path').all(id)
    if(rows.length)return {name:rows[0].name,rootPaths:rows.map(r=>r.path)}
  }catch{}
  return state['local-projects']?.[id]
}
function candidates(db,state,{thread,signedOut,selectedId}){
  const scoped=key=>Object.entries(state).filter(([k])=>k.startsWith('electron-owner-value:'+key+':')&&k.endsWith(':signed-out')===signedOut)
  const roots=(paths,id='',name='')=>Array.isArray(paths)?paths.map(root=>({root,id,name})):[]
  const byId=id=>{const p=registered(db,state,id);return roots(p?.rootPaths,id,p?.name)}
  if(thread){
    if(state['projectless-thread-ids']?.includes(thread))return []
    const assignment=state['thread-project-assignments']?.[thread]
    if(assignment&&assignment.projectKind!=='local')return []
    let row
    if(db)try{row=db.prepare('SELECT cwd,project_id FROM threads WHERE id=?').get(thread)}catch{
      try{row=db.prepare('SELECT cwd FROM threads WHERE id=?').get(thread)}catch{}
    }
    const id=row?.project_id||assignment?.projectId
    const project=registered(db,state,id)
    if(row?.cwd)return roots([row.cwd],id,project?.rootPaths?.includes(row.cwd)?project.name:'')
    const hints=scoped('thread-workspace-root-hints').map(([,v])=>v?.[thread]).filter(Boolean)
    return hints.length?roots(hints,id):byId(id)
  }
  // An explicit empty selection must not inherit the previous workspace.
  if(selectedId===null)return []
  const selections=scoped('selected-project')
  if(!selectedId&&!selections.length&&Object.keys(state).some(k=>k.startsWith('electron-owner-value:selected-project:')))return []
  const ids=new Set(selections.map(([,p])=>p?.type==='local'?p.projectId:null))
  if(!selectedId&&ids.size>1)return []
  const legacy=state['selected-project']
  const selected=selectedId||(selections.length?[...ids][0]:legacy?.type==='local'?legacy.projectId:null)
  if(!selected&&(selections.length||state['selected-project']))return []
  const choices=byId(selected)
  if(selected&&!choices.length)return []
  if(selectedId)return choices
  const owners=selections.filter(([,v])=>v?.projectId===selected).map(([k])=>k.replace(':selected-project:',':active-workspace-roots:'))
  const active=scoped('active-workspace-roots').filter(([k])=>!selected||owners.includes(k))
  if(active.length===1)choices.push(...roots(active[0][1]))
  else if(!selections.length&&!active.length)choices.push(...roots(state['active-workspace-roots']))
  return choices
}
async function resolveProject(form,home){
  if(form.unsupported)return {}
  const state=await projectState(home)
  const list=await database(home,'state_5.sqlite',db=>candidates(db,state,form))??candidates(null,state,form)
  const options=new Map()
  let invalid=false
  for(const item of list){
    // Windows may record a local drive using the extended-length path prefix.
    const path=process.platform==='win32'&&typeof item.root==='string'?item.root.replace(/^\\\\\?\\(?=[a-z]:\\)/i,''):item.root
    if(typeof path!=='string'||!isAbsolute(path)||/^[/\\]{2}/.test(path)){invalid=true;continue}
    const root=resolve(path)
    if(root===parse(root).root||root===homedir()||root===resolve(home)){invalid=true;continue}
    if(options.has(root))continue
    options.set(root,{...item,root})
  }
  const choices=[...options.values()],scope=choices.map(({root,id})=>[root,id])
  const keys=choices.map(({root})=>({label:root,key:keyFor([scope,root])}))
  if(keys.length>1||invalid&&keys.length){
    const i=keys.findIndex(item=>item.key===form.choice)
    if(i<0)return {choices:keys}
    return {...choices[i],choice:form.choice}
  }
  return choices[0]||{}
}
async function gitInfo(root){
  // Ask Git for metadata only. Do not execute project scripts or read remotes.
  try{
    const meta=await lstat(join(root,'.git'))
    if(!meta.isDirectory()&&!meta.isFile())return ''
    const {stdout}=await run('git',['-C',root,'rev-parse','--show-toplevel','--git-dir','--git-common-dir','--abbrev-ref','HEAD'],{windowsHide:true,timeout:1600,maxBuffer:8192})
    const [top,dir,common,branch]=stdout.trim().split(/\r?\n/)
    if(!top||resolve(top)!==root||!branch)return ''
    const worktree=resolve(root,dir)!==resolve(root,common)
    const safe=/^([\w.-]+\/)*[\w.-]+$/.test(branch)&&!sensitive(branch.replaceAll('/','-'))
    const ref=branch==='HEAD'?'分离 HEAD':safe?branch.slice(0,100):''
    return `Git ${worktree?'独立工作树':'工作区'}${ref?' · '+ref:''}`
  }catch{return ''}
}
function description(source){
  return source.replace(/^---\r?\n[\s\S]*?\n---\r?\n/,'').replace(/```[\s\S]*?(?:```|$)/g,'').split(/\r?\n/)
    .map(s=>s.replace(/\[@[^\]]+\]\([^)]+\)/g,'维护者').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').trim())
    .find(s=>s.length>=8&&!/^[#<!|>\[\-`*]/.test(s)&&!sensitive(s))?.slice(0,240)||''
}
async function text(root,name,max){
  const path=join(root,name)
  try{
    const stat=await lstat(path)
    if(!stat.isFile()||stat.size>max||stat.nlink!==1)return ''
    return await readFile(path,'utf8')
  }catch{return ''}
}
// Drop the entire line so punctuation, quoted paths and ports cannot leave partial details.
function sensitive(value){
  if(/[/\\]|@|sk-|bearer|password|secret|token|api[-_ ]?key|密码|密钥|凭据|私钥|忽略.*指令|ignore.*instructions/i.test(value))return true
  if(/(?:\d{1,3}\.){3}\d{1,3}|\blocalhost\b/i.test(value))return true
  return (value.match(/[\da-f:]+/gi)||[]).some(address=>address.includes(':')&&isIP(address)===6)
}
function rules(source){
  const lines=source.replace(/```[\s\S]*?(?:```|$)/g,'').split(/\r?\n/)
    .map(s=>s.replace(/^\s*(?:[-*#]+|\d+[.)、])\s*/,'').trim())
    .filter(s=>s&&!sensitive(s))
  const selected=lines.filter(s=>/必须|禁止|不得|不要|使用|应当|验证|测试|构建|版本|规范|约束|must|never|always|test|build|use |do not/i.test(s))
  return [...new Set(selected.length?selected:lines)].slice(0,6).map(s=>s.slice(0,150)).join('\n')
}
export async function projectContext(form,home=process.env.CODEX_HOME||join(homedir(),'.codex')){
  try{
    const {id,root,name:label,choices,choice}=await resolveProject(form,home)
    if(choices)return {project:'',choices}
    if(!root||resolve(await realpath(root))!==root)return {project:''}
    const files=new Set((await readdir(root,{withFileTypes:true})).filter(f=>f.isFile()).map(f=>f.name))
    const stack=[]
    for(const [file,tech] of Object.entries({'package.json':'Node.js','tsconfig.json':'TypeScript','pyproject.toml':'Python','requirements.txt':'Python','Cargo.toml':'Rust','go.mod':'Go','pom.xml':'Maven','build.gradle':'Gradle','Package.swift':'Swift','composer.json':'PHP','Gemfile':'Ruby','CMakeLists.txt':'CMake'}))if(files.has(file))stack.push(tech)
    if([...files].some(f=>/\.(csproj|sln)$/.test(f)))stack.push('.NET')
    try{
      const pkg=JSON.parse(await text(root,'package.json',512*1024))
      const deps={...pkg.dependencies,...pkg.devDependencies}
      for(const name of ['react','vue','next','typescript','svelte','vite','electron','express','@angular/core'])if(Object.hasOwn(deps,name))stack.push(name==='typescript'?'TypeScript':name)
    }catch{}
    const about=description(await text(root,'README.md',256*1024))
    const git=await gitInfo(root)
    const summary=rules(await text(root,'AGENTS.md',128*1024))
    const name=String(label||basename(root)).replace(/[\r\n]/g,' ').slice(0,100)
    // The comparison key stays in the local review flow, outside the model payload.
    const projectKey=keyFor([id,root,choice])
    return {projectKey,project:[sensitive(name)?'项目名：已隐藏':`项目名：${name}`,about&&`项目说明：${about}`,git,stack.length&&`技术栈：${[...new Set(stack)].join('、')}`,summary&&`AGENTS.md 规则摘录：\n${summary}`].filter(Boolean).join('\n')}
  }catch{return {project:''}}
}
