#import <Foundation/Foundation.h>

// Menu items are rebuilt when opened, so read the preference at presentation time.
static inline NSString *LumaText(NSString *source) {
    if(!source.length)return source;
    static NSDictionary *strings;
    static NSString *path;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        path=[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/Codex Luma/language"];
        NSURL *url=[NSBundle.mainBundle URLForResource:@"en" withExtension:@"json"];
        NSData *data=url?[NSData dataWithContentsOfURL:url]:nil;
        strings=data?[NSJSONSerialization JSONObjectWithData:data options:0 error:nil]:nil;
    });
    NSString *mode=[NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
    BOOL chinese=[mode isEqual:@"zh-CN"] || (![mode isEqual:@"en"] && [NSLocale.preferredLanguages.firstObject.lowercaseString hasPrefix:@"zh"]);
    return chinese?source:(strings[source]?:source);
}
