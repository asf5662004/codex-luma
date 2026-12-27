using System.Diagnostics;
using System.Drawing.Imaging;
internal static class LauncherChecks
{
    [STAThread]
    static int Main(string[] args){
        if(args is ["--window-fixture"]){
            ApplicationConfiguration.Initialize();
            using var form=new Form{Text="Luma workspace fixture"};
            using var tool=new Form{FormBorderStyle=FormBorderStyle.FixedToolWindow,Text="Helper"};
            using var second=new Form{Text="Another workspace"};
            var signal=Path.Combine(AppContext.BaseDirectory,"engine","wake-"+Environment.ProcessId);
            using var poll=new System.Windows.Forms.Timer{Interval=30};
            poll.Tick+=(_,_)=>{
                if(!File.Exists(signal))return;
                File.Delete(signal);form.Opacity=1;form.Show();form.Activate();
            };
            poll.Start();
            form.Shown+=async (_,_)=>{
                tool.Show();tool.Hide();
                Console.WriteLine(form.Handle.ToInt64());
                while(await Task.Run(()=>Console.ReadLine()) is string command){
                    if(command=="exit"){form.Close();return;}
                    if(command=="hide"){form.Hide();form.Opacity=0;}
                    if(command=="painted"){Console.WriteLine(form.Visible&&form.Opacity==1?"done":"blank");continue;}
                    if(command=="minimize")form.WindowState=FormWindowState.Minimized;
                    if(command=="second"){second.Show();second.Hide();}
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
            import {existsSync,writeFileSync} from 'node:fs'
            import {createInterface} from 'node:readline'
            if(process.argv[2]==='--account-read')console.log('{"signedIn":true,"plan":"Pro"}')
            else {
                console.log('ready:已检测到 ChatGPT 桌面入口。')
                let wakes=0
                for await(const line of createInterface({input:process.stdin})){
                    if(line.startsWith('wake:')){
                        const [,pid,id]=line.split(':'),file='wake-'+pid
                        if(++wakes===1){console.log('ui:wake:'+id+':failed');continue}
                        writeFileSync(file,'')
                        while(existsSync(file))await new Promise(r=>setTimeout(r,40))
                        await new Promise(r=>setTimeout(r,100))
                        console.log('ui:wake:'+id+':ok')
                    }
                    if(line==='restore')console.log('restored:已恢复原界面。')
                    if(/^start:[a-f0-9]{32}$/.test(line))console.log('ui:managed:42\nenabled:已检测到 Codex 工作区，增强已启用。')
                }
            }
            """);
        using var ui=new Launcher(false);
        try{return ui.VerifyDashboard();}
        finally{if(Directory.Exists(Provider.Folder))Directory.Delete(Provider.Folder,true);}
    }
}
sealed partial class Launcher
{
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
                Check(Activation.Arguments("reopen")=="codex://launch","tray targets Codex primary window without opening ChatGPT or a new thread");
                Check(Activation.Arguments("41234")=="--remote-debugging-address=127.0.0.1 --remote-debugging-port=41234","cold launch keeps loopback port");
                Check(Activation.Arguments("")==null&&Activation.Arguments("codex://threads/new")==null,"no empty or arbitrary activation");
                await Until(()=>CanAct&&accountLabel.Text.Contains("Pro"));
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
                phase="ready";RenderState();File.Copy(Path.Combine(Provider.Folder,"connection.dat"),Path.Combine(Provider.Folder,"active.dat"));
                start.PerformClick();Check(!start.Enabled,"double launch blocked");await Until(()=>CanRestore);
                Check(start.Text=="打开 Codex","enhanced");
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
                    Check(target.MainWindowHandle==0,"tray hides MainWindowHandle");
                    using(var hidden=SingleDesktop(new DesktopState(desktop!,"test",[target.Id])))
                        Check(hidden?.Id==target.Id,"restart finds the hidden desktop process without a visible handle");
                    Check(SingleDesktop(new DesktopState(desktop!,"test",[]))==null&&SingleDesktop(new DesktopState(desktop!,"test",[target.Id,Environment.ProcessId]))==null,"no restart target when absent or ambiguous");
                    Check(LauncherState.Resolve("recovery",true,true,false).Action==LaunchAction.Restart,"login fallback requires confirmed restart");
                    workspace=0;await Primary();target.Refresh();
                    Check(target.MainWindowHandle==0&&status.Text.Contains("托盘"),"failed activation never exposes transparent frame");
                    await Primary();target.Refresh();await Command("painted");
                    Check(target.MainWindowHandle==original&&managedPid==target.Id,"restore hidden window with original handle and PID");
                    Check(status.Text==detail||status.Text.Contains("任务栏"),"foreground or visible fallback");
                    Console.WriteLine("Focus result: "+status.Text);
                    await Command("minimize");await Primary();target.Refresh();
                    Check(target.MainWindowHandle==original&&workspace==original&&!DesktopQuit.IsIconic(original),"restore minimized window");
                    await Command("hide");await Command("second");
                    Check(DesktopQuit.FindWindow(target.Id,0)==0,"refuse ambiguous hidden windows");
                    Check(DesktopQuit.FindWindow(target.Id,original)==original,"prefer previously verified workspace");
                    await Primary();target.Refresh();
                    await Command("painted");
                    Check(target.MainWindowHandle==original&&Provider.Load()?.Id==fixture.Id,"repeat wake keeps session and route");
                    await target.StandardInput.WriteLineAsync("exit");await target.WaitForExitAsync();
                    var reopen=Primary();await Task.Delay(100);managedPid=0;phase="ready";RenderState();
                    await reopen;await Until(()=>CanRestore);Check(managedPid==42,"relaunch after confirmed exit");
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
