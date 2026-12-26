import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {readFileSync,writeFileSync} from 'node:fs'
import {discover} from './runtime.mjs'

export const deviceUrl='https://auth.openai.com/codex/device'
export function accountProfile(account){
  if(account?.type!=='chatgpt')return {signedIn:false}
  return {signedIn:true,email:typeof account.email==='string'?account.email.slice(0,254):'',plan:typeof account.planType==='string'?account.planType.slice(0,50):''}
}
export async function account(action,cli,emit=()=>{},start=spawn){
  if(!['read','login','logout'].includes(action))throw Error('action')
  const env={...process.env}
  for(const key of Object.keys(env))if(/^(OPENAI_|CODEX_API_KEY|CODEX_CLI_PATH|LUMA_|CODEX_APP_SERVER_)/i.test(key))delete env[key]
  const child=start(cli,['app-server'],{env,windowsHide:true,stdio:['pipe','pipe','ignore']})
  if(action==='login'&&start===spawn){process.stdin.once('end',()=>child.kill());process.stdin.resume()}
  const timer=setTimeout(()=>child.kill(),action==='login'?905000:20000)
  child.on('error',()=>child.stdout.destroy());child.stdin.on('error',()=>{})
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({method,params,id})+'\n')
  let pending,done=false
  try{
    send('initialize',{clientInfo:{name:'codex_luma',version:JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version}},1)
    for await(const line of createInterface({input:child.stdout})){
      const r=JSON.parse(line)
      if(r.error)throw Error('rpc')
      if(r.id===1){send('initialized',{});send('account/read',{refreshToken:false},2)}
      if(r.id===2){
        if(!r.result||!Object.hasOwn(r.result,'account'))throw Error('read')
        const profile=accountProfile(r.result.account)
        if(done||action==='read'||(action==='login')===profile.signedIn)return profile
        if(action==='login')send('account/login/start',{type:'chatgptDeviceCode'},3)
        else send('account/logout',{},4)
      }
      if(r.id===3){
        const v=r.result
        if(v?.type!=='chatgptDeviceCode'||v.verificationUrl!==deviceUrl||!v.loginId||!/^[A-Z0-9-]{6,32}$/i.test(v.userCode))throw Error('device')
        pending=v.loginId;emit({code:v.userCode})
      }
      if(r.id===4||(pending&&r.method==='account/login/completed'&&r.params?.loginId===pending)){
        if(r.id!==4&&r.params.success!==true)throw Error('denied')
        pending=null;done=true;send('account/read',{refreshToken:false},2)
      }
    }
    throw Error('closed')
  }finally{clearTimeout(timer);child.stdin.end();child.kill()}
}
export function hasSession(home=process.env.CODEX_HOME||join(homedir(),'.codex')){
  try{const auth=JSON.parse(readFileSync(join(home,'auth.json'),'utf8'));return auth.auth_mode==='chatgpt'&&typeof auth.tokens?.access_token==='string'&&!!auth.tokens.access_token.trim()&&!!auth.tokens.account_id}catch{return false}
}
export async function run(action){
  const out=obj=>writeFileSync(1,JSON.stringify(obj)+'\n')
  try{out(await account(action,discover({runtime:true}).cli,out))}catch{out({error:true});process.exitCode=1}
}
