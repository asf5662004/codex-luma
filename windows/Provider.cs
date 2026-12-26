using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

internal record Provider(string Id, string Url, string Key, string Model, string[]? Ids=null, bool Official=false)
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
    public ProviderForm(Provider? saved, bool starting, bool switchToApi=false, bool replaceUnreadable=false)
    {
        Icon=Brand.App; Text="Codex Luma · 账号与模型";
        StartPosition=FormStartPosition.CenterParent; FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=MinimizeBox=false; ClientSize=new Size(506,398);
        var url=new TextBox { Text=saved?.Url??"",PlaceholderText="https://服务地址/v1" };
        var key=new TextBox { UseSystemPasswordChar=true,PlaceholderText=saved?.Ready==true?"留空沿用当前地址的密钥":"填写第三方 API Key" };
        var model=new ComboBox { DropDownStyle=ComboBoxStyle.DropDownList };
        var fetch=new Button { Text="获取模型" };
        var save=new Button { Text=starting?"保存并启动":"保存第三方 API",Enabled=false };
        var native=new Button { Text=starting?"原配置（可能登录）":"使用原有配置" };
        var note=new Label { Text="仅向所填地址请求模型列表。密钥由当前 Windows 用户加密保存，仅通过 Luma 启动时加载。" };
        void Add(Control c,int x,int y,int w,int h){c.SetBounds(x,y,w,h);Controls.Add(c);}
        Add(new Label { Text="第三方 API",Font=new Font(Font.FontFamily,14,FontStyle.Bold)},20,16,460,36);
        Add(new Label { Text="兼容 OpenAI Responses 的 HTTPS 地址" },20,62,460,22);
        Add(url,20,87,465,28);Add(new Label {Text="API Key"},20,125,460,22);
        Add(key,20,150,465,28);Add(new Label {Text="默认模型"},20,189,460,22);
        Add(model,20,215,337,28);Add(fetch,365,211,120,34);Add(note,20,258,465,65);
        native.Visible=!switchToApi;Add(native,20,341,147,36);Add(save,323,341,162,36);
        string selectedKey="",address="";
        string[] models=[];
        void ResetList(){selectedKey="";model.Items.Clear();save.Enabled=false;}
        url.TextChanged+=(_,_)=>ResetList();key.TextChanged+=(_,_)=>ResetList();
        fetch.Click+=async (_,_)=>{
            ResetList();fetch.Enabled=native.Enabled=url.Enabled=key.Enabled=false;
            note.Text="正在请求模型列表…";
            try {
                address=Provider.Endpoint(url.Text);
                selectedKey=key.Text.Trim();
                if(selectedKey==""&&address==saved?.Url)selectedKey=saved.Key;
                var ids=await Provider.Models(address,selectedKey);
                if(IsDisposed)return;
                if(ids.Length==0){note.Text="服务没有返回可用模型。";return;}
                models=ids;model.Items.AddRange(ids);model.SelectedIndex=Math.Max(0,Array.IndexOf(ids,saved?.Model));
                save.Enabled=true;note.Text="已获取模型列表。请选择默认模型，保存后通过 Luma 启动。不修改 Codex 全局配置。";
            } catch(UriFormatException){note.Text="请填写不含凭据、查询参数或片段的 HTTPS 地址。";}
            catch(FormatException){note.Text="请填写有效的 API Key，切换地址后需重新填写。";}
            catch(HttpRequestException ex){note.Text=ex.StatusCode is {} s?$"获取模型失败（HTTP {(int)s}），请检查服务地址和密钥。":"网络或证书错误，无法获取模型。";}
            catch{note.Text="请求超时或模型列表格式不兼容。";}
            finally{if(!IsDisposed)fetch.Enabled=native.Enabled=url.Enabled=key.Enabled=true;}
        };
        void Persist(Provider provider){
            try{if(provider.TrySave(replaceUnreadable?null:saved?.Id??""))DialogResult=DialogResult.OK;else note.Text="配置已变化，请关闭后重试。";}
            catch{note.Text="无法加密保存连接，请检查当前用户的本地应用数据目录。";}
        }
        save.Click+=(_,_)=>{if(model.SelectedItem is string id)Persist(new(Guid.NewGuid().ToString("N"),address,selectedKey,id,models,!switchToApi&&!starting&&saved?.Official==true));};
        native.Click+=(_,_)=>{
            if(starting){
                if(MessageBox.Show(this,"这次将不加载第三方 API，可能出现 ChatGPT 登录页。要使用第三方 API，请选“否”并完成“保存并启动”。是否继续使用原有配置？","确认启动方式",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                    DialogResult=DialogResult.Retry;
                return;
            }
            if(saved?.Id.Length>0&&MessageBox.Show(this,"切换到原有配置将移除 Luma 保存的第三方连接，是否继续？","切换连接",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
            Persist(new("","","",""));
        };
    }
}
