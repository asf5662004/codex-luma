#import <Cocoa/Cocoa.h>
#ifdef STANDALONE
#import "update.h"
#import "assistant.h"
#endif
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
     NSTask *show=[NSTask new];show.executableURL=[NSURL fileURLWithPath:@"/usr/bin/open"];
     show.arguments=@[@"/Applications/ChatGPT.app"];
     if([show launchAndReturnError:&err]) [show waitUntilExit];
     else message=err.localizedDescription;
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
  NSAlert *alert=[NSAlert new];alert.messageText=@"Codex Luma未能启动";alert.informativeText=message;[alert addButtonWithTitle:@"知道了"];[alert runModal];return 1;
 }
}
