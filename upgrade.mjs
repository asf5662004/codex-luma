import {execFile,execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync,mkdtempSync,readFileSync,renameSync,rmSync} from 'node:fs'
import {join} from 'node:path'

const run=promisify(execFile)
const upstream='https://github.com/asf5662004/codex-luma.git'
const stable=/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const compare=(a,b)=>a.localeCompare(b,'en',{numeric:true})
export function latest(refs){
  return refs.trim().split('\n').map(line=>line.split('\trefs/tags/')[1])
    .filter(tag=>stable.test(tag)).sort(compare).at(-1)
}

export async function upgrade(report,root=import.meta.dirname,remote=upstream){
  const opts={cwd:root,encoding:'utf8',timeout:60000,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}}
  const git=(...args)=>execFileSync('/usr/bin/git',args,{...opts,stdio:['ignore','pipe','pipe']}).trim()
  const fetchGit=async(...args)=>(await run('/usr/bin/git',args,opts)).stdout
  const version=dir=>'v'+JSON.parse(readFileSync(join(dir,'package.json'))).version
  let stage,source,reason='请使用从官方仓库克隆的 main 分支升级'
  const localChanges=Error('检测到插件文件已被修改，为保护本地修改，已暂停升级。')
  function check(){
    if(git('rev-parse','--show-toplevel')!==root||git('branch','--show-current')!=='main')throw Error()
    if(git('status','--porcelain','--untracked-files=all'))throw localChanges
    return git('rev-parse','HEAD')
  }
  try{
    const head=check(),current=version(root)
    if(!stable.test(current))throw Error()
    reason='无法连接 GitHub，请检查网络后重试'
    const tag=latest(await fetchGit('ls-remote','--tags','--refs',remote,'v*'))
    if(!tag)return '暂无正式版本'
    if(compare(tag,current)<=0)return '已是最新版本 · '+current
    report('正在下载 '+tag)
    await fetchGit('fetch','--no-tags','--no-write-fetch-head',remote,'refs/tags/'+tag+':refs/luma/'+tag)
    reason='版本历史不一致，请检查本地提交或版本标签'
    const target=git('rev-parse','refs/luma/'+tag+'^{commit}')
    git('merge-base','--is-ancestor',head,target)
    report('正在验证并构建 '+tag)
    reason='构建失败，请检查 macOS 命令行开发工具和磁盘空间'
    stage=mkdtempSync(join(root,'dist/.upgrade-'))
    source=join(stage,'source')
    // Extract the release using a temporary index, leaving the user's index intact.
    const staging={...opts,env:{...opts.env,GIT_INDEX_FILE:join(stage,'index')}}
    await run('/usr/bin/git',['read-tree',target],staging)
    await run('/usr/bin/git',['checkout-index','--all','--prefix='+source+'/'],staging)
    if(version(source)!==tag)return '版本标签与安装包不一致，已停止升级'
    await run('/bin/zsh',['scripts/build-app.zsh'],{...opts,cwd:source,
      env:{...opts.env,LUMA_SOURCE:root,LUMA_NODE:process.execPath}})
    await run(process.execPath,['--check','theme/visual.js'],{...opts,cwd:source})
    const bundle=join(source,'dist/Codex Luma.app')
    await run('/usr/bin/codesign',['--verify','--strict',bundle],opts)
    const field=key=>execFileSync('/usr/bin/plutil',['-extract',key,'raw',join(bundle,'Contents/Info.plist')],opts).trim()
    if(field('LumaSourcePath')!==root||'v'+field('CFBundleShortVersionString')!==tag)throw Error()
    reason='本地文件已变化，请检查后重试'
    if(check()!==head)throw Error()
    // Keep the old generated files until the fast-forward succeeds.
    const undo=[]
    try{
      for(const path of ['dist/Codex Luma.app','theme/visual.js']){
        const dest=join(root,path),backup=join(stage,'old-'+undo.length)
        if(existsSync(dest)){
          renameSync(dest,backup)
          undo.push(()=>renameSync(backup,dest))
        }
        renameSync(join(source,path),dest)
        undo.push(()=>renameSync(dest,join(source,path)))
      }
      git('merge','--ff-only',target)
    }catch(error){
      for(const restore of undo.reverse())restore()
      throw error
    }
    return '已升级至 '+tag+'，完全退出客户端后重新打开 Codex Luma 生效'
  }catch(error){
    return error===localChanges?localChanges.message:reason
  }finally{
    if(stage)rmSync(stage,{recursive:true,force:true})
  }
}
