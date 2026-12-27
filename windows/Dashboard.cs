using Microsoft.Win32;
using System.Diagnostics;

sealed partial class Launcher
{
    readonly Label heading=new(),dot=new(),modeLabel=new(),modelLabel=new(),accountLabel=new(),hint=new();
    readonly Button more=new(),settings=new();
    readonly System.Windows.Forms.Panel card=new();
    readonly ContextMenuStrip optionsMenu=new();
    string phase="ready",detail="",savedRevision="";
    bool pending,configured,opening;
    IntPtr workspace;
    int wakeId;
    TaskCompletionSource<bool>? wakeReply;
    async Task<bool> WakeHidden(int pid){
        var reply=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        wakeReply=reply;
        try{
            status.Text="正在唤醒 Codex 工作区…";
            worker.StandardInput.WriteLine($"wake:{pid}:{++wakeId}");
            return await reply.Task.WaitAsync(TimeSpan.FromSeconds(15));
        }finally{wakeReply=null;}
    }
    LaunchAction primaryAction;
    bool CanAct=>!opening&&start.Enabled&&!switching&&!managing&&!quitting;
    bool CanRestore=>CanAct&&managed&&phase is "enabled" or "reader";
    internal static bool Dark=>!SystemInformation.HighContrast&&Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1) is 0;
    internal static Color Ink(int rgb)=>Color.FromArgb(255,Color.FromArgb(rgb));
    internal static void PrimaryStyle(Button b){
        b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.Cursor=Cursors.Hand;
        b.BackColor=SystemInformation.HighContrast?SystemColors.Highlight:Ink(0x505ad4);
        b.ForeColor=SystemInformation.HighContrast?SystemColors.HighlightText:Color.White;
        b.FlatAppearance.MouseOverBackColor=Ink(0x414cc4);
    }
    void BuildDashboard(){
        AutoScaleMode=AutoScaleMode.Dpi;AutoScaleDimensions=new SizeF(96,96);
        Font=new Font("Microsoft YaHei UI",9f);ClientSize=new Size(440,466);
        var dark=Dark;var high=SystemInformation.HighContrast;
        BackColor=high?SystemColors.Window:Ink(dark?0x181a21:0xf5f6fa);
        ForeColor=high?SystemColors.WindowText:Ink(dark?0xf4f5fa:0x1a2032);
        var muted=high?ForeColor:Ink(dark?0xb5bbca:0x586279);
        var accent=high?SystemColors.HotTrack:Ink(dark?0xb3baff:0x404bb5);
        void Put(Control parent,Control item,int x,int y,int w,int h){item.SetBounds(x,y,w,h);parent.Controls.Add(item);}
        void Caption(Control parent,Label label,string text,int x,int y,int w,int h,float size,bool bold=false,bool subtle=false){
            label.Text=text;label.Font=new Font(Font.FontFamily,size,bold?FontStyle.Bold:FontStyle.Regular);
            label.ForeColor=subtle?muted:ForeColor;label.AutoEllipsis=true;label.UseMnemonic=false;
            label.TextAlign=ContentAlignment.MiddleLeft;Put(parent,label,x,y,w,h);
        }
        void Link(Button b,string text,int x,int y,int w){
            b.Text=text;b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.ForeColor=accent;
            b.FlatAppearance.MouseOverBackColor=Ink(dark?0x343845:0xe8ebf6);b.Cursor=Cursors.Hand;
            Put(this,b,x,y,w,36);
        }
        Put(this,new PictureBox{Image=Brand.App.ToBitmap(),SizeMode=PictureBoxSizeMode.Zoom},24,24,40,40);
        Caption(this,new(),"Codex Luma",75,17,240,32,15,true);
        Caption(this,new(),"v"+typeof(Launcher).Assembly.GetName().Version!.ToString(3),77,48,160,20,9,false,true);
        Link(more,"•••",370,25,46);more.AccessibleName="更多操作";
        card.BackColor=high?BackColor:Ink(dark?0x252832:0xffffff);
        Put(this,card,24,87,392,192);
        Caption(card,dot,"●",17,11,20,32,11);
        Caption(card,heading,"正在检查 Codex…",39,11,338,32,12,true);
        Caption(card,status,"",19,44,355,43,9,false,true);
        Put(card,new Label{BackColor=Ink(dark?0x404452:0xe6e9f0)},20,92,352,1);
        void Row(int y,string name,Label value){
            Caption(card,new(),name,19,y,98,26,9,false,true);
            Caption(card,value,"正在读取…",120,y,253,26,9);
            value.TextAlign=ContentAlignment.MiddleRight;value.AccessibleName=name;
        }
        Row(100,"主对话",modeLabel);Row(128,"默认模型",modelLabel);Row(156,"官方账号",accountLabel);
        start.Text="正在检查…";start.Font=new Font(Font.FontFamily,12,FontStyle.Bold);
        PrimaryStyle(start);Put(this,start,24,300,392,50);
        Caption(this,hint,"启动时自动加载 Luma 增强功能",12,355,416,24,9,false,true);hint.TextAlign=ContentAlignment.MiddleCenter;
        Link(provider,"账号与模型",78,384,138);Link(settings,"启动设置",226,384,136);
        var foot=new Label();Caption(this,foot,"关闭窗口后，Luma 将在系统托盘继续运行。",10,432,420,24,8.5f,false,true);foot.TextAlign=ContentAlignment.MiddleCenter;
        AcceptButton=start;start.TabIndex=0;provider.TabIndex=1;settings.TabIndex=2;more.TabIndex=3;
        settings.Click+=(_,_)=>Settings();
        optionsMenu.Items.Add("运行诊断",null,async (_,_)=>await Diagnostics());
        var restore=optionsMenu.Items.Add("恢复原界面",null,(_,_)=>Send("restore"));
        optionsMenu.Opening+=(_,_)=>restore.Enabled=CanRestore;
        optionsMenu.Items.Add(new ToolStripSeparator());
        optionsMenu.Items.Add("检查更新",null,async (_,_)=>await CheckUpdates());
        optionsMenu.Items.Add("关于与许可",null,(_,_)=>MessageBox.Show(this,$"{Text}\nGPL-3.0-only · 许可全文见程序目录中的 LICENSE。","关于 Codex Luma"));
        optionsMenu.Items.Add(new ToolStripSeparator());optionsMenu.Items.Add("退出 Luma",null,(_,_)=>Quit());
        more.Click+=(_,_)=>optionsMenu.Show(more,new Point(more.Width,more.Height),ToolStripDropDownDirection.BelowLeft);
        FormClosed+=(_,_)=>optionsMenu.Dispose();
    }
    int profileRequest;
    async Task LoadAccount(){
        int request=++profileRequest;
        var profile=await Account.Read();
        if(request==profileRequest&&!IsDisposed&&!quitting)accountLabel.Text=profile.error?"暂时无法确认":profile.signedIn?("已登录 · "+profile.plan).TrimEnd(' ','·'):"未登录";
    }
    void RenderState(){
        if(quitting||IsDisposed)return;
        try{
            var saved=Provider.Load();var active=managed?Provider.Load(true):null;
            savedRevision=saved?.Id??"";configured=saved?.Official==true||saved?.Ready==true;
            pending=managed&&savedRevision!=(active?.Id??"");
            modeLabel.Text=saved?.Official==true?"ChatGPT 账号":configured?"第三方 API":"未配置";
            modelLabel.Text=saved?.Official==true?"由 Codex 管理":saved?.Model is {Length:>0} model?model:"—";
        }catch{configured=false;pending=false;modeLabel.Text="配置无法读取";modelLabel.Text="—";}
        var state=LauncherState.Resolve(phase,configured,managed,pending);
        primaryAction=state.Action;heading.Text=state.Title;start.Text=state.Button;
        dot.ForeColor=SystemInformation.HighContrast?ForeColor:Ink(state.Action switch{LaunchAction.Restart or LaunchAction.Configure=>0xc27d16,LaunchAction.Retry=>0xd94350,_=>0x15966b});
        hint.Text=state.Action switch{
            LaunchAction.Open=>"切换到已打开的 Codex 工作区",LaunchAction.Restart=>"请先保存工作，确认后才会重启",
            LaunchAction.Configure=>"第三方 API 无需登录 ChatGPT",_=>"启动时自动加载 Luma 增强功能"};
        status.Text=pending?"下方为已保存的设置，重启后生效。":phase=="ready"&&!configured?"选择第三方 API 或 ChatGPT 账号后启动。":detail;
    }
    void SendInspection(){
        if(worker.HasExited||quitting)return;
        try{worker.StandardInput.WriteLine("inspect");}catch(IOException){status.Text="增强引擎已断开。";}
    }
    async Task Primary(){
        if(!CanAct)return;
        RenderState();
        if(primaryAction==LaunchAction.Open){await OpenWorkspace();return;}
        if(primaryAction==LaunchAction.Restart){await RestartDesktop();return;}
        Send("start");
    }
    async Task OpenWorkspace(){
        int pid=managedPid;
        bool Stale()=>quitting||IsDisposed||managedPid!=pid||primaryAction!=LaunchAction.Open;
        bool exited=false;
        opening=true;
        try{
            var path=await DesktopPath();
            if(!Stale()){
                using var app=Process.GetProcessById(pid);
                if(string.IsNullOrEmpty(path)||!string.Equals(app.MainModule?.FileName,path,StringComparison.OrdinalIgnoreCase)){
                    status.Text="无法确认原客户端身份，请从 Codex 托盘图标打开。";return;
                }
                workspace=DesktopQuit.FindWindow(pid,workspace);
                if(workspace!=0&&!DesktopQuit.IsWindowVisible(workspace)){
                    bool ready=await WakeHidden(pid);
                    if(Stale())return;
                    if(!ready||!DesktopQuit.IsWindowVisible(workspace)){
                        status.Text="未确认工作区恢复，请点击 Codex 自己的托盘图标打开。";return;
                    }
                }
                var result=await DesktopQuit.Focus(app,workspace,Stale);
                exited=app.HasExited;
                if(!Stale())status.Text=result switch{
                    DesktopQuit.FocusResult.Foreground=>detail,
                    DesktopQuit.FocusResult.Visible=>"窗口已显示，请从任务栏切换到 Codex。",
                    _=>"未确认唯一可用窗口，请从 Codex 托盘图标打开。"
                };
            }
        }catch(ArgumentException){exited=true;}
        catch{if(!Stale())status.Text="无法恢复窗口，请从 Codex 托盘图标打开。";}
        finally{opening=false;}
        // Only the worker's exit notification permits a new launch.
        if(exited&&!Stale()){
            status.Text="客户端已退出，正在等待启动状态更新。";
            opening=true;
            try{for(int i=0;i<25&&!quitting&&!IsDisposed&&managedPid==pid;i++)await Task.Delay(80);}
            finally{opening=false;}
        }
        if(!quitting&&!IsDisposed&&!managed&&phase=="ready"&&CanAct)Send("start");
    }
    async Task Diagnostics(){
        try{
            using var check=Engine("--desktop");var line=await check.StandardOutput.ReadLineAsync();
            using var app=await Desktop();RenderState();
            var window=app==null?"未确认唯一窗口":app.Id==managedPid?"已确认 Luma 启动的窗口":"检测到其他客户端窗口";
            MessageBox.Show(this,$"桌面入口　{(string.IsNullOrEmpty(line)?"未找到":"已检测到")}\n窗口状态　{window}\n增强引擎　{(worker.HasExited?"已停止":"运行中")}\n保存模式　{modeLabel.Text}\n配置状态　{(pending?"待重启":heading.Text)}\n\n{status.Text}\n\n详细连接检查请在工作区「账号与模型」中运行诊断。","运行诊断");
        }catch{status.Text="无法检查客户端，请确认商店版已安装。";}
    }
}
