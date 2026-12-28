#import "localization.h"
#import <Cocoa/Cocoa.h>
int main(void) {
    @autoreleasepool {
        NSImage *image=[[NSImage alloc] initWithSize:NSMakeSize(560,330)];
        [image lockFocus];
        NSGradient *wash=[[NSGradient alloc] initWithStartingColor:[NSColor colorWithSRGBRed:0.94 green:0.93 blue:1 alpha:1] endingColor:NSColor.whiteColor];
        [wash drawInRect:NSMakeRect(0,0,560,330) angle:90];
        NSColor *ink=[NSColor colorWithSRGBRed:0.19 green:0.15 blue:0.34 alpha:1];
        void (^line)(NSString *,CGFloat,CGFloat,CGFloat)=^(NSString *text,CGFloat y,CGFloat size,CGFloat weight){
            NSDictionary *style=@{NSFontAttributeName:[NSFont systemFontOfSize:size weight:weight],NSForegroundColorAttributeName:ink};
            [text drawAtPoint:NSMakePoint((560-[text sizeWithAttributes:style].width)/2,y) withAttributes:style];
        };
        line(@"Codex Luma",258,27,NSFontWeightSemibold);
        line(LumaText(@"将左侧应用拖入右侧「应用程序」文件夹"),36,14,NSFontWeightRegular);
        NSBezierPath *arrow=[NSBezierPath bezierPath];
        [arrow moveToPoint:NSMakePoint(246,175)];[arrow lineToPoint:NSMakePoint(314,175)];
        [arrow moveToPoint:NSMakePoint(301,188)];[arrow lineToPoint:NSMakePoint(314,175)];[arrow lineToPoint:NSMakePoint(301,162)];
        arrow.lineWidth=4;arrow.lineCapStyle=NSLineCapStyleRound;arrow.lineJoinStyle=NSLineJoinStyleRound;
        [[NSColor colorWithSRGBRed:0.45 green:0.33 blue:0.86 alpha:1] setStroke];[arrow stroke];
        [image unlockFocus];
        return [image.TIFFRepresentation writeToFile:@"dist/background.tiff" atomically:YES]?0:1;
    }
}
