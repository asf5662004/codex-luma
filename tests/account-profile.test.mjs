import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chatGPTProfile,chatGPTAccount} from '../scripts/route-profiles.mjs'

const jwt=claims=>'header.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.signature'
function fixture(t,auth){
  const root=mkdtempSync(join(tmpdir(),'luma-profile-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  if(auth!==undefined)writeFileSync(join(root,'auth.json'),typeof auth==='string'?auth:JSON.stringify(auth))
  return root
}
const empty={signedIn:false,email:'',name:'',plan:''}

test('本地解码账号资料，不输出令牌和账号标识',t=>{
  const id_token=jwt({
    email:'lin.ke@example.com',
    name:'林可',
    'https://api.openai.com/auth':{chatgpt_plan_type:'pro',chatgpt_account_id:'acct-secret',user_id:'user-secret'}
  })
  const root=fixture(t,{auth_mode:'chatgpt',tokens:{access_token:'secret-access',refresh_token:'secret-refresh',id_token,account_id:'acct-secret'}})
  const profile=chatGPTProfile(root)
  assert.deepEqual(profile,{signedIn:true,email:'lin.ke@example.com',name:'林可',plan:'pro'})
  assert.equal(chatGPTAccount(root),true)
  const json=JSON.stringify(profile)
  for(const secret of ['secret-access','secret-refresh','id_token','acct-secret','user-secret'])assert.ok(!json.includes(secret),secret)
})

test('缺少或损坏 id_token 时保留登录态，不猜测资料',t=>{
  for(const tokens of [{access_token:'token'},{access_token:'token',id_token:'not-a-jwt'},
    {access_token:'token',id_token:'a.'+Buffer.from('{oops').toString('base64url')+'.b'}]){
    const root=fixture(t,{auth_mode:'chatgpt',tokens})
    assert.deepEqual(chatGPTProfile(root),{signedIn:true,email:'',name:'',plan:''})
    assert.equal(chatGPTAccount(root),true)
  }
})

test('未登录、非账号模式或只有 API Key 时不当作 ChatGPT 登录',t=>{
  for(const auth of [undefined,{auth_mode:'chatgpt',tokens:{access_token:'  '}},
    {auth_mode:'apikey',tokens:{access_token:'token'},OPENAI_API_KEY:'sk-test'},
    {tokens:{access_token:'token'}},{auth_mode:'chatgpt',tokens:{}}]){
    const root=fixture(t,auth)
    assert.deepEqual(chatGPTProfile(root),empty)
    assert.equal(chatGPTAccount(root),false)
  }
  const broken=fixture(t,'{bad')
  assert.deepEqual(chatGPTProfile(broken),{...empty,error:true})
  assert.equal(chatGPTAccount(broken),false)
})

test('资料字段清理控制字符并限制长度',t=>{
  const email='<img src=x onerror=alert(1)>@example.com'
  const name='  林\u0000可\n'+'长'.repeat(100)
  const plan='p'.repeat(80)
  const root=fixture(t,{auth_mode:'chatgpt',tokens:{access_token:'token',
    id_token:jwt({email,name,'https://api.openai.com/auth':{chatgpt_plan_type:plan}})}})
  const profile=chatGPTProfile(root)
  assert.equal(profile.signedIn,true)
  assert.equal(profile.email,email)
  assert.ok(!/[\u0000-\u001f\u007f]/.test(profile.name))
  assert.ok(profile.name.startsWith('林 可'))
  assert.ok(profile.name.length<=80)
  assert.equal(profile.plan.length,40)
})


test('同邮箱切换工作区只向本地观察者提供变化标识',t=>{
  const revisions=[]
  for(const account_id of ['workspace-a','workspace-a','workspace-b']){
    const root=fixture(t,{auth_mode:'chatgpt',tokens:{account_id,access_token:'mock',id_token:jwt({email:'test@example.org'})}})
    const profile=chatGPTProfile(root,value=>revisions.push(value))
    assert.deepEqual(profile,{signedIn:true,email:'test@example.org',name:'',plan:''})
  }
  assert.equal(revisions[0],revisions[1]);assert.notEqual(revisions[1],revisions[2])
  assert.ok(revisions.every(value=>/^[a-f0-9]{64}$/.test(value)))
})
