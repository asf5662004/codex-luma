import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {PassThrough,Writable} from 'node:stream'
import {account,deviceUrl,hasSession} from '../windows/account.mjs'
import {serverArguments} from '../windows/route.mjs'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

function fixture({signedIn=false,url=deviceUrl,success=true,close=false}={}){
  const calls=[],messages=[]
  const child=new EventEmitter()
  child.stdout=new PassThrough()
  child.kill=()=>{child.killed=true;child.stdout.end()}
  const reply=m=>child.stdout.write(JSON.stringify(m)+'\n')
  child.stdin=new Writable({write(buffer,encoding,done){
    const {method,id,params}=JSON.parse(buffer);calls.push(method)
    if(method==='initialize')reply({id,result:{}})
    if(method==='account/read'){
      assert.equal(params.refreshToken,false)
      reply({id,result:{account:signedIn?{type:'chatgpt',email:'fixture@example.invalid',planType:'plus',access_token:'fake-secret'}:null}})
    }
    if(method==='account/login/start'){
      assert.deepEqual(params,{type:'chatgptDeviceCode'})
      reply({id,result:{type:'chatgptDeviceCode',verificationUrl:url,userCode:'DUMMY-1234',loginId:'current'}})
      reply({method:'account/login/completed',params:{loginId:'other',success:true}})
      if(close)child.stdout.end()
      else{signedIn=success;reply({method:'account/login/completed',params:{loginId:'current',success}})}
    }
    if(method==='account/logout'){signedIn=false;reply({id,result:{}})}
    done()
  }})
  const run=action=>account(action,'fixture.exe',m=>messages.push(m),(file,args,options)=>{
    assert.equal(file,'fixture.exe');assert.deepEqual(args,['app-server']);assert(!options.env.OPENAI_API_KEY);return child
  })
  return {run,calls,messages,child}
}
test('设备码仅返回已核验官方地址对应的代码，完成后重新查询，过滤凭据',async()=>{
  const f=fixture();assert.deepEqual(await f.run('login'),{signedIn:true,email:'fixture@example.invalid',plan:'plus'})
  assert.deepEqual(f.messages,[{code:'DUMMY-1234'}]);assert(f.child.killed)
  assert.deepEqual(f.calls,['initialize','initialized','account/read','account/login/start','account/read'])
})
test('非官方地址、拒绝授权和进程断开均不误报登录',async()=>{
  for(const cfg of [{url:'https://example.invalid'},{success:false},{close:true}]){
    const f=fixture(cfg);await assert.rejects(f.run('login'));assert(f.child.killed);if(cfg.url)assert.equal(f.messages.length,0)
  }
})
test('查询不触发登录，已登录不重复授权，退出后重新确认状态',async()=>{
  for(const [action,signedIn] of [['read',false],['login',true],['logout',false]]){
    const f=fixture({signedIn:action!=='read'});assert.equal((await f.run(action)).signedIn,signedIn)
    assert(!f.calls.includes('account/login/start'));assert.equal(f.calls.includes('account/logout'),action==='logout')
  }
})
test('官方模式不传第三方配置，两种模式均保留桌面策略检查',()=>{
  const args=['app-server','--startup-oauth','--startup-client-info',JSON.stringify({name:'codex_desktop',title:'Codex Desktop',version:'1'})]
  const req={ticket:'a'.repeat(32),url:'https://example.invalid/v1',model:'fixture-model',args,signedIn:true}
  const official=serverArguments({...req,official:true},'catalog'),api=serverArguments(req,'catalog')
  assert.equal(official.credential,'');assert.doesNotMatch(JSON.stringify(official),/fixture-model|example.invalid|LUMA_ROUTE_KEY/)
  assert(official.argv.includes('model_provider="openai"'));assert(api.argv.includes('model_providers.luma_windows.requires_openai_auth=true'))
  assert(api.argv.includes(`model_providers.luma_windows.env_key="${api.credential}"`))
  for(const plan of [official,api]){assert(plan.startup);assert.deepEqual(plan.argv.slice(-args.length),args)}
})
test('无本地账号及不完整文件不启用账号语音',t=>{
  const home=mkdtempSync(join(tmpdir(),'luma-auth-'));t.after(()=>rmSync(home,{recursive:true,force:true}))
  assert(!hasSession(home));const file=join(home,'auth.json');writeFileSync(file,'{');assert(!hasSession(home))
  writeFileSync(file,JSON.stringify({auth_mode:'chatgpt',tokens:{access_token:'dummy',account_id:'fixture'}}));assert(hasSession(home))
})
