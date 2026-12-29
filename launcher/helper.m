#import "localization.h"
#import "assistant.h"
#import <sys/stat.h>
#import <unistd.h>
#import <libproc.h>
#import <sys/sysctl.h>

// Inspect only argv of a verified same-user client. Never read past argc into environment.
static BOOL ordinaryClient(NSRunningApplication *app){
    struct proc_bsdinfo info={0};
    pid_t pid=app.processIdentifier;
    if(pid<=1 || app.terminated || ![app.bundleURL.path isEqual:@"/Applications/ChatGPT.app"] ||
       ![app.executableURL.path isEqual:@"/Applications/ChatGPT.app/Contents/MacOS/ChatGPT"] ||
       proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&info,sizeof(info))!=sizeof(info) || info.pbi_uid!=getuid())return NO;
    int query[]={CTL_KERN,KERN_PROCARGS2,pid};
    size_t size=0;
    if(sysctl(query,3,NULL,&size,NULL,0)||size<=sizeof(int))return NO;
    NSMutableData *data=[NSMutableData dataWithLength:size];
    if(sysctl(query,3,data.mutableBytes,&size,NULL,0)||size<=sizeof(int))return NO;
    const char *ptr=data.bytes,*end=ptr+size;
    int argc=0;
    memcpy(&argc,ptr,sizeof(argc));
    if(argc<1)return NO;
    ptr=memchr(ptr+sizeof(argc),0,size-sizeof(argc));
    if(!ptr)return NO;
    while(ptr<end&&!*ptr)ptr++;
    for(int i=0;i<argc;i++){
        const char *next=memchr(ptr,0,end-ptr);
        if(!next || !strncmp(ptr,"--remote-debugging-",strlen("--remote-debugging-")))return NO;
        ptr=next+1;
    }
    return !app.terminated;
}

// AppKit can report a launch while the client's startup RPC is still pending.
// Inspect only visible window metadata, never window contents or titles.
static CGWindowID visibleClientWindow(pid_t pid){
    NSArray *windows=CFBridgingRelease(CGWindowListCopyWindowInfo(
        kCGWindowListOptionOnScreenOnly|kCGWindowListExcludeDesktopElements,kCGNullWindowID));
    for(NSDictionary *window in windows){
        if([window[(NSString *)kCGWindowOwnerPID] intValue]!=pid ||
           [window[(NSString *)kCGWindowLayer] intValue]!=0)continue;
        CGRect rect;
        if(CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)window[(NSString *)kCGWindowBounds],&rect)
           && rect.size.width>=480 && rect.size.height>=300)
            return [window[(NSString *)kCGWindowNumber] unsignedIntValue];
    }
    return kCGNullWindowID;
}

static BOOL readyToSwitch(NSTimeInterval elapsed,NSTimeInterval stable,CGWindowID window){
    return window!=kCGNullWindowID && elapsed>=3 && stable>=2;
}

static BOOL foregroundUser(void){
    struct stat info;
    return stat("/dev/console",&info)==0 && info.st_uid==getuid();
}
static NSArray<NSRunningApplication *> *clients(void){
    return [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"];
}
@interface Assistant:NSObject<NSApplicationDelegate,NSMenuDelegate>
@property(strong) NSStatusItem *item;
@property(strong) NSURL *parent;
@property(strong) NSRunningApplication *seen;
@property(strong) NSRunningApplication *pending;
@property(strong) NSAlert *prompt;
@property(strong) NSTimer *deadline;
@end

@implementation Assistant
- (NSString *)productTitle{
    NSString *version=[NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
    NSString *title=[@"Codex Luma v" stringByAppendingString:version?:@"—"];
#ifdef LUMA_DEV
    return [title stringByAppendingString:@" · DEV"];
#else
    return title;
#endif
}
- (void)update:(id)sender{
#ifdef LUMA_DEV
    NSAlert *alert=[NSAlert new];
    alert.messageText=[self productTitle];
    alert.informativeText=LumaText(@"开发版从本地源码运行。请更新源码并重新构建开发版启动器。");
    [alert addButtonWithTitle:LumaText(@"知道了")];
    [NSApp activateIgnoringOtherApps:YES];
    [alert runModal];
#else
    openBundle(self.parent,@[@"--update",@"0"],NO);
#endif
}
- (void)about:(id)sender{
    NSAlert *alert=[NSAlert new];
    alert.messageText=LumaText(@"关于与许可");
    alert.window.title=alert.messageText;
    alert.informativeText=[self productTitle];
    NSMutableAttributedString *body=[NSMutableAttributedString new];
    void (^append)(NSString *,NSString *)=^(NSString *text,NSString *url){
        NSMutableDictionary *attrs=[@{NSFontAttributeName:[NSFont systemFontOfSize:13],NSForegroundColorAttributeName:NSColor.labelColor} mutableCopy];
        if(url)attrs[NSLinkAttributeName]=[NSURL URLWithString:url];
        [body appendAttributedString:[[NSAttributedString alloc] initWithString:text attributes:attrs]];
    };
    append(LumaText(@"由 @asf5662004 独立维护。2026-12-15 修改了阅读排版、配色、设置面板和性能统计。与 OpenAI 或上游作者无官方关联。"),nil);
    append(@"\n\n",nil);
    append(LumaText(@"基于"),nil);
    append(@"Codex Prism · RecursiveEcho",@"https://github.com/RecursiveEcho/codex-obsidian-prism");
    append(LumaText(@"，原作"),nil);
    append(@"Obsidian Prism · © 2026 RMvdesi",@"https://github.com/RMvdesi/obsidian-prism");
    append(LumaText(@"。感谢 0DNANCY、ATtacK030130、LLYSH-HANNARI、yiheng8023 等贡献者，以及 HeiGe 和 Dynamic Skin。"),nil);
    append(@"\n\n",nil);
    append(LumaText(@"GPL-3.0-only · 不提供担保。"),nil);
    append(LumaText(@"许可证"),@"https://github.com/asf5662004/codex-luma/blob/main/LICENSE");
    append(@" · ",nil);
    append(LumaText(@"完整第三方声明"),@"https://github.com/asf5662004/codex-luma/blob/main/theme/THIRD_PARTY_NOTICES.md");
    NSTextField *field=[NSTextField wrappingLabelWithString:@""];
    field.selectable=YES;
    field.allowsEditingTextAttributes=YES;
    field.attributedStringValue=body;
    field.preferredMaxLayoutWidth=380;
    field.frame=NSMakeRect(0,0,380,ceil([field.cell cellSizeForBounds:NSMakeRect(0,0,380,CGFLOAT_MAX)].height)+4);
    alert.accessoryView=field;
    [alert addButtonWithTitle:LumaText(@"知道了")];
    [alert addButtonWithTitle:LumaText(@"检查更新")];
    [NSApp activateIgnoringOtherApps:YES];
    if([alert runModal]==NSAlertSecondButtonReturn)[self update:nil];
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification{
    NSURL *url=NSBundle.mainBundle.bundleURL;
    for(int i=0;i<4;i++)url=url.URLByDeletingLastPathComponent;
    self.parent=url;
#ifdef LUMA_DEV
    NSString *parentID=@"io.github.asf5662004.codex-luma.dev";
#else
    NSString *parentID=@"io.github.asf5662004.codex-luma";
#endif
    if(![[NSBundle bundleWithURL:url].bundleIdentifier isEqual:parentID]){[NSApp terminate:nil];return;}
    self.item=[NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    self.item.button.image=[NSImage imageWithSystemSymbolName:@"sparkles" accessibilityDescription:@"Codex Luma"];
    self.item.button.toolTip=[self productTitle];
    NSMenu *menu=[NSMenu new];
    menu.delegate=self;
    self.item.menu=menu;
    if([NSProcessInfo.processInfo.arguments containsObject:@"--verify-helper"]){
        // Exercise the real status item without watching or restarting Codex.
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC/2),dispatch_get_main_queue(),^{
            [self menuNeedsUpdate:menu];
            NSString *version=[[NSBundle bundleWithURL:self.parent] objectForInfoDictionaryKey:@"CFBundleShortVersionString"];
            NSString *expected=[NSString stringWithFormat:@"Codex Luma v%@%@",version,[parentID hasSuffix:@".dev"]?@" · DEV":@""];
            NSInteger about=[menu indexOfItemWithTarget:self andAction:@selector(about:)];
            if(version.length && [self.item.button.toolTip isEqual:expected] &&
               [[menu itemAtIndex:0].title isEqual:expected] && about>=0 &&
               [[menu itemAtIndex:about].title isEqual:LumaText(@"关于与许可")] &&
               self.item.visible && self.item.button.window && self.item.button.image &&
               self.item.menu==menu && menu.delegate==self){
                printf("LUMA_MENU_READY=%d",getpid());
                fflush(stdout);
            }
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW,NSEC_PER_SEC),dispatch_get_main_queue(),^{
                [NSApp terminate:nil];
            });
        });
        return;
    }
    self.seen=clients().firstObject;
    [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(launched:) name:NSWorkspaceDidLaunchApplicationNotification object:nil];
}
- (void)menuNeedsUpdate:(NSMenu *)menu{
    [menu removeAllItems];
    BOOL enabled=[preferences() boolForKey:@"enabled"];
    NSString *status=self.pending?LumaText(@"正在切换…"):!enabled?LumaText(@"已暂停"):([preferences() boolForKey:@"ask"]?LumaText(@"B · 切换前询问"):LumaText(@"A · 自动加载"));
    [menu addItemWithTitle:[self productTitle] action:nil keyEquivalent:@""];
    [menu addItemWithTitle:status action:nil keyEquivalent:@""];
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:LumaText(@"打开 Codex") action:@selector(start:) keyEquivalent:@""].target=self;
    [menu addItemWithTitle:LumaText(@"登录账号…") action:@selector(account:) keyEquivalent:@""].target=self;
    [menu addItemWithTitle:LumaText(@"账号与模型…") action:@selector(provider:) keyEquivalent:@""].target=self;
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:enabled?LumaText(@"暂停自动加载"):LumaText(@"恢复自动加载") action:@selector(toggle:) keyEquivalent:@""].target=self;
#ifdef LUMA_DEV
    [menu addItemWithTitle:[preferences() boolForKey:@"ask"]?LumaText(@"从助手直接加载开发版"):LumaText(@"从助手启动也询问") action:@selector(toggleAsk:) keyEquivalent:@""].target=self;
#else
    [menu addItemWithTitle:LumaText(@"启动设置…") action:@selector(settings:) keyEquivalent:@""].target=self;
#endif
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:LumaText(@"检查更新…") action:@selector(update:) keyEquivalent:@""].target=self;
    [menu addItemWithTitle:LumaText(@"关于与许可") action:@selector(about:) keyEquivalent:@""].target=self;
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:LumaText(@"退出助手") action:@selector(terminate:) keyEquivalent:@""].target=NSApp;
}
#ifdef LUMA_DEV
- (void)toggleAsk:(id)sender{[preferences() setBool:![preferences() boolForKey:@"ask"] forKey:@"ask"];}
#else
- (void)settings:(id)sender{openBundle(self.parent,@[@"--settings"],YES);}
#endif
- (void)account:(id)sender{openBundle(self.parent,@[@"--account"],YES);}
- (void)provider:(id)sender{openBundle(self.parent,@[@"--provider"],YES);}
- (void)toggle:(id)sender{
    NSUserDefaults *prefs=preferences();
    [prefs setBool:![prefs boolForKey:@"enabled"] forKey:@"enabled"];
    [prefs synchronize];
}
- (void)start:(id)sender{
    if(!foregroundUser())return;
    if(self.pending){
        if(self.prompt)[self.prompt.window makeKeyAndOrderFront:nil];
        else [self.pending activateWithOptions:0];
        return;
    }
    [self openEnhanced];
}
- (BOOL)canSwitch:(NSRunningApplication *)app{
    return foregroundUser() && [preferences() boolForKey:@"enabled"] &&
        clients().count==1 && [clients().firstObject isEqual:app] && ordinaryClient(app);
}
- (void)clearPending{
    [self.deadline invalidate];
    self.deadline=nil;
    self.pending=nil;
}
- (void)openEnhanced{
    openBundle(self.parent,@[],YES);
}
- (void)waitForExit:(NSRunningApplication *)app{
    NSDate *limit=[NSDate dateWithTimeIntervalSinceNow:30];
    self.deadline=[NSTimer scheduledTimerWithTimeInterval:0.2 repeats:YES block:^(NSTimer *timer){
        if(!foregroundUser()||![preferences() boolForKey:@"enabled"]){
            [self clearPending];return;
        }
        NSArray *remaining=clients();
        if(app.terminated && !remaining.count){
            [self clearPending];
            [self openEnhanced];
            return;
        }
        if((remaining.count && ![remaining containsObject:app])||limit.timeIntervalSinceNow<=0){
            [self clearPending];
            NSLog(@"Luma: switch cancelled, client changed or did not quit");
        }
    }];
}
- (BOOL)askForRestart:(NSRunningApplication *)app window:(CGWindowID)observed{
    NSAlert *alert=[NSAlert new];
    alert.icon=[NSImage imageNamed:@"Enhanced"];
#ifdef LUMA_DEV
    alert.messageText=LumaText(@"重启 Codex 并加载 Luma 开发版？");
#else
    alert.messageText=LumaText(@"重启 Codex 并加载 Luma？");
#endif
    alert.informativeText=LumaText(@"请先保存工作。此次打开的文件、链接或未发送的内容可能无法恢复。");
    [alert addButtonWithTitle:LumaText(@"保持原版")];
    [alert addButtonWithTitle:LumaText(@"重启并加载")];
    self.prompt=alert;
    NSDate *limit=[NSDate dateWithTimeIntervalSinceNow:90];
    NSTimer *timer=[NSTimer timerWithTimeInterval:0.3 repeats:YES block:^(NSTimer *t){
        if(app.terminated||!foregroundUser()||limit.timeIntervalSinceNow<=0){
            [NSApp abortModal];
        }
    }];
    [NSRunLoop.mainRunLoop addTimer:timer forMode:NSModalPanelRunLoopMode];
    [NSApp activateIgnoringOtherApps:YES];
    NSModalResponse response=[alert runModal];
    [timer invalidate];
    self.prompt=nil;
    return response==NSAlertSecondButtonReturn && observed!=kCGNullWindowID &&
        !app.terminated && visibleClientWindow(app.processIdentifier)==observed;
}
- (void)promptAndSwitch:(NSRunningApplication *)app window:(CGWindowID)observed{
    if(![self canSwitch:app]||![self askForRestart:app window:observed]||![self canSwitch:app]){
        [self clearPending];return;
    }
    if(![app terminate]){
        [self clearPending];
        NSLog(@"Luma: quit request declined");
        return;
    }
    [self waitForExit:app];
}
- (void)waitForStableWindow:(NSRunningApplication *)app{
    NSTimeInterval began=NSProcessInfo.processInfo.systemUptime;
    __block NSTimeInterval since=began;
    __block CGWindowID observed=kCGNullWindowID;
    self.deadline=[NSTimer scheduledTimerWithTimeInterval:0.3 repeats:YES block:^(NSTimer *timer){
        if(![self canSwitch:app]){
            [self clearPending];return;
        }
        NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
        CGWindowID window=app.finishedLaunching?visibleClientWindow(app.processIdentifier):kCGNullWindowID;
        if(window!=observed){observed=window;since=now;}
        if(readyToSwitch(now-began,now-since,window)){
            [self.deadline invalidate];
            self.deadline=nil;
            [self promptAndSwitch:app window:observed];
            return;
        }
        if(now-began>=30){
            NSLog(@"Luma: no stable client window, keeping original");
            [self clearPending];
        }
    }];
}
- (void)launched:(NSNotification *)note{
    NSRunningApplication *app=note.userInfo[NSWorkspaceApplicationKey];
    if(![app.bundleIdentifier isEqual:@"com.openai.codex"]||![app.bundleURL.path isEqual:@"/Applications/ChatGPT.app"]||
       [self.seen isEqual:app]||app.terminated)return;
    if(self.pending){
        if(self.prompt){
            [NSApp abortModal];
            dispatch_async(dispatch_get_main_queue(),^{[self launched:note];});
            return;
        }
        [self clearPending];
    }
    self.seen=app;
    if(![self canSwitch:app])return;
    self.pending=app;
    [self waitForStableWindow:app];
}
@end

int main(void){
    @autoreleasepool{
        [NSApplication sharedApplication];
        __attribute__((objc_precise_lifetime)) Assistant *delegate=[Assistant new];
        NSApp.delegate=delegate;
        [NSApp run];
    }
    return 0;
}
