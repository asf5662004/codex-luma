internal enum LaunchAction { Configure, Start, Open, Restart, Retry, Enable, Inspect }
internal record LauncherState(string Title, string Button, LaunchAction Action)
{
    internal static LauncherState Resolve(string phase,bool configured,bool managed,bool pending) =>
        (phase,configured,managed,pending) switch {
            (_,_,true,true) => new("配置已修改", "重启并应用配置", LaunchAction.Restart),
            ("recovery",_,true,_) => new("Codex 工作区已断开", "重启并恢复工作区", LaunchAction.Restart),
            ("hidden",_,false,_) => new("检测到隐藏窗口", "重新检测", LaunchAction.Inspect),
            ("external",_,_,_) => new("Codex 已在运行", "重启并启用增强", LaunchAction.Restart),
            ("waiting",_,true,_) => new("等待返回 Codex 工作区", "打开 Codex", LaunchAction.Open),
            ("reconnecting",_,true,_) => new("正在重新连接 Codex", "打开 Codex", LaunchAction.Open),
            ("enabled",_,true,_) => new("Luma 增强已启用", "打开 Codex", LaunchAction.Open),
            ("reader",_,true,_) => new("仅阅读增强已启用", "打开 Codex", LaunchAction.Open),
            ("restored",_,true,_) => new("已恢复原界面", "重新启用增强", LaunchAction.Enable),
            ("error",_,_,_) => new("启动或连接未完成", "重新尝试", LaunchAction.Retry),
            (_,false,_,_) => new("请选择主对话方式", "配置并启动", LaunchAction.Configure),
            _ => new("准备就绪", "启动 Codex", LaunchAction.Start)
        };
}
