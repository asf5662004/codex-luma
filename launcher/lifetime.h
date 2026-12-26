#import <Cocoa/Cocoa.h>

// Watch this specific client, including when a replacement starts immediately.
static inline void runWithClient(NSRunningApplication *client, dispatch_block_t onExit){
    if(client.terminated||client.processIdentifier<=1)return;
    dispatch_source_t exits=dispatch_source_create(DISPATCH_SOURCE_TYPE_PROC,
        client.processIdentifier,DISPATCH_PROC_EXIT,dispatch_get_main_queue());
    if(!exits)return;
    dispatch_source_set_event_handler(exits,onExit);
    dispatch_activate(exits);
    if(!client.terminated)[NSApp run];
    dispatch_source_cancel(exits);
}
