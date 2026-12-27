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
    static bool Owns(IntPtr window,int id)=>window!=IntPtr.Zero&&GetWindowThreadProcessId(window,out var pid)!=0&&pid==id&&IsWindowEnabled(window);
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
    internal static IntPtr FindWindow(int pid,IntPtr previous){
        IntPtr visible=0,hidden=0;int shown=0,concealed=0;
        if(!EnumWindows((window,_)=>{
            if(Candidate(window,pid)){
                if(IsWindowVisible(window)){visible=window;shown++;}
                else{hidden=window;concealed++;}
            }
            return true;
        },0))return 0;
        if(shown>0)return shown==1?visible:0;
        if(Candidate(previous,pid))return previous;
        return concealed==1?hidden:0;
    }
    internal enum FocusResult { Unavailable, Visible, Foreground }
    internal static async Task<FocusResult> Focus(Process app,IntPtr window,Func<bool> cancelled){
        bool Valid()=>!cancelled()&&!app.HasExited&&Candidate(window,app.Id);
        if(!Valid())return FocusResult.Unavailable;
        if(IsIconic(window))ShowWindowAsync(window,9); // SW_RESTORE
        else if(!IsWindowVisible(window))ShowWindowAsync(window,5); // SW_SHOW preserves maximized state
        for(int i=0;i<25&&Valid();i++){
            if(IsWindowVisible(window)&&!IsIconic(window)){
                SetForegroundWindow(window);
                await Task.Delay(60);
                if(!Valid()||!IsWindowVisible(window)||IsIconic(window))return FocusResult.Unavailable;
                return GetForegroundWindow()==window?FocusResult.Foreground:FocusResult.Visible;
            }
            await Task.Delay(40);
        }
        return FocusResult.Unavailable;
    }
    public static async Task<bool> Request(Process app,Func<bool> cancelled){
        app.Refresh();var window=app.MainWindowHandle;
        if(!Owns(window,app.Id)||cancelled())return false;
        if(IsIconic(window))ShowWindowAsync(window,9);
        SetForegroundWindow(window);
        Input[] quit=[Key(0x11),Key(0x51),Key(0x51,true),Key(0x11,true)];
        int[] held=[0x10,0x11,0x12,0x5b,0x5c,0x51];
        for(int i=0;i<15;i++){
            await Task.Delay(60);
            if(cancelled()||app.HasExited||!Owns(window,app.Id))return false;
            if(held.Any(k=>GetAsyncKeyState(k)<0)||IsIconic(window))continue;
            if(GetForegroundWindow()==window)return SendInput(4,quit,Marshal.SizeOf<Input>())==4;
        }
        return false;
    }
}
