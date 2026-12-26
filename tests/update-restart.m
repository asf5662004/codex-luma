// Run with the Sparkle framework from scripts/standalone.zsh. No real client is targeted.
#import "../launcher/update.m"

@interface FakeClient : NSObject
@property BOOL refused;
@property int requests;
@end
@implementation FakeClient
- (BOOL)terminate { self.requests++; return !self.refused; }
@end

@interface TestUpdate : UpdateSession
@property(strong) FakeClient *current;
@property BOOL busy;
@property int warnings;
@end
@implementation TestUpdate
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
    }
}
