using System.Globalization;
using System.Text.Json;

internal static class Localization
{
    static readonly Dictionary<string,string> strings = Load();
    static Dictionary<string,string> Load(){
        using var data=typeof(Localization).Assembly.GetManifestResourceStream("Luma.en.json");
        return data==null?new():JsonSerializer.Deserialize<Dictionary<string,string>>(data)??new();
    }
    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    static extern ushort GetUserDefaultUILanguage();
    internal static string SystemLanguage => CultureInfo.GetCultureInfo(GetUserDefaultUILanguage()).Name;
    internal static bool English {
        get {
            try {
                var mode=File.ReadAllText(Path.Combine(Provider.Folder,"language")).Trim();
                if(mode=="en"||mode=="zh-CN")return mode=="en";
            } catch(IOException){} catch(UnauthorizedAccessException){}
            return !SystemLanguage.StartsWith("zh",StringComparison.OrdinalIgnoreCase);
        }
    }
    internal static string TextFor(string source){
        if(!English)return source;
        if(strings.TryGetValue(source,out var text))return text;
        return source.Replace("已检测到 ","Detected ").Replace(" 桌面入口。"," desktop entry.")
            .Replace(" 已运行，请保存工作，确认重启后加载增强。"," is running. Save work before restarting with Luma.")
            .Replace(" 已在运行。请保存工作，确认重启后加载增强。"," is running. Save work before restarting with Luma.")
            .Replace(" 窗口已打开，正在连接增强…"," opened. Connecting to Luma…")
            .Replace(" 已启动，界面增强加载失败。"," started. Luma could not load.");
    }
}
