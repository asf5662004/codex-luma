import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {assistantService} from '../scripts/assistant-model.mjs'
import {projectContext} from '../scripts/project-context.mjs'
import {realpathSync} from 'node:fs'
function fixture(t){
  const home=realpathSync(mkdtempSync(join(tmpdir(),'luma-project-')))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const root=join(home,'app');mkdirSync(root)
  const state={'local-projects':{a:{name:'测试',rootPaths:[root]}},'thread-project-assignments':{one:{projectKind:'local',projectId:'a'}},'electron-owner-value:selected-project:owner':{type:'local',projectId:'a'}}
  const save=()=>writeFileSync(join(home,'.codex-global-state.json'),JSON.stringify(state))
  save();return {home,root,state,save}
}
test('只读本地项目摘要，依赖白名单，排除代码和疑似凭据，未触发联网',async t=>{
  const {home,root}=fixture(t)
  writeFileSync(join(root,'package.json'),JSON.stringify({dependencies:{vue:'3','private-name':'secret'},scripts:{test:'danger'}}))
  writeFileSync(join(root,'AGENTS.md'),'# 约束\n必须先测试\n密码：hidden\n```sh\nnpm test danger\n```\n禁止发布')
  let calls=0
  const handle=assistantService(home,()=>{calls++})
  const {project,projectKey}=await handle({kind:'project',thread:'one',path:'/other'})
  assert.match(project,/测试.*\n技术栈：Node.js、vue/);assert.match(project,/禁止发布/)
  assert.doesNotMatch(project,/hidden|danger|secret|private-name|luma-project-/)
  assert.equal(calls,0);assert.deepEqual(await projectContext({thread:'unknown'},home),{project:''})
  assert.deepEqual(await projectContext({signedOut:false},home),{project,projectKey})
})
test('新会话按登录状态隔离，多个候选、链接及多根目录不猜测',async t=>{
  const {home,root,state,save}=fixture(t)
  if(process.platform!=='win32')symlinkSync(join(home,'.codex-global-state.json'),join(root,'AGENTS.md'))
  const read=async()=> (await projectContext({signedOut:false},home)).project
  assert.equal(await read(),'项目名：测试');assert.equal((await projectContext({signedOut:true},home)).project,'')
  state['electron-owner-value:selected-project:other']={type:'local',projectId:'b'};save()
  assert.equal(await read(),'')
  state['local-projects'].a.rootPaths.push(home);save()
  assert.equal((await projectContext({thread:'one'},home)).project,'')
})

test('同名项目同摘要仍按目录及项目 ID 区分，标识不含本地路径',async t=>{
  const {home,root,state,save}=fixture(t)
  const read=()=>projectContext({signedOut:false},home)
  const first=await read()
  assert.match(first.projectKey,/^[a-f0-9]{64}$/)
  state['local-projects'].b={name:'测试',rootPaths:[root]}
  state['electron-owner-value:selected-project:owner'].projectId='b';save()
  const second=await read()
  assert.equal(first.project,second.project);assert.notEqual(first.projectKey,second.projectKey)
  const other=join(home,'other');mkdirSync(other);state['local-projects'].b.rootPaths=[other];save()
  const third=await read()
  assert.equal(second.project,third.project);assert.notEqual(second.projectKey,third.projectKey)
})
test('过滤中文标点、引号内路径、网络地址和包含路径的项目名',async t=>{
  const {home,root,state,save}=fixture(t)
  state['local-projects'].a.name='/Users/example/private';save()
  writeFileSync(join(root,'AGENTS.md'),['必须在目录：/Users/example/private/build 运行测试','使用测试地址 192.0.2.1:443','使用 [2001:db8::1]:80','使用 \\server\\share','使用 "C:\\private"','使用 ~/work','必须先测试'].join('\n'))
  assert.equal((await projectContext({thread:'one'},home)).project,'项目名：已隐藏\nAGENTS.md 规则摘录：\n必须先测试')
})
