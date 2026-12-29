using System.Diagnostics;
using System.Text;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        if (Environment.GetEnvironmentVariable("LUMA_LAUNCH") is string ticket) return Bridge.Run(args,ticket);
        if (args is ["--window-state",var number]&&int.TryParse(number,out int pid)&&pid>0){
            try{Console.WriteLine(DesktopQuit.WindowState(pid));return 0;}catch{return 1;}
        }
        if (args is ["--panel"]) return Panel.Run();
        if (args is ["--check-alias", var aliasId]) return StoreAlias.Check(aliasId);
        if (args is ["--activate", var appId, var port]) return Activation.Run(appId, port);
        if (args is ["--self-test"]) {
            using var test = Launcher.Engine("--self-test");
            return test.WaitForExit(15000) ? test.ExitCode : 1;
        }
        using var guard = new Mutex(true, @"Local\CodexLuma.Windows", out bool first);
        if (!first) { MessageBox.Show(Localization.TextFor("Codex Luma 已在系统托盘运行。"), "Codex Luma"); return 0; }
        ApplicationConfiguration.Initialize();
        ImportPreviousConnection();
        var launcher = new Launcher(args is ["--tray"]);
        Application.Run(launcher);
        // Inno Setup checks AppMutex before it opens the wizard.
        guard.Dispose();
        launcher.RunPendingInstaller();
        return 0;
    }
    static void ImportPreviousConnection()
    {
        var previous=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Codex Luma Preview06","connection.dat");
        var destination=Path.Combine(Provider.Folder,"connection.dat");
        if(File.Exists(destination)||!File.Exists(previous))return;
        if(!Account.Confirm(Localization.TextFor("检测到 preview06 的连接。将加密副本导入当前版本？原连接不会修改。选否可单独配置。")))return;
        try{Directory.CreateDirectory(Provider.Folder);File.Copy(previous,destination,false);}
        catch{MessageBox.Show(Localization.TextFor("导入失败，未覆盖已有连接。请检查目录权限。"));}
    }
}

sealed partial class Launcher : Form
{
    readonly Label status=new();
    readonly Button start=new(),provider=new();
    readonly NotifyIcon tray = new() { Text = "Codex Luma", Icon = Brand.Tray };
    readonly Process worker;
    bool quitting;

    internal static Process Engine(string argument)
    {
        string root = Path.Combine(AppContext.BaseDirectory, "engine");
        var info = new ProcessStartInfo(Path.Combine(root, "node.exe")) {
            WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true,
            StandardInputEncoding = new UTF8Encoding(false), StandardOutputEncoding = Encoding.UTF8
        };
        info.ArgumentList.Add("worker.mjs");
        info.ArgumentList.Add(argument);
        info.Environment.Remove("NODE_OPTIONS");
        info.Environment.Remove("NODE_PATH");
        info.Environment["LUMA_UI_LANGUAGE"]=Localization.SystemLanguage;
        return Process.Start(info) ?? throw new InvalidOperationException(Localization.TextFor("无法启动增强引擎"));
    }

    public Launcher(bool background)
    {
        Text = $"Codex Luma · Windows v{typeof(Launcher).Assembly.GetName().Version!.ToString(3)}";
        Icon=Brand.App;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        SuspendLayout();
        BuildDashboard();
        ResumeLayout(true);
        var menu = new ContextMenuStrip();
        AddMenu(menu,"打开 Luma", (_,_) => Reveal());
        SetupHelper(menu);
        AddMenu(menu,"退出 Luma", (_,_) => Quit());
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += (_,_) => Reveal();
        tray.Visible = true;
        start.Enabled = provider.Enabled = false;
        worker = Engine("--run");
        start.Click += async (_,_) => await Primary();
        provider.Click += (_,_)=>{
            if(!CanAct)return;
            Configure(false);
        };
        Activated+=(_,_)=>{RefreshLanguage();if(CanAct)RenderState();};
        Shown += async (_,_) => {
            if(background)Hide();
            _ = ScheduleUpdates();
            _ = LoadAccount();
            while (await worker.StandardOutput.ReadLineAsync() is string line) {
                if(line.StartsWith("ui:managed:")&&int.TryParse(line[11..],out var pid)&&pid>0){managedPid=pid;continue;}
                if(line=="ui:unmanaged"){managedPid=0;continue;}
                if(line=="ui:settings"){Settings();continue;}
                if(line=="ui:update"){_ = CheckUpdates();continue;}
                if(line=="ui:profile"){RenderState();_ = LoadAccount();continue;}
                if(line=="ui:restart"){_ = RestartDesktop();continue;}
                if (line.StartsWith("progress:", StringComparison.Ordinal)) {
                    status.Text = Localization.TextFor(line[9..]);
                    continue;
                }
                var parts=line.Split(':',2);
                phase=parts.Length==2&&parts[0] is "enabled" or "reader" or "waiting" or "reconnecting" or "ready" or "external" or "hidden" or "recovery" or "restored"?parts[0]:"error";
                detail=phase=="error"?line:parts[1];
                RenderState();
                start.Enabled = provider.Enabled = !quitting;
            }
            await worker.WaitForExitAsync();
            if (!quitting) {
                heading.Text=Localization.TextFor("增强引擎已停止");start.Text=Localization.TextFor("请重新打开 Luma");
                status.Text = Localization.TextFor("增强引擎已停止，请退出并重新打开 Luma。");
                start.Enabled = provider.Enabled = false;
            } else Close();
        };
        FormClosing += (_,e) => {
            if (e.CloseReason == CloseReason.UserClosing && !quitting) { e.Cancel = true; Hide(); }
        };
        FormClosed += (_,_) => { updateLifetime.Cancel(); tray.Dispose(); worker.Dispose(); };
    }
    void Reveal() { Show(); WindowState = FormWindowState.Normal; Activate(); }
    DialogResult Configure(bool starting)
    {
        managing=true;
        try{
            Provider? saved=null;bool replaceUnreadable=false;
            try {saved=Provider.Load();}
            catch {
                if(MessageBox.Show(this,Localization.TextFor("无法解密已保存的连接。是否覆盖无法读取的连接并重新配置？"),Localization.TextFor("账号与模型"),MessageBoxButtons.YesNo)!=DialogResult.Yes)return DialogResult.Cancel;
                replaceUnreadable=true;
            }
            using var form=new ProviderForm(saved,starting,replaceUnreadable:replaceUnreadable);
            var before=savedRevision;
            var result=form.ShowDialog(this);
            if(!starting&&!switching&&managed&&Panel.AskRestart&&(form.SignedInNow||result==DialogResult.OK&&before!=form.SavedId))
                BeginInvoke(new Action(async ()=>await RestartDesktop()));
            return result;
        }finally{managing=false;RenderState();RefreshAccount();_ = LoadAccount();}
    }
    void Send(string action)
    {
        if (!CanAct || worker.HasExited) return;
        if(action=="start"){
            try {
                var connection=configured?Provider.Load():null;
                if(connection==null||connection.Id==""){
                    var choice=Configure(true);
                    if(choice==DialogResult.Retry)action="start-native";
                    else if(choice!=DialogResult.OK)return;
                    else connection=Provider.Load();
                }
                if(action!="start-native"){
                    if(connection==null||!Guid.TryParseExact(connection.Id,"N",out _))throw new InvalidDataException();
                    if(!connection.Official&&(
                       string.IsNullOrWhiteSpace(connection.Key)||string.IsNullOrWhiteSpace(connection.Model)||
                       Provider.Endpoint(connection.Url)!=connection.Url))throw new InvalidDataException();
                    if(connection.Official)action="start-chatgpt:"+connection.Id;
                    else action="start:"+connection.Id;
                }
            } catch {status.Text=Localization.TextFor("无法读取第三方连接，请在「账号与模型」中重新配置。");return;}
        }
        start.Enabled = provider.Enabled = false;
        heading.Text=start.Text=action=="restore"?Localization.TextFor("正在恢复…"):Localization.TextFor("正在启动…");
        status.Text = action.StartsWith("start-chatgpt:",StringComparison.Ordinal)?Localization.TextFor("正在使用 ChatGPT 账号启动…"):action.StartsWith("start:",StringComparison.Ordinal)?Localization.TextFor("正在通过第三方 API 启动 Codex…"):
            action=="start-native"?Localization.TextFor("正在使用原有配置启动，未加载第三方 API。"):Localization.TextFor("正在处理…");
        try { worker.StandardInput.WriteLine(action); } catch (IOException) { status.Text = Localization.TextFor("增强引擎已断开"); }
    }
    void Quit()
    {
        if (quitting) return;
        quitting = true;
        updateLifetime.Cancel();
        tray.Visible = false;
        if (worker.HasExited) Close(); else worker.StandardInput.Close();
    }
}
