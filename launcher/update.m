#import "localization.h"
#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>
#import "update.h"
#import "lifetime.h"
#import <libproc.h>
#import <sys/stat.h>
#import <unistd.h>
#import "assistant.h"

@interface UpdateSession : NSObject <NSApplicationDelegate,SPUUpdaterDelegate>
@property(nonatomic,strong) NSTimer *waitTimer;
@property(nonatomic,strong) NSTimer *wakeTimer;
@property(nonatomic,strong) NSDate *lastSuccess;
@property(nonatomic,strong) NSDate *deferredUntil;
@property(nonatomic) BOOL retryOnFailure;
@property(nonatomic) int worker;
@property(nonatomic,strong) NSRunningApplication *client;
@property(nonatomic) BOOL installing;
@property(nonatomic,strong) SPUStandardUpdaterController *controller;
@end

@implementation UpdateSession
- (BOOL)workerRunning {
    return self.worker>1 && kill(self.worker,0)==0;
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    self.controller=[[SPUStandardUpdaterController alloc] initWithStartingUpdater:NO updaterDelegate:self userDriverDelegate:nil];
    SPUUpdater *updater=self.controller.updater;
    NSError *error=nil;
    if(![updater startUpdater:&error]){
        NSLog(@"Sparkle: %@", error.localizedDescription);
        if(!self.client)[NSApp terminate:nil];
        return;
    }
    if(self.client){
        [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(didWake:)
            name:NSWorkspaceDidWakeNotification object:nil];
        if(updater.automaticallyChecksForUpdates) [updater checkForUpdatesInBackground];
    }else{
        [NSApp activateIgnoringOtherApps:YES];
        [self.controller checkForUpdates:nil];
    }
}
- (SPUUpdater *)automaticUpdater { return self.controller.updater; }
- (BOOL)needsWakeCheck {
    return !self.installing && self.automaticUpdater.automaticallyChecksForUpdates &&
        self.deferredUntil.timeIntervalSinceNow<=0 && (!self.lastSuccess || self.lastSuccess.timeIntervalSinceNow<=-1800);
}
- (void)scheduleWakeCheckAfter:(NSTimeInterval)delay retry:(BOOL)retry {
    [self.wakeTimer invalidate];
    self.wakeTimer=nil;
    if(!self.needsWakeCheck)return;
    __weak UpdateSession *weakSelf=self;
    self.wakeTimer=[NSTimer scheduledTimerWithTimeInterval:delay repeats:NO block:^(NSTimer *timer){
        UpdateSession *session=weakSelf;
        session.wakeTimer=nil;
        if(!session.needsWakeCheck)return;
        SPUUpdater *updater=session.automaticUpdater;
        // An overlapping automatic check can satisfy the wake request.
        session.retryOnFailure=!retry;
        if(!updater.sessionInProgress)[updater checkForUpdatesInBackground];
    }];
}
- (void)didWake:(NSNotification *)notification {
    [self scheduleWakeCheckAfter:30 retry:NO];
}
- (void)updater:(SPUUpdater *)updater didFinishLoadingAppcast:(SUAppcast *)appcast {
    self.lastSuccess=NSDate.date;
    self.retryOnFailure=NO;
    [self.wakeTimer invalidate];
    self.wakeTimer=nil;
}
- (void)updater:(SPUUpdater *)updater userDidMakeChoice:(SPUUserUpdateChoice)choice forUpdate:(SUAppcastItem *)item state:(SPUUserUpdateState *)state {
    if(choice==SPUUserUpdateChoiceDismiss)
        self.deferredUntil=[NSDate dateWithTimeIntervalSinceNow:updater.updateCheckInterval];
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    [self.controller checkForUpdates:nil];
    return NO;
}
- (BOOL)updaterShouldPromptForPermissionToCheckForUpdates:(SPUUpdater *)updater { return NO; }
- (NSArray<NSRunningApplication *> *)clients {
    return [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"];
}
- (NSArray<NSRunningApplication *> *)activeHelpers {
    return helpers(NSBundle.mainBundle.bundleURL);
}
- (BOOL)canQuit:(NSRunningApplication *)client {
    struct stat console;
    struct proc_bsdinfo info={0};
    pid_t pid=client.processIdentifier;
    NSArray *active=[self clients];
    return pid>1 && !client.terminated && client.finishedLaunching &&
        active.count==1 && [active.firstObject isEqual:client] &&
        [client.bundleURL.path isEqual:@"/Applications/ChatGPT.app"] &&
        [client.executableURL.path isEqual:@"/Applications/ChatGPT.app/Contents/MacOS/ChatGPT"] &&
        stat("/dev/console",&console)==0 && console.st_uid==getuid() &&
        proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&info,sizeof(info))==sizeof(info) && info.pbi_uid==getuid();
}
- (NSAlert *)restartAlert:(NSString *)version {
    NSAlert *alert=[NSAlert new];
    alert.messageText=[NSString stringWithFormat:LumaText(@"Codex Luma %@ 已准备好安装"),version];
    alert.informativeText=LumaText(@"请先保存工作。重启会退出 Codex，未发送的内容可能丢失。安装完成后，Luma 会自动打开 Codex 并加载新版。\n\n也可稍后按 ⌘Q 退出 Codex，届时会继续安装并重新打开。");
    [alert addButtonWithTitle:LumaText(@"重启 Codex 并加载新版")].keyEquivalent=@"";
    [alert addButtonWithTitle:LumaText(@"稍后手动退出")].keyEquivalent=@"\e";
    return alert;
}
- (void)notifyManualExit:(NSString *)message {
    NSAlert *alert=[NSAlert new];
    alert.messageText=message;
    alert.informativeText=LumaText(@"没有强制关闭任何应用。请保存工作，按 ⌘Q 退出 Codex。安装完成后，Luma 会自动打开 Codex 并加载新版。");
    [alert addButtonWithTitle:LumaText(@"知道了")];
    [alert runModal];
}
- (BOOL)requestQuit:(NSRunningApplication *)client {
    if(![self canQuit:client] || ![client terminate]){
        if(self.clients.count)[self notifyManualExit:LumaText(@"无法自动退出当前 Codex")];
        return NO;
    }
    return YES;
}
- (BOOL)updater:(SPUUpdater *)updater shouldPostponeRelaunchForUpdate:(SUAppcastItem *)item untilInvokingBlock:(void (^)(void))install {
    return [self prepareUpdate:item.displayVersionString install:install];
}
- (BOOL)prepareUpdate:(NSString *)version install:(void (^)(void))install {
    NSRunningApplication *client=self.clients.firstObject;
    if(!client && !self.workerRunning && !self.activeHelpers.count)return NO;
    self.installing=YES;
    // Return to Sparkle before presenting our own modal window.
    dispatch_async(dispatch_get_main_queue(),^{
        BOOL requested=NO;
        if(client && self.clients.count){
            [NSApp activateIgnoringOtherApps:YES];
            NSAlert *alert=[self restartAlert:version];
            if([alert runModal]==NSAlertFirstButtonReturn)requested=[self requestQuit:client];
        }
        __block BOOL waitingForQuit=requested;
        __block BOOL stoppingHelpers=NO;
        __block NSTimeInterval deadline=NSProcessInfo.processInfo.systemUptime+30;
        self.waitTimer=[NSTimer scheduledTimerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *timer){
            NSArray *running=self.clients;
            NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
            if(running.count){
                if(waitingForQuit && (now>=deadline || ![running containsObject:client])){
                    waitingForQuit=NO;
                    [self notifyManualExit:LumaText(@"Codex 仍在运行，更新正在等待退出")];
                }
                return;
            }
            if(!stoppingHelpers){
                stoppingHelpers=YES;
                deadline=now+30;
                for(NSRunningApplication *helper in self.activeHelpers)[helper terminate];
            }
            if(self.workerRunning || self.activeHelpers.count){
                if(now>=deadline){
                    deadline=INFINITY;
                    NSAlert *warning=[NSAlert new];
                    warning.messageText=LumaText(@"正在等待 Luma 后台进程退出");
                    warning.informativeText=LumaText(@"若菜单栏仍显示星光图标，请选择「退出助手」。如仍无法继续，请退出更新窗口后重新检查更新。");
                    [warning runModal];
                }
                return;
            }
            [timer invalidate];
            self.waitTimer=nil;
            install();
        }];
    });
    return YES;
}
- (void)updater:(SPUUpdater *)updater didFinishUpdateCycleForUpdateCheck:(SPUUpdateCheck)check error:(NSError *)error {
    if(self.retryOnFailure && error && error.code!=SUNoUpdateError && error.code!=SUInstallationCanceledError)
        [self scheduleWakeCheckAfter:300 retry:YES];
    self.retryOnFailure=NO;
    [self.waitTimer invalidate];
    self.waitTimer=nil;
    self.installing=NO;
    if(!self.client||self.client.terminated)[NSApp terminate:nil];
}
@end

int verifyUpdater(void){
    SPUStandardUpdaterController *controller=[[SPUStandardUpdaterController alloc] initWithStartingUpdater:NO updaterDelegate:nil userDriverDelegate:nil];
    NSError *error=nil;
    if(![controller.updater startUpdater:&error]){
        fprintf(stderr,"%s\n",error.localizedDescription.UTF8String);
        return 1;
    }
    return controller.updater.automaticallyChecksForUpdates && !controller.updater.automaticallyDownloadsUpdates ? 0 : 1;
}

int checkForUpdates(int worker, NSRunningApplication *client){
    __attribute__((objc_precise_lifetime)) UpdateSession *delegate=[UpdateSession new];
    delegate.worker=worker;
    delegate.client=client;
    NSApp.delegate=delegate;
    if(client)runWithClient(client,^{
        if(!delegate.installing)[NSApp terminate:nil];
    });
    else [NSApp run];
    return 0;
}
