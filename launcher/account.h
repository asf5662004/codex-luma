#import "localization.h"
// Shared by the source launcher and the packaged application.
static NSAlert *dialog(NSString *title,NSString *note,NSArray *buttons){
    NSAlert *a=[NSAlert new];
    a.messageText=title;
    a.informativeText=LumaText(note);
    for(NSString *label in buttons)[a addButtonWithTitle:label];
    [NSApp activateIgnoringOtherApps:YES];
    return a;
}

static NSDictionary *accountRequest(NSString *dir,NSDictionary *request){
    NSTask *task=[NSTask new];
    task.executableURL=[NSURL fileURLWithPath:@"/Applications/ChatGPT.app/Contents/Resources/node"];
    task.arguments=@[[dir stringByAppendingPathComponent:@"scripts/launcher-account.mjs"]];
    NSPipe *input=[NSPipe pipe],*output=[NSPipe pipe];
    task.standardInput=input;
    task.standardOutput=output;
    task.standardError=NSFileHandle.fileHandleWithNullDevice;
    if(![task launchAndReturnError:nil])return @{@"error":LumaText(@"无法启动配置工具，请检查 ChatGPT 安装。")};
    NSData *body=[NSJSONSerialization dataWithJSONObject:request options:0 error:nil];
    [input.fileHandleForWriting writeData:body error:nil];
    [input.fileHandleForWriting closeFile];
    __block NSData *data=nil;
    dispatch_group_t group=dispatch_group_create();
    dispatch_group_async(group,dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        data=[output.fileHandleForReading readDataToEndOfFile];
        [task waitUntilExit];
    });
    while(dispatch_group_wait(group,DISPATCH_TIME_NOW))
        [NSRunLoop.currentRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.04]];
    NSDictionary *result=[NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    return result?:@{@"error":LumaText(@"读取配置失败，请检查 Luma 安装。")};
}

static NSString *const deviceLoginURL=@"https://auth.openai.com/codex/device";

@interface DeviceLoginLink : NSObject
@property(nonatomic,copy) NSString *deviceCode;
@property(nonatomic,strong) NSTextField *status;
- (void)copyLogin:(NSButton *)sender;
- (void)copyCode:(NSButton *)sender;
- (void)openPage:(id)sender;
@end
@implementation DeviceLoginLink
- (BOOL)writeLogin:(NSPasteboard *)board codeOnly:(BOOL)only{
    if(!self.deviceCode.length)return NO;
    NSString *message=[NSString stringWithFormat:LumaText(@"ChatGPT 设备授权请求\n授权后，发起请求的 Mac 将登录你选择的账号。请先核实请求人和设备，确认同意后再操作。\n%@\n设备码 %@"),
                       deviceLoginURL,self.deviceCode];
    [board clearContents];
    return [board setString:(only?self.deviceCode:message) forType:NSPasteboardTypeString];
}
- (void)copyLogin:(NSButton *)sender{
    self.status.stringValue=[self writeLogin:NSPasteboard.generalPasteboard codeOnly:NO]?LumaText(@"已复制地址和设备码"):LumaText(@"复制失败，请重试");
}
- (void)copyCode:(NSButton *)sender{
    self.status.stringValue=[self writeLogin:NSPasteboard.generalPasteboard codeOnly:YES]?LumaText(@"已复制设备码"):LumaText(@"复制失败，请重试");
}
- (void)openPage:(id)sender{
    [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:deviceLoginURL]];
}
@end

static NSView *deviceLoginPanel(DeviceLoginLink *link,NSTextField *code){
    NSView *box=[[NSView alloc] initWithFrame:NSMakeRect(0,0,360,142)];
    NSBox *row=[[NSBox alloc] initWithFrame:NSMakeRect(0,78,360,64)];
    row.boxType=NSBoxCustom;
    row.titlePosition=NSNoTitle;
    row.contentViewMargins=NSZeroSize;
    row.cornerRadius=12;
    row.borderWidth=1;
    row.borderColor=NSColor.separatorColor;
    row.fillColor=NSColor.controlBackgroundColor;
    [box addSubview:row];
    code.frame=NSMakeRect(14,16,280,30);
    code.font=[NSFont monospacedSystemFontOfSize:21 weight:NSFontWeightSemibold];
    code.selectable=YES;
    [row.contentView addSubview:code];
    NSImage *icon=[NSImage imageWithSystemSymbolName:@"doc.on.doc" accessibilityDescription:LumaText(@"复制设备码")];
    NSButton *single=[NSButton buttonWithImage:icon target:link action:@selector(copyCode:)];
    single.imagePosition=NSImageOnly;
    single.title=@"";
    single.bordered=NO;
    single.symbolConfiguration=[NSImageSymbolConfiguration configurationWithPointSize:18 weight:NSFontWeightRegular];
    single.toolTip=LumaText(@"复制设备码");
    [single setAccessibilityLabel:LumaText(@"复制设备码")];
    single.frame=NSMakeRect(306,11,40,40);
    [row.contentView addSubview:single];
    NSButton *open=[NSButton buttonWithTitle:LumaText(@"打开官方授权页面") target:link action:@selector(openPage:)];
    open.frame=NSMakeRect(0,30,174,34);
    NSButton *copy=[NSButton buttonWithTitle:LumaText(@"复制地址和设备码") target:link action:@selector(copyLogin:)];
    copy.frame=NSMakeRect(186,30,174,34);
    [box addSubview:open];[box addSubview:copy];
    for(NSButton *button in @[single,open,copy]){
        [button bind:NSEnabledBinding toObject:link withKeyPath:@"deviceCode" options:@{NSValueTransformerNameBindingOption:NSIsNotNilTransformerName}];
    }
    link.status=[NSTextField labelWithString:LumaText(@"正在获取设备码…")];
    link.status.frame=NSMakeRect(0,2,360,18);
    link.status.alignment=NSTextAlignmentCenter;
    link.status.font=[NSFont systemFontOfSize:12];
    link.status.textColor=NSColor.secondaryLabelColor;
    [box addSubview:link.status];
    return box;
}

static BOOL deviceLogin(void){
    NSTask *task=[NSTask new];
    task.executableURL=[NSURL fileURLWithPath:@"/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"];
    task.arguments=@[@"login",@"--device-auth"];
    NSPipe *pipe=[NSPipe pipe];
    task.standardOutput=task.standardError=pipe;
    NSFileHandle *reader=pipe.fileHandleForReading;
    NSMutableData *output=[NSMutableData data];
    reader.readabilityHandler=^(NSFileHandle *handle){
        NSData *chunk=handle.availableData;
        if(!chunk.length){handle.readabilityHandler=nil;return;}
        @synchronized(output){if(output.length<32768)[output appendData:chunk];}
    };
    NSError *error=nil;
    if(![task launchAndReturnError:&error]){reader.readabilityHandler=nil;[NSApp presentError:error];return NO;}
    NSAlert *a=dialog(LumaText(@"ChatGPT 设备码登录"),LumaText(@"授权后，这台 Mac 将登录授权人选择的账号。仅与知情同意的账号持有人分享。"),@[LumaText(@"取消登录")]);
    NSTextField *code=[NSTextField labelWithString:@"••••-•••••"];
    DeviceLoginLink *link=[DeviceLoginLink new];
    a.accessoryView=deviceLoginPanel(link,code);
    NSRegularExpression *ansi=[NSRegularExpression regularExpressionWithPattern:@"\\x1b\\[[0-9;]*m" options:0 error:nil];
    NSRegularExpression *pattern=[NSRegularExpression regularExpressionWithPattern:@"(?m)^[ \\t]*([A-Z0-9]{3,8}-[A-Z0-9]{3,8})[ \\t]*\\r?$" options:0 error:nil];
    NSTimer *timer=[NSTimer timerWithTimeInterval:0.25 repeats:YES block:^(NSTimer *t){
        if(!link.deviceCode){
            NSString *text;
            @synchronized(output){text=[[NSString alloc] initWithData:output encoding:NSUTF8StringEncoding];}
            if(text.length){
                text=[ansi stringByReplacingMatchesInString:text options:0 range:NSMakeRange(0,text.length) withTemplate:@""];
                NSTextCheckingResult *match=[pattern firstMatchInString:text options:0 range:NSMakeRange(0,text.length)];
                if(match){
                    link.deviceCode=[text substringWithRange:[match rangeAtIndex:1]];
                    code.stringValue=link.deviceCode;
                    code.font=[NSFont monospacedSystemFontOfSize:MIN(21,430.0/link.deviceCode.length) weight:NSFontWeightSemibold];
                    link.status.stringValue=LumaText(@"等待授权，完成后窗口会自动关闭");
                }
            }
        }
        if(!task.running)[NSApp stopModalWithCode:NSModalResponseOK];
    }];
    [NSRunLoop.mainRunLoop addTimer:timer forMode:NSModalPanelRunLoopMode];
    NSModalResponse response=[a runModal];
    [timer invalidate];
    reader.readabilityHandler=nil;
    if(response!=NSModalResponseOK){if(task.running)[task terminate];return NO;}
    if(!task.terminationStatus)return YES;
    [dialog(LumaText(@"登录未完成"),LumaText(@"请检查网络和浏览器授权，再从菜单栏重试。"),@[LumaText(@"知道了")]) runModal];
    return NO;
}

// The menu-bar launcher has no Edit menu to forward keyboard shortcuts.
@interface AccountKeyField : NSSecureTextField
@end
@implementation AccountKeyField
- (BOOL)performKeyEquivalent:(NSEvent *)event{
    if((event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask)==NSEventModifierFlagCommand){
        if([event.charactersIgnoringModifiers isEqual:@"v"]){[self.currentEditor paste:nil];return YES;}
        if([event.charactersIgnoringModifiers isEqual:@"a"]){[self selectText:nil];return YES;}
    }
    return [super performKeyEquivalent:event];
}
@end

@interface AccountAddressDelegate : NSObject <NSTextFieldDelegate>
@property(nonatomic,strong) NSSecureTextField *keyField;
@property(nonatomic,copy) NSString *savedURL;
@end
@implementation AccountAddressDelegate
- (void)controlTextDidChange:(NSNotification *)note{
    NSTextField *field=note.object;
    self.keyField.stringValue=@"";
    NSString *address=[field.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    while([address hasSuffix:@"/"])address=[address substringToIndex:address.length-1];
    self.keyField.placeholderString=[address isEqual:self.savedURL]?LumaText(@"留空沿用当前地址的密钥"):LumaText(@"粘贴个人 API Key");
}
@end

static NSButton *autoStartOption(BOOL enabled){
    NSButton *option=[NSButton checkboxWithTitle:LumaText(@"登录或保存后自动启动或重启 Codex") target:nil action:nil];
    option.state=enabled?NSControlStateValueOn:NSControlStateValueOff;
    [option sizeToFit];
    return option;
}

static BOOL proxyForm(NSString *dir,NSDictionary *state,BOOL *automatic){
    BOOL cached=[state[@"selectedId"] isKindOfClass:NSString.class]&&[state[@"ids"] count]>0;
    NSMutableArray *buttons=[@[cached?LumaText(@"选择模型"):LumaText(@"获取模型"),LumaText(@"取消")] mutableCopy];
    if([state[@"good"] isKindOfClass:NSString.class])[buttons addObject:LumaText(@"恢复上次可用配置")];
    BOOL official=[state[@"mainMode"] isEqual:@"chatgpt"];
    NSString *switchTitle=official?LumaText(@"切换至第三方 API"):LumaText(@"切换至 ChatGPT 账号");
    if(!official||cached)[buttons addObject:switchTitle];
    if(cached)[buttons addObject:LumaText(@"刷新模型")];
    NSInteger modeIndex=[buttons indexOfObject:switchTitle];
    NSInteger refreshIndex=[buttons indexOfObject:LumaText(@"刷新模型")];
    NSString *note=[state[@"issue"] length]?state[@"issue"]:(state[@"status"]?:LumaText(@"填写兼容 OpenAI Responses API 的服务地址和 API Key。仅在通过 Luma 启动时生效。"));
    NSAlert *a=dialog(LumaText(@"账号与模型"),note,buttons);
    NSTextField *url=[NSTextField textFieldWithString:state[@"url"]?:@""];
    url.placeholderString=@"https://…/v1";
    NSSecureTextField *key=[AccountKeyField new];
    key.placeholderString=[state[@"saved"] boolValue]?LumaText(@"留空沿用当前地址的密钥"):LumaText(@"粘贴个人 API Key");
    __attribute__((objc_precise_lifetime)) AccountAddressDelegate *addressDelegate=[AccountAddressDelegate new];
    addressDelegate.keyField=key;
    addressDelegate.savedURL=[state[@"saved"] boolValue]?state[@"url"]:nil;
    url.delegate=addressDelegate;
    NSView *box=[[NSView alloc] initWithFrame:NSMakeRect(0,0,350,170)];
    NSTextField *address=[NSTextField labelWithString:LumaText(@"API 地址")];
    NSTextField *label=[NSTextField labelWithString:@"API Key"];
    address.frame=NSMakeRect(0,92,350,18);
    url.frame=NSMakeRect(0,61,350,26);
    label.frame=NSMakeRect(0,34,350,18);
    key.frame=NSMakeRect(0,3,350,26);
    NSTextField *apiName=[NSTextField textFieldWithString:state[@"displayName"]?:@""];
    NSTextField *nameLabel=[NSTextField labelWithString:LumaText(@"API 名称（可选）")];
    nameLabel.frame=NSMakeRect(0,150,350,18);
    apiName.frame=NSMakeRect(0,119,350,26);
    for(NSView *view in @[nameLabel,apiName,address,url,label,key])[box addSubview:view];
    a.accessoryView=box;
    a.window.initialFirstResponder=url.stringValue.length?key:url;
    NSModalResponse choice;
    while(YES){
        choice=[a runModal];
        BOOL refresh=cached&&choice-NSAlertFirstButtonReturn==refreshIndex;
        if(choice!=NSAlertFirstButtonReturn&&!refresh)break;
        BOOL useCache=cached&&!refresh&&[url.stringValue isEqual:state[@"url"]]&&!key.stringValue.length;
        NSMutableDictionary *form=[@{@"action":@"list",@"url":url.stringValue,@"key":key.stringValue,@"version":state[@"version"]?:@""} mutableCopy];
        NSAlert *progress=dialog(LumaText(@"正在获取模型…"),LumaText(@"正在验证 API 地址和密钥。"),@[]);
        NSDictionary *list=state;
        [progress.window center];
        if(!useCache){
            [progress.window orderFront:nil];
            list=accountRequest(dir,form);
            [progress.window orderOut:nil];
        }
        if(list[@"error"]){
            a.informativeText=list[@"error"];
            if([a.informativeText containsString:LumaText(@"配置已变化")]){
                [dialog(LumaText(@"配置已变化"),a.informativeText,@[LumaText(@"重新加载设置")]) runModal];
                return proxyForm(dir,accountRequest(dir,@{@"action":@"state"}),automatic);
            }
            continue;
        }
        NSPopUpButton *models=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(0,0,320,28) pullsDown:NO];
        [models addItemsWithTitles:list[@"ids"]];
        if([list[@"ids"] containsObject:state[@"model"]])[models selectItemWithTitle:state[@"model"]];
        BOOL missing=[state[@"model"] length]&&![list[@"ids"] containsObject:state[@"model"]];
        NSString *modelNote=missing?LumaText(@"此 API 没有原默认模型，请选择可用模型。继续旧对话时也请检查模型选择。"):(useCache?LumaText(@"使用已缓存的模型列表。保存后将在下次启动时生效。"):LumaText(@"已获取模型。保存后将在下次启动时使用所选模型。"));
        if(official)modelNote=LumaText(@"此配置仅用于辅助 AI。主对话继续使用 ChatGPT 账号。");
        NSAlert *confirm=dialog(LumaText(@"选择默认模型"),modelNote,@[LumaText(@"保存"),LumaText(@"返回")]);
        NSButton *option=autoStartOption(*automatic&&!official);
        option.hidden=official;
        NSView *box=[[NSView alloc] initWithFrame:NSMakeRect(0,0,320,62)];
        [models setFrameOrigin:NSMakePoint(0,34)];
        [box addSubview:models];[box addSubview:option];
        confirm.accessoryView=box;
        if([confirm runModal]!=NSAlertFirstButtonReturn)continue;
        *automatic=option.state==NSControlStateValueOn;
        form[@"displayName"]=apiName.stringValue;form[@"action"]=@"save";form[@"model"]=models.titleOfSelectedItem;
        progress.messageText=LumaText(@"正在保存配置…");
        [progress.window orderFront:nil];
        NSDictionary *result=accountRequest(dir,form);
        [progress.window orderOut:nil];
        if([result[@"saved"] boolValue])return YES;
        a.informativeText=result[@"error"]?:LumaText(@"保存失败，请重试。");
        if([a.informativeText containsString:LumaText(@"配置已变化")]){
            [dialog(LumaText(@"配置已变化"),a.informativeText,@[LumaText(@"重新加载设置")]) runModal];
            return proxyForm(dir,accountRequest(dir,@{@"action":@"state"}),automatic);
        }
    }
    if(modeIndex!=NSNotFound&&choice-NSAlertFirstButtonReturn==modeIndex){
        NSString *message=official?[NSString stringWithFormat:LumaText(@"主对话将使用 %@ · %@，由第三方服务商计费。"),state[@"url"],state[@"model"]]:LumaText(@"主对话将使用 ChatGPT 账号额度。第三方 API 配置会保留供辅助 AI 使用。");
        if([dialog(switchTitle,message,@[LumaText(@"取消"),LumaText(@"确认切换")]) runModal]!=NSAlertSecondButtonReturn)return NO;
        if(!official&&![state[@"chatGPT"] boolValue]&&!deviceLogin())return NO;
        NSDictionary *result=accountRequest(dir,@{@"action":official?@"proxy":@"chatgpt",@"version":state[@"version"]});
        if([result[@"saved"] boolValue])return YES;
        [dialog(LumaText(@"切换未完成"),result[@"error"]?:LumaText(@"请重新检查设置。"),@[LumaText(@"关闭")]) runModal];
        return NO;
    }
    if(choice==NSAlertThirdButtonReturn&&[state[@"good"] isKindOfClass:NSString.class]){
        NSString *note=[NSString stringWithFormat:LumaText(@"下次启动将使用 %@"),state[@"good"]];
        NSAlert *confirm=dialog(LumaText(@"恢复上次可用配置？"),note,@[LumaText(@"恢复"),LumaText(@"取消")]);
        NSButton *restart=autoStartOption(*automatic);
        confirm.accessoryView=restart;
        if([confirm runModal]!=NSAlertFirstButtonReturn)return NO;
        NSDictionary *result=accountRequest(dir,@{@"action":@"restore",@"version":state[@"version"]});
        if([result[@"saved"] boolValue]){*automatic=restart.state==NSControlStateValueOn;return YES;}
        [dialog(LumaText(@"恢复未完成"),result[@"error"],@[LumaText(@"关闭")]) runModal];
    }
    return NO;
}

static NSArray *codexClients(void){
    return [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.openai.codex"];
}

static BOOL restartAfterSave(NSString *dir,pid_t expected){
    NSArray *clients=codexClients();
    if(!clients.count)return expected==0;
    NSRunningApplication *app=clients.firstObject;
    if(clients.count!=1||![app.bundleURL.path isEqual:@"/Applications/ChatGPT.app"]||
       (expected&&expected!=app.processIdentifier)){
        [dialog(LumaText(@"配置已保存"),LumaText(@"无法确认唯一的 Codex 实例，请稍后手动重启。"),@[LumaText(@"知道了")]) runModal];
        return NO;
    }
    NSDictionary *result=accountRequest(dir,@{@"action":@"activity",@"pid":@(app.processIdentifier)});
    NSString *status=result[@"status"];
    if([status isEqual:@"busy"]){
        NSAlert *ask=dialog(LumaText(@"Codex 有任务正在运行"),LumaText(@"可在全部任务结束后重启。选择稍后，配置将在下次启动时生效。"),@[LumaText(@"稍后"),LumaText(@"任务完成后重启")]);
        if([ask runModal]!=NSAlertSecondButtonReturn)return NO;
        NSAlert *wait=dialog(LumaText(@"等待任务完成"),LumaText(@"全部任务空闲后将自动重启 Codex。请先保存草稿。"),@[LumaText(@"取消自动重启")]);
        NSModalSession session=[NSApp beginModalSessionForWindow:wait.window];
        BOOL cancelled=NO;
        while([status isEqual:@"busy"]&&!app.terminated){
            NSDate *next=[NSDate dateWithTimeIntervalSinceNow:4];
            while(next.timeIntervalSinceNow>0){
                if([NSApp runModalSession:session]!=NSModalResponseContinue){cancelled=YES;break;}
                [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.1]];
            }
            if(cancelled||app.terminated)break;
            status=accountRequest(dir,@{@"action":@"activity",@"pid":@(app.processIdentifier)})[@"status"];
        }
        [NSApp endModalSession:session];[wait.window orderOut:nil];
        if(cancelled||app.terminated)return NO;
    }
    if(![status isEqual:@"idle"]){
        NSString *reason=[status isEqual:@"draft"]?LumaText(@"存在未发送的草稿或附件，已暂缓重启。下次启动时生效。"):LumaText(@"无法确认所有任务均已空闲，已暂缓重启。下次启动时生效。");
        [dialog(LumaText(@"配置已保存"),reason,@[LumaText(@"知道了")]) runModal];
        return NO;
    }
    if(app.terminated||![codexClients() isEqualToArray:@[app]])return NO;
    if([app terminate]){
        NSDate *limit=[NSDate dateWithTimeIntervalSinceNow:30];
        while(!app.terminated&&limit.timeIntervalSinceNow>0)
            [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        if(app.terminated)return codexClients().count==0;
    }
    [dialog(LumaText(@"配置已保存，未能重启"),LumaText(@"Codex 未正常退出。请保存工作后手动重启。"),@[LumaText(@"知道了")]) runModal];
    return NO;
}

static BOOL accountFlow(NSString *dir,NSString *flag){
    if([flag hasPrefix:@"--restart-saved="]){
        int pid=[flag substringFromIndex:[@"--restart-saved=" length]].intValue;
        return pid>1&&restartAfterSave(dir,pid);
    }
    BOOL direct=[flag isEqual:@"--login"]||[flag isEqual:@"--login-later"];
    BOOL automatic=![flag isEqual:@"--login-later"];
    BOOL provider=[flag isEqual:@"--provider"],manual=direct||provider||[flag isEqual:@"--account"];


    NSArray *clients=codexClients();
    NSRunningApplication *current=clients.count==1?clients.firstObject:nil;
    NSDictionary *query=@{@"action":(manual?@"state":@"startup"),@"pid":@(current.processIdentifier)};
    NSDictionary *state;
    for(;;){
        state=accountRequest(dir,query);
        if(!state[@"error"]&&![state[@"blocked"] boolValue])break;
        NSAlert *repair=dialog(LumaText(@"检查 Codex 配置"),state[@"issue"]?:state[@"error"],@[LumaText(@"重新检查"),LumaText(@"打开配置文件"),LumaText(@"关闭")]);
        NSModalResponse choice=[repair runModal];
        if(choice==NSAlertThirdButtonReturn)return NO;
        if(choice==NSAlertSecondButtonReturn){
            NSString *root=NSProcessInfo.processInfo.environment[@"CODEX_HOME"]?:[NSHomeDirectory() stringByAppendingPathComponent:@".codex"];
            [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:[root stringByAppendingPathComponent:@"config.toml"]]];
        }
    }
    if(!manual){
        if([state[@"mainMode"] isEqual:@"chatgpt"]){
            if([state[@"chatGPT"] boolValue])return YES;
            NSModalResponse action=[dialog(LumaText(@"需要登录 ChatGPT"),LumaText(@"主对话已选择账号模式。登录后才能使用该模式。"),@[LumaText(@"登录 ChatGPT"),LumaText(@"账号与模型"),LumaText(@"取消")]) runModal];
            if(action==NSAlertFirstButtonReturn)return deviceLogin();
            if(action==NSAlertSecondButtonReturn)return proxyForm(dir,state,&automatic);
            return NO;
        }
        if([state[@"adopted"] boolValue]){
            NSString *summary=[NSString stringWithFormat:LumaText(@"API 地址：%@\n默认模型：%@\n\n已从 config.toml 清除第三方连接。仅通过 Luma 启动时动态加载。请在 Luma 的「账号与模型」中修改或切换主对话。"),state[@"url"],state[@"model"]];
            if([dialog(LumaText(@"第三方 API 已导入 Luma"),summary,@[LumaText(@"知道了"),LumaText(@"管理 API")]) runModal]!=NSAlertSecondButtonReturn)return YES;
            provider=YES;
        }else if([state[@"ready"] boolValue]||[state[@"native"] boolValue])return YES;
        else if([state[@"managed"] boolValue])provider=YES;
        else if(![state[@"issue"] length]&&[state[@"signed"] boolValue])return YES;
    }
    if(!provider&&!direct){
        NSString *note=[state[@"issue"] length]?[LumaText(state[@"issue"]) stringByAppendingString:LumaText(@"\n直接使用将保留原配置，第三方服务可能仍需修复。")]:LumaText(@"可直接使用 Codex 原有配置，之后也可以在 Luma 设置中绑定第三方 API。");
        NSAlert *welcome=manual?dialog(LumaText(@"登录账号"),note,@[LumaText(@"登录 ChatGPT"),LumaText(@"配置第三方 API"),LumaText(@"取消")]):dialog(LumaText(@"欢迎使用 Codex Luma"),note,@[LumaText(@"直接使用"),LumaText(@"登录 ChatGPT"),LumaText(@"配置第三方 API")]);
        NSModalResponse choice=[welcome runModal];
        if(manual&&choice==NSAlertThirdButtonReturn)return NO;
        if(!manual&&choice==NSAlertFirstButtonReturn){
            NSDictionary *result=accountRequest(dir,@{@"action":@"native",@"version":state[@"version"]});
            if([result[@"saved"] boolValue])return YES;
            [dialog(LumaText(@"无法保存启动选择"),result[@"error"],@[LumaText(@"关闭")]) runModal];
            return NO;
        }
        provider=choice==(manual?NSAlertSecondButtonReturn:NSAlertThirdButtonReturn);
    }
    if(provider){
        if(!proxyForm(dir,state,&automatic))return [state[@"adopted"] boolValue];
    }else{
        if(!deviceLogin())return NO;
        if(!direct&&![state[@"mainMode"] isEqual:@"proxy"]){
            NSDictionary *result=accountRequest(dir,@{@"action":@"chatgpt",@"version":state[@"version"]});
            if(![result[@"saved"] boolValue]){[dialog(LumaText(@"切换未完成"),result[@"error"]?:LumaText(@"请重新检查设置。"),@[LumaText(@"关闭")]) runModal];return NO;}
        }
    }
    if(automatic)return restartAfterSave(dir,0);
    [dialog(LumaText(@"配置已保存"),LumaText(@"下次启动 Codex 时生效。"),@[LumaText(@"知道了")]) runModal];
    return NO;
}
