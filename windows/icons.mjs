// Run on a Mac to regenerate the checked-in Windows resources from the launcher drawing.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const cwd=mkdtempSync(join(tmpdir(),'luma-icons-'))
try{
  mkdirSync(join(cwd,'Enhanced.iconset'))
  const sizes=[16,20,24,32,40,48,64,96,128,256]
  const source=readFileSync(new URL('../launcher/icon.m',import.meta.url),'utf8').replace('k<5','k<10').replace('scale<=2','scale<=1').replace('16,32,128,256,512',sizes.join(','))
  for(const variant of ['Luma','Stars','StarsDark']){
    const draw=variant==='Luma'?source:source.slice(0,source.indexOf(' // Match'))+`
    [[NSColor ${variant==='Stars'?'white':'black'}Color] setFill];
    double stars[][4]={{611,426,368,421},{221,784,175,218},{159,270,119,154}};
    for(int i=0;i<3;i++){
      double x=stars[i][0],y=stars[i][1],w=stars[i][2],h=stars[i][3];
      NSBezierPath *s=[NSBezierPath bezierPath];
      [s moveToPoint:NSMakePoint(x,y+h)];
      for(int k=0;k<4;k++){
        double a=k*M_PI_2,b=a+M_PI_2;
        [s curveToPoint:NSMakePoint(x+w*sin(b),y+h*cos(b)) controlPoint1:NSMakePoint(x+w*(.46*sin(a)+.09*sin(b)),y+h*(.46*cos(a)+.09*cos(b))) controlPoint2:NSMakePoint(x+w*(.09*sin(a)+.46*sin(b)),y+h*(.09*cos(a)+.46*cos(b)))];
      }[s fill];
    }
  `+source.slice(source.indexOf(' [NSGraphicsContext.currentContext flushGraphics]'))
    // Use classic 32-bit icon bitmaps for the WinForms and notification sizes.
    const bitmap=`if(n<256){
      NSMutableData *data=[NSMutableData dataWithLength:n*n*4];
      unsigned char *dest=data.mutableBytes;
      for(int row=n-1;row>=0;row--)for(int col=0;col<n;col++){
        NSColor *c=[[img colorAtX:col y:row] colorUsingColorSpace:NSColorSpace.deviceRGBColorSpace];
        *dest++=round(c.blueComponent*255); *dest++=round(c.greenComponent*255);
        *dest++=round(c.redComponent*255); *dest++=round(c.alphaComponent*255);
      }
      [data writeToFile:[file stringByAppendingString:@".bgra"] atomically:YES];
    }`
    writeFileSync(join(cwd,'icon.m'),draw.replace('[[img representation',bitmap+'\n [[img representation'))
    execFileSync('clang',['icon.m','-framework','Cocoa','-o','icon'],{cwd});execFileSync('./icon',[],{cwd})
    const images=sizes.map(n=>{
      const file=join(cwd,`Enhanced.iconset/icon_${n}x${n}.png`)
      if(n===256)return readFileSync(file)
      const pixels=readFileSync(file+'.bgra'),stride=Math.ceil(n/32)*4,mask=Buffer.alloc(stride*n)
      for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(!pixels[4*(n*y+x)+3])mask[y*stride+(x>>3)]|=128>>(x%8)
      const h=Buffer.alloc(40)
      h.writeUInt32LE(40);h.writeUInt32LE(n,4);h.writeUInt32LE(n*2,8);h.writeUInt16LE(1,12);h.writeUInt16LE(32,14)
      h.writeUInt32LE(pixels.length,20)
      return Buffer.concat([h,pixels,mask])
    })
    const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4)
    let offset=header.length
    sizes.forEach((n,i)=>{const p=6+16*i;header[p]=header[p+1]=n%256;header.writeUInt16LE(1,p+4);header.writeUInt16LE(32,p+6);header.writeUInt32LE(images[i].length,p+8);header.writeUInt32LE(offset,p+12);offset+=images[i].length})
    writeFileSync(new URL(variant+'.ico',import.meta.url),Buffer.concat([header,...images]))
  }
}finally{rmSync(cwd,{recursive:true,force:true})}
