import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
import {resolveCli} from './cli.mjs'

// Query only the current user's Store package. No PATH lookup or arbitrary exe fallback.
function inspect(command,env={}){
  const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const script=`$ErrorActionPreference='Stop'
    [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
    ${command}`
  return JSON.parse(execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
    encoding:'utf8',windowsHide:true,timeout:12000,env:{...process.env,...env},stdio:['ignore','pipe','pipe']
  }))
}
// The x64 26.1218.6710.0 MSIX displays ChatGPT but retains the OpenAI.Codex
// identity. Both App and Skydive launch ChatGPT.exe, with different arguments.
export function resolvePackage(info){
  if(!info.count)throw Error('当前用户未检测到包含 Codex 的 ChatGPT 商店包。请检查桌面版安装状态。')
  if(info.count!==1)throw Error('检测到多个匹配的商店包，请先完成商店更新。')
  const {family,apps,files,processes}=info
  if(!/^OpenAI\.Codex_[a-z0-9]{13}$/i.test(family))throw Error('无法确认 ChatGPT / Codex 商店包标识。')
  if(info.status!=='Ok')throw Error('ChatGPT / Codex 商店包状态异常，请先完成安装或更新。')
  if(!apps)throw Error('无法读取 ChatGPT / Codex 应用清单，请检查商店安装状态。')
  const desktop=apps.filter(a=>/^(?:\.\\)?app\\(ChatGPT|Codex)\.exe$/i.test(a.exe.replaceAll('/','\\'))&&
    /^[a-z0-9.-]+$/i.test(a.id)&&!a.parameters&&!/^Skydive$/i.test(a.id))
  const primary=desktop.filter(a=>a.id==='App')
  const choices=primary.length?primary:desktop
  if(choices.length!==1)throw Error(choices.length?'商店包中的桌面启动入口不唯一。':'未找到匹配的 ChatGPT / Codex 桌面启动入口，请检查客户端版本。')
  const main=choices[0]
  const name=/ChatGPT\.exe$/i.test(main.exe)?'ChatGPT':'Codex'
  const exe=files[name]
  if(!exe)throw Error(`商店包缺少清单指定的 ${name}.exe，请检查安装状态。`)
  const pids=processes.filter(row=>row.path?.toLowerCase()===exe.toLowerCase()&&!row.helper).map(row=>row.pid)
  return {...(main.alias?{alias:true}:{}),name,exe,appId:family+'!'+main.id,pids,running:pids.length>0}
}
export const processQuery=String.raw`
    $sid=(Get-Process -Id $PID).SessionId
    $processes=@(Get-CimInstance Win32_Process -Filter "(Name='ChatGPT.exe' OR Name='Codex.exe') AND SessionId=$sid" | ForEach-Object {
      if ($_.ExecutablePath -and $_.ExecutablePath -in $files.Values) {
        @{path=$_.ExecutablePath;pid=$_.ProcessId;helper=[bool]($_.CommandLine -match '(?:^|\s)"?--type(?:=|\s)')}
      }
    })`
export function classifyWindows(app,inspectWindow){
  const candidates=app.pids.map(pid=>({pid,state:inspectWindow(pid)}))
  if(candidates.some(row=>!['visible','hidden','none'].includes(row.state)))throw Error('无法核对桌面窗口，请重试。')
  const pids=candidates.filter(row=>row.state!=='none').map(row=>row.pid)
  return {...app,pids,running:pids.length>0,hidden:pids.length>0&&!candidates.some(row=>row.state==='visible'),windowless:candidates.length-pids.length}
}
function inspectWindow(pid){
  const launcher=join(import.meta.dirname,'..','CodexLuma.exe')
  return execFileSync(launcher,['--window-state',String(pid)],{encoding:'utf8',windowsHide:true,timeout:5000,stdio:['ignore','pipe','ignore']}).trim()
}
export function discover({runtime=false,windows=false}={}){
  let info
  try{info=inspect(String.raw`
    $packages=@(Get-AppxPackage -Name OpenAI.Codex | Where-Object {
      $_.SignatureKind -eq 'Store' -and $_.Publisher -eq 'CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B'
    })
    if ($packages.Count -ne 1) { @{count=$packages.Count} | ConvertTo-Json -Compress; return }
    $pkg=$packages[0]
    $files=@{}
    foreach ($name in 'ChatGPT','Codex') {
      $path=Join-Path $pkg.InstallLocation ('app\'+$name+'.exe')
      if (Test-Path -LiteralPath $path -PathType Leaf) { $files[$name]=$path }
    }
    ${processQuery}
    try {
      try { $manifest=Get-AppxPackageManifest -Package $pkg.PackageFullName }
      catch {
        $manifest=New-Object System.Xml.XmlDocument
        $manifest.XmlResolver=$null
        $manifest.Load((Join-Path $pkg.InstallLocation 'AppxManifest.xml'))
      }
      $apps=@($manifest.Package.Applications.Application | ForEach-Object {
        $params=$_.Attributes | Where-Object LocalName -eq 'Parameters'
        $alias=@($_.SelectNodes(".//*[local-name()='ExecutionAlias' and @Alias='chatgpt-desktop.exe']")).Count -eq 1
        @{id=$_.GetAttribute('Id');alias=$alias;exe=$_.GetAttribute('Executable');parameters=[string]$params.Value}
      })
    } catch { $apps=$null }
    @{count=1;status=$pkg.Status.ToString();family=$pkg.PackageFamilyName;apps=$apps;files=$files;processes=$processes} | ConvertTo-Json -Depth 4 -Compress`)}
  catch{throw Error('无法查询当前用户的 ChatGPT / Codex 商店包，请检查 Windows PowerShell 和应用部署服务。')}
  // The app-server bridge starts before the desktop creates its first window.
  // Only interactive checks require a real top-level application window.
  let app=resolvePackage(info)
  if(windows)app=classifyWindows(app,inspectWindow)
  if(app.alias&&!app.running){
    try{execFileSync(join(import.meta.dirname,'..','CodexLuma.exe'),['--check-alias',app.appId],{stdio:'ignore',windowsHide:true,timeout:5000})}
    catch{app.alias=false}
  }
  if(runtime)app.cli=resolveCli(app.exe)
  return app
}
export function verify(rows,expected){
  if(!Array.isArray(rows)||rows.length!==1||rows[0].address!=='127.0.0.1'||
    !Number.isSafeInteger(expected.pid)||expected.pid<=0||rows[0].pid!==expected.pid||
    !expected.exe||rows[0].exe?.toLowerCase()!==expected.exe.toLowerCase()||
    rows[0].sameUser!==true||!rows[0].started||expected.started&&expected.started!==rows[0].started)
    throw Object.assign(Error('无法确认调试端口归属，已停止连接'),{code:rows?.length?'OWNER_MISMATCH':'NO_LISTENER'})
  return rows[0].started
}
let target
export function expectClient(client){target=client}
export function owner(port){
  if(!target||!/^[1-9]\d{3,4}$/.test(port)||+port<1024||+port>65535||port!==target.port)throw Error('无效端口')
  const rows=inspect(`
    $rows=@(Get-NetTCPConnection -LocalPort ${port} -State Listen | ForEach-Object {
      $p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$_.OwningProcess)
      $sid=(Invoke-CimMethod -InputObject $p -MethodName GetOwnerSid).Sid
      @{address=$_.LocalAddress;pid=$p.ProcessId;exe=$p.ExecutablePath;started=$p.CreationDate.Ticks.ToString();sameUser=($sid -eq [Security.Principal.WindowsIdentity]::GetCurrent().User.Value)}
    })
    ConvertTo-Json -InputObject $rows -Compress`)
  target.started=verify(rows,target)
  return target.pid
}

export function activate(appId,port){
  const launcher=join(import.meta.dirname,'..','CodexLuma.exe')
  const pid=Number(execFileSync(launcher,['--activate',appId,port],{
    encoding:'utf8',windowsHide:true,timeout:20000,stdio:['ignore','pipe','ignore']
  }).trim())
  if(!Number.isSafeInteger(pid)||pid<=0)throw Error('未获得商店版进程编号')
  return pid
}

export function windowVisible(){
  if(!Number.isSafeInteger(target?.pid)||target.pid<=0)return false
  try{
    const path=inspect(`
      $p=Get-Process -Id ${target.pid}
      if ($p.MainWindowHandle -ne 0) { $p.Path | ConvertTo-Json -Compress } else { 'null' }`)
    return path?.toLowerCase()===target.exe.toLowerCase()
  }catch{return false}
}

// Match the actual bundled app-server and this launch's random env_key name.
// All process command-line inspection stays in PowerShell; only a boolean is returned.
export function confirmServer(pid,exe,ticket,official=false){
  if(!Number.isSafeInteger(pid)||pid<=0||!target||!/^[a-f0-9]{32}$/.test(ticket))return false
  try{return inspect(`
    $p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'
    $ok=$p.ExecutablePath -eq $env:LUMA_EXPECTED_CLI -and $p.CommandLine.Contains('${official?`models-${ticket}.json`:`LUMA_ROUTE_KEY_${ticket}`}') -and $p.CommandLine.Contains('app-server')
    $parent=Get-CimInstance Win32_Process -Filter ('ProcessId='+$p.ParentProcessId)
    if ($parent.ExecutablePath -ne $env:LUMA_EXPECTED_WRAPPER) { $ok=$false }
    for ($i=0;$i -lt 5 -and $parent.ProcessId -ne ${target.pid};$i++) {
      $parent=Get-CimInstance Win32_Process -Filter ('ProcessId='+$parent.ParentProcessId)
    }
    ConvertTo-Json -InputObject ([bool]($ok -and $parent.ProcessId -eq ${target.pid} -and $parent.ExecutablePath -eq $env:LUMA_EXPECTED_DESKTOP))`,{
    LUMA_EXPECTED_CLI:exe,LUMA_EXPECTED_DESKTOP:target.exe,LUMA_EXPECTED_WRAPPER:join(import.meta.dirname,'..','CodexLuma.exe')})===true}
  catch{return false}
}
