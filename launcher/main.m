#import <Cocoa/Cocoa.h>
#ifdef STANDALONE
#import "update.h"
#import "assistant.h"
#endif
#import "account.h"
int main(int argc,const char **argv){
 @autoreleasepool {
  [NSApplication sharedApplication];
#ifdef STANDALONE
  NSString *dir=[NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"engine"];
  BOOL preflight=argc==2 && !strcmp(argv[1],"--preflight");
  if(!preflight && [NSBundle.mainBundle.bundlePath hasPrefix:@"/Volumes/"]){
    NSAlert *alert=[NSAlert new];
    alert.messageText=@"请先将 Codex Luma 拖入「应用程序」，再从那里打开。";
    [alert runModal];return 1;
  }
  if(argc==2 && !strcmp(argv[1],"--settings"))return showStartupSettings();
  if(argc==3 && !strcmp(argv[1],"--update"))return checkForUpdates(atoi(argv[2]), NO);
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
  if (![fm isExecutableFileAtPath:node])message=@"未找到 ChatGPT 自带的 Node.js，请检查应用程序目录中的 ChatGPT。";
  else if (![fm fileExistsAtPath:[dir stringByAppendingPathComponent:@"trial.mjs"]])message=[@"未找到Codex Luma，请检查 " stringByAppendingString:dir];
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
    if (p.terminationStatus!=0)message=log.length?log:@"请查看Codex Luma的实机验证记录。";
    else {
     for(NSRunningApplication *app in [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"])
       [app activateWithOptions:0];
     if (!message) {
#ifdef STANDALONE
      restoreHelper();
      return checkForUpdates(0, YES);
#else
      NSString *entry=[NSString stringWithFormat:@"%@  %@\n",NSDate.date,log];
      [entry writeToFile:[dir stringByAppendingPathComponent:@".last-launch"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
#endif
      return 0;
     }
    }
   }
  }
  if(preflight){fprintf(stderr,"%s\n",message.UTF8String);return 1;}
  [NSApp activateIgnoringOtherApps:YES];
  NSDictionary *state=accountRequest(dir,@{@"action":@"state"});
  NSMutableArray *buttons=[@[@"重试",@"配置第三方 API"] mutableCopy];
  if([state[@"good"] isKindOfClass:NSString.class])[buttons addObject:@"恢复上次可用配置"];
  [buttons addObject:@"关闭"];
  NSModalResponse choice=[dialog(@"Codex Luma 未能启动",message,buttons) runModal];
  if(choice==NSAlertFirstButtonReturn)goto retryLaunch;
  if(choice==NSAlertSecondButtonReturn&&accountFlow(dir,@"--provider"))goto retryLaunch;
  if(choice==NSAlertThirdButtonReturn&&buttons.count==4){
      NSDictionary *result=accountRequest(dir,@{@"action":@"restore",@"version":state[@"version"]});
      if([result[@"saved"] boolValue])goto retryLaunch;
      [dialog(@"恢复未完成",result[@"error"],@[@"关闭"]) runModal];
  }
  return 1;
 }
}
