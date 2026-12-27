using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

// Windows Store packages may deny CreateProcess on their WindowsApps path.
internal static class Activation
{
    [ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")]
    class Manager { }

    [ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IApplicationActivationManager
    {
        [PreserveSig]
        int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appId,
            [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint processId);
    }

    internal static string? Arguments(string request)
    {
        // An empty Store activation opens the ChatGPT shortcut. Target the
        // existing primary window without navigating to a new conversation.
        if (request=="reopen") return "codex://launch";
        if (!ushort.TryParse(request,out var port) || port<1024) return null;
        return $"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}";
    }

    public static int Run(string appId, string portText)
    {
        var arguments=Arguments(portText);
        if (arguments==null || !Regex.IsMatch(appId, @"\AOpenAI\.Codex_[a-zA-Z0-9]{13}![a-zA-Z0-9.-]+\z", RegexOptions.IgnoreCase)) return 64;
        try {
            var manager = (IApplicationActivationManager)new Manager();
            int result = manager.ActivateApplication(appId, arguments, 0, out var pid);
            if (result < 0) return result;
            if (pid == 0) return 1;
            Console.WriteLine(pid);
            return 0;
        } catch (COMException ex) { return ex.HResult; }
    }
}

// App execution aliases are Windows reparse points. Reject ordinary files,
// symbolic links and aliases registered for another package or application.
internal static class StoreAlias
{
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]
    static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll")]
    static extern bool DeviceIoControl(Microsoft.Win32.SafeHandles.SafeFileHandle file,uint code,IntPtr input,uint length,[Out] byte[] output,int size,out int written,IntPtr overlapped);
    public static int Check(string appId)
    {
        try {
            var path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Microsoft","WindowsApps","chatgpt-desktop.exe");
            using var file=CreateFile(path,0,7,IntPtr.Zero,3,0x00200000,IntPtr.Zero);
            var data=new byte[16384];
            if(file.IsInvalid||!DeviceIoControl(file,0x900a8,IntPtr.Zero,0,data,data.Length,out int size,IntPtr.Zero)||size<14||BitConverter.ToUInt32(data)!=0x8000001b)return 1;
            var fields=System.Text.Encoding.Unicode.GetString(data,12,size-12).Split('\0');
            return fields.Length>=3 && fields[0].Equals(appId.Split('!')[0],StringComparison.OrdinalIgnoreCase) && fields[1].Equals(appId,StringComparison.OrdinalIgnoreCase)?0:1;
        } catch {return 1;}
    }
}
