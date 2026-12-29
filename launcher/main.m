#import "localization.h"
#import <Cocoa/Cocoa.h>
#ifdef STANDALONE
#import "update.h"
#endif
#if defined(STANDALONE) || defined(LUMA_DEV)
#import "assistant.h"
#endif
#import "account.h"
#import "lifetime.h"
#ifdef STANDALONE
static int finishLaunch(int workerPID, NSRunningApplication *client, BOOL verify){
    BOOL restored=restoreHelper(verify);
    if(verify)return restored?0:1;
    return client?checkForUpdates(workerPID,client):0;
}
#else
@interface SourceSession : NSObject <NSApplicationDelegate>
@property(nonatomic,strong) NSRunningApplication *client;
@end
@implementation SourceSession
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
#ifdef LUMA_DEV
    ensureHelper(NSBundle.mainBundle.bundleURL);
#endif
    [self.client activateWithOptions:0];
    return NO;
}
@end
#endif
int main(int argc,const char **argv){
 @autoreleasepool {
  [NSApplication sharedApplication];
#if defined(STANDALONE) || defined(LUMA_DEV)
  BOOL verifyMenu=argc==2 && !strcmp(argv[1],"--verify-helper");
#ifdef LUMA_DEV
  BOOL restored=restoreHelper(verifyMenu);
  if(verifyMenu)return restored?0:1;
#else
  if(verifyMenu)return finishLaunch(0,nil,YES);
#endif
#endif
#ifdef STANDALONE
  NSString *dir=[NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"engine"];
  BOOL preflight=argc==2 && !strcmp(argv[1],"--preflight");
  if(!preflight && [NSBundle.mainBundle.bundlePath hasPrefix:@"/Volumes/"]){
    NSAlert *alert=[NSAlert new];
    alert.messageText=LumaText(@"请先将 Codex Luma 拖入「应用程序」，再从那里打开。");
    [alert runModal];return 1;
  }
  if(argc==2 && !strcmp(argv[1],"--settings"))return showStartupSettings();
  if(argc==3 && !strcmp(argv[1],"--update"))return checkForUpdates(atoi(argv[2]), nil);
  if(argc==2 && !strcmp(argv[1],"--verify-updater"))return verifyUpdater();
#else
  BOOL preflight=NO;
  NSString *dir=[NSBundle.mainBundle objectForInfoDictionaryKey:@"LumaSourcePath"];
#endif
  if(!preflight && !accountFlow(dir,argc==2?@(argv[1]):@"")){
#ifdef STANDALONE
    ensureHelper(NSBundle.mainBundle.bundleURL);
#endif
    return 0;
  }
retryLaunch:
  ;
  NSString *node=@"/Applications/ChatGPT.app/Contents/Resources/node";
  NSString *message=nil;
  NSFileManager *fm=NSFileManager.defaultManager;
  if (![fm isExecutableFileAtPath:node])message=LumaText(@"未找到 ChatGPT 自带的 Node.js，请检查应用程序目录中的 ChatGPT。");
  else if (![fm fileExistsAtPath:[dir stringByAppendingPathComponent:@"trial.mjs"]])message=[LumaText(@"未找到Codex Luma，请检查") stringByAppendingString:dir];
  else {
   NSTask *p=[NSTask new];
   p.executableURL=[NSURL fileURLWithPath:node];
   p.currentDirectoryURL=[NSURL fileURLWithPath:dir];
   p.arguments=@[@"trial.mjs",preflight?@"preflight":@"start"];
   NSPipe *pipe=[NSPipe pipe];p.standardOutput=pipe;p.standardError=pipe;
   NSError *err=nil;
   if (![p launchAndReturnError:&err])message=err.localizedDescription;
   else {
    NSData *data=[pipe.fileHandleForReading readDataToEndOfFile];
    [p waitUntilExit];
    NSString *log=[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if(preflight){fputs(log.UTF8String,stdout);return p.terminationStatus;}
    if (p.terminationStatus!=0)message=log.length?log:LumaText(@"请查看Codex Luma的实机验证记录。");
    else {
     // Only the launcher which created the monitor owns its local-network permission.
     int clientPID=0,workerPID=0;
     for(NSString *line in [log componentsSeparatedByString:@"\n"]){
       if([line hasPrefix:@"LUMA_SESSION="]&&sscanf(line.UTF8String,"LUMA_SESSION=%d,%d",&clientPID,&workerPID)==2)break;
     }
     NSRunningApplication *client=nil;
     for(NSRunningApplication *app in codexClients()){
       [app activateWithOptions:0];
       if(app.processIdentifier==clientPID)client=app;
     }
#ifdef STANDALONE
     return finishLaunch(workerPID,client,NO);
#else
     NSString *entry=[NSString stringWithFormat:@"%@  %@\n",NSDate.date,log];
     [entry writeToFile:[dir stringByAppendingPathComponent:@".last-launch"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
     if(client){
       __attribute__((objc_precise_lifetime)) SourceSession *delegate=[SourceSession new];
       delegate.client=client;
       NSApp.delegate=delegate;
       runWithClient(client,^{[NSApp terminate:nil];});
     }
     return 0;
#endif
    }
   }
  }
  if(preflight){fprintf(stderr,"%s\n",message.UTF8String);return 1;}
  [NSApp activateIgnoringOtherApps:YES];
  NSDictionary *state=accountRequest(dir,@{@"action":@"state"});
  NSMutableArray *buttons=[@[LumaText(@"重试"),LumaText(@"账号与模型")] mutableCopy];
  BOOL undoMode=[state[@"previousMode"] isKindOfClass:NSString.class];
  if(undoMode)[buttons addObject:[state[@"previousMode"] isEqual:@"chatgpt"]?LumaText(@"恢复 ChatGPT 账号模式"):LumaText(@"恢复第三方 API 模式")];
  else if([state[@"good"] isKindOfClass:NSString.class])[buttons addObject:LumaText(@"恢复上次可用配置")];
  [buttons addObject:LumaText(@"关闭")];
  NSModalResponse choice=[dialog(LumaText(@"Codex Luma 未能启动"),message,buttons) runModal];
  if(choice==NSAlertFirstButtonReturn)goto retryLaunch;
  if(choice==NSAlertSecondButtonReturn&&accountFlow(dir,@"--provider"))goto retryLaunch;
  if(choice==NSAlertThirdButtonReturn&&buttons.count==4){
      NSDictionary *result=accountRequest(dir,@{@"action":undoMode?state[@"previousMode"]:@"restore",@"version":state[@"version"]});
      if([result[@"saved"] boolValue])goto retryLaunch;
      [dialog(LumaText(@"恢复未完成"),result[@"error"],@[LumaText(@"关闭")]) runModal];
  }
  return 1;
 }
}
