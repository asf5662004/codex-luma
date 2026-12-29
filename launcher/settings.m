#import "localization.h"
#import "assistant.h"
#import <ServiceManagement/ServiceManagement.h>

// Both paths launch the nested app through Launch Services. A package probe
// needs its own instance even when the user already has a helper running.
static BOOL startHelper(NSURL *parent, NSString *receipt){
    if(!receipt && helpers(parent).count)return YES;
    NSTask *task=[NSTask new];
    task.executableURL=[NSURL fileURLWithPath:@"/usr/bin/open"];
    NSString *path=[parent URLByAppendingPathComponent:HELPER_PATH].path;
    task.arguments=receipt?@[@"-g",@"-n",@"--stdout",receipt,path,@"--args",@"--verify-helper"]:@[@"-g",path];
    NSError *error=nil;
    if(![task launchAndReturnError:&error]){NSLog(@"Luma helper: %@",error);return NO;}
    for(int i=0;i<80;i++){
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        if(task.running)continue;
        if(task.terminationStatus)return NO;
        NSString *ready=receipt?[NSString stringWithContentsOfFile:receipt encoding:NSUTF8StringEncoding error:nil]:nil;
        for(NSRunningApplication *app in helpers(parent)){
            if(!app.finishedLaunching || app.terminated)continue;
            if(!receipt)return YES;
            if(![ready isEqual:[NSString stringWithFormat:@"LUMA_MENU_READY=%d",app.processIdentifier]])continue;
            for(int j=0;j<40 && !app.terminated;j++)
                [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
            return app.terminated;
        }
    }
    if(task.running)[task terminate];
    return NO;
}

static BOOL verifyHelper(void){
    NSString *receipt=[NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString];
    BOOL ok=startHelper(NSBundle.mainBundle.bundleURL,receipt);
    [NSFileManager.defaultManager removeItemAtPath:receipt error:nil];
    if(ok)puts("LUMA_MENU_VERIFIED");
    else fprintf(stderr,"Luma menu helper failed to start, report readiness or exit\n");
    return ok;
}

BOOL ensureHelper(NSURL *parent){
    if(startHelper(parent,nil))return YES;
    NSAlert *warning=[NSAlert new];
    warning.messageText=LumaText(@"没有检测到正在运行的 Luma 助手");
    warning.informativeText=LumaText(@"请确认已将应用拖入「应用程序」，退出其他版本的助手，再到「工作区 → 启动设置」重新保存。");
    [warning runModal];
    return NO;
}

BOOL restoreHelper(BOOL verify){
#ifndef LUMA_DEV
    // Simulate enabled startup without opening settings or changing user defaults.
    NSUserDefaults *prefs=verify?nil:preferences();
    if(!verify && ![prefs objectForKey:@"enabled"] && ![prefs boolForKey:@"introduced"]){
        [prefs setBool:YES forKey:@"introduced"];
        [prefs synchronize];
        if(showStartupSettings()!=0)return NO;
        if([prefs objectForKey:@"enabled"])return YES;
    }else if(!verify && ![prefs boolForKey:@"enabled"])return YES;
#endif
    return verify?verifyHelper():ensureHelper(NSBundle.mainBundle.bundleURL);
}

#ifndef LUMA_DEV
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
#endif
