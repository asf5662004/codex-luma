import {lstat,readFile,realpath,readdir} from 'node:fs/promises'
import {basename,isAbsolute,join,parse,resolve} from 'node:path'
import {homedir} from 'node:os'
import {createHash} from 'node:crypto'
import {isIP} from 'node:net'

// Only Codex's local project registry can supply a directory. Never accept a path from the page.
function projectRoot(state,{thread,signedOut}){
  const projects=state['local-projects']||{}
  if(thread){
    const item=state['thread-project-assignments']?.[thread]
    if(item?.projectKind!=='local')return
    return {id:item.projectId,project:projects[item.projectId]}
  }
  const entries=Object.entries(state).filter(([key])=>key.startsWith('electron-owner-value:selected-project:')&&key.endsWith(':signed-out')===signedOut)
  const ids=new Set(entries.map(([,v])=>v?.type==='local'?v.projectId:null))
  if(ids.size===1){
    const [id]=ids
    if(id)return {id,project:projects[id]}
  }
  if(entries.length)return
  const roots=state['active-workspace-roots']
  if(roots?.length===1)return {id:'',project:{rootPaths:roots}}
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
    const state=JSON.parse(await text(home,'.codex-global-state.json',32*1024*1024))
    const {id,project}=projectRoot(state,form)||{}
    const root=project?.rootPaths?.length===1&&project.rootPaths[0]
    if(!root||!isAbsolute(root)||/^[/\\]{2}/.test(root)||resolve(root)===parse(root).root||resolve(root)===homedir()||await realpath(root)!==resolve(root))return {project:''}
    const files=new Set((await readdir(root,{withFileTypes:true})).filter(f=>f.isFile()).map(f=>f.name))
    const stack=[]
    for(const [file,tech] of Object.entries({'package.json':'Node.js','tsconfig.json':'TypeScript','pyproject.toml':'Python','requirements.txt':'Python','Cargo.toml':'Rust','go.mod':'Go','pom.xml':'Maven','build.gradle':'Gradle','Package.swift':'Swift','composer.json':'PHP','Gemfile':'Ruby','CMakeLists.txt':'CMake'}))if(files.has(file))stack.push(tech)
    if([...files].some(f=>/\.(csproj|sln)$/.test(f)))stack.push('.NET')
    try{
      const pkg=JSON.parse(await text(root,'package.json',512*1024))
      const deps={...pkg.dependencies,...pkg.devDependencies}
      for(const name of ['react','vue','next','typescript','svelte','vite','electron','express','@angular/core'])if(Object.hasOwn(deps,name))stack.push(name==='typescript'?'TypeScript':name)
    }catch{}
    const summary=rules(await text(root,'AGENTS.md',128*1024))
    const name=String(project.name||basename(root)).replace(/[\r\n]/g,' ').slice(0,100)
    // The comparison key stays in the local review flow, outside the model payload.
    const projectKey=createHash('sha256').update(JSON.stringify([id,root])).digest('hex')
    return {projectKey,project:[sensitive(name)?'项目名：已隐藏':`项目名：${name}`,stack.length&&`技术栈：${[...new Set(stack)].join('、')}`,summary&&`AGENTS.md 规则摘录：\n${summary}`].filter(Boolean).join('\n')}
  }catch{return {project:''}}
}
