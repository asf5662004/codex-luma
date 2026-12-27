using System.Diagnostics;
using System.Runtime.InteropServices;

// The Store desktop can hide on WM_CLOSE. Use its Windows File > Quit accelerator.
internal static class DesktopQuit
{
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window,int command);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] inputs,int size);
    // x64 INPUT with the union sized for MOUSEINPUT and KEYBDINPUT at offset 8.
    [StructLayout(LayoutKind.Explicit,Size=40)]
    struct Input {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public ushort key;
        [FieldOffset(12)] public uint flags;
    }
    static Input Key(ushort key,bool up=false)=>new(){type=1,key=key,flags=up?2u:0u};
    static bool Owns(IntPtr window,int id)=>window!=IntPtr.Zero&&GetWindowThreadProcessId(window,out var pid)!=0&&pid==id;
    delegate bool WindowCallback(IntPtr window,IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback,IntPtr context);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window,uint command);
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int GetWindowLong(IntPtr window,int index);

    // MainWindowHandle skips tray-hidden windows. Limit the search to normal,
    // unowned application windows in the desktop process launched by Luma.
    static bool Candidate(IntPtr window,int pid){
        const int style=-16,extended=-20,toolWindow=0x80,noActivate=0x08000000;
        const int resizeFrame=0x40000,systemMenu=0x80000;
        return Owns(window,pid)&&GetWindow(window,4)==IntPtr.Zero&&
            (GetWindowLong(window,extended)&(toolWindow|noActivate))==0&&
            (GetWindowLong(window,style)&(resizeFrame|systemMenu))!=0;
    }
    // A matching process alone is not evidence of a desktop or tray window.
    internal static string WindowState(int pid){
        var state="none";
        if(!EnumWindows((window,_)=>{
            if(Candidate(window,pid)){
                if(IsWindowVisible(window))state="visible";
                else if(state=="none")state="hidden";
            }
            return true;
        },0))throw new InvalidOperationException("Window enumeration failed");
        return state;
    }
    internal static IntPtr SingleVisibleWindow(int pid){
        IntPtr visible=0;
        if(!EnumWindows((window,_)=>{
            if(!IsWindowVisible(window)||!Candidate(window,pid))return true;
            if(visible!=0)return false;
            visible=window;return true;
        },0))return 0;
        return visible;
    }
    public static async Task<bool> Request(Process app,Func<bool> cancelled){
        app.Refresh();var window=app.MainWindowHandle;
        if(!Owns(window,app.Id)||!IsWindowEnabled(window)||SingleVisibleWindow(app.Id)!=window||cancelled())return false;
        if(IsIconic(window))ShowWindowAsync(window,9);
        SetForegroundWindow(window);
        Input[] quit=[Key(0x11),Key(0x51),Key(0x51,true),Key(0x11,true)];
        int[] held=[0x10,0x11,0x12,0x5b,0x5c,0x51];
        for(int i=0;i<15;i++){
            await Task.Delay(60);
            if(cancelled()||app.HasExited||!Owns(window,app.Id)||!IsWindowEnabled(window))return false;
            if(held.Any(k=>GetAsyncKeyState(k)<0)||IsIconic(window))continue;
            if(GetForegroundWindow()==window)return SendInput(4,quit,Marshal.SizeOf<Input>())==4;
        }
        return false;
    }
}
