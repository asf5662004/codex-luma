// Run with the Sparkle framework from scripts/standalone.zsh. No real client is targeted.
#import "../launcher/update.m"

@interface FakeClient : NSObject
@property BOOL refused;
@property int requests;
@end
@implementation FakeClient
- (BOOL)terminate { self.requests++; return !self.refused; }
@end

@interface FakeUpdater : NSObject
@property BOOL automaticallyChecksForUpdates, sessionInProgress;
@property NSInteger checks;
@end
@implementation FakeUpdater
- (void)checkForUpdatesInBackground { self.checks++; }
- (NSTimeInterval)updateCheckInterval { return 86400; }
@end

@interface TestUpdate : UpdateSession
@property(strong) FakeClient *current;
@property(strong) FakeUpdater *fake;
@property BOOL busy;
@property int warnings;
@end
@implementation TestUpdate
- (SPUUpdater *)automaticUpdater { return (id)self.fake; }
- (NSArray *)clients { return self.current ? @[self.current] : @[]; }
- (NSArray *)activeHelpers { return @[]; }
- (BOOL)workerRunning { return self.busy; }
- (BOOL)canQuit:(NSRunningApplication *)client { return [self.current isEqual:client]; }
- (void)notifyManualExit:(NSString *)message { self.warnings++; }
@end

int main(void){
    @autoreleasepool {
        [NSApplication sharedApplication];
        TestUpdate *session=[TestUpdate new];
        FakeClient *first=[FakeClient new], *replacement=[FakeClient new];
        session.current=replacement;
        assert(![session requestQuit:(id)first]);
        assert(!first.requests && !replacement.requests && session.warnings==1);
        session.current=first;
        first.refused=YES;
        assert(![session requestQuit:(id)first]);
        assert(first.requests==1 && session.warnings==2);
        first.refused=NO;
        assert([session requestQuit:(id)first] && first.requests==2);
        session.current=nil;
        __block int installs=0;
        void (^install)(void)=^{installs++;};
        assert(![session prepareUpdate:@"2" install:install]);
        session.busy=YES;
        assert([session prepareUpdate:@"2" install:install]);
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.7]];
        assert(!installs && session.installing);
        session.busy=NO;
        session.current=replacement;
        [session.waitTimer fire];
        assert(!installs && !replacement.requests);
        session.current=nil;
        [session.waitTimer fire];
        assert(installs==1 && session.waitTimer==nil);
        NSAlert *prompt=[session restartAlert:@"2"];
        assert([prompt.buttons.firstObject.title isEqual:@"重启 Codex 并加载新版"]);
        assert([prompt.buttons.lastObject.keyEquivalent isEqual:@"\e"]);
        assert(!prompt.buttons.firstObject.keyEquivalent.length);
        session.current=replacement;
        NSTimer *later=[NSTimer timerWithTimeInterval:0.15 repeats:NO block:^(NSTimer *timer){
            [NSApp stopModalWithCode:NSAlertSecondButtonReturn];
        }];
        [NSRunLoop.mainRunLoop addTimer:later forMode:NSModalPanelRunLoopMode];
        assert([session prepareUpdate:@"2" install:install]);
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.8]];
        assert(installs==1 && !replacement.requests && session.waitTimer.valid);
        session.current=nil;
        [session.waitTimer fire];
        assert(installs==2 && session.waitTimer==nil);
        session.client=NSRunningApplication.currentApplication;
        [session updater:session.controller.updater didFinishUpdateCycleForUpdateCheck:SPUUpdateCheckUpdatesInBackground error:nil];
        assert(!session.installing && !session.client.terminated);
        puts("Restart checks passed");
        session.fake=[FakeUpdater new];
        [session didWake:nil];
        assert(!session.wakeTimer);
        session.fake.automaticallyChecksForUpdates=YES;
        [session didWake:nil];
        NSTimer *firstWake=session.wakeTimer;
        [session didWake:nil];
        assert(!firstWake.valid && session.wakeTimer.fireDate.timeIntervalSinceNow>29 && session.wakeTimer.fireDate.timeIntervalSinceNow<=30);
        [session.wakeTimer fire];
        assert(session.fake.checks==1);
        NSError *offline=[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorNotConnectedToInternet userInfo:nil];
        [session updater:(id)session.fake didFinishUpdateCycleForUpdateCheck:SPUUpdateCheckUpdatesInBackground error:offline];
        assert(session.wakeTimer.fireDate.timeIntervalSinceNow>299 && session.wakeTimer.fireDate.timeIntervalSinceNow<=300);
        [session.wakeTimer fire];
        [session updater:(id)session.fake didFinishUpdateCycleForUpdateCheck:SPUUpdateCheckUpdatesInBackground error:offline];
        assert(session.fake.checks==2 && !session.wakeTimer);
        [session didWake:nil];
        [session updater:(id)session.fake didFinishLoadingAppcast:(id)session.fake];
        assert(!session.wakeTimer);
        session.lastSuccess=[NSDate dateWithTimeIntervalSinceNow:-1799];
        [session didWake:nil];
        assert(!session.wakeTimer);
        session.lastSuccess=[NSDate dateWithTimeIntervalSinceNow:-1800];
        [session didWake:nil];
        assert(session.wakeTimer.valid);
        session.fake.sessionInProgress=YES;
        [session.wakeTimer fire];
        assert(session.fake.checks==2);
        [session updater:(id)session.fake userDidMakeChoice:SPUUserUpdateChoiceDismiss forUpdate:(id)session.fake state:(id)session.fake];
        [session didWake:nil];
        assert(!session.wakeTimer && session.deferredUntil.timeIntervalSinceNow>86399);
        puts("macOS wake checks passed");
    }
}
