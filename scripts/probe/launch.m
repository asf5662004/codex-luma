#import <Cocoa/Cocoa.h>
#import <unistd.h>

// Isolated validation only. Never terminate a process from this observer.
int main(void) {
  @autoreleasepool {
    if(getuid()!=502 || ![NSUserName() isEqual:@"lumatest"])return 2;
    NSWorkspace *workspace=NSWorkspace.sharedWorkspace;
    NSString *identifier=@"com.openai.codex";
    NSURL *url=[NSURL fileURLWithPath:@"/Applications/ChatGPT.app" isDirectory:YES];
    if([NSRunningApplication runningApplicationsWithBundleIdentifier:identifier].count)return 3;
    __block NSRunningApplication *opened=nil;
    __block NSRunningApplication *observed=nil;
    void (^match)(void)=^{
      if(!opened || !observed)return;
      if(![opened isEqual:observed] || opened.terminated ||
         ![opened.bundleURL.path isEqual:url.path] || ![opened.bundleIdentifier isEqual:identifier])exit(4);
      printf("%d\n",opened.processIdentifier);
      exit(0);
    };
    [workspace.notificationCenter addObserverForName:NSWorkspaceDidLaunchApplicationNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *event){
      NSRunningApplication *app=event.userInfo[NSWorkspaceApplicationKey];
      if(![app.bundleIdentifier isEqual:identifier])return;
      observed=app;
      match();
    }];
    NSWorkspaceOpenConfiguration *config=[NSWorkspaceOpenConfiguration configuration];
    config.activates=NO;
    [workspace openApplicationAtURL:url configuration:config completionHandler:^(NSRunningApplication *app,NSError *error){
      dispatch_async(dispatch_get_main_queue(),^{
        if(error || !app)exit(5);
        opened=app;
        match();
      });
    }];
    [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:25]];
    return 6;
  }
}
