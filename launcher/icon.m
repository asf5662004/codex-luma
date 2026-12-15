#import <Cocoa/Cocoa.h>
int main(){
 @autoreleasepool {
 for(int k=0;k<5;k++)for(int scale=1;scale<=2;scale++){
 int pts=((int[]){16,32,128,256,512})[k], n=pts*scale;
 NSBitmapImageRep *img=[[NSBitmapImageRep alloc]initWithBitmapDataPlanes:NULL pixelsWide:n pixelsHigh:n bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
 NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:img];
 NSAffineTransform *tr=[NSAffineTransform transform];[tr scaleBy:n/1024.0];[tr concat];
 NSBezierPath *box=[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(93,93,838,838) xRadius:192 yRadius:192];
 NSGradient *gr=[[NSGradient alloc]initWithStartingColor:[NSColor colorWithSRGBRed:0.31 green:0.78 blue:1 alpha:1] endingColor:[NSColor colorWithSRGBRed:0.16 green:0.14 blue:0.74 alpha:1]];
 [gr drawInBezierPath:box angle:-65];
 [NSColor.whiteColor set];
 NSBezierPath *path=[NSBezierPath bezierPath];path.lineWidth=75;path.lineCapStyle=NSLineCapStyleRound;path.lineJoinStyle=NSLineJoinStyleRound;
 [path moveToPoint:NSMakePoint(286,661)];[path lineToPoint:NSMakePoint(448,510)];[path lineToPoint:NSMakePoint(286,359)];[path moveToPoint:NSMakePoint(517,359)];[path lineToPoint:NSMakePoint(725,359)];[path stroke];
 NSBezierPath *star=[NSBezierPath bezierPath];[star moveToPoint:NSMakePoint(677,805)];
 [star curveToPoint:NSMakePoint(832,650) controlPoint1:NSMakePoint(705,685) controlPoint2:NSMakePoint(712,678)];
 [star curveToPoint:NSMakePoint(677,495) controlPoint1:NSMakePoint(712,622) controlPoint2:NSMakePoint(705,615)];
 [star curveToPoint:NSMakePoint(522,650) controlPoint1:NSMakePoint(649,615) controlPoint2:NSMakePoint(642,622)];
 [star curveToPoint:NSMakePoint(677,805) controlPoint1:NSMakePoint(642,678) controlPoint2:NSMakePoint(649,685)];
 [[NSColor colorWithSRGBRed:0.72 green:1 blue:0.97 alpha:1] set];[star fill];
 [NSGraphicsContext.currentContext flushGraphics];NSGraphicsContext.currentContext=nil;
 NSString *file=[NSString stringWithFormat:@"Enhanced.iconset/icon_%dx%d%@.png",pts,pts,scale==2?@"@2x":@""];
 [[img representationUsingType:NSBitmapImageFileTypePNG properties:@{}]writeToFile:file atomically:YES];
 }
 }return 0;
}
