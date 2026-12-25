// Shared by the source launcher and the packaged application.
static NSAlert *dialog(NSString *title,NSString *note,NSArray *buttons){
    NSAlert *a=[NSAlert new];
    a.messageText=title;
    a.informativeText=note;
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
    if(![task launchAndReturnError:nil])return @{@"error":@"无法启动配置工具，请检查 ChatGPT 安装。"};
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
    return result?:@{@"error":@"读取配置失败，请检查 Luma 安装。"};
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
    NSString *message=[NSString stringWithFormat:@"ChatGPT 设备授权请求\n授权后，发起请求的 Mac 将登录你选择的账号。请先核实请求人和设备，确认同意后再操作。\n%@\n设备码 %@",
                       deviceLoginURL,self.deviceCode];
    [board clearContents];
    return [board setString:(only?self.deviceCode:message) forType:NSPasteboardTypeString];
}
- (void)copyLogin:(NSButton *)sender{
    self.status.stringValue=[self writeLogin:NSPasteboard.generalPasteboard codeOnly:NO]?@"已复制地址和设备码":@"复制失败，请重试";
}
- (void)copyCode:(NSButton *)sender{
    self.status.stringValue=[self writeLogin:NSPasteboard.generalPasteboard codeOnly:YES]?@"已复制设备码":@"复制失败，请重试";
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
    NSImage *icon=[NSImage imageWithSystemSymbolName:@"doc.on.doc" accessibilityDescription:@"复制设备码"];
    NSButton *single=[NSButton buttonWithImage:icon target:link action:@selector(copyCode:)];
    single.imagePosition=NSImageOnly;
    single.title=@"";
    single.bordered=NO;
    single.symbolConfiguration=[NSImageSymbolConfiguration configurationWithPointSize:18 weight:NSFontWeightRegular];
    single.toolTip=@"复制设备码";
    [single setAccessibilityLabel:@"复制设备码"];
    single.frame=NSMakeRect(306,11,40,40);
    [row.contentView addSubview:single];
    NSButton *open=[NSButton buttonWithTitle:@"打开官方授权页面" target:link action:@selector(openPage:)];
    open.frame=NSMakeRect(0,30,174,34);
    NSButton *copy=[NSButton buttonWithTitle:@"复制地址和设备码" target:link action:@selector(copyLogin:)];
    copy.frame=NSMakeRect(186,30,174,34);
    [box addSubview:open];[box addSubview:copy];
    for(NSButton *button in @[single,open,copy]){
        [button bind:NSEnabledBinding toObject:link withKeyPath:@"deviceCode" options:@{NSValueTransformerNameBindingOption:NSIsNotNilTransformerName}];
    }
    link.status=[NSTextField labelWithString:@"正在获取设备码…"];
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
    NSAlert *a=dialog(@"ChatGPT 设备码登录",@"授权后，这台 Mac 将登录授权人选择的账号。仅与知情同意的账号持有人分享。",@[@"取消登录"]);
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
                    link.status.stringValue=@"等待授权，完成后窗口会自动关闭";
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
    [dialog(@"登录未完成",@"请检查网络和浏览器授权，再从菜单栏重试。",@[@"知道了"]) runModal];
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
    self.keyField.placeholderString=[address isEqual:self.savedURL]?@"留空沿用当前地址的密钥":@"粘贴个人 API Key";
}
@end

static NSButton *autoStartOption(BOOL enabled){
    NSButton *option=[NSButton checkboxWithTitle:@"登录或保存后自动启动或重启 Codex" target:nil action:nil];
    option.state=enabled?NSControlStateValueOn:NSControlStateValueOff;
    [option sizeToFit];
    return option;
}

static BOOL proxyForm(NSString *dir,NSDictionary *state,BOOL *automatic){
    NSMutableArray *buttons=[@[@"获取模型",@"取消"] mutableCopy];
    if([state[@"good"] isKindOfClass:NSString.class])[buttons addObject:@"恢复上次可用配置"];
    NSString *note=state[@"status"]?:@"填写兼容 OpenAI Responses API 的服务地址和 API Key。";
    NSAlert *a=dialog(@"第三方 API",note,buttons);
    NSTextField *url=[NSTextField textFieldWithString:state[@"url"]?:@""];
    url.placeholderString=@"https://…/v1";
    NSSecureTextField *key=[AccountKeyField new];
    key.placeholderString=[state[@"saved"] boolValue]?@"留空沿用当前地址的密钥":@"粘贴个人 API Key";
    __attribute__((objc_precise_lifetime)) AccountAddressDelegate *addressDelegate=[AccountAddressDelegate new];
    addressDelegate.keyField=key;
    addressDelegate.savedURL=[state[@"saved"] boolValue]?state[@"url"]:nil;
    url.delegate=addressDelegate;
    NSView *box=[[NSView alloc] initWithFrame:NSMakeRect(0,0,350,112)];
    NSTextField *address=[NSTextField labelWithString:@"API 地址"];
    NSTextField *label=[NSTextField labelWithString:@"API Key"];
    address.frame=NSMakeRect(0,92,350,18);
    url.frame=NSMakeRect(0,61,350,26);
    label.frame=NSMakeRect(0,34,350,18);
    key.frame=NSMakeRect(0,3,350,26);
    for(NSView *view in @[address,url,label,key])[box addSubview:view];
    a.accessoryView=box;
    a.window.initialFirstResponder=url.stringValue.length?key:url;
    NSModalResponse choice;
    while((choice=[a runModal])==NSAlertFirstButtonReturn){
        NSMutableDictionary *form=[@{@"action":@"list",@"url":url.stringValue,@"key":key.stringValue,@"version":state[@"version"]?:@""} mutableCopy];
        NSAlert *progress=dialog(@"正在获取模型…",@"正在验证 API 地址和密钥。",@[]);
        [progress.window center];[progress.window orderFront:nil];
        NSDictionary *list=accountRequest(dir,form);
        [progress.window orderOut:nil];
        if(list[@"error"]){
            a.informativeText=list[@"error"];
            if([a.informativeText containsString:@"配置已变化"]){
                [dialog(@"配置已变化",a.informativeText,@[@"重新加载设置"]) runModal];
                return proxyForm(dir,accountRequest(dir,@{@"action":@"state"}),automatic);
            }
            continue;
        }
        NSPopUpButton *models=[[NSPopUpButton alloc] initWithFrame:NSMakeRect(0,0,320,28) pullsDown:NO];
        [models addItemsWithTitles:list[@"ids"]];
        if([list[@"ids"] containsObject:state[@"model"]])[models selectItemWithTitle:state[@"model"]];
        BOOL missing=[state[@"model"] length]&&![list[@"ids"] containsObject:state[@"model"]];
        NSString *modelNote=missing?@"此 API 没有原默认模型，请选择可用模型。继续旧对话时也请检查模型选择。":@"已获取模型。保存后将在下次启动时使用所选模型。";
        NSAlert *confirm=dialog(@"选择默认模型",modelNote,@[@"保存",@"返回"]);
        NSButton *option=autoStartOption(*automatic);
        NSView *box=[[NSView alloc] initWithFrame:NSMakeRect(0,0,320,62)];
        [models setFrameOrigin:NSMakePoint(0,34)];
        [box addSubview:models];[box addSubview:option];
        confirm.accessoryView=box;
        if([confirm runModal]!=NSAlertFirstButtonReturn)continue;
        *automatic=option.state==NSControlStateValueOn;
        form[@"action"]=@"save";form[@"model"]=models.titleOfSelectedItem;
        progress.messageText=@"正在验证并保存…";
        [progress.window orderFront:nil];
        NSDictionary *result=accountRequest(dir,form);
        [progress.window orderOut:nil];
        if([result[@"saved"] boolValue])return YES;
        a.informativeText=result[@"error"]?:@"保存失败，请重试。";
        if([a.informativeText containsString:@"配置已变化"]){
            [dialog(@"配置已变化",a.informativeText,@[@"重新加载设置"]) runModal];
            return proxyForm(dir,accountRequest(dir,@{@"action":@"state"}),automatic);
        }
    }
    if(choice==NSAlertThirdButtonReturn&&buttons.count==3){
        NSString *note=[NSString stringWithFormat:@"下次启动将使用 %@",state[@"good"]];
        NSAlert *confirm=dialog(@"恢复上次可用配置？",note,@[@"恢复",@"取消"]);
        NSButton *restart=autoStartOption(*automatic);
        confirm.accessoryView=restart;
        if([confirm runModal]!=NSAlertFirstButtonReturn)return NO;
        NSDictionary *result=accountRequest(dir,@{@"action":@"restore",@"version":state[@"version"]});
        if([result[@"saved"] boolValue]){*automatic=restart.state==NSControlStateValueOn;return YES;}
        [dialog(@"恢复未完成",result[@"error"],@[@"关闭"]) runModal];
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
        [dialog(@"配置已保存",@"无法确认唯一的 Codex 实例，请稍后手动重启。",@[@"知道了"]) runModal];
        return NO;
    }
    NSDictionary *result=accountRequest(dir,@{@"action":@"activity",@"pid":@(app.processIdentifier)});
    NSString *status=result[@"status"];
    if(![status isEqual:@"idle"]){
        NSString *reason=[status isEqual:@"busy"]?@"Codex 有任务正在运行。":@"无法确认 Codex 是否空闲。";
        NSAlert *ask=dialog(@"配置已保存，现在重启 Codex？",[reason stringByAppendingString:@"重启可能中断任务或丢失未发送的内容。选择稍后，配置将在下次启动时生效。"],@[@"稍后",@"仍然重启"]);
        if([ask runModal]!=NSAlertSecondButtonReturn)return NO;
    }
    if(app.terminated||![codexClients() isEqualToArray:@[app]])return NO;
    if([app terminate]){
        NSDate *limit=[NSDate dateWithTimeIntervalSinceNow:30];
        while(!app.terminated&&limit.timeIntervalSinceNow>0)
            [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        if(app.terminated)return codexClients().count==0;
    }
    [dialog(@"配置已保存，未能重启",@"Codex 未正常退出。请保存工作后手动重启。",@[@"知道了"]) runModal];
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
    NSDictionary *query=@{@"action":@"state",@"pid":@(current.processIdentifier)};
    NSDictionary *state;
    for(;;){
        state=accountRequest(dir,query);
        if(!state[@"error"]&&![state[@"blocked"] boolValue])break;
        NSAlert *repair=dialog(@"检查 Codex 配置",state[@"issue"]?:state[@"error"],@[@"重新检查",@"打开配置文件",@"关闭"]);
        NSModalResponse choice=[repair runModal];
        if(choice==NSAlertThirdButtonReturn)return NO;
        if(choice==NSAlertSecondButtonReturn){
            NSString *root=NSProcessInfo.processInfo.environment[@"CODEX_HOME"]?:[NSHomeDirectory() stringByAppendingPathComponent:@".codex"];
            [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:[root stringByAppendingPathComponent:@"config.toml"]]];
        }
    }
    if(!manual&&[state[@"ready"] boolValue])return YES;
    if(!manual&&[state[@"external"] boolValue]){
        NSString *summary=[NSString stringWithFormat:@"%@\n默认模型：%@",state[@"url"],state[@"model"]];
        NSAlert *external=dialog(@"使用现有第三方 API？",summary,@[@"沿用当前配置",@"配置其他 API",@"取消"]);
        NSModalResponse choice=[external runModal];
        if(choice==NSAlertThirdButtonReturn)return NO;
        if(choice==NSAlertFirstButtonReturn){
            NSDictionary *result=accountRequest(dir,@{@"action":@"adopt",@"version":state[@"version"]});
            if([result[@"saved"] boolValue])return YES;
            [dialog(@"无法沿用配置",result[@"error"],@[@"关闭"]) runModal];return NO;
        }
        provider=YES;
    }
    BOOL proxy=!direct;
    if(!provider&&!direct){
        NSString *title=manual?@"登录账号":@"欢迎使用 Codex Luma";
        NSString *note=[state[@"issue"] length]?state[@"issue"]:@"模型仅通过第三方 API 调用。登录 ChatGPT 后仍需配置 API Key。";
        NSAlert *welcome=dialog(title,note,@[@"配置第三方 API",@"ChatGPT 设备码登录（可选）",manual?@"取消":@"暂时跳过"]);
        NSButton *option=autoStartOption(YES);
        welcome.accessoryView=option;
        NSModalResponse choice=[welcome runModal];
        automatic=option.state==NSControlStateValueOn;
        if(choice!=NSAlertFirstButtonReturn&&choice!=NSAlertSecondButtonReturn){
            return NO;
        }
        proxy=choice==NSAlertFirstButtonReturn;
    }
    if(proxy){
        if(!proxyForm(dir,state,&automatic))return NO;
    }else{
        if(!deviceLogin())return NO;
        NSDictionary *result=accountRequest(dir,@{@"action":@"state"});
        if(result[@"error"]){[dialog(@"无法读取第三方 API 配置",result[@"error"],@[@"关闭"]) runModal];return NO;}
        if(![result[@"ready"] boolValue]&&!proxyForm(dir,result,&automatic))return NO;
    }
    if(automatic)return restartAfterSave(dir,0);
    [dialog(@"配置已保存",@"下次启动 Codex 时生效。",@[@"知道了"]) runModal];
    return NO;
}
