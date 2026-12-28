using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

internal record Provider(string Id, string Url, string Key, string Model, string[]? Ids=null, bool Official=false, string DisplayName="")
{
    internal bool Ready=>Key.Length>0&&Model.Length>0&&Url.Length>0;
    internal string[] ModelsAvailable => Ids ?? (Model==""?[]:[Model]);
    internal static readonly string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Codex Luma Preview07");
    static string Current => Path.Combine(Folder,"connection.dat");
    public static Provider? Load(bool active=false)
    {
        var path=active?Path.Combine(Folder,"active.dat"):Current;
        if (!File.Exists(path)) return null;
        byte[] data = ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.CurrentUser);
        try { return JsonSerializer.Deserialize<Provider>(data) ?? throw new InvalidDataException(); }
        finally { CryptographicOperations.ZeroMemory(data); }
    }
    public bool TrySave(string? expected)
    {
        using var gate=new Mutex(false,@"Local\CodexLuma.Preview07.Save");
        if(!gate.WaitOne(3000))return false;
        try {
            if(expected!=null&&(Load()?.Id??"")!=expected)return false;
            Save();return true;
        } finally {gate.ReleaseMutex();}
    }
    void Save()
    {
        Directory.CreateDirectory(Folder);
        byte[] data = JsonSerializer.SerializeToUtf8Bytes(this);
        string tmp = Path.Combine(Folder,Guid.NewGuid().ToString("N")+".tmp");
        try {
            File.WriteAllBytes(tmp, ProtectedData.Protect(data,null,DataProtectionScope.CurrentUser));
            File.Move(tmp,Current,true);
        } finally { CryptographicOperations.ZeroMemory(data); File.Delete(tmp); }
    }
    public static string Endpoint(string text)
    {
        var uri = new Uri(text.Trim(),UriKind.Absolute);
        if (uri.Scheme!="https" || uri.UserInfo!="" || uri.Query!="" || uri.Fragment!="" || uri.Host=="") throw new UriFormatException();
        return uri.AbsoluteUri.TrimEnd('/');
    }
    public static async Task<string[]> Models(string url,string key)
    {
        if(!Regex.IsMatch(key,@"\A[A-Za-z0-9._~+/=:-]+\z")) throw new FormatException();
        using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect=false }) { Timeout=TimeSpan.FromSeconds(12),MaxResponseContentBufferSize=4194304 };
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer",key);
        using var response=await http.GetAsync(Endpoint(url)+"/models");
        response.EnsureSuccessStatusCode();
        using var data=JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync());
        return data.RootElement.GetProperty("data").EnumerateArray().Select(item=>item.GetProperty("id").GetString()??"")
            .Where(id=>Regex.IsMatch(id,@"\A[a-zA-Z0-9_./:-]{1,160}\z")).Distinct().Order().ToArray();
    }
}

internal sealed class ProviderForm : Form
{
    internal string? SavedId { get; private set; }
    internal bool SignedInNow { get; private set; }
    public ProviderForm(Provider? saved, bool starting, bool replaceUnreadable=false)
    {
        SuspendLayout();
        Icon=Brand.App; Text=Localization.TextFor("Codex Luma · 账号与模型");
        StartPosition=FormStartPosition.CenterParent; FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=MinimizeBox=false; AutoScaleMode=AutoScaleMode.Dpi;AutoScaleDimensions=new SizeF(96,96);
        Font=new Font("Microsoft YaHei UI",9);ClientSize=new Size(506,572);
        bool dark=Launcher.Dark;
        if(!SystemInformation.HighContrast){
            BackColor=Launcher.Ink(dark?0x181a21:0xf5f6fa);
            ForeColor=Launcher.Ink(dark?0xf4f5fa:0x1a2032);
        }
        var proxy=new RadioButton{Text=Localization.TextFor("第三方 API · 服务商计费"),Checked=saved?.Official!=true};
        var official=new RadioButton{Text=Localization.TextFor("ChatGPT 账号 · 订阅额度"),Checked=saved?.Official==true};
        var profile=new Label{Text=Localization.TextFor("正在查询官方账号…"),AutoEllipsis=true,UseMnemonic=false};
        var login=new Button{Text=Localization.TextFor("查询中…"),Enabled=false};
        Account.Profile account=new();
        var apiName=new TextBox { Text=saved?.DisplayName??"",MaxLength=64,AccessibleName=Localization.TextFor("API 名称（可选）") };
        var url=new TextBox { Text=saved?.Url??"",PlaceholderText=Localization.TextFor("https://服务地址/v1") };
        var key=new TextBox { UseSystemPasswordChar=true,PlaceholderText=saved?.Ready==true?Localization.TextFor("留空沿用当前地址的密钥"):Localization.TextFor("填写第三方 API Key") };
        var model=new ComboBox { DropDownStyle=ComboBoxStyle.DropDownList };
        var fetch=new Button { Text=Localization.TextFor("获取模型") };
        var save=new Button { Text=starting?Localization.TextFor("保存并启动"):Localization.TextFor("保存配置"),Enabled=false };
        var native=new Button { Text=starting?Localization.TextFor("原配置（可能登录）"):Localization.TextFor("清除第三方配置") };
        var note=new Label { Text=Localization.TextFor("仅向所填地址请求模型列表。密钥由当前 Windows 用户加密保存，仅通过 Luma 启动时加载。") };
        void Add(Control c,int x,int y,int w,int h){c.SetBounds(x,y,w,h);Controls.Add(c);}
        Add(new Label{Text=Localization.TextFor("主对话方式"),Font=new Font(Font.FontFamily,13,FontStyle.Bold)},20,14,460,32);
        Add(proxy,20,50,231,32);Add(official,256,50,230,32);
        Add(new Label { Text=Localization.TextFor("兼容 OpenAI Responses 的 HTTPS 地址") },20,95,460,22);
        Add(url,20,121,465,28);var keyLabel=new Label();Add(keyLabel,20,159,460,22);
        Add(key,20,184,465,28);Add(new Label {Text=Localization.TextFor("默认模型")},20,223,460,22);
        Add(model,20,249,337,28);Add(fetch,365,245,120,34);
        Add(new Label{Text=apiName.AccessibleName},20,292,172,28);Add(apiName,196,288,289,28);
        Add(note,20,334,465,65);
        Add(profile,20,410,318,32);Add(login,345,402,141,35);
        Add(new Label{Text=Localization.TextFor("登录或退出官方账号不会自动切换主对话方式。"),ForeColor=dark?Launcher.Ink(0xb5bbca):SystemColors.GrayText},20,450,460,42);
        var cancel=new Button{Text=Localization.TextFor("取消"),DialogResult=DialogResult.Cancel};Add(cancel,211,514,102,36);CancelButton=cancel;
        Add(native,20,514,147,36);Add(save,323,514,162,36);
        Launcher.PrimaryStyle(save);
        native.Visible=starting||saved?.Ready==true||replaceUnreadable;
        if(dark){
            foreach(Control c in Controls){
                if(c==save||c is Label||c is RadioButton)continue;
                c.BackColor=Launcher.Ink(0x323649);c.ForeColor=ForeColor;
                if(c is Button button)button.FlatStyle=FlatStyle.Flat;
            }
        }
        ResumeLayout(true);
        bool querying=true;
        string selectedKey="",address="";
        string[] models=[];
        void RefreshMode(){
            bool api=proxy.Checked;
            apiName.Enabled=url.Enabled=key.Enabled=model.Enabled=fetch.Enabled=api;
            save.Enabled=api?model.SelectedItem!=null:account.signedIn;
            note.Text=api?Localization.TextFor("第三方 API 无需登录。更改连接后请重新获取模型。密钥仅在本机加密保存。"):
                account.signedIn?Localization.TextFor("使用官方订阅额度。已保存的第三方配置将保留。"):Localization.TextFor("请先登录 ChatGPT，再保存官方账号模式。");
        }
        void ShowProfile(Account.Profile value){
            account=value;querying=false;login.Enabled=proxy.Enabled;
            profile.Text=value.error?Localization.TextFor("无法确认官方账号"):value.signedIn?string.Format(Localization.TextFor("官方账号已登录 · {0}  {1}"),value.email,value.plan):Localization.TextFor("未登录 ChatGPT");
            login.Text=value.error?Localization.TextFor("重新查询"):value.signedIn?Localization.TextFor("退出登录"):Localization.TextFor("登录 ChatGPT");
            if(official.Checked)RefreshMode();
        }
        if(saved?.Ready==true){
            models=saved.ModelsAvailable;address=saved.Url;selectedKey=saved.Key;
            model.Items.AddRange(models);model.SelectedItem=saved.Model;
        }
        proxy.CheckedChanged+=(_,_)=>RefreshMode();official.CheckedChanged+=(_,_)=>RefreshMode();RefreshMode();
        Shown+=async (_,_)=>{var value=await Account.Read();if(!IsDisposed)ShowProfile(value);};
        login.Click+=async (_,_)=>{
            if(account.signedIn&&!Account.Confirm(Localization.TextFor("退出本机 Codex 的 ChatGPT 账号？主对话模式不会改变。")))return;
            login.Enabled=save.Enabled=proxy.Enabled=official.Enabled=fetch.Enabled=native.Enabled=false;
            bool loggingIn=!account.error&&!account.signedIn;
            var value=account.error?await Account.Read():account.signedIn?await Account.Read("logout"):Account.Login();
            if(IsDisposed)return;
            SignedInNow=loggingIn&&value.signedIn;
            native.Enabled=proxy.Enabled=official.Enabled=true;ShowProfile(value);RefreshMode();
        };
        void KeyHint(){
            bool reusable=false;
            if(saved?.Ready==true)try{reusable=Provider.Endpoint(url.Text)==saved.Url;}catch(UriFormatException){}
            keyLabel.Text=reusable?Localization.TextFor("API Key  ·  留空沿用当前地址已保存的密钥"):Localization.TextFor("API Key  ·  请填写此地址的密钥");
        }
        KeyHint();
        void ResetList(){selectedKey="";model.Items.Clear();save.Enabled=false;KeyHint();}
        url.TextChanged+=(_,_)=>ResetList();key.TextChanged+=(_,_)=>ResetList();
        fetch.Click+=async (_,_)=>{
            ResetList();login.Enabled=proxy.Enabled=official.Enabled=fetch.Enabled=native.Enabled=url.Enabled=key.Enabled=false;
            note.Text=Localization.TextFor("正在请求模型列表…");
            try {
                address=Provider.Endpoint(url.Text);
                selectedKey=key.Text.Trim();
                if(selectedKey==""&&address==saved?.Url)selectedKey=saved.Key;
                var ids=await Provider.Models(address,selectedKey);
                if(IsDisposed)return;
                if(ids.Length==0){note.Text=Localization.TextFor("服务没有返回可用模型。");return;}
                models=ids;model.Items.AddRange(ids);model.SelectedIndex=Math.Max(0,Array.IndexOf(ids,saved?.Model));
                save.Enabled=true;note.Text=Localization.TextFor("已获取模型列表。请选择默认模型，保存后通过 Luma 启动。不修改 Codex 全局配置。");
            } catch(UriFormatException){note.Text=Localization.TextFor("请填写不含凭据、查询参数或片段的 HTTPS 地址。");}
            catch(FormatException){note.Text=Localization.TextFor("请填写有效的 API Key，切换地址后需重新填写。");}
            catch(HttpRequestException ex){note.Text=ex.StatusCode is {} s?string.Format(Localization.TextFor("获取模型失败（HTTP {0}），请检查服务地址和密钥。"),(int)s):Localization.TextFor("网络或证书错误，无法获取模型。");}
            catch{note.Text=Localization.TextFor("请求超时或模型列表格式不兼容。");}
            finally{if(!IsDisposed){login.Enabled=!querying;proxy.Enabled=official.Enabled=fetch.Enabled=native.Enabled=url.Enabled=key.Enabled=true;}}
        };
        void Persist(Provider provider){
            try{
                if(!provider.TrySave(replaceUnreadable?null:saved?.Id??"")){note.Text=Localization.TextFor("配置已变化，请关闭后重试。");return;}
                SavedId=provider.Id;DialogResult=DialogResult.OK;
            }
            catch{note.Text=Localization.TextFor("无法加密保存连接，请检查当前用户的本地应用数据目录。");}
        }
        save.Click+=(_,_)=>{
            if(official.Checked&&account.signedIn){
                var current=saved??new Provider("","","","");
                Persist(current with {Official=true,Id=current.Official?current.Id:Guid.NewGuid().ToString("N")});
            }else if(proxy.Checked&&model.SelectedItem is string id){
                var same=saved!=null&&!saved.Official&&saved.Url==address&&saved.Key==selectedKey&&saved.Model==id;
                Persist(new(same?saved!.Id:Guid.NewGuid().ToString("N"),address,selectedKey,id,models,DisplayName:apiName.Text.Trim()));
            }
        };
        native.Click+=(_,_)=>{
            if(starting){
                if(MessageBox.Show(this,Localization.TextFor("这次将不加载第三方 API，可能出现 ChatGPT 登录页。要使用第三方 API，请选“否”并完成“保存并启动”。是否继续使用原有配置？"),Localization.TextFor("确认启动方式"),MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                    DialogResult=DialogResult.Retry;
                return;
            }
            if(saved?.Id.Length>0&&MessageBox.Show(this,Localization.TextFor("将清除已保存的第三方连接，是否继续？"),Localization.TextFor("切换连接"),MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            Persist(saved?.Official==true?new(saved.Id,"","","",Official:true):new("","","",""));
        };
    }
}
