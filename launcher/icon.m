#import <Cocoa/Cocoa.h>
int main(){
 @autoreleasepool {
 for(int k=0;k<5;k++)for(int scale=1;scale<=2;scale++){
 int pts=((int[]){16,32,128,256,512})[k], n=pts*scale;
 NSBitmapImageRep *img=[[NSBitmapImageRep alloc]initWithBitmapDataPlanes:NULL pixelsWide:n pixelsHigh:n bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
 NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:img];
 NSAffineTransform *tr=[NSAffineTransform transform];[tr scaleBy:n/1024.0];[tr concat];
 // Match the 32-unit Luma panel glyph, leaving macOS icon margins.
 NSAffineTransform *glyph=[NSAffineTransform transform];
 [glyph translateXBy:64 yBy:960];
 [glyph scaleXBy:28 yBy:-28];
 [glyph concat];
 [[NSColor colorWithSRGBRed:70/255.0 green:89/255.0 blue:201/255.0 alpha:1] setFill];
 [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(1,1,30,30) xRadius:8 yRadius:8] fill];
 [NSColor.whiteColor setStroke];
 NSBezierPath *path=[NSBezierPath bezierPath];
 path.lineWidth=2.4;path.lineCapStyle=NSLineCapStyleRound;path.lineJoinStyle=NSLineJoinStyleRound;
 [path moveToPoint:NSMakePoint(8,11)];[path lineToPoint:NSMakePoint(13,16)];[path lineToPoint:NSMakePoint(8,21)];
 [path moveToPoint:NSMakePoint(16,21)];[path lineToPoint:NSMakePoint(23,21)];[path stroke];
 NSBezierPath *star=[NSBezierPath bezierPath];
 [star moveToPoint:NSMakePoint(21,5)];
 [star curveToPoint:NSMakePoint(26,11) controlPoint1:NSMakePoint(21.67,8.33) controlPoint2:NSMakePoint(23.33,10.33)];
 [star curveToPoint:NSMakePoint(21,17) controlPoint1:NSMakePoint(23.33,11.67) controlPoint2:NSMakePoint(21.67,13.67)];
 [star curveToPoint:NSMakePoint(16,11) controlPoint1:NSMakePoint(20.33,13.67) controlPoint2:NSMakePoint(18.67,11.67)];
 [star curveToPoint:NSMakePoint(21,5) controlPoint1:NSMakePoint(18.67,10.33) controlPoint2:NSMakePoint(20.33,8.33)];
 [[NSColor colorWithSRGBRed:173/255.0 green:1 blue:246/255.0 alpha:1] setFill];[star fill];
 [NSGraphicsContext.currentContext flushGraphics];NSGraphicsContext.currentContext=nil;
 NSString *file=[NSString stringWithFormat:@"Enhanced.iconset/icon_%dx%d%@.png",pts,pts,scale==2?@"@2x":@""];
 [[img representationUsingType:NSBitmapImageFileTypePNG properties:@{}]writeToFile:file atomically:YES];
 }
 }return 0;
}
