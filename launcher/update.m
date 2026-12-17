#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>
#import "update.h"
#import "assistant.h"

@interface UpdateSession : NSObject <NSApplicationDelegate,SPUUpdaterDelegate>
@property(nonatomic) int worker;
@property(nonatomic) BOOL background;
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
        [NSApp terminate:nil];
        return;
    }
    if(self.background){
        if(updater.automaticallyChecksForUpdates) [updater checkForUpdatesInBackground];
        else [NSApp terminate:nil];
    }else{
        [NSApp activateIgnoringOtherApps:YES];
        [self.controller checkForUpdates:nil];
    }
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    [self.controller checkForUpdates:nil];
    return NO;
}
- (BOOL)updaterShouldPromptForPermissionToCheckForUpdates:(SPUUpdater *)updater { return NO; }
- (BOOL)updater:(SPUUpdater *)updater shouldPostponeRelaunchForUpdate:(SUAppcastItem *)item untilInvokingBlock:(void (^)(void))install {
    NSArray *activeHelpers=helpers(NSBundle.mainBundle.bundleURL);
    for(NSRunningApplication *app in activeHelpers)[app terminate];
    if(![NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"].count && ![self workerRunning] && !activeHelpers.count) return NO;
    if([NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"].count){
        NSAlert *alert=[NSAlert new];
        alert.messageText=@"请先保存工作并完全退出 Codex";
        alert.informativeText=@"退出后将自动继续安装。Codex Luma 不会强制关闭客户端。";
        [alert addButtonWithTitle:@"等待退出"];
        [alert runModal];
    }
    [NSTimer scheduledTimerWithTimeInterval:0.5 repeats:YES block:^(NSTimer *timer){
        if([NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"].count) return;
        if([self workerRunning]||helpers(NSBundle.mainBundle.bundleURL).count) return;
        [timer invalidate];
        install();
    }];
    return YES;
}
- (void)updater:(SPUUpdater *)updater didFinishUpdateCycleForUpdateCheck:(SPUUpdateCheck)check error:(NSError *)error {
    [NSApp terminate:nil];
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

int checkForUpdates(int worker, BOOL background){
    __attribute__((objc_precise_lifetime)) UpdateSession *delegate=[UpdateSession new];
    delegate.worker=worker;
    delegate.background=background;
    NSApp.delegate=delegate;
    [NSApp run];
    return 0;
}
