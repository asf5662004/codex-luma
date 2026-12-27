using System.Drawing.Imaging;
internal static class LauncherChecks
{
    [STAThread]
    static int Main(string[] args){
        if(Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT")!="github-hosted"||Directory.Exists(Provider.Folder))throw new Exception("Empty hosted test profile required");
        ApplicationConfiguration.Initialize();
        var engine=Path.Combine(AppContext.BaseDirectory,"engine");Directory.CreateDirectory(engine);
        File.Copy(args[0],Path.Combine(engine,"node.exe"),true);
        File.WriteAllText(Path.Combine(engine,"worker.mjs"),"""
            import {createInterface} from 'node:readline'
            if(process.argv[2]==='--account-read')console.log('{"signedIn":true,"plan":"Pro"}')
            else {
                console.log('ready:已检测到 ChatGPT 桌面入口。')
                for await(const line of createInterface({input:process.stdin})){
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
                Check(start.Text=="打开 Codex","enhanced");Send("restore");await Until(()=>CanAct);
                Check(primaryAction==LaunchAction.Enable,"restore");
                Check((fixture with{Id=Guid.NewGuid().ToString("N")}).TrySave(fixture.Id),"change mode revision");RenderState();
                Check(start.Text=="重启并应用配置","pending configuration");
                Check(LauncherState.Resolve("error",true,false,false).Action==LaunchAction.Retry,"retry");result=0;
            }catch(Exception e){Console.Error.WriteLine(e);}finally{Quit();}
        };
        Application.Run(this);return result;
    }
}
