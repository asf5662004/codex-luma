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
  const {project}=await handle({kind:'project',thread:'one',path:'/other'})
  assert.match(project,/测试.*\n技术栈：Node.js、vue/);assert.match(project,/禁止发布/)
  assert.doesNotMatch(project,/hidden|danger|secret|private-name|luma-project-/)
  assert.equal(calls,0);assert.deepEqual(await projectContext({thread:'unknown'},home),{project:''})
  assert.deepEqual(await projectContext({signedOut:false},home),{project})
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
