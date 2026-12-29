#import <Cocoa/Cocoa.h>
#ifdef LUMA_DEV
#define HELPER_ID @"io.github.asf5662004.codex-luma.dev.helper"
#else
#define HELPER_ID @"io.github.asf5662004.codex-luma.helper"
#endif
#define HELPER_PATH @"Contents/Library/LoginItems/Luma Helper.app"

static inline NSUserDefaults *preferences(void) {
#ifdef LUMA_DEV
    return NSUserDefaults.standardUserDefaults;
#else
    return [[NSUserDefaults alloc] initWithSuiteName:@"io.github.asf5662004.codex-luma.startup"];
#endif
}
static inline NSArray<NSRunningApplication *> *helpers(NSURL *parent) {
    NSURL *url=[parent URLByAppendingPathComponent:HELPER_PATH];
    NSMutableArray *list=[NSMutableArray array];
    for(NSRunningApplication *app in [NSRunningApplication runningApplicationsWithBundleIdentifier:HELPER_ID])
        if([app.bundleURL.path isEqual:url.path]) [list addObject:app];
    return list;
}
static inline void openBundle(NSURL *url, NSArray *args, BOOL separate){
    NSWorkspaceOpenConfiguration *config=[NSWorkspaceOpenConfiguration configuration];
    config.arguments=args;
    config.createsNewApplicationInstance=separate;
    config.activates=NO;
    config.allowsRunningApplicationSubstitution=NO;
    [NSWorkspace.sharedWorkspace openApplicationAtURL:url configuration:config completionHandler:^(NSRunningApplication *app,NSError *error){
        if(error)dispatch_async(dispatch_get_main_queue(),^{[NSApp presentError:error];});
    }];
}
BOOL ensureHelper(NSURL *parent);
BOOL restoreHelper(BOOL verify);
int showStartupSettings(void);
