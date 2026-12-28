#import "localization.h"
#import "assistant.h"
#import <ServiceManagement/ServiceManagement.h>

BOOL ensureHelper(NSURL *parent){
    if(helpers(parent).count)return YES;
    NSTask *task=[NSTask new];
    task.executableURL=[NSURL fileURLWithPath:@"/usr/bin/open"];
    task.arguments=@[@"-g",[parent URLByAppendingPathComponent:HELPER_PATH].path];
    NSError *error=nil;
    if(![task launchAndReturnError:&error]){[NSApp presentError:error];return NO;}
    [task waitUntilExit];
    for(int i=0;i<30 && !task.terminationStatus;i++){
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        NSRunningApplication *app=helpers(parent).firstObject;
        if(app.finishedLaunching && !app.terminated)return YES;
    }
    NSAlert *warning=[NSAlert new];
    warning.messageText=LumaText(@"没有检测到正在运行的 Luma 助手");
    warning.informativeText=LumaText(@"请确认已将应用拖入「应用程序」，退出其他版本的助手，再到「工作区 → 启动设置」重新保存。");
    [warning runModal];
    return NO;
}

void restoreHelper(void){
    NSUserDefaults *prefs=preferences();
    if(![prefs objectForKey:@"enabled"] && ![prefs boolForKey:@"introduced"]){
        [prefs setBool:YES forKey:@"introduced"];
        [prefs synchronize];
        showStartupSettings();
        if(![prefs objectForKey:@"enabled"])ensureHelper(NSBundle.mainBundle.bundleURL);
    }else if([prefs boolForKey:@"enabled"])ensureHelper(NSBundle.mainBundle.bundleURL);
}

int showStartupSettings(void){
    NSUserDefaults *prefs=preferences();
    NSURL *parent=NSBundle.mainBundle.bundleURL;
    NSAlert *alert=[NSAlert new];
    alert.messageText=LumaText(@"Codex Luma · 启动设置");
    alert.informativeText=LumaText(@"勾选第一项并保存后，菜单栏会出现星光图标。退出 Codex 时请保留助手。直接打开官方客户端时，两种模式都会先询问是否重启加载。增强会开启本机调试端口，请仅在可信设备使用。");
    NSButton *watch=[NSButton checkboxWithTitle:LumaText(@"打开 Codex 时加载增强") target:nil action:nil];
    watch.state=[prefs boolForKey:@"enabled"];
    NSPopUpButton *mode=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(0,0,265,26) pullsDown:NO];
    [mode addItemsWithTitles:@[LumaText(@"A · 从助手直接加载"),LumaText(@"B · 从助手启动也询问")]];
    [mode selectItemAtIndex:[prefs boolForKey:@"ask"]?1:0];
    NSButton *login=[NSButton checkboxWithTitle:LumaText(@"登录 Mac 时运行 Luma 助手") target:nil action:nil];
    NSString *note=LumaText(@"未开启登录项时，可从 Luma 启动助手。");
    BOOL registered=NO;
    if(@available(macOS 13.0,*)){
        SMAppServiceStatus status=[SMAppService loginItemServiceWithIdentifier:HELPER_ID].status;
        registered=status==SMAppServiceStatusEnabled||status==SMAppServiceStatusRequiresApproval;
        login.state=registered;
        if(status==SMAppServiceStatusRequiresApproval)note=LumaText(@"待允许：请在系统设置的登录项中启用。");
        else if(registered)note=LumaText(@"系统登录项已启用。");
    }else{ login.enabled=NO;note=LumaText(@"登录项需要 macOS 13 或更高版本。"); }
    NSString *status=helpers(parent).count?([prefs boolForKey:@"enabled"]?LumaText(@"助手运行中 · 正在监听"):LumaText(@"助手运行中 · 已暂停")):LumaText(@"助手未运行");
    NSStackView *stack=[NSStackView stackViewWithViews:@[[NSTextField labelWithString:status],watch,mode,login,[NSTextField labelWithString:note]]];
    stack.orientation=NSUserInterfaceLayoutOrientationVertical;
    stack.alignment=NSLayoutAttributeLeading;
    stack.spacing=10;
    stack.frame=NSMakeRect(0,0,320,150);
    alert.accessoryView=stack;
    [alert addButtonWithTitle:LumaText(@"保存")];
    [alert addButtonWithTitle:LumaText(@"取消")];
    [NSApp activateIgnoringOtherApps:YES];
    if([alert runModal]!=NSAlertFirstButtonReturn)return 0;
    if(@available(macOS 13.0,*)){
        if(registered!=(BOOL)login.state){
            SMAppService *service=[SMAppService loginItemServiceWithIdentifier:HELPER_ID];
            NSError *error=nil;
            BOOL ok=login.state?[service registerAndReturnError:&error]:[service unregisterAndReturnError:&error];
            if(!ok){[NSApp presentError:error];return 1;}
            if(service.status==SMAppServiceStatusRequiresApproval)[SMAppService openSystemSettingsLoginItems];
        }
    }
    [prefs setBool:watch.state forKey:@"enabled"];
    [prefs setBool:mode.indexOfSelectedItem==1 forKey:@"ask"];
    [prefs synchronize];
    if(watch.state||login.state)return ensureHelper(parent)?0:1;
    for(NSRunningApplication *app in helpers(parent))[app terminate];
    return 0;
}
