using Microsoft.Win32;
using System.Diagnostics;
using System.Text.Json;

sealed partial class Launcher
{
    const string RunPath=@"Software\Microsoft\Windows\CurrentVersion\Run", RunName="Codex Luma";
    string Preferences=>Path.Combine(Provider.Folder,"helper.json");
    record Options(bool Watch=false,bool Ask=false);
    Options options=new();
    bool checking, switching, managing;
    int managedPid;
    bool managed=>managedPid>0;
    int observed;
    string? desktop;
    readonly System.Windows.Forms.Timer monitor=new(){Interval=4000};
    Control HelperButtons(){
        var row=new FlowLayoutPanel{Width=457,Height=46};
        void Add(string label,EventHandler handler){var b=new Button{Text=label,Width=143,Height=34};b.Click+=handler;row.Controls.Add(b);}
        Add("登录与账号",async (_,_)=>await ManageAccount());Add("启动设置",(_,_)=>Settings());Add("检查更新",async (_,_)=>await CheckUpdates());return row;
    }
    void SetupHelper(ContextMenuStrip menu){
        try{options=JsonSerializer.Deserialize<Options>(File.ReadAllText(Preferences))??new();}catch{}
        var state=menu.Items.Add("Codex Luma");state.Enabled=false;
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("打开 Codex",null,(_,_)=>{if(!options.Ask||Account.Confirm("打开 Codex 并加载增强？")){Reveal();Send("start");}});
        var restart=menu.Items.Add("重启 Codex 并加载 Luma…",null,async (_,_)=>await RestartDesktop());
        menu.Opening+=(_,_)=>restart.Enabled=managed&&!switching&&start.Enabled;
        menu.Items.Add("登录与账号…",null,async (_,_)=>await ManageAccount());
        menu.Items.Add("退出 ChatGPT 登录…",null,async (_,_)=>{
            if(managing||!Account.Confirm("退出本机 Codex 的 ChatGPT 账号？不会切换主对话模式或删除第三方 API。"))return;
            managing=true;
            try{var profile=await Account.Read("logout");RefreshAccount();MessageBox.Show(profile.error||profile.signedIn?"无法确认退出结果。":"当前没有已登录的 ChatGPT 账号。请在登录与账号中选择主对话模式，重启客户端同步。");}
            finally{managing=false;}
        });
        menu.Items.Add("账号与模型…",null,(_,_)=>{Reveal();provider.PerformClick();});
        menu.Items.Add("恢复原界面",null,(_,_)=>Send("restore"));
        menu.Items.Add(new ToolStripSeparator());
        var toggle=menu.Items.Add("自动加载",null,(_,_)=>SaveOptions(options with {Watch=!options.Watch}));
        menu.Opening+=(_,_)=>{toggle.Text=options.Watch?"暂停自动加载":"恢复自动加载";state.Text="Codex Luma · "+(options.Watch?"监听中":"已暂停");};
        menu.Items.Add("启动设置…",null,(_,_)=>Settings());
        menu.Items.Add("检查更新…",null,async (_,_)=>await CheckUpdates());
        menu.Items.Add(new ToolStripSeparator());
        monitor.Tick+=async (_,_)=>{
            if(tray.Icon!=Brand.Tray)tray.Icon=Brand.Tray;
            if(managed||!options.Watch||checking||switching||quitting||!start.Enabled)return;
            checking=true;
            try{
                using var target=await Desktop();
                if(target==null){observed=0;return;}
                if(target.Id==observed||target.MainWindowHandle==IntPtr.Zero)return;
                observed=target.Id;
                if(!managed&&!quitting&&options.Watch&&!switching&&start.Enabled)await RestartDesktop(target);
            }catch{}finally{checking=false;}
        };
        monitor.Start();FormClosed+=(_,_)=>monitor.Dispose();
    }
    bool SaveOptions(Options next){
        try{Directory.CreateDirectory(Provider.Folder);File.WriteAllText(Preferences,JsonSerializer.Serialize(next));options=next;return true;}
        catch{MessageBox.Show("启动设置保存失败。","Codex Luma");return false;}
    }
    void Settings(){
        using var form=new Form{Text="Codex Luma · 启动设置",Icon=Brand.App,StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(460,252),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false};
        var current=Registry.CurrentUser.OpenSubKey(RunPath)?.GetValue(RunName) as string;
        var run="\""+Environment.ProcessPath+"\" --tray";
        CheckBox Add(string text,int y,bool enabled){var b=new CheckBox{Text=text,Checked=enabled};b.SetBounds(22,y,414,30);form.Controls.Add(b);return b;}
        var watch=Add("打开官方 Codex 时询问是否重启加载增强",15,options.Watch);
        var ask=Add("从托盘打开 Codex 时也先询问",52,options.Ask);
        var login=Add("登录 Windows 时运行 Luma 托盘助手",89,current==run);
        var note=new Label{Text="仅在可信电脑使用。增强会开启本机调试端口。移动或删除免安装目录前，请先关闭登录启动。"};note.SetBounds(22,133,410,55);form.Controls.Add(note);
        var save=new Button{Text="保存",DialogResult=DialogResult.OK};save.SetBounds(218,197,100,35);
        var cancel=new Button{Text="取消",DialogResult=DialogResult.Cancel};cancel.SetBounds(329,197,100,35);form.Controls.AddRange([save,cancel]);
        if(form.ShowDialog()!=DialogResult.OK)return;
        try{
            if(login.Checked!=(current==run)){
                if(!Account.Confirm(login.Checked?"将此版本加入当前用户的 Windows 登录启动项？":"移除当前版本的 Windows 登录启动项？"))return;
                using var key=Registry.CurrentUser.CreateSubKey(RunPath);
                if(key.GetValue(RunName) is string value&&value!=run){MessageBox.Show("已有其他版本启动项，未覆盖。请先在旧版关闭登录启动。");return;}
                if(login.Checked)key.SetValue(RunName,run);else key.DeleteValue(RunName,false);
            }
            SaveOptions(new(watch.Checked,ask.Checked));
        }catch{MessageBox.Show("无法更新当前用户的登录启动项。请检查权限。");}
    }
    async Task<Process?> Desktop(){
        if(desktop==null){
            using var p=Engine("--desktop");var line=await p.StandardOutput.ReadLineAsync();
            if(string.IsNullOrEmpty(line))return null;desktop=JsonSerializer.Deserialize<string>(line);
        }
        if(string.IsNullOrEmpty(desktop))return null;
        Process? found=null;
        foreach(var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(desktop))){
            try{if(p.MainWindowHandle!=IntPtr.Zero&&string.Equals(p.MainModule?.FileName,desktop,StringComparison.OrdinalIgnoreCase)){
                if(found!=null){found.Dispose();p.Dispose();return null;}found=p;continue;
            }}catch{}p.Dispose();
        }
        return found;
    }
    async Task RestartDesktop(Process? detected=null){
        if(switching||quitting)return;
        switching=true;
        var expected=managedPid;
        string stage="核对客户端窗口";
        try{
            using var app=detected??await Desktop();
            if(app==null||expected!=managedPid||(expected!=0&&app.Id!=expected)){
                MessageBox.Show("未确认本次启动的唯一客户端窗口。请先从托盘打开 Codex 主窗口再试。","Codex Luma");return;
            }
            Reveal();
            if(MessageBox.Show(this,"现在重启 Codex 并重新加载 Luma？请先保存任务。确认后将激活客户端并发送退出快捷键 Ctrl+Q，请暂勿切换窗口。主对话沿用已保存的模式。","Codex Luma",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){
                status.Text="已保留当前窗口。稍后可从 Luma 托盘菜单重启。";return;
            }
            stage="请求退出";
            if(quitting||managedPid!=expected||app.HasExited)return;
            var sent=await DesktopQuit.Request(app,()=>quitting||managedPid!=expected);
            if(quitting)return;
            stage="等待客户端退出";
            status.Text=sent?"已请求退出，请处理客户端的保存提示。退出后将自动加载 Luma。":"未能确认退出快捷键，请在客户端菜单选择退出。60 秒内退出后将自动重启。";
            using(var timeout=new CancellationTokenSource(60000)){
                while(!quitting&&!app.HasExited)await Task.Delay(200,timeout.Token);
            }
            stage="等待增强引擎确认退出";
            using(var timeout=new CancellationTokenSource(10000)){
                while(!quitting&&managedPid==app.Id)await Task.Delay(100,timeout.Token);
            }
            if(quitting)return;
            stage="重新启动";
            await Task.Delay(1000);
            if(quitting)return;
            if(managed||worker.HasExited||!start.Enabled){MessageBox.Show("客户端已退出，但启动器未就绪或已有新实例。请检查主窗口状态。","Codex Luma");return;}
            Reveal();switching=false;Send("start");
        }catch(OperationCanceledException){
            if(!quitting)MessageBox.Show(stage+"超时。请检查客户端是否有未处理的保存提示或仍在托盘运行。未强制结束进程。","Codex Luma");
        }catch(Exception ex){if(!quitting)MessageBox.Show($"{stage}失败（{ex.HResult:X8}）。已停止重启。","Codex Luma");}
        finally{switching=false;}
    }
    void RefreshAccount(){
        try{if(managed&&!quitting)worker.StandardInput.WriteLine("refresh-account");}catch(IOException){}
    }
    async Task PromptAfterAccount(){
        RefreshAccount();
        if(managed&&Panel.AskRestart)await RestartDesktop();
    }
    async Task ManageAccount(){
        if(managing)return;managing=true;
        try{
            Reveal();status.Text="正在查询官方账号状态…";
            var saved=Provider.Load()??new Provider("","","","");
            var current=await Account.Read();
            var label=current.error?"无法确认当前账号":current.signedIn?$"{current.email}  {current.plan}":"未登录 ChatGPT";
            var mode=MessageBox.Show(this,$"{label}\n是 · { (current.signedIn?"使用 ChatGPT 账号作为主对话":"通过官方设备码登录 ChatGPT") }\n否 · 使用第三方 API 作为主对话，由服务商计费\n取消 · 保留当前模式","登录与账号",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button3);
            if(mode==DialogResult.Cancel){status.Text="已保留当前主对话模式。";return;}
            if(mode==DialogResult.Yes&&!current.signedIn){
                current=Account.Login();if(!current.signedIn){status.Text="未完成账号登录。";return;}
                status.Text="已登录，主对话模式保持不变。再次打开「登录与账号」可切换模式。";
                await PromptAfterAccount();return;
            }
            if(mode==DialogResult.No&&!saved.Ready){
                using var form=new ProviderForm(saved,false,true);
                if(form.ShowDialog(this)!=DialogResult.OK){status.Text="已取消切换。";return;}
                status.Text="已保存第三方模式，请重启桌面客户端。";await PromptAfterAccount();return;
            }
            var next=saved with {Official=mode==DialogResult.Yes,Id=Guid.NewGuid().ToString("N")};
            if(!next.TrySave(saved.Id)){status.Text="配置已变化，请重新选择。";return;}
            status.Text="主对话模式已保存，请重新启动 Codex。";await PromptAfterAccount();
        }catch{status.Text="无法更新账号设置。";}finally{managing=false;}
    }
    async Task CheckUpdates(){
        const string repo="asf5662004/codex-luma";
        try{
            using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false}){Timeout=TimeSpan.FromSeconds(12),MaxResponseContentBufferSize=2097152};
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"Codex-Luma-Windows/{typeof(Launcher).Assembly.GetName().Version!.ToString(3)}");
            using var doc=JsonDocument.Parse(await http.GetStringAsync($"https://api.github.com/repos/{repo}/releases/latest"));
            var tag=doc.RootElement.GetProperty("tag_name").GetString();
            if(tag==null||!System.Text.RegularExpressions.Regex.IsMatch(tag,@"\Av\d+\.\d+\.\d+\z"))throw new InvalidDataException();
            var current=typeof(Launcher).Assembly.GetName().Version!;
            if(Version.Parse(tag[1..])<=current||!doc.RootElement.GetProperty("assets").EnumerateArray().Any(a=>a.GetProperty("name").GetString() is string n&&n==$"Codex-Luma-Windows-x64-{tag}-Setup.exe")){MessageBox.Show("未发现更高版本的 Windows x64 正式包。","Codex Luma");return;}
            if(Account.Confirm($"发现 Windows {tag}。打开发布页下载 x64 安装程序？安装前请退出托盘中的 Luma。"))Process.Start(new ProcessStartInfo($"https://github.com/{repo}/releases/tag/{tag}"){UseShellExecute=true});
        }catch{MessageBox.Show("无法检查 Windows 正式版，请稍后重试。","Codex Luma");}
    }
}
