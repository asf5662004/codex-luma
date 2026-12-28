using Microsoft.Win32;

sealed partial class Launcher
{
    readonly Label heading=new(),dot=new(),modeLabel=new(),modelLabel=new(),accountLabel=new(),hint=new();
    readonly Button more=new(),settings=new();
    readonly System.Windows.Forms.Panel card=new();
    readonly ContextMenuStrip optionsMenu=new();
    string phase="ready",detail="",savedRevision="";
    bool pending,configured;
    LaunchAction primaryAction;
    bool CanAct=>start.Enabled&&!switching&&!managing&&!quitting;
    bool CanRestore=>CanAct&&managed&&phase is "enabled" or "reader";
    internal static bool Dark=>!SystemInformation.HighContrast&&Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","AppsUseLightTheme",1) is 0;
    internal static Color Ink(int rgb)=>Color.FromArgb(255,Color.FromArgb(rgb));
    internal static void PrimaryStyle(Button b){
        b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;b.Cursor=Cursors.Hand;
        b.BackColor=SystemInformation.HighContrast?SystemColors.Highlight:Ink(0x505ad4);
        b.ForeColor=SystemInformation.HighContrast?SystemColors.HighlightText:Color.White;
        b.FlatAppearance.MouseOverBackColor=Ink(0x414cc4);
    }
    readonly List<Action> languageBindings=new();
    bool english=Localization.English;
    void BindText(string source,Action<string> set){
        void Update()=>set(Localization.TextFor(source));
        languageBindings.Add(Update);Update();
    }
    void RefreshLanguage(){
        var next=Localization.English;
        if(english==next)return;
        english=next;
        foreach(var update in languageBindings)update();
        if(CanAct)RenderState();
        _=LoadAccount();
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
        Link(more,"•••",370,25,46);BindText("更多操作",text=>more.AccessibleName=text);
        card.BackColor=high?BackColor:Ink(dark?0x252832:0xffffff);
        Put(this,card,24,87,392,192);
        Caption(card,dot,"●",17,11,20,32,11);
        Caption(card,heading,Localization.TextFor("正在检查 Codex…"),39,11,338,32,12,true);
        Caption(card,status,"",19,44,355,43,9,false,true);
        Put(card,new Label{BackColor=Ink(dark?0x404452:0xe6e9f0)},20,92,352,1);
        void Row(int y,string name,Label value){
            var caption=new Label();Caption(card,caption,"",19,y,98,26,9,false,true);
            BindText(name,text=>caption.Text=value.AccessibleName=text);
            Caption(card,value,Localization.TextFor("正在读取…"),120,y,253,26,9);
            value.TextAlign=ContentAlignment.MiddleRight;
        }
        Row(100,"主对话",modeLabel);Row(128,"默认模型",modelLabel);Row(156,"官方账号",accountLabel);
        start.Text=Localization.TextFor("正在检查…");start.Font=new Font(Font.FontFamily,12,FontStyle.Bold);
        PrimaryStyle(start);Put(this,start,24,300,392,50);
        Caption(this,hint,Localization.TextFor("启动时自动加载 Luma 增强功能"),12,355,416,24,9,false,true);hint.TextAlign=ContentAlignment.MiddleCenter;
        Link(provider,"",78,384,138);BindText("账号与模型",text=>provider.Text=text);Link(settings,"",226,384,136);BindText("启动设置",text=>settings.Text=text);
        var foot=new Label();BindText("关闭窗口后，Luma 将在系统托盘继续运行。",text=>foot.Text=text);Caption(this,foot,foot.Text,10,432,420,24,8.5f,false,true);foot.TextAlign=ContentAlignment.MiddleCenter;
        AcceptButton=start;start.TabIndex=0;provider.TabIndex=1;settings.TabIndex=2;more.TabIndex=3;
        settings.Click+=(_,_)=>Settings();
        AddMenu(optionsMenu,"运行诊断",async (_,_)=>await Diagnostics());
        var restore=AddMenu(optionsMenu,"恢复原界面",(_,_)=>Send("restore"));
        optionsMenu.Opening+=(_,_)=>restore.Enabled=CanRestore;
        optionsMenu.Items.Add(new ToolStripSeparator());
        AddMenu(optionsMenu,"检查更新",async (_,_)=>await CheckUpdates());
        AddMenu(optionsMenu,"关于与许可",(_,_)=>MessageBox.Show(this,string.Format(Localization.TextFor("{0}\nGPL-3.0-only · 许可全文见程序目录中的 LICENSE。"),Text),Localization.TextFor("关于 Codex Luma")));
        optionsMenu.Items.Add(new ToolStripSeparator());AddMenu(optionsMenu,"退出 Luma",(_,_)=>Quit());
        more.Click+=(_,_)=>optionsMenu.Show(more,new Point(more.Width,more.Height),ToolStripDropDownDirection.BelowLeft);
        FormClosed+=(_,_)=>optionsMenu.Dispose();
    }
    int profileRequest;
    async Task LoadAccount(){
        int request=++profileRequest;
        var profile=await Account.Read();
        if(request==profileRequest&&!IsDisposed&&!quitting)accountLabel.Text=profile.error?Localization.TextFor("暂时无法确认"):profile.signedIn?(Localization.TextFor("已登录 · ")+profile.plan).TrimEnd(' ','·'):Localization.TextFor("未登录");
    }
    void RenderState(){
        if(quitting||IsDisposed)return;
        try{
            var saved=Provider.Load();var active=managed?Provider.Load(true):null;
            savedRevision=saved?.Id??"";configured=saved?.Official==true||saved?.Ready==true;
            pending=managed&&savedRevision!=(active?.Id??"");
            modeLabel.Text=saved?.Official==true?Localization.TextFor("ChatGPT 账号"):configured?(saved?.DisplayName is {Length:>0} name?name:Localization.TextFor("第三方 API")):Localization.TextFor("未配置");
            modelLabel.Text=saved?.Official==true?Localization.TextFor("由 Codex 管理"):saved?.Model is {Length:>0} model?model:"—";
        }catch{configured=false;pending=false;modeLabel.Text=Localization.TextFor("配置无法读取");modelLabel.Text="—";}
        var state=LauncherState.Resolve(phase,configured,managed,pending);
        primaryAction=state.Action;heading.Text=Localization.TextFor(state.Title);start.Text=Localization.TextFor(state.Button);
        dot.ForeColor=SystemInformation.HighContrast?ForeColor:Ink(state.Action switch{LaunchAction.Restart or LaunchAction.Configure=>0xc27d16,LaunchAction.Retry=>0xd94350,_=>0x15966b});
        hint.Text=state.Action switch{
            LaunchAction.Inspect=>Localization.TextFor("退出客户端后可重新启动"),
            LaunchAction.Open=>Localization.TextFor("请从系统托盘的 Codex 图标返回原工作区"),LaunchAction.Restart=>Localization.TextFor("请先保存工作，确认后才会重启"),
            LaunchAction.Configure=>Localization.TextFor("第三方 API 无需登录 ChatGPT"),_=>Localization.TextFor("启动时自动加载 Luma 增强功能")};
        status.Text=pending?Localization.TextFor("下方为已保存的设置，重启后生效。"):phase=="ready"&&!configured?Localization.TextFor("选择第三方 API 或 ChatGPT 账号后启动。"):Localization.TextFor(detail);
    }
    void SendInspection(){
        if(worker.HasExited||quitting)return;
        try{worker.StandardInput.WriteLine("inspect");}catch(IOException){status.Text=Localization.TextFor("增强引擎已断开。");}
    }
    async Task Primary(){
        if(!CanAct)return;
        RenderState();
        if(primaryAction==LaunchAction.Inspect){SendInspection();return;}
        if(primaryAction==LaunchAction.Open){
            // Store activation can open a separate ChatGPT sign-in window.
            MessageBox.Show(this,Localization.TextFor("请在 Windows 任务栏右下角点击 Codex 客户端图标，返回原工作区。\n\n若未看到图标，请先点击向上箭头（∧）展开系统托盘。请勿选择 Luma 图标。\n\n如果窗口只是最小化，请直接点击任务栏上的 Codex 图标。"),
                Localization.TextFor("请从系统托盘打开 Codex"),MessageBoxButtons.OK,MessageBoxIcon.Information);
            return;
        }
        if(primaryAction==LaunchAction.Restart){await RestartDesktop();return;}
        Send("start");
    }
    async Task Diagnostics(){
        try{
            var state=await InspectRunning();RenderState();
            var window=state==null?"查询失败":state.pids.Length==0?"未检测到客户端窗口":state.hidden?"仅检测到隐藏窗口":"检测到可见窗口";
            var count=state==null?"未知":state.windowless.ToString();
            string Row(string name,string value)=>Localization.TextFor(name)+"　"+value;
            MessageBox.Show(this,string.Join("\n",
                Row("桌面入口",Localization.TextFor(state==null?"未找到":"已检测到")),
                Row("窗口状态",Localization.TextFor(window)),Row("无窗口进程",Localization.TextFor(count)),Row("增强引擎",Localization.TextFor(worker.HasExited?"已停止":"运行中")),
                Row("保存模式",modeLabel.Text),Row("配置状态",pending?Localization.TextFor("待重启"):heading.Text),
                "",status.Text,"",Localization.TextFor("详细连接检查请在工作区「账号与模型」中运行诊断。")),Localization.TextFor("运行诊断"));
        }catch{status.Text=Localization.TextFor("无法检查客户端，请确认商店版已安装。");}
    }
}
