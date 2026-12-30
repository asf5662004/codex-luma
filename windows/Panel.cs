using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

// Single request over redirected pipes. No secrets in arguments or returned state.
internal static class Panel
{
    // Independent of the connection revision and the tray's startup preferences.
    static string SkipPrompt=>Path.Combine(Provider.Folder,"skip-restart-prompt");
    internal static bool AskRestart=>!File.Exists(SkipPrompt);
    static object State(Provider p) => new {
        askRestart=AskRestart,
        version=p.Id,displayName=p.DisplayName,url=p.Url,model=p.Model,ids=p.ModelsAvailable,
        saved=p.Ready,ready=p.Ready,mainMode=p.Official?"chatgpt":p.Ready?"proxy":"native"
    };
    public static int Run()
    {
        if(!Console.IsInputRedirected||!Console.IsOutputRedirected)return 64;
        using var input=new StreamReader(Console.OpenStandardInput(),Encoding.UTF8);
        using var output=new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false));
        object result;
        try {
            using var json=JsonDocument.Parse(input.ReadLine()??"");
            result=Handle(json.RootElement).GetAwaiter().GetResult();
        } catch(HttpRequestException ex){result=new {error=ex.StatusCode is {} code?string.Format(Localization.TextFor("第三方服务请求失败（HTTP {0}）。"),(int)code):Localization.TextFor("网络或证书错误，请检查服务地址。")};}
        catch(TaskCanceledException){result=new {error=Localization.TextFor("第三方服务请求超时。")};}
        catch(FormatException){result=new {error=Localization.TextFor("请检查 HTTPS 地址和密钥，更换地址后须重新输入密钥。")};}
        catch{result=new {error=Localization.TextFor("无法读取连接或服务响应，请检查配置与 Responses 接口。")};}
        output.WriteLine(JsonSerializer.Serialize(result));return 0;
    }
    internal static async Task<object> Handle(JsonElement request)
    {
        string Field(string name)=>request.TryGetProperty(name,out var v)?v.GetString()??"":"";
        var kind=Field("kind");
        if(kind=="restartPreference"){
            var enabled=request.GetProperty("enabled").GetBoolean();
            Directory.CreateDirectory(Provider.Folder);
            if(enabled)File.Delete(SkipPrompt);else File.WriteAllText(SkipPrompt,"disabled");
            return new {askRestart=AskRestart};
        }
        if(kind=="profile")return new {profile=await Account.Read()};
        var saved=Provider.Load()??new Provider("","","","");
        if(kind=="diagnose"){
            var active=Provider.Load(active:true);
            return new {saved=State(saved),active=active==null?null:State(active)};
        }
        if(kind=="state")return new {state=State(saved)};
        if(kind=="quota"){
            if(!saved.Ready||Field("version")!=saved.Id)return new {code="changed"};
            var target=new Uri(Provider.Endpoint(Field("endpoint")));
            if(target.AbsolutePath!="/luma/v1/quota")return new {code="invalid"};
            var origin=new Uri(Provider.Endpoint(saved.Url)).GetLeftPart(UriPartial.Authority);
            if(!string.Equals(origin,target.GetLeftPart(UriPartial.Authority),StringComparison.OrdinalIgnoreCase)){
                var file=Path.Combine(Provider.Folder,"quota-consent.dat");
                var grant=Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(saved.Id+"\n"+target.AbsoluteUri)));
                if(!File.Exists(file)||File.ReadAllText(file)!=grant){
                    if(!request.TryGetProperty("confirm",out var allow)||allow.ValueKind!=JsonValueKind.True)return new {code="confirm"};
                    if(!Account.Confirm(string.Format(Localization.TextFor("允许将 {0} 的 API Key 用于以下额度服务？\n{1}\n仅在你信任该服务时允许。"),origin,target.AbsoluteUri)))return new {code="cancelled"};
                    File.WriteAllText(file,grant);
                }
            }
            if(Provider.Load()?.Id!=saved.Id)return new {code="changed"};
            using var client=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}){Timeout=TimeSpan.FromSeconds(9),MaxResponseContentBufferSize=4194304};
            using var health=await client.GetAsync(new Uri(target,"health"));
            if(!health.IsSuccessStatusCode)return new {code=(int)health.StatusCode switch {429=>"limited",404=>"unsupported",_=>"unavailable"}};
            using var probe=JsonDocument.Parse(await health.Content.ReadAsByteArrayAsync());
            var info=probe.RootElement;
            if(!info.TryGetProperty("service",out var service)||service.GetString()!="cpa-quota-api"||
               !info.TryGetProperty("version",out var version)||version.GetString()!="1"||
               !info.TryGetProperty("status",out var status)||status.GetString()!="ok")return new {code="unsupported"};
            if(Provider.Load()?.Id!=saved.Id)return new {code="changed"};
            client.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",saved.Key);
            var resource=Field("resource");
            if(resource!=""){
                var account=Field("account");
                if(resource is not ("history" or "resets")||!System.Text.RegularExpressions.Regex.IsMatch(account,@"\A[a-zA-Z0-9_-]{1,96}\z")||
                   !request.TryGetProperty("since",out var sinceValue)||!sinceValue.TryGetInt64(out var since)||since<=0)return new {code="invalid"};
                target=new Uri(target.GetLeftPart(UriPartial.Path)+"/"+resource+"?accountId="+Uri.EscapeDataString(account)+"&since="+since+"&limit=5000");
            }
            if(resource==""&&request.TryGetProperty("resetAt",out var stamp)&&stamp.TryGetInt64(out var resetAt)&&
               DateTimeOffset.UtcNow.ToUnixTimeSeconds()-resetAt is >=0 and <=300)
                client.DefaultRequestHeaders.Add("X-Luma-Reset-At",resetAt.ToString(System.Globalization.CultureInfo.InvariantCulture));
            using var resp=await client.GetAsync(target);
            if((int)resp.StatusCode==429&&resp.Headers.RetryAfter is {} wait){
                var delay=wait.Delta??(wait.Date-DateTimeOffset.UtcNow);
                if(delay.HasValue)return new {code="limited",retry=delay.Value.TotalMilliseconds};
            }
            if(!resp.IsSuccessStatusCode)return new {code=(int)resp.StatusCode switch {401 or 403=>"auth",429=>"limited",404=>"unsupported",_=>"unavailable"}};
            using var body=JsonDocument.Parse(await resp.Content.ReadAsByteArrayAsync());
            if(body.RootElement.TryGetProperty("accounts",out var accounts)&&accounts.ValueKind==JsonValueKind.Array){
                foreach(var account in accounts.EnumerateArray())
                    foreach(var field in new[]{"name","email"})
                        if(account.TryGetProperty(field,out var label)&&label.ValueKind==JsonValueKind.String&&label.GetString()!.Contains(saved.Key))return new {code="unsupported"};
            }
            return new {data=body.RootElement.Clone()};
        }
        if(Field("version")!=saved.Id)return new {error=Localization.TextFor("配置已变化，请恢复原界面并重新启用增强后重试。")};
        if(kind is "copy" or "reveal"){
            var secret=Field("key");
            if(secret==""&&saved.Ready&&Provider.Endpoint(Field("url"))==saved.Url)secret=saved.Key;
            if(secret==""||!Account.Confirm(kind=="copy"?Localization.TextFor("将密钥复制到 Windows 剪贴板？请注意剪贴板历史和同步。"):Localization.TextFor("在当前面板显示密钥？请确认无人旁观或录屏。")))return new {notice=Localization.TextFor("已取消。")};
            if(kind=="copy"){Clipboard.SetText(secret);return new {notice=Localization.TextFor("已复制密钥。")};}
            return new {revealed=secret};
        }
        if(kind is "login" or "logout"){
            if(!Account.Confirm(kind=="login"?Localization.TextFor("在这台电脑上发起官方设备码登录？不会更改第三方 API。"):Localization.TextFor("退出本机 Codex 的 ChatGPT 账号？第三方 API 会保留。")))return new {notice=Localization.TextFor("已取消。")};
            var profile=kind=="login"?Account.Login():await Account.Read("logout").ConfigureAwait(false);
            if(profile.error||profile.signedIn!=(kind=="login"))return new {error=Localization.TextFor("授权已取消或未完成，请检查官方客户端。")};
            return new {state=State(saved),profile,restart=kind=="login"&&AskRestart,notice=kind=="login"?Localization.TextFor("已登录，主对话模式保持不变。重启客户端可同步账号。"):Localization.TextFor("已退出登录。模式未更改，请选择第三方 API 或重新登录后启动。")};
        }
        if(kind is "chatgpt" or "proxy"){
            if(kind=="chatgpt"&&!(await Account.Read()).signedIn)return new {error=Localization.TextFor("请先完成 ChatGPT 设备码登录。")};
            if(kind=="proxy"&&!saved.Ready)return new {error=Localization.TextFor("请先保存第三方 API。")};
            var next=saved with {Id=Guid.NewGuid().ToString("N"),Official=kind=="chatgpt"};
            if(!next.TrySave(saved.Id))return new {error=Localization.TextFor("配置已变化，未覆盖。")};
            return new {state=State(next),restart=true,notice=Localization.TextFor("已保存主对话模式，重启桌面客户端后生效。")};
        }
        var model=Field("model");
        if(kind=="diagnoseTest"){
            if(!saved.Ready||saved.Official)return new {error=Localization.TextFor("主对话未使用第三方 API。")};
            kind="test";model=saved.Model;
        }
        var url=saved.Url;var key=saved.Key;
        if(kind is "list" or "save" or "probe"){
            url=Provider.Endpoint(Field("url"));key=Field("key");
            if(key==""&&url==saved.Url)key=saved.Key;
            var displayName=request.TryGetProperty("displayName",out _)?Field("displayName").Trim():url==saved.Url?saved.DisplayName:"";
            if(displayName.Length>64||displayName.Contains('\n')||displayName.Contains('\r'))return new {error=Localization.TextFor("API 名称限 64 个字符。")};
            if(kind=="save"&&saved.Ready&&url==saved.Url&&key==saved.Key&&model==saved.Model)
            {
                if(displayName==saved.DisplayName)return new {state=State(saved),saved=true,unchanged=true,restart=false,notice=Localization.TextFor("配置未变化，无需重启。")};
                var renamed=saved with {DisplayName=displayName};
                if(!renamed.TrySave(saved.Id))return new {error=Localization.TextFor("配置已变化，未覆盖新设置。请重新启用增强。")};
                return new {state=State(renamed),saved=true,unchanged=true,restart=false,notice=Localization.TextFor("API 名称已保存，无需重启。")};
            }
            var ids=await Provider.Models(url,key);
            if(ids.Length==0)return new {error=Localization.TextFor("服务没有返回可用模型。")};
            if(kind=="list")return new {ids};
            if(!ids.Contains(model))return new {error=Localization.TextFor("请刷新列表并重新选择模型。")};
            if(kind=="save"){
                var next=new Provider(Guid.NewGuid().ToString("N"),url,key,model,ids,saved.Official,displayName);
                if(!next.TrySave(saved.Id))return new {error=Localization.TextFor("配置已变化，未覆盖新设置。请重新启用增强。")};
                return new {state=State(next),saved=true,restart=!saved.Official,notice=saved.Official?Localization.TextFor("已保存辅助服务。主对话继续使用 ChatGPT。"):Localization.TextFor("已保存。AI 助手已更新，主对话请完全退出桌面应用后通过 Luma 重新启动。")};
            }
        } else if(kind is not ("test" or "optimize")||saved.Id==""||!saved.ModelsAvailable.Contains(model)){
            return new {error=Localization.TextFor("请先保存第三方 API 并选择有效模型。")};
        }
        var test=kind is "probe" or "test";
        var input=test?"OK":Field("text");
        var instructions=test?"Reply OK.":Field("template");
        if(string.IsNullOrWhiteSpace(input)||input.Length>32000||string.IsNullOrWhiteSpace(instructions)||instructions.Length>8000)return new {error=Localization.TextFor("请检查输入或模板长度。")};
        using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}){Timeout=TimeSpan.FromSeconds(42),MaxResponseContentBufferSize=4194304};
        http.DefaultRequestHeaders.Authorization=new AuthenticationHeaderValue("Bearer",key);
        using var response=await http.PostAsJsonAsync(Provider.Endpoint(url)+"/responses",new {model,input,instructions,store=false});
        response.EnsureSuccessStatusCode();
        using var doc=JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync());
        var text=Output(doc.RootElement);
        if(kind=="probe")return new {notice=Localization.TextFor("连接测试通过。")};
        if(test)return new {tested=true};
        return new {text};
    }
    internal static string Output(JsonElement root)
    {
        if(root.TryGetProperty("error",out var error)&&error.ValueKind!=JsonValueKind.Null||root.TryGetProperty("status",out var status)&&status.GetString()!="completed")throw new InvalidDataException();
        var text=root.TryGetProperty("output_text",out var value)&&value.ValueKind==JsonValueKind.String?value.GetString():
            string.Concat(root.GetProperty("output").EnumerateArray().Where(o=>o.TryGetProperty("content",out var c)&&c.ValueKind==JsonValueKind.Array)
                .SelectMany(o=>o.GetProperty("content").EnumerateArray()).Where(c=>c.GetProperty("type").GetString()=="output_text").Select(c=>c.GetProperty("text").GetString()));
        if(string.IsNullOrWhiteSpace(text)||text.Length>64000)throw new InvalidDataException();
        return text.Trim();
    }
}
