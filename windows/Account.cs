using System.Diagnostics;
using System.Text.Json;

internal static class Account
{
    public const string DeviceUrl="https://auth.openai.com/codex/device";
    public record Profile(bool signedIn=false,string email="",string plan="",bool error=false);
    public static async Task<Profile> Read(string action="read",Action<string>? code=null,CancellationToken cancellation=default)
    {
        try {
            using var cli=Launcher.Engine("--account-"+action);
            using var limit=CancellationTokenSource.CreateLinkedTokenSource(cancellation);
            limit.CancelAfter(TimeSpan.FromSeconds(action=="login"?930:45));
            using var stop=limit.Token.Register(()=>{try{cli.Kill(true);}catch{}});
            while(await cli.StandardOutput.ReadLineAsync(limit.Token).ConfigureAwait(code!=null) is string line){
                using var doc=JsonDocument.Parse(line);
                if(doc.RootElement.TryGetProperty("code",out var value)){code?.Invoke(value.GetString()!);continue;}
                return doc.RootElement.Deserialize<Profile>()??new(error:true);
            }
        }catch{}
        return new(error:true);
    }
    public static bool Confirm(string text)=>MessageBox.Show(text,"Codex Luma",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
    public static Profile Login()
    {
        using var dialog=new Form{Text=Localization.TextFor("Codex Luma · ChatGPT 设备码登录"),Icon=Brand.App,StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(480,245),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false};
        var note=new Label{Text=Localization.TextFor("正在向官方客户端请求设备码…"),AutoSize=false};note.SetBounds(20,16,440,44);
        var value=new TextBox{ReadOnly=true,TextAlign=HorizontalAlignment.Center,Font=new Font(FontFamily.GenericMonospace,18,FontStyle.Bold)};value.SetBounds(20,63,316,44);
        Button Add(string text,int x,int y,int w,Action click){var b=new Button{Text=text,Enabled=false};b.SetBounds(x,y,w,36);b.Click+=(_,_)=>{try{click();}catch{note.Text=Localization.TextFor("操作失败，请重试。");}};dialog.Controls.Add(b);return b;}
        var copy=Add(Localization.TextFor("复制设备码"),346,63,114,()=>Clipboard.SetText(value.Text));
        var open=Add(Localization.TextFor("打开官方授权页面"),20,117,213,()=>Process.Start(new ProcessStartInfo(DeviceUrl){UseShellExecute=true}));
        var both=Add(Localization.TextFor("复制地址和设备码"),244,117,216,()=>Clipboard.SetText(Localization.TextFor("请仅授权自己发起的 Windows 设备登录。\n")+DeviceUrl+"\n"+value.Text));
        Add(Localization.TextFor("取消"),346,188,114,dialog.Close).Enabled=true;
        dialog.Controls.AddRange([note,value]);
        using var cancel=new CancellationTokenSource();Profile result=new(error:true);
        dialog.FormClosing+=(_,_)=>cancel.Cancel();
        dialog.Shown+=async (_,_)=>{
            result=await Read("login",s=>{if(dialog.IsDisposed)return;value.Text=s;copy.Enabled=both.Enabled=open.Enabled=true;note.Text=Localization.TextFor("仅在官方页面输入本次设备码。请确认授权设备是这台电脑，勿将设备码交给他人。");},cancel.Token);
            if(!dialog.IsDisposed)dialog.Close();
        };
        dialog.ShowDialog();return result;
    }
}
