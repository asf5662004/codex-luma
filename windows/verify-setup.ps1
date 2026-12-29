$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Disposable GitHub runner required' }
Set-Location "$PSScriptRoot/.."
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$dir = "$env:LOCALAPPDATA\Programs\Codex Luma"
$prefs = "$env:LOCALAPPDATA\Codex Luma Preview07"
$entry = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.asf5662004.codex-luma_is1'
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$link = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Codex Luma.lnk"
$desktopLink = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Codex Luma.lnk'
$shell = New-Object -ComObject WScript.Shell
function Invoke-Checked($file,$params) {
  $p = Start-Process $file -ArgumentList $params -Wait -PassThru
  if ($p.ExitCode -ne 0) { throw "$file failed: $($p.ExitCode)" }
}
if ((Test-Path $desktopLink) -or (Test-Path $dir) -or (Test-Path $prefs) -or (Test-Path $entry)) { throw 'Nonempty test profile' }
New-Item $prefs -ItemType Directory | Out-Null
Set-Content "$prefs\connection.dat" 'fake-connection'
Set-Content "$prefs\helper.json" '{"Watch":true}'
if (!(Test-Path $run)) { New-Item $run -Force | Out-Null }
Set-ItemProperty $run 'Codex Luma' '"C:\preview07\CodexLuma.exe" --tray'
foreach ($v in @('0.0.1',$version)) {
  $setup = "dist\Codex-Luma-Windows-x64-v$v-Setup.exe"
  $info = (Get-Item $setup).VersionInfo
  Write-Host "Setup $v file=$($info.FileVersion) product=$($info.ProductVersion) numeric=$($info.FileVersionRaw)"
  if ($info.FileVersionRaw -ne [version]"$v.0" -or $info.ProductVersion.Trim() -ne $v -or $info.ProductVersionRaw -ne [version]"$v.0") { throw 'Wrong installer version' }
  Invoke-Checked $setup '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
  if ((Get-ItemProperty $entry).DisplayVersion -ne $v -or !(Test-Path $link)) { throw 'Registration failed' }
  if (!(Test-Path -LiteralPath $desktopLink -PathType Leaf) -or $shell.CreateShortcut($desktopLink).TargetPath -ne "$dir\CodexLuma.exe") { throw 'Invalid desktop shortcut' }
  Write-Host "Verified desktop shortcut for $v"
  if ((Get-ItemProperty $run).'Codex Luma' -ne "`"$dir\CodexLuma.exe`" --tray") { throw 'Startup migration failed' }
  if ((Get-Item "$dir\CodexLuma.exe").VersionInfo.FileVersionRaw -ne [version]"$v.0") { throw 'Wrong launcher version' }
  Invoke-Checked "$dir\CodexLuma.exe" '--self-test'
  if ((Get-FileHash "$dir\engine\theme\visual.js").Hash -ne (Get-FileHash "dist/theme-$v.js").Hash) { throw 'Theme mismatch' }
  # Simulate upgrading an older installation without a desktop shortcut.
  if ($v -eq '0.0.1') { Remove-Item -LiteralPath $desktopLink }
  Write-Host "Verified installed version $v"
}
Invoke-Checked "$dir\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
if ((Test-Path $desktopLink) -or (Test-Path "$dir\CodexLuma.exe") -or (Test-Path $link) -or (Test-Path $entry) -or (Get-ItemProperty $run).'Codex Luma') { throw 'Uninstall failed' }
if ((Get-Content "$prefs\connection.dat") -ne 'fake-connection' -or (Get-Content "$prefs\helper.json") -ne '{"Watch":true}') { throw 'Lost preferences' }
Write-Host 'Uninstall and data retention verified'
