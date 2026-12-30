import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {statSync} from 'node:fs'
import {prepare} from './engine/route.mjs'
import {discover} from './engine/runtime.mjs'

// No arbitrary strings from OS errors, CLI streams, environment or server responses.
const allowed=(v,list)=>list.includes(v)?v:'OTHER'
const osCode=e=>allowed(e?.code,['ENOENT','EACCES','EPERM','EINVAL','EBUSY','ETIMEDOUT','ENAMETOOLONG','ENOBUFS','EPIPE','ENOSPC','ENOEXEC','EISDIR','EEXIST','ECONNRESET'])
const exitCode=v=>Number.isInteger(v)?'0x'+(v>>>0).toString(16).toUpperCase():'NONE'
function rpcType(error){
  const data=error?.data
  const code=allowed(error?.code,[-32600,-32601,-32602,-32603,-32700,-32000])
  const reason=allowed(data?.reason,['cloudRequirements','cloudConfigBundle','configLoad','configServer','governmentWorkspaceRequired'])
  const kind=allowed(data?.errorCode,['Timeout','RequestFailed','Auth'])
  const http=Number.isInteger(data?.statusCode)&&data.statusCode>=100&&data.statusCode<=599?data.statusCode:'NONE'
  return `RPC_ERROR code=${code} reason=${reason} kind=${kind} http=${http}`
}
export async function check({dir,env},cli){
  const began=Date.now()
  let step='DISCOVER',child,done,timer,expired=false,spawnError,pipeError,exit,stderr='NONE'
  const finish=(value)=>{
    console.log(`DIAG END ${value} step=${step} time=${Math.round((Date.now()-began)/1000)}s`)
    return value==='VERSION_PRESENT'
  }
  try{
    if(!cli){
      try{cli=discover({runtime:true}).cli}catch(e){
        if(e.runtimeReason){step='RUNTIME';return finish(allowed(e.runtimeReason,['SOURCE','CACHE_READ','CACHE_MISSING','CACHE_UNSAFE','CACHE_MISMATCH']))}
        throw e
      }
      console.log('DIAG RUNTIME VERIFIED')
    }
    console.log('DIAG DISCOVER OK')
    step='CLI_FILE';if(!statSync(cli).isFile())return finish('NOT_FILE')
    console.log('DIAG CLI_FILE OK')
    const client=JSON.stringify({name:'codex_desktop',title:'Codex Desktop',version:'26.1218.6710'})
    const args=['-c','features.code_mode_host=true','app-server','--analytics-default-enabled','--startup-oauth','--startup-client-info',client]
    const ticket=randomUUID().replaceAll('-','')
    step='PREPARE'
    const plan=prepare({url:'https://127.0.0.1:18765/v1',model:'demo-local-test',ticket,args},cli,dir,env.CODEX_HOME,s=>{step=s})
    console.log('DIAG CATALOG OK')
    step='SPAWN'
    child=spawn(cli,plan.argv,{cwd:join(dir,'workspace'),windowsHide:true,stdio:['pipe','pipe','pipe'],
      env:{...env,NO_PROXY:'127.0.0.1,localhost',CODEX_CA_CERTIFICATE:join(dir,'ca.pem'),[plan.credential]:'local-test-only-invalid'}})
    done=new Promise(resolve=>child.once('close',code=>{exit=code;resolve()}))
    child.on('error',e=>{spawnError=osCode(e)})
    child.stdin.on('error',e=>{pipeError=osCode(e)})
    child.stderr.on('data',chunk=>{
      if(!['NONE','OTHER'].includes(stderr))return
      const text=chunk.toString('utf8')
      stderr=/unexpected argument|unrecognized option|unknown option|invalid value for/i.test(text)?'ARGUMENT':
        /access is denied|permission denied|os error 5\b/i.test(text)?'ACCESS':
        /error loading config|failed to load config|invalid toml/i.test(text)?'CONFIG':
        /certificate|unknownissuer/i.test(text)?'CERTIFICATE':'OTHER'
    })
    timer=setTimeout(()=>{expired=true;child.kill()},30000)
    const lines=createInterface({input:child.stdout})
    await once(child,'spawn');console.log('DIAG SPAWN OK')
    step='RPC_WAIT'
    child.stdin.write('{"id":1,"method":"configRequirements/read","params":{}}\n')
    let ignored=false
    for await(const line of lines){
      let r;try{r=JSON.parse(line)}catch{return finish('NON_JSON')}
      if(r?.id!==1){ignored=true;continue}
      step='RPC_REPLY'
      if(r.error)return finish(rpcType(r.error))
      if(!r.result||typeof r.result!=='object')return finish('INVALID_RESULT')
      return finish(typeof r.result.appServerVersion==='string'&&r.result.appServerVersion?'VERSION_PRESENT':'VERSION_MISSING')
    }
    await done
    return finish(`${expired?'TIMEOUT':ignored?'NO_MATCHING_REPLY':'EARLY_EXIT'} exit=${exitCode(exit)} pipe=${pipeError??'NONE'} stderr=${stderr}`)
  }catch(e){return finish(`FAILED os=${spawnError??osCode(e)} exit=${exitCode(e?.status)}`)}
  finally{clearTimeout(timer);if(child){child.stdin.end();if(child.exitCode===null)child.kill();await done}}
}
