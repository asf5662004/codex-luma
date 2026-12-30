# Only modify a newly created build directory. Production preview05 stays untouched.
from pathlib import Path
import shutil,sys
src=Path(__file__).resolve().parent
root=src.parent
out=Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=False)
for d in ['theme','vendor','scripts/toml','dist/windows-cache']:
    shutil.copytree(root/d,out/d)
for name in ['scripts/voice-relay.mjs','reader.js','connection.mjs','package.json','LICENSE']:
    shutil.copy2(root/name,out/name)
win=out/'windows';win.mkdir()
for f in (root/'windows').iterdir():
    if f.suffix in ['.cs','.csproj','.mjs','.ico']:shutil.copy2(f,win/f.name)
for name in ['Mock.cs','README.md','mock.mjs']:shutil.copy2(src/name,win/name)
for name,options in [('diagnose.cmd',' --diagnose'),('启动模拟服务.cmd',''),('后端自检.cmd',' --check')]:
    (win/name).write_bytes((src/'start.cmd').read_text().replace('mock.mjs"','mock.mjs"'+options).replace('if errorlevel 1 pause','pause' if options else 'if errorlevel 1 pause').replace('\n','\r\n').encode('ascii'))
def change(name,old,new,count=1):
    p=win/name;s=p.read_text();assert s.count(old)==count,(name,old);p.write_text(s.replace(old,new))
change('build.mjs',"copy('windows/README.md','README.md')", """copy('windows/README.md','README.md')
for(const f of ['diagnose.cmd','启动模拟服务.cmd','后端自检.cmd','mock.mjs','check.mjs','diagnostic.mjs'])copy('windows/'+f,f)
""")
shutil.copy2(src/'check.mjs',win/'check.mjs')
shutil.copy2(src/'diagnostic/check.mjs',win/'diagnostic.mjs')
change('Program.cs','        if (Environment.GetEnvironmentVariable("LUMA_LAUNCH")', '''        if(args is ["--mock-issue"])return Mock.Issue();
        if(args is not ["--self-test"]){
            try{Mock.Initialize();}catch{
                if(args.Length==0)MessageBox.Show("请先双击「启动模拟服务.cmd」，由脚本打开隔离版。","Luma MOCK");
                return 78;
            }
        }
        if (Environment.GetEnvironmentVariable("LUMA_LAUNCH")''')
change('Program.cs','        ImportPreviousConnection();','')
change('Program.cs','body.Controls.Add(HelperButtons());','')
change('Program.cs','SetupHelper(menu);','')
change('worker.mjs',"if(process.argv[2]==='--desktop')", "if(!['--run','--prepare','--self-test'].includes(process.argv[2]))process.exit(64)\nif(process.argv[2]==='--desktop')")
change('worker.mjs',"request.signedIn=!request.official&&(await import('./account.mjs')).hasSession()", "if(request.official)throw Error();request.signedIn=false")
change('worker.mjs',"if(official){", "if(official)throw new LaunchError('仅支持本地模拟');if(false){")
change('Program.cs','Windows preview07.2' ,'D3 MOCK · 仅本地模拟')
change('Program.cs','Text = "Codex Luma",','Text = "Luma D3 MOCK",',2)
change('Provider.cs','Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Codex Luma Preview07")','Mock.Folder')
change('Provider.cs','try { return JsonSerializer.Deserialize<Provider>(data) ?? throw new InvalidDataException(); }','''try {
            var p=JsonSerializer.Deserialize<Provider>(data);
            return p is {Url:Mock.Url,Key:Mock.Key,Model:Mock.Model} && Guid.TryParseExact(p.Id,"N",out _)?p:throw new InvalidDataException();
        }''')
change('Provider.cs','Directory.CreateDirectory(Folder);','if(Url!=Mock.Url||Key!=Mock.Key||Model!=Mock.Model)throw new InvalidDataException();')
change('Provider.cs','var uri = new Uri(text.Trim(),UriKind.Absolute);','if(text!=Mock.Url)throw new UriFormatException();\n        var uri = new Uri(text.Trim(),UriKind.Absolute);')
change('Provider.cs','if(!Regex.IsMatch(key,','if(url!=Mock.Url||key!=Mock.Key)throw new FormatException();\n        if(!Regex.IsMatch(key,')
change('Provider.cs','new HttpClientHandler { AllowAutoRedirect=false }','Mock.Handler()')
change('Provider.cs','.Distinct().Order()', '.Where(id=>id==Mock.Model).Distinct().Order()')
change('Provider.cs','Codex Luma · 账号与模型','D3 MOCK · 仅本地模拟')
change('Provider.cs','Text=saved?.Url??"",PlaceholderText="https://服务地址/v1"','Text=Mock.Url,ReadOnly=true')
change('Provider.cs','UseSystemPasswordChar=true,PlaceholderText=saved?.Ready==true?"留空沿用当前地址的密钥":"填写第三方 API Key"','Text=Mock.Key,ReadOnly=true')
change('Provider.cs','Text=starting?"原配置（可能登录）":"使用原有配置"','Text="取消",DialogResult=DialogResult.Cancel')
change('Provider.cs','仅向所填地址请求模型列表。密钥由当前 Windows 用户加密保存，仅通过 Luma 启动时加载。','仅使用本次模拟服务，地址和虚构密钥已锁定。点击「获取模型」，请勿登录或输入真实信息。')
change('Provider.cs','Text="第三方 API"','Text="本地模拟 API · D3 MOCK"')
change('Provider.cs','Text="API Key"','Text="虚构 API Key（只读）"')
p=win/'Provider.cs';s=p.read_text();p.write_text(s[:s.index('        native.Click+=')]+'    }\n}\n')
change('Bridge.cs','info.Environment[plan.credential]=profile.Key;', 'info.Environment[plan.credential]=profile.Key;\n            Mock.ConfigureServer(info);')
change('route.mjs','...exclude,credential',"...exclude,credential,'CODEX_CA_CERTIFICATE'")
change('route.mjs','const parsed=new URL(official?"https://chatgpt.com":url)', "if(url!=='https://127.0.0.1:18765/v1'||model!=='demo-local-test')throw Error('仅支持本地模拟')\n  const parsed=new URL(url)")
change('worker.mjs',"const local=process.env.LOCALAPPDATA", """const local=process.env.LOCALAPPDATA
const mockDir=join(import.meta.dirname,'..','mock-data',process.env.LUMA_MOCK_SESSION??'')
if(process.argv[2]!=='--self-test'&&(!/^[a-f0-9]{32}$/.test(process.env.LUMA_MOCK_SESSION)||process.env.CODEX_HOME?.toLowerCase()!==join(mockDir,'codex').toLowerCase()))process.exit(78)""")
change('worker.mjs',"join(local??'', 'Codex Luma Preview07')",'mockDir')
change('Program.cs','if (args is ["--panel"]) return Panel.Run();','if (args is ["--panel"]) return 64;')
change('worker.mjs',"  const {attachPanel}=await import('./panel.mjs')\n  await attachPanel(c,route?.id,undefined,route?.official)", """  await c.evaluate(`(()=>{const root=document.getElementById('cp-dock')?.shadowRoot;
    for(const tab of root?.querySelectorAll('[data-tab="account"],[data-tab="assistant"]')||[])tab.hidden=true;
    return 'ok'})()` )""")
change('worker.mjs',"args.push('codex://threads/new')", "args.push('--user-data-dir='+join(mockDir,'desktop'),'codex://threads/new')")
change('worker.mjs',"return Object.hasOwn(stages,stage)?", """if(!stage){
      let phase
      try{phase=readFileSync(join(mockDir,route.ticket+'.policy'),'utf8')}catch{}
      if(phase==='output')return '策略检查进程已有输出，尚未确认正式 Codex 服务。增强未启用。'
      if(phase)return '策略检查进程未返回结果，增强未启用。'
    }
    return Object.hasOwn(stages,stage)?""")
change('worker.mjs',"const native=command==='start-native'",'const native=false')
# Avoid accidentally invoking the account path from the lab executable.
p=win/'worker.mjs';s=p.read_text();first=s.index('  if(id){',s.index('}else rmSync(active'));last=s.index('  }else{\n    let activationError',first);end=s.index('  clientName=app.name',last)
p.write_text(s[:first]+"  if(!id)throw new LaunchError('隔离模式缺少测试连接。')\n  {\n"+s[first+len('  if(id){\n'):last]+'  }\n'+s[end:])
change('Program.cs','if (args is ["--activate", var appId, var port]) return Activation.Run(appId, port);','if (args is ["--activate", ..]) return 64;')
# Record one independent trace per desktop invocation, outside the protocol streams.
change('Bridge.cs','        var marker=', '''        var kind=args.Contains("--startup-oauth")?"RPC":args.Contains("--print-startup-config")?"PRINT":args.Contains("app-server")?"MAIN":"OTHER";
        var trace=Path.Combine(Provider.Folder,$"bridge-{Environment.ProcessId}-{kind}.trace");
        var phase="BEGIN";
        void Mark(string label){
            phase=label;
            try {File.AppendAllText(trace,label+"\\n");} catch(IOException){} catch(UnauthorizedAccessException){}
        }
        Mark("BEGIN");
        var marker=''')
for old,label in [('File.WriteAllText(stage,"profile");','PROFILE'),('File.WriteAllText(stage,"prepare");','PREPARE'),('var plan=JsonSerializer','PLAN'),('File.WriteAllText(stage,"server");','SERVER'),('int n=input.Read(buffer);','WAIT_OUTPUT'),('if(probe)File.WriteAllText','FIRST_OUTPUT'),('output.Write(buffer,0,n);','FORWARD'),('input.CopyTo(output);','STREAM')]:
    change('Bridge.cs',old,'Mark("'+label+'"); '+old)
change('Bridge.cs','helper.Kill(true);return 78;', 'Mark("TIMEOUT");helper.Kill(true);return 78;')
change('Bridge.cs','if(helper.ExitCode!=0)return 78;', 'if(helper.ExitCode!=0){Mark("HELPER_"+helper.ExitCode);return 78;}')
change('Bridge.cs','if(n==0)return 78;', 'if(n==0){Mark(server.HasExited?"EMPTY_EXIT_"+server.ExitCode:"EMPTY");return 78;}')
change('Bridge.cs','server.WaitForExit();return server.ExitCode;', 'server.WaitForExit();Mark("CHILD_EXIT_"+server.ExitCode);return server.ExitCode;')
change('Bridge.cs','if(!server.HasExited)server.Kill();','var priorPhase=phase;try {if(!server.HasExited)server.Kill();')
change('Bridge.cs','File.Delete(marker);','File.Delete(marker); } catch {Mark("CLEANUP_"+priorPhase);throw;}')
change('Bridge.cs','} catch {return 78;}', '''} catch(Exception ex){
            Mark((ex is IOException?"IO_":ex is UnauthorizedAccessException?"ACCESS_":"ERROR_")+(ex.HResult&65535));return 78;
        }''')
