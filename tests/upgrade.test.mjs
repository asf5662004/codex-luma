import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync,readFileSync,cpSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {latest,upgrade} from '../upgrade.mjs'

test('按数字比较正式标签，排除预发布和非标准版本',()=>{
  const refs=['v1.9.0','v1.10.0','v2.0.0-beta','v2.0','v02.0.0'].map(t=>'abc\trefs/tags/'+t).join('\n')
  assert.equal(latest(refs),'v1.10.0')
  assert.equal(latest(''),undefined)
})

test('隔离仓库升级、保护本地改动、构建失败与重新检查',{skip:process.platform!=='darwin'},async t=>{
  const base=realpathSync(mkdtempSync(join(tmpdir(),'luma upgrade ')))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const remote=join(base,'remote'),root=join(base,'install')
  mkdirSync(remote)
  const git=(...args)=>execFileSync('/usr/bin/git',['-c','user.name=Test','-c','user.email=test@example.org','-c','commit.gpgsign=false',...args],{cwd:remote,stdio:'pipe'})
  const write=(name,value)=>writeFileSync(join(remote,name),value)
  function commit(version){
    write('package.json',JSON.stringify({version}))
    git('add','.')
    git('commit','-m',version)
  }
  git('init','-b','main')
  for(const dir of ['.gitignore','theme','scripts','launcher','locales'])cpSync(new URL('../'+dir,import.meta.url),join(remote,dir),{recursive:true})
  commit('0.1.0')
  git('clone',remote,root)
  mkdirSync(join(root,'dist'))
  const update=()=>upgrade(()=>{},root,remote)
  assert.match(await update(),/暂无正式版本/)
  assert.match(await upgrade(()=>{},root,join(base,'missing')),/网络/)
  commit('0.2.0')
  git('tag','v0.2.1')
  assert.match(await update(),/标签与安装包/)
  write('scripts/build-app.zsh','exit 1')
  commit('0.3.0')
  git('tag','v0.3.0')
  assert.match(await update(),/构建失败/)
  assert.equal(JSON.parse(readFileSync(join(root,'package.json'))).version,'0.1.0')
  git('restore','--source=HEAD~1','scripts/build-app.zsh')
  commit('0.4.0')
  git('tag','-a','v0.4.0','-m','release')
  writeFileSync(join(root,'notes'),'local')
  assert.equal(await update(),'检测到插件文件已被修改，为保护本地修改，已暂停升级。')
  rmSync(join(root,'notes'))
  const app=join(root,'dist/Codex Luma.app')
  mkdirSync(app)
  writeFileSync(join(app,'old'),'old')
  writeFileSync(join(root,'theme/visual.js'),'old')
  const lock=join(root,'.git/index.lock')
  writeFileSync(lock,'')
  assert.match(await update(),/本地文件已变化/)
  assert.equal(readFileSync(join(app,'old'),'utf8'),'old')
  assert.equal(readFileSync(join(root,'theme/visual.js'),'utf8'),'old')
  rmSync(lock)
  assert.match(await update(),/已升级至 v0.4.0/)
  const plist=join(root,'dist/Codex Luma.app/Contents/Info.plist')
  assert.equal(execFileSync('/usr/bin/plutil',['-extract','LumaSourcePath','raw',plist],{encoding:'utf8'}).trim(),root)
  assert.match(readFileSync(join(root,'theme/visual.js'),'utf8'),/v0\.4\.0/)
  assert.match(await update(),/已是最新版本/)
})
