import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const source=readFileSync(new URL('../theme/render.js',import.meta.url),'utf8')
const part=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)))

// Execute the renderer with a deterministic clock and count actual canvas operations.
function fixture(mode){
  const frames=[],sizes=[]
  const glow={mode,resize(...args){sizes.push(args)},invalidate(){},draw(now,options){frames.push(options)}}
  const canvas=()=>({style:{},dataset:{}})
  const surface=()=>({getBoundingClientRect:()=>({width:800,height:600,x:0,y:0,left:0,bottom:600})})
  const ctx={surface:surface(),thread:true,devicePixelRatio:1.25,innerWidth:800,innerHeight:600,
    document:{hidden:false},world:{style:{setProperty(){}}},stage:{resize(){}},optics(){},
    glowEl:canvas(),fieldEl:canvas(),palette:{},aura:{CONV_AURA_HEIGHT_RATIO:.4,computeConvAuraOptics:()=>({})},
    rc:{RIPPLE:{cellWidth:7,cellHeight:15},mountBrandHorizonGlow:()=>glow,
      createWaveField:()=>({active:()=>false}),createGlyphField:()=>({busy:()=>false,draw(){},invalidate(){},resize(){}})},
    opt:{enabled:true,glow:true,conversation:true,ambient:100},light:false,reduced:false,source:{},colors:[],
    performance:{now:()=>100},requestAnimationFrame:()=>1,cancelAnimationFrame(){}}
  runInNewContext(`let glow,field,waves,raf,area,sceneRatio,viewportWidth,viewportHeight,
    last=0,lastGlow=0,phaseAt=0,activeUntil=0,busy=true
    ${part('function draw(now)', 'function optics()')}
    ${part('function scene(', 'function place()')}`,ctx)
  return {ctx,frames,sizes,surface}
}

test('静态光晕在生成和同尺寸会话切换时复用，缩放、布局和设置变化后重绘',()=>{
  const {ctx,frames,sizes,surface}=fixture('2d')
  ctx.scene()
  assert.equal(frames[0].still,true)
  assert.equal(sizes[0][2],.5)
  ctx.surface=surface();ctx.scene();ctx.draw(300);ctx.draw(600)
  assert.equal(sizes.length,1)
  assert.equal(frames.length,1)
  ctx.devicePixelRatio=1.5;ctx.scene()
  assert.equal(ctx.fieldEl.width,Math.round(Math.ceil(800/7)*7*1.5))
  ctx.thread=false;ctx.scene()
  assert.equal(sizes.at(-1)[1],312)
  ctx.opt.ambient=50;ctx.scene(true)
  assert.equal(frames.length,4)
  assert.equal(frames.at(-1).ambientIntensity,.5)
})

test('WebGL 光晕保留动画，减少动态效果后停止逐帧绘制',()=>{
  const {ctx,frames,sizes}=fixture('webgl2')
  ctx.scene();ctx.draw(150)
  assert.equal(sizes[0][2],1.25)
  assert.equal(frames.length,2)
  assert.equal(frames[1].continuous,true)
  ctx.reduced=true;ctx.scene(true);ctx.draw(350)
  assert.equal(frames.length,3)
  assert.equal(frames[2].still,true)
})
