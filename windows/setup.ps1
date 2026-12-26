$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid version' }
$compiler = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (!(Test-Path $compiler)) { $compiler = (Get-Command ISCC.exe).Source }
& $compiler /Qp "/DProductVersion=$version" windows/setup.iss
if ($LASTEXITCODE) { throw 'Setup compilation failed' }
