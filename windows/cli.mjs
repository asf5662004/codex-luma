import {createHash} from 'node:crypto'
import {openSync,closeSync,readSync,lstatSync,readdirSync} from 'node:fs'
import {dirname,isAbsolute,join} from 'node:path'

// Use the installed desktop's own content-addressed Windows runtime. Never
// populate this cache, search PATH, or retry an access denial under another name.
const files=['codex.exe','codex-code-mode-host.exe','codex-windows-sandbox-setup.exe','codex-command-runner.exe']
const messages={SOURCE:'无法核对当前商店包的后端文件',CACHE_MISSING:'当前商店版本没有可核验的官方运行时',CACHE_READ:'无法读取官方运行时',CACHE_UNSAFE:'官方运行时目录包含链接或额外文件',CACHE_MISMATCH:'官方运行时与当前商店包不匹配'}
function fail(reason){throw Object.assign(Error(messages[reason]+'，已停止启动。'),{runtimeReason:reason})}
function digest(file){
  if(!lstatSync(file).isFile())fail('CACHE_UNSAFE')
  const fd=openSync(file,'r'),hash=createHash('sha256'),block=Buffer.allocUnsafe(1024*1024)
  try{for(;;){const n=readSync(fd,block,0,block.length,null);if(!n)break;hash.update(block.subarray(0,n))}}
  finally{closeSync(fd)}
  return hash.digest('hex')
}
export function resolveCli(exe,local=process.env.LOCALAPPDATA){
  const resources=join(dirname(exe),'resources')
  if(!isAbsolute(exe)||!local||!isAbsolute(local))fail('SOURCE')
  let phase='SOURCE'
  try{
    const expected=files.map(name=>digest(join(resources,name)))
    const group=createHash('sha256')
    files.forEach((name,i)=>group.update(name+'\0'+expected[i]+'\0'))
    const version=group.digest('hex').slice(0,16)
    phase='CACHE_READ'
    let folder=local
    for(const part of ['OpenAI','Codex','bin',version]){
      folder=join(folder,part)
      if(!lstatSync(folder).isDirectory())fail('CACHE_UNSAFE')
    }
    if(readdirSync(folder).some(name=>!files.includes(name.toLowerCase())))fail('CACHE_UNSAFE')
    for(const [i,name] of files.entries())if(digest(join(folder,name))!==expected[i])fail('CACHE_MISMATCH')
    return join(folder,'codex.exe')
  }catch(e){
    if(e.runtimeReason)throw e
    fail(phase==='CACHE_READ'&&e.code==='ENOENT'?'CACHE_MISSING':phase)
  }
}
