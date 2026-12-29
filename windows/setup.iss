[Setup]
AppId=io.github.asf5662004.codex-luma
AppName=Codex Luma
AppPublisher=asf5662004
AppVersion={#ProductVersion}
VersionInfoVersion={#ProductVersion}.0
VersionInfoTextVersion={#ProductVersion}.0
VersionInfoProductVersion={#ProductVersion}.0
VersionInfoProductTextVersion={#ProductVersion}
DefaultDirName={localappdata}\Programs\Codex Luma
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=Codex-Luma-Windows-x64-v{#ProductVersion}-Setup
SetupIconFile=Luma.ico
UninstallDisplayIcon={app}\CodexLuma.exe
AppMutex=Local\CodexLuma.Windows
CloseApplications=no
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
[Files]
Source: "..\dist\Codex-Luma-windows-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
[Icons]
Name: "{autoprograms}\Codex Luma"; Filename: "{app}\CodexLuma.exe"
Name: "{autodesktop}\Codex Luma"; Filename: "{app}\CodexLuma.exe"
[Run]
Filename: "{app}\CodexLuma.exe"; Flags: nowait; Check: IsLumaUpdate
[Code]
const
  RunKey = 'Software\Microsoft\Windows\CurrentVersion\Run';
  RunName = 'Codex Luma';
function IsLumaUpdate: Boolean;
begin
  Result := ExpandConstant('{param:LUMAUPDATE|0}') = '1';
end;

function TrayCommand: String;
begin
  Result := ExpandConstant('"{app}\CodexLuma.exe" --tray');
end;
procedure CurStepChanged(Step: TSetupStep);
var Value, Suffix: String;
begin
  Suffix := '\CodexLuma.exe" --tray';
  if (Step = ssPostInstall) and RegQueryStringValue(HKCU, RunKey, RunName, Value) then
    if (Copy(Value,1,1) = '"') and (Length(Value) > Length(Suffix)) and
       (CompareText(Copy(Value,Length(Value)-Length(Suffix)+1,Length(Suffix)),Suffix) = 0) and
       (Value <> TrayCommand) then
      RegWriteStringValue(HKCU, RunKey, RunName, TrayCommand);
end;
procedure CurUninstallStepChanged(Step: TUninstallStep);
var Value: String;
begin
  if (Step = usPostUninstall) and RegQueryStringValue(HKCU, RunKey, RunName, Value) then
    if Value = TrayCommand then RegDeleteValue(HKCU, RunKey, RunName);
end;
