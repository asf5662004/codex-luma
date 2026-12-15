import {test} from 'node:test'
import assert from 'node:assert/strict'
import {realpathSync,mkdtempSync,mkdirSync,copyFileSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'

test('安装版只向独立用户目录写入状态和日志',t=>{
  const home=mkdtempSync(join(tmpdir(),'Luma 安装测试 '))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const root=join(home,'Codex Luma.app/Contents/Resources/engine')
  mkdirSync(root,{recursive:true})
  copyFileSync(new URL('../paths.mjs',import.meta.url),join(root,'paths.mjs'))
  writeFileSync(join(root,'reader.js'),'reader')
  execFileSync(process.execPath,['--input-type=module','-e',`
    import {state,resource,logFile} from './paths.mjs'
    import {readFileSync,writeFileSync} from 'node:fs'
    process.chdir(state)
    writeFileSync('.port','12345')
    writeFileSync(logFile,readFileSync(resource('reader.js')))
  `],{cwd:root,env:{HOME:home}})
  assert.equal(readFileSync(join(home,'Library/Application Support/Codex Luma/.port'),'utf8'),'12345')
  assert.equal(readFileSync(join(home,'Library/Logs/Codex Luma/session.log'),'utf8'),'reader')
  assert(!existsSync(join(root,'.port')))
})

test('安装版升级只启动本应用的更新入口，不接收网页参数',async t=>{
  const child=await import('node:child_process')
  const {syncBuiltinESMExports}=await import('node:module')
  const calls=[]
  const home=mkdtempSync(join(tmpdir(),'Luma 更新测试 '))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const app=join(home,'Codex Luma.app')
  const dir=join(app,'Contents/Resources/engine')
  mkdirSync(dir,{recursive:true})
  copyFileSync(new URL('../launcher/installed-upgrade.mjs',import.meta.url),join(dir,'upgrade.mjs'))
  const original=child.default.execFile
  child.default.execFile=(...args)=>{calls.push(args.slice(0,2));args.at(-1)(null,'')}
  syncBuiltinESMExports()
  try{
    const {upgrade}=await import(join(dir,'upgrade.mjs'))
    await upgrade('https://example.org/untrusted')
    assert.equal(calls.length,1)
    assert.equal(calls[0][0],'/usr/bin/open')
    assert.deepEqual(calls[0][1],[realpathSync(app),'--args','--update',String(process.pid)])
  }finally{child.default.execFile=original;syncBuiltinESMExports()}
})
