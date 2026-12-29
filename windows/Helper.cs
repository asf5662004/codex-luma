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
    bool hiddenWindow;
    string systemLanguage=Localization.SystemLanguage;
    readonly System.Windows.Forms.Timer monitor=new(){Interval=4000};
    ToolStripItem AddMenu(ContextMenuStrip menu,string source,EventHandler action){
        var item=menu.Items.Add("",null,action);
        BindText(source,text=>item.Text=text.Replace("&","&&"));
        return item;
    }
    static string ProductTitle=>$"Codex Luma v{typeof(Launcher).Assembly.GetName().Version!.ToString(3)}";
    async void ShowAbout(){
        using var dialog=new Form{
            Text=Localization.TextFor("关于与许可"), Icon=Brand.Tray, FormBorderStyle=FormBorderStyle.FixedDialog,
            StartPosition=Visible?FormStartPosition.CenterParent:FormStartPosition.CenterScreen,
            MaximizeBox=false,MinimizeBox=false,AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,
            AutoScaleMode=AutoScaleMode.Dpi,Padding=new Padding(18)
        };
        var layout=new FlowLayoutPanel{AutoSize=true,FlowDirection=FlowDirection.TopDown,WrapContents=false};
        dialog.Controls.Add(layout);
        layout.Controls.Add(new Label{AutoSize=true,Text=ProductTitle,Font=new Font(dialog.Font,FontStyle.Bold)});
        void Paragraph(string text,params (string label,string url)[] links){
            var line=new LinkLabel{AutoSize=true,MaximumSize=new Size(dialog.LogicalToDeviceUnits(460),0),
                Text=text,UseMnemonic=false,Margin=new Padding(3,10,3,3)};
            line.Links.Clear();
            foreach(var (label,url) in links)line.Links.Add(text.IndexOf(label,StringComparison.Ordinal),label.Length,url);
            line.LinkClicked+=(_,e)=>{
                if(e.Link?.LinkData is string url){
                    try{Process.Start(new ProcessStartInfo(url){UseShellExecute=true});}
                    catch(System.ComponentModel.Win32Exception error){MessageBox.Show(dialog,error.Message,dialog.Text);}
                }
            };
            layout.Controls.Add(line);
        }
        Paragraph(Localization.TextFor("由 @asf5662004 独立维护。2026-12-15 修改了阅读排版、配色、设置面板和性能统计。与 OpenAI 或上游作者无官方关联。"));
        const string prism="Codex Prism · RecursiveEcho",original="Obsidian Prism · © 2026 RMvdesi";
        Paragraph(Localization.TextFor("基于")+prism+Localization.TextFor("，原作")+original+Localization.TextFor("。感谢 0DNANCY、ATtacK030130、LLYSH-HANNARI、yiheng8023 等贡献者，以及 HeiGe 和 Dynamic Skin。"),
            (prism,"https://github.com/RecursiveEcho/codex-obsidian-prism"),(original,"https://github.com/RMvdesi/obsidian-prism"));
        var license=Localization.TextFor("许可证");
        var notices=Localization.TextFor("完整第三方声明");
        Paragraph(Localization.TextFor("GPL-3.0-only · 不提供担保。")+license+" · "+notices,
            (license,"https://github.com/asf5662004/codex-luma/blob/main/LICENSE"),
            (notices,"https://github.com/asf5662004/codex-luma/blob/main/theme/THIRD_PARTY_NOTICES.md"));
        var actions=new FlowLayoutPanel{AutoSize=true,Anchor=AnchorStyles.Right,WrapContents=false};
        var close=new Button{AutoSize=true,Text=Localization.TextFor("知道了"),DialogResult=DialogResult.Cancel};
        actions.Controls.Add(new Button{AutoSize=true,Text=Localization.TextFor("检查更新"),DialogResult=DialogResult.Yes});
        actions.Controls.Add(close);
        layout.Controls.Add(actions);
        dialog.AcceptButton=dialog.CancelButton=close;
        if(dialog.ShowDialog(Visible?this:null)==DialogResult.Yes)await CheckUpdates();
    }
    void SetupHelper(ContextMenuStrip menu){
        menu.Opening+=(_,_)=>RefreshLanguage();
        try{options=JsonSerializer.Deserialize<Options>(File.ReadAllText(Preferences))??new();}catch{}
        tray.Text=ProductTitle;
        menu.Items.Add(ProductTitle).Enabled=false;
        var state=menu.Items.Add("");state.Enabled=false;
        menu.Items.Add(new ToolStripSeparator());
        var primary=AddMenu(menu,"启动 Codex",async (_,_)=>{
            if(primaryAction==LaunchAction.Open||!options.Ask||Account.Confirm($"{start.Text}？")){Reveal();await Primary();}
        });
        var restart=AddMenu(menu,"重启 Codex 并加载 Luma…",async (_,_)=>await RestartDesktop());
        menu.Opening+=(_,_)=>{primary.Text=start.Text;primary.Enabled=CanAct;restart.Enabled=managed&&CanAct;};
        AddMenu(menu,"账号与模型…",(_,_)=>{Reveal();provider.PerformClick();});
        var restore=AddMenu(menu,"恢复原界面",(_,_)=>Send("restore"));
        menu.Opening+=(_,_)=>restore.Enabled=CanRestore;
        menu.Items.Add(new ToolStripSeparator());
        var toggle=AddMenu(menu,"自动加载",(_,_)=>SaveOptions(options with {Watch=!options.Watch}));
        menu.Opening+=(_,_)=>{toggle.Text=options.Watch?Localization.TextFor("暂停自动加载"):Localization.TextFor("恢复自动加载");state.Text=(options.Watch?Localization.TextFor("监听中"):Localization.TextFor("已暂停"));};
        AddMenu(menu,"启动设置…",(_,_)=>Settings());
        AddMenu(menu,"检查更新…",async (_,_)=>await CheckUpdates());
        AddMenu(menu,"关于与许可",(_,_)=>ShowAbout());
        menu.Items.Add(new ToolStripSeparator());
        monitor.Tick+=async (_,_)=>{
            var locale=Localization.SystemLanguage;
            if(locale!=systemLanguage&&!worker.HasExited){
                try{worker.StandardInput.WriteLine("language:"+locale);systemLanguage=locale;}catch(IOException){}
            }
            RefreshLanguage();
            if(tray.Icon!=Brand.Tray)tray.Icon=Brand.Tray;
            if(managing||managed||(!options.Watch&&!Visible&&phase!="external"&&phase!="hidden")||checking||switching||quitting||updating||!start.Enabled)return;
            checking=true;
            try{
                using var target=await Desktop();
                if(updating||managing||managed||switching||quitting||!start.Enabled)return;
                if(target==null){
                    observed=0;
                    if(phase=="external"||phase=="hidden"&&!hiddenWindow||phase=="ready"&&hiddenWindow)SendInspection();
                    return;
                }
                if(phase!="external"){
                    phase="external";detail=Localization.TextFor("保存工作后，确认重启以加载增强。");RenderState();
                }
                if(target.Id==observed||target.MainWindowHandle==IntPtr.Zero)return;
                observed=target.Id;
                if(!managed&&!quitting&&options.Watch&&!switching&&start.Enabled)await RestartDesktop(target);
            }catch{}finally{checking=false;}
        };
        monitor.Start();FormClosed+=(_,_)=>monitor.Dispose();
    }
    bool SaveOptions(Options next){
        try{Directory.CreateDirectory(Provider.Folder);File.WriteAllText(Preferences,JsonSerializer.Serialize(next));options=next;return true;}
        catch{MessageBox.Show(Localization.TextFor("启动设置保存失败。"),"Codex Luma");return false;}
    }
    void Settings(){
        using var form=new Form{Text=Localization.TextFor("Codex Luma · 启动设置"),Icon=Brand.App,StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(460,252),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false};
        var current=Registry.CurrentUser.OpenSubKey(RunPath)?.GetValue(RunName) as string;
        var run="\""+Environment.ProcessPath+"\" --tray";
        CheckBox Add(string text,int y,bool enabled){var b=new CheckBox{Text=text,Checked=enabled};b.SetBounds(22,y,414,30);form.Controls.Add(b);return b;}
        var watch=Add(Localization.TextFor("打开官方 Codex 时询问是否重启加载增强"),15,options.Watch);
        var ask=Add(Localization.TextFor("从托盘打开 Codex 时也先询问"),52,options.Ask);
        var login=Add(Localization.TextFor("登录 Windows 时运行 Luma 托盘助手"),89,current==run);
        var note=new Label{Text=Localization.TextFor("仅在可信电脑使用。增强会开启本机调试端口。移动或删除免安装目录前，请先关闭登录启动。")};note.SetBounds(22,133,410,55);form.Controls.Add(note);
        var save=new Button{Text=Localization.TextFor("保存"),DialogResult=DialogResult.OK};save.SetBounds(218,197,100,35);
        var cancel=new Button{Text=Localization.TextFor("取消"),DialogResult=DialogResult.Cancel};cancel.SetBounds(329,197,100,35);form.Controls.AddRange([save,cancel]);
        if(form.ShowDialog()!=DialogResult.OK)return;
        try{
            if(login.Checked!=(current==run)){
                if(!Account.Confirm(login.Checked?Localization.TextFor("将此版本加入当前用户的 Windows 登录启动项？"):Localization.TextFor("移除当前版本的 Windows 登录启动项？")))return;
                using var key=Registry.CurrentUser.CreateSubKey(RunPath);
                if(key.GetValue(RunName) is string value&&value!=run){MessageBox.Show(Localization.TextFor("已有其他版本启动项，未覆盖。请先在旧版关闭登录启动。"));return;}
                if(login.Checked)key.SetValue(RunName,run);else key.DeleteValue(RunName,false);
            }
            SaveOptions(new(watch.Checked,ask.Checked));
        }catch{MessageBox.Show(Localization.TextFor("无法更新当前用户的登录启动项。请检查权限。"));}
    }
    async Task<string?> DesktopPath(){
        if(desktop==null){
            using var p=Engine("--desktop");var line=await p.StandardOutput.ReadLineAsync();
            if(string.IsNullOrEmpty(line))return null;desktop=JsonSerializer.Deserialize<string>(line);
        }
        return desktop;
    }
    async Task<Process?> Desktop(){
        if(string.IsNullOrEmpty(await DesktopPath()))return null;
        Process? found=null;hiddenWindow=false;bool ambiguous=false;
        using var self=Process.GetCurrentProcess();
        foreach(var p in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(desktop!))){
            try{
                if(p.SessionId==self.SessionId&&string.Equals(p.MainModule?.FileName,desktop,StringComparison.OrdinalIgnoreCase)){
                    var state=DesktopQuit.WindowState(p.Id);
                    if(state=="hidden")hiddenWindow=true;
                    if(state=="visible"){
                        if(found==null){found=p;continue;}
                        ambiguous=true;
                    }
                }
            }catch{}p.Dispose();
        }
        if(ambiguous){found?.Dispose();return null;}
        return found;
    }
    record DesktopState(string exe,int[] pids,bool hidden=false,int windowless=0);
    async Task<DesktopState?> InspectRunning(){
        using var p=Engine("--desktop-state");
        var line=await p.StandardOutput.ReadLineAsync();
        return string.IsNullOrEmpty(line)?null:JsonSerializer.Deserialize<DesktopState>(line);
    }
    static Process? SingleDesktop(DesktopState state){
        if(state.pids.Length!=1)return null;
        var app=Process.GetProcessById(state.pids[0]);
        try{
            if(string.Equals(app.MainModule?.FileName,state.exe,StringComparison.OrdinalIgnoreCase))return app;
        }catch{app.Dispose();throw;}
        app.Dispose();return null;
    }
    async Task RestartDesktop(Process? detected=null){
        if(!CanAct)return;
        switching=true;
        start.Text=Localization.TextFor("正在核对窗口…");
        var expected=managedPid;
        string stage=Localization.TextFor("核对客户端窗口");
        try{
            var state=await InspectRunning();
            if(quitting||expected!=managedPid)return;
            if(state==null){status.Text=Localization.TextFor("未能核对商店客户端，请稍后重试。");return;}
            desktop=state.exe;
            if(state.pids.Length==0&&expected==0){
                phase="ready";detail=Localization.TextFor("客户端已退出。");RenderState();
                if(detected==null){switching=false;Send("start");}
                return;
            }
            using var app=SingleDesktop(state);
            if(app==null||(expected!=0&&app.Id!=expected)||(detected!=null&&detected.Id!=app.Id)){
                status.Text=Localization.TextFor("客户端进程已变化或存在多个实例，未执行重启。请保存工作并完全退出后重试。");
                return;
            }
            Reveal();
            if(!managed&&!configured&&Configure(false)!=DialogResult.OK)return;
            if(!managed&&!configured){MessageBox.Show(this,Localization.TextFor("请先保存主对话配置，再重启。"),"Codex Luma");return;}
            if(state.hidden||DesktopQuit.SingleVisibleWindow(app.Id)==0){
                if(!managed)SendInspection();
                status.Text=Localization.TextFor("未确认唯一可见窗口，未执行重启。请先打开客户端窗口或退出后重试。");
                return;
            }
            var prompt=Localization.TextFor("现在重启 Codex 并重新加载 Luma？请先保存任务。确认后将激活客户端并发送退出快捷键 Ctrl+Q，请暂勿切换窗口。主对话沿用已保存的模式。");
            if(MessageBox.Show(this,prompt,"Codex Luma",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes){
                status.Text=Localization.TextFor("已保留当前窗口。稍后可从 Luma 托盘菜单重启。");return;
            }
            stage=Localization.TextFor("请求退出");start.Text=Localization.TextFor("正在重启…");
            if(quitting||managedPid!=expected||app.HasExited)return;
            var sent=await DesktopQuit.Request(app,()=>quitting||managedPid!=expected);
            if(!sent&&!app.HasExited){
                status.Text=Localization.TextFor("未确认退出操作，请保存工作并退出客户端后重试。");
                if(!managed)SendInspection();
                return;
            }
            if(quitting)return;
            stage=Localization.TextFor("等待客户端退出");
            status.Text=Localization.TextFor("已请求退出，请处理客户端的保存提示。退出后将自动加载 Luma。");
            using(var timeout=new CancellationTokenSource(60000)){
                while(!quitting&&!app.HasExited)await Task.Delay(200,timeout.Token);
            }
            stage=Localization.TextFor("等待增强引擎确认退出");
            using(var timeout=new CancellationTokenSource(10000)){
                while(!quitting&&managedPid==app.Id)await Task.Delay(100,timeout.Token);
            }
            if(quitting)return;
            stage=Localization.TextFor("重新启动");
            await Task.Delay(1000);
            if(quitting)return;
            if(managed||worker.HasExited||!start.Enabled){MessageBox.Show(Localization.TextFor("客户端已退出，但启动器未就绪或已有新实例。请检查主窗口状态。"),"Codex Luma");return;}
            Reveal();switching=false;Send("start");
        }catch(OperationCanceledException){
            if(!quitting){
                status.Text=stage+Localization.TextFor("超时，已停止等待。请检查客户端是否有保存提示。");
                if(!managed)SendInspection();
            }
        }catch(Exception ex){if(!quitting)MessageBox.Show(string.Format(Localization.TextFor("{0}失败（{1:X8}）。已停止重启。"),stage,ex.HResult),"Codex Luma");}
        finally{
            switching=false;
            if(!quitting&&start.Enabled){var feedback=status.Text;RenderState();status.Text=feedback;}
        }
    }
    void RefreshAccount(){
        try{if(managed&&!quitting)worker.StandardInput.WriteLine("refresh-account");}catch(IOException){}
    }
}
