#import <Cocoa/Cocoa.h>
int main(void){
 @autoreleasepool {
  [NSApplication sharedApplication];
  NSString *dir=[NSBundle.mainBundle objectForInfoDictionaryKey:@"LumaSourcePath"];
  NSString *node=@"/Applications/ChatGPT.app/Contents/Resources/node";
  NSString *message=nil;
  NSFileManager *fm=NSFileManager.defaultManager;
  if (![fm isExecutableFileAtPath:node])message=@"未找到 ChatGPT 自带的 Node.js，请检查应用程序目录中的 ChatGPT。";
  else if (![fm fileExistsAtPath:[dir stringByAppendingPathComponent:@"trial.mjs"]])message=[@"未找到Codex Luma，请检查 " stringByAppendingString:dir];
  else {
   NSTask *p=[NSTask new];
   p.executableURL=[NSURL fileURLWithPath:node];
   p.currentDirectoryURL=[NSURL fileURLWithPath:dir];
   p.arguments=@[@"trial.mjs",@"start"];
   NSPipe *pipe=[NSPipe pipe];p.standardOutput=pipe;p.standardError=pipe;
   NSError *err=nil;
   if (![p launchAndReturnError:&err])message=err.localizedDescription;
   else {
    NSData *data=[pipe.fileHandleForReading readDataToEndOfFile];
    [p waitUntilExit];
    NSString *log=[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    if (p.terminationStatus!=0)message=log.length?log:@"请查看Codex Luma的实机验证记录。";
    else {
     NSTask *show=[NSTask new];show.executableURL=[NSURL fileURLWithPath:@"/usr/bin/open"];
     show.arguments=@[@"/Applications/ChatGPT.app"];
     if([show launchAndReturnError:&err]) [show waitUntilExit];
     else message=err.localizedDescription;
     if (!message) {
      NSString *entry=[NSString stringWithFormat:@"%@  %@\n",NSDate.date,log];
      [entry writeToFile:[dir stringByAppendingPathComponent:@".last-launch"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
      return 0;
     }
    }
   }
  }
  [NSApp activateIgnoringOtherApps:YES];
  NSAlert *alert=[NSAlert new];alert.messageText=@"Codex Luma未能启动";alert.informativeText=message;[alert addButtonWithTitle:@"知道了"];[alert runModal];return 1;
 }
}
