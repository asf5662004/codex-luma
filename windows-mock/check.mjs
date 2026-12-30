import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {once} from 'node:events'
import {check as policy} from './diagnostic.mjs'
import {prepare} from './engine/route.mjs'
import {discover} from './engine/runtime.mjs'

export async function check({dir,env},cli){
  const ticket=randomUUID().replaceAll('-',''),url='https://127.0.0.1:18765/v1',model='demo-local-test'
  const args=['-c','features.code_mode_host=true','app-server','--analytics-default-enabled']
  const client=JSON.stringify({name:'codex_desktop',title:'Codex Desktop',version:'26.1218.6710'})
  let step='RUNTIME'
  async function run(extra,fn){
    const plan=prepare({url,model,ticket,args:[...args,...extra]},cli,dir,env.CODEX_HOME)
    const child=spawn(cli,plan.argv,{cwd:join(dir,'workspace'),windowsHide:true,stdio:['pipe','pipe','ignore'],
      env:{...env,NO_PROXY:'127.0.0.1,localhost',CODEX_CA_CERTIFICATE:join(dir,'ca.pem'),[plan.credential]:'local-test-only-invalid'}})
    const done=once(child,'close');done.catch(()=>{})
    const timer=setTimeout(()=>child.kill(),30000)
    child.stdin.on('error',()=>{})
    const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
    const next=async()=>JSON.parse((await lines.next()).value)
    let id=0
    async function rpc(method,params){
      child.stdin.write(JSON.stringify({id:++id,method,params})+'\n')
      for(;;){const r=await next();if(r.id===id){if(r.error)throw Error();return r.result}}
    }
    try{await fn(rpc,next,child.stdin)}finally{clearTimeout(timer);child.stdin.end();child.kill();await done.catch(()=>{})}
  }
  try{
    cli??=discover({runtime:true}).cli
    step='POLICY RPC'
    if(!await policy({dir,env},cli))return false
    console.log('CHECK POLICY RPC OK')
    step='POLICY PRINT'
    await run(['--print-startup-config','--startup-client-info',client],async(_,next)=>{
      const result=await next();if(!result.appServerVersion||!('configRequirements' in result)||result.error)throw Error()
    });console.log('CHECK POLICY PRINT OK')
    step='APP SERVER'
    await run([],async(rpc,next,stdin)=>{
      await rpc('initialize',{clientInfo:{name:'luma_mock',version:'1.0.0'},capabilities:{experimentalApi:true}})
      stdin.write('{"method":"initialized"}\n')
      const {config}=await rpc('config/read',{})
      if(config.model_provider!=='luma_windows'||config.model!==model||config.model_providers?.luma_windows?.base_url!==url)throw Error()
      const list=await rpc('model/list',{});if(!list.data.some(m=>m.id===model))throw Error()
      console.log('CHECK APP SERVER OK');step='LOCAL TURN'
      const {thread}=await rpc('thread/start',{cwd:join(dir,'workspace'),ephemeral:true,approvalPolicy:'never',sandbox:'read-only'})
      await rpc('turn/start',{threadId:thread.id,input:[{type:'text',text:'LOCAL_TEST'}]})
      let ok=false
      for(;;){const r=await next();if(r.method==='item/completed'&&r.params.item.text==='LOCAL_OK')ok=true
        if(r.method==='turn/completed'){if(!ok||r.params.turn.status!=='completed')throw Error();break}}
    });console.log('CHECK LOCAL TURN OK');return true
  }catch{console.log('CHECK FAILED: '+step);return false}
}
