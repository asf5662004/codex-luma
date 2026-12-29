using System.Diagnostics;
using System.Drawing.Imaging;
internal static class LauncherChecks
{
    [STAThread]
    static int Main(string[] args){
        if(args is ["--headless-fixture"]){Console.WriteLine("ready");Console.ReadLine();return 0;}
        if(args is ["--window-fixture"]){
            ApplicationConfiguration.Initialize();
            using var form=new Form{Text="Luma workspace fixture"};
            using var tool=new Form{FormBorderStyle=FormBorderStyle.FixedToolWindow,Text="Helper"};
            using var second=new Form{Text="Another workspace"};
            form.Shown+=async (_,_)=>{
                tool.Show();tool.Hide();
                Console.WriteLine(form.Handle.ToInt64());
                while(await Task.Run(()=>Console.ReadLine()) is string command){
                    if(command=="exit"){form.Close();return;}
                    if(command=="hide"){form.Hide();form.Opacity=0;}
                    if(command=="painted"){Console.WriteLine(form.Visible&&form.Opacity==1?"done":"blank");continue;}
                    if(command=="minimize")form.WindowState=FormWindowState.Minimized;
                    if(command=="show"){form.Opacity=1;form.Show();form.WindowState=FormWindowState.Normal;}
                    if(command=="second")second.Show();
                    Console.WriteLine("done");
                }
                form.Close();
            };
            Application.Run(form);return 0;
        }
        if(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted"||Directory.Exists(Provider.Folder))throw new Exception("Empty hosted test profile required");
        ApplicationConfiguration.Initialize();
        var engine=Path.Combine(AppContext.BaseDirectory,"engine");Directory.CreateDirectory(engine);
        File.Copy(args[0],Path.Combine(engine,"node.exe"),true);
        File.WriteAllText(Path.Combine(engine,"worker.mjs"),"""
            import {createInterface} from 'node:readline'
            if(process.argv[2]==='--account-read')console.log('{"signedIn":true,"plan":"Pro"}')
            else if(process.argv[2]==='--desktop-state')console.log(JSON.stringify({exe:process.execPath,pids:[],hidden:false,windowless:1}))
            else {
                console.log('ready:已检测到 ChatGPT 桌面入口。')
                for await(const line of createInterface({input:process.stdin})){
                    if(line==='inspect')console.log('ready:已检测到 ChatGPT 桌面入口。')
                    if(line==='restore')console.log('restored:已恢复原界面。')
                    if(/^start:[a-f0-9]{32}$/.test(line))console.log('ui:managed:42\nenabled:已检测到 Codex 工作区，增强已启用。')
                }
            }
            """);
        Directory.CreateDirectory(Provider.Folder);
        File.WriteAllText(Path.Combine(Provider.Folder,"language"),"zh-CN");
        using var ui=new Launcher(false);
        try{return ui.VerifyDashboard();}
        finally{if(Directory.Exists(Provider.Folder))Directory.Delete(Provider.Folder,true);}
    }
}
sealed partial class Launcher
{
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern IntPtr GetLastActivePopup(IntPtr owner);
    [System.Runtime.InteropServices.DllImport("user32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int GetWindowText(IntPtr window,System.Text.StringBuilder text,int size);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool PostMessage(IntPtr window,uint message,IntPtr param,IntPtr data);
    internal int VerifyDashboard(){
        var result=1;
        void Check(bool ok,string name){if(!ok)throw new Exception(name);Console.WriteLine("Verified "+name);}
        async Task Until(Func<bool> condition){for(int i=0;i<100;i++){if(condition())return;await Task.Delay(50);}throw new Exception("Timed out: "+start.Text);}
        void Capture(Form form,string name){
            using var bmp=new Bitmap(form.Width,form.Height);form.DrawToBitmap(bmp,new Rectangle(Point.Empty,form.Size));
            bmp.Save(Path.Combine("dist",name+".png"),ImageFormat.Png);
        }
        Shown+=async (_,_)=>{
            try{
                Check(Activation.Arguments("reopen")==null,"reject secondary Store activation");
                Check(Activation.Arguments("41234")=="--remote-debugging-address=127.0.0.1 --remote-debugging-port=41234","cold launch keeps loopback port");
                Check(Activation.Arguments("")==null&&Activation.Arguments("codex://threads/new")==null,"no empty or arbitrary activation");
                await Until(()=>CanAct&&accountLabel.Text.Contains("Pro"));
                var languagePath=Path.Combine(Provider.Folder,"language");
                File.WriteAllText(languagePath,"en");RefreshLanguage();
                Check(start.Text=="Set up and start"&&settings.Text=="Startup settings","English dashboard");
                Check(tray.ContextMenuStrip!.Items[0].Text=="Open Luma","English tray");
                File.WriteAllText(languagePath,"zh-CN");RefreshLanguage();
                Check(start.Text=="配置并启动"&&AcceptButton==start,"first run");
                var fixture=new Provider(Guid.NewGuid().ToString("N"),"https://example.invalid/v1","dummy","demo-model");
                Check(fixture.TrySave(""),"saved connection");RenderState();
                Check(start.Text=="启动 Codex"&&start.Width>provider.Width*2,"single primary");Capture(this,"launcher-ready");
                phase="external";detail="ChatGPT 已运行，请保存工作，确认重启后加载增强。";RenderState();
                Check(primaryAction==LaunchAction.Restart,"external running");Capture(this,"launcher-running");
                using(var editor=new ProviderForm(fixture,false)){
                    editor.Show(this);await Until(()=>editor.Controls.OfType<Button>().Any(b=>b.Text=="退出登录"));
                    var choices=editor.Controls.OfType<RadioButton>().ToArray();
                    Check(editor.Controls.OfType<Label>().Any(l=>l.Text.Contains("留空沿用")),"saved key hint");
                    Check(choices.Length==2&&choices.Single(c=>c.Checked).Text.Contains("API"),"login keeps provider");
                    Capture(editor,"launcher-account");choices.Single(c=>c.Text.Contains("ChatGPT")).PerformClick();
                    editor.Controls.OfType<Button>().Single(b=>b.Text=="取消").PerformClick();editor.Close();
                    Check(Provider.Load()?.Official==false,"cancel keeps provider");
                }
                phase="hidden";RenderState();start.PerformClick();await Until(()=>phase=="ready");
                Check(start.Text=="启动 Codex"&&!status.Text.Contains("60 秒"),"inspection clears stale hidden state");
                phase="external";RenderState();File.Copy(Path.Combine(Provider.Folder,"connection.dat"),Path.Combine(Provider.Folder,"active.dat"));
                start.PerformClick();Check(!CanAct,"double launch blocked");await Until(()=>CanRestore);
                Check(!status.Text.Contains("60 秒"),"stale external state with windowless process starts without tray countdown");
                Check(start.Text=="打开 Codex","enhanced");
                Check(LauncherState.Resolve("hidden",true,false,false).Action==LaunchAction.Inspect,"hidden window offers inspection rather than restart");
                using(var headless=Process.Start(new ProcessStartInfo(Environment.ProcessPath!,"--headless-fixture"){
                    UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true
                })!){
                    Check(await headless.StandardOutput.ReadLineAsync()=="ready"&&DesktopQuit.WindowState(headless.Id)=="none","same executable without any window is not a tray client");
                    await headless.StandardInput.WriteLineAsync("exit");await headless.WaitForExitAsync();
                }
                using(var target=Process.Start(new ProcessStartInfo(Environment.ProcessPath!,"--window-fixture"){
                    UseShellExecute=false,RedirectStandardInput=true,RedirectStandardOutput=true,CreateNoWindow=true
                })!){
                    var original=(IntPtr)long.Parse((await target.StandardOutput.ReadLineAsync())!);
                    async Task Command(string command){
                        await target.StandardInput.WriteLineAsync(command);
                        if(await target.StandardOutput.ReadLineAsync()!="done")throw new Exception(command);
                    }
                    desktop=Environment.ProcessPath;managedPid=target.Id;
                    await Command("hide");target.Refresh();
                    Check(target.MainWindowHandle==0&&DesktopQuit.WindowState(target.Id)=="hidden","hidden workspace detected without assuming a tray icon");
                    using(var hidden=SingleDesktop(new DesktopState(desktop!,[target.Id])))
                        Check(hidden?.Id==target.Id,"restart finds the hidden desktop process without a visible handle");
                    Check(SingleDesktop(new DesktopState(desktop!,[]))==null&&SingleDesktop(new DesktopState(desktop!,[target.Id,Environment.ProcessId]))==null,"no restart target when absent or ambiguous");
                    Check(LauncherState.Resolve("recovery",true,true,false).Action==LaunchAction.Restart,"login fallback requires confirmed restart");
                    void CheckPrompt(Action click,string scenario){
                        string? title=null;
                        using var poll=new System.Windows.Forms.Timer{Interval=50};
                        poll.Tick+=(_,_)=>{
                            var popup=GetLastActivePopup(Handle);
                            if(popup==0||popup==Handle)return;
                            var text=new System.Text.StringBuilder(120);
                            GetWindowText(popup,text,text.Capacity);title=text.ToString();
                            PostMessage(popup,0x10,0,0);
                        };
                        poll.Start();click();poll.Stop();target.Refresh();
                        Check(title=="请从系统托盘打开 Codex"&&managedPid==target.Id&&CanRestore,scenario);
                    }
                    CheckPrompt(start.PerformClick,"dashboard shows tray instructions");
                    CheckPrompt(start.PerformClick,"repeated click shows instructions only");
                    options=options with{Ask=true};
                    var trayPrimary=tray.ContextMenuStrip!.Items.OfType<ToolStripMenuItem>().Single(item=>item.Text==Localization.TextFor("启动 Codex"));
                    CheckPrompt(trayPrimary.PerformClick,"Luma tray shows the same instructions without restart confirmation");
                    Check(target.MainWindowHandle==0&&DesktopQuit.SingleVisibleWindow(target.Id)==0,"hidden workspace stays hidden");
                    await Command("show");await Command("painted");
                    Check(DesktopQuit.WindowState(target.Id)=="visible"&&DesktopQuit.SingleVisibleWindow(target.Id)==original,"native tray fixture returns original window");
                    await Command("minimize");CheckPrompt(start.PerformClick,"minimized workspace uses taskbar guidance");
                    Check(DesktopQuit.IsIconic(original),"no forced restore");
                    await Command("show");await Command("second");
                    phase="reader";RenderState();CheckPrompt(start.PerformClick,"reader mode with two windows shows instructions");
                    Check(DesktopQuit.SingleVisibleWindow(target.Id)==0&&Provider.Load()?.Id==fixture.Id,"no ambiguous quit or provider change");
                    await target.StandardInput.WriteLineAsync("exit");await target.WaitForExitAsync();
                    managedPid=0;phase="ready";RenderState();Check(start.Text=="启动 Codex","start available after exit");
                    await Primary();await Until(()=>CanRestore);Check(managedPid==42,"relaunch after confirmed exit");
                }
                Send("restore");await Until(()=>CanAct);
                Check(primaryAction==LaunchAction.Enable,"restore");
                Check((fixture with{Id=Guid.NewGuid().ToString("N")}).TrySave(fixture.Id),"change mode revision");RenderState();
                Check(start.Text=="重启并应用配置","pending configuration");
                Check(LauncherState.Resolve("error",true,false,false).Action==LaunchAction.Retry,"retry");result=0;
            }catch(Exception e){Console.Error.WriteLine(e);}finally{Quit();}
        };
        Application.Run(this);return result;
    }
}
