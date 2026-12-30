import {execFileSync} from 'node:child_process'
import {copyFileSync,existsSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const run=(cmd,args,cwd=process.cwd())=>execFileSync(cmd,args,{cwd,stdio:'inherit'})
const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
const stage=resolve('dist/Codex-Luma-windows-x64'),cache=resolve('dist/windows-cache')
const archive=stage+'.zip'
const version=JSON.parse(readFileSync('package.json')).version
run(process.execPath,['theme/rebuild.mjs'])
run('dotnet',['publish','windows/CodexLuma.csproj','-c','Release','-r','win-x64','-o','dist/win-build',`-p:Version=${version}`])
rmSync(stage,{recursive:true,force:true})
mkdirSync(cache,{recursive:true})
function copy(from,to){
  const dest=join(stage,to)
  mkdirSync(dirname(dest),{recursive:true})
  copyFileSync(from,dest)
}
copy('dist/win-build/CodexLuma.exe','CodexLuma.exe')
copy('windows/README.md','README.md')
writeFileSync(join(stage,'package.json'),JSON.stringify({version}))
copy('LICENSE','LICENSE')
for(const name of ['account.mjs','voice.mjs','panel.mjs','cli.mjs','runtime.mjs','worker.mjs','paths.mjs','surface.mjs','route.mjs'])copy('windows/'+name,'engine/'+name)
for(const file of ['scripts/role-memory.mjs','scripts/project-context.mjs','scripts/diagnostics.mjs','scripts/voice-relay.mjs','scripts/toml/index.cjs','scripts/toml/LICENSE','connection.mjs','reader.js','vendor/target.mjs','theme/visual.js','theme/bridge.mjs','theme/language.mjs',
  'theme/reset-calendar.mjs','theme/quota-service.mjs','theme/quota-store.mjs','theme/quota-forecast.mjs','theme/usage.mjs','theme/stream-clock.mjs','theme/performance.mjs','theme/NOTICE','theme/LICENSE','theme/THIRD_PARTY_NOTICES.md',
  'vendor/Dynamic-LICENSE.txt','vendor/HeiGe-LICENSE.txt'])copy(file,'engine/'+file)
const assets=JSON.parse(readFileSync('windows/obj/project.assets.json'))
const dependencies=Object.values(assets.project.frameworks)[0].downloadDependencies
for(const [kind,file] of [['netcore','LICENSE.TXT'],['netcore','THIRD-PARTY-NOTICES.TXT'],['windowsdesktop','LICENSE']]){
  const pkg=`microsoft.${kind}.app.runtime.win-x64`
  const ver=dependencies.find(d=>d.name.toLowerCase()===pkg).version.match(/[\d.]+/)[0]
  const src=Object.keys(assets.packageFolders).map(folder=>join(folder,pkg,ver,file)).find(existsSync)
  copy(src,kind+'-'+file)
}
for(const [name,url,sha] of [
  ['node.exe','https://nodejs.org/dist/v24.24.0/win-x64/node.exe','48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'],
  ['NODE-LICENSE.txt','https://raw.githubusercontent.com/nodejs/node/v24.24.0/LICENSE','0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b']
]){
  const path=join(cache,name)
  if(!existsSync(path)||hash(path)!==sha)run('curl',['-fsSL','--retry','3','-o',path,url])
  if(hash(path)!==sha)throw Error(name+' checksum mismatch')
  copy(path,'engine/'+name)
}
run(process.execPath,['engine/worker.mjs','--self-test'],stage)
rmSync(archive,{force:true})
if(process.platform==='win32')run('tar',['-a','-cf',archive,'.'],stage)
else run('zip',['-qr',archive,'.'],stage)
writeFileSync(archive+'.sha256',hash(archive)+'  Codex-Luma-windows-x64.zip\n')
