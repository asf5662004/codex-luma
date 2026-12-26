using Microsoft.Win32;
using System.Reflection;
internal static class Brand
{
    static Icon Load(string name,int size){
        using var s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name+".ico")!;
        using var icon=new Icon(s,size,size);return (Icon)icon.Clone();
    }
    public static readonly Icon App=Load("Luma",32);
    static readonly Icon Light=Load("Stars",SystemInformation.SmallIconSize.Width),Dark=Load("StarsDark",SystemInformation.SmallIconSize.Width);
    public static Icon Tray {
        get {try{return Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize","SystemUsesLightTheme",0) is 1?Dark:Light;}catch{return Light;}}
    }
}
