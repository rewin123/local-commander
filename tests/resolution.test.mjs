import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {transformSync} from 'esbuild'

// ImagePanel uses TypeScript parameter properties, which Node cannot strip.
// Compile the real module in memory without constructing a panel or a DOM.
const file=new URL('../src/graphics.ts',import.meta.url)
const {code}=transformSync(readFileSync(file,'utf8'),{loader:'ts',format:'esm'})
const {graphics,renderScale}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))

// Match WebGLRenderer.setSize, including rounding on fractional pixel ratios.
function buffer(width,height,dpr,ultra){
 const ratio=renderScale(width,height,dpr,ultra)
 return [Math.floor(width*ratio),Math.floor(height*ratio)]
}

test('Standard and High use the same scale, Ultra supersamples at DPR 1',()=>{
 assert.deepEqual(buffer(1280,720,1,false),[1280,720])
 assert.deepEqual(buffer(1280,720,1,true),[1920,1080])
 assert.deepEqual(buffer(1920,1080,1,true),[2880,1620])
 const previous={...graphics}
 try{
  for(const [high,ultra,expected] of [[false,false,1],[true,false,1],[true,true,1.5]]){
   Object.assign(graphics,{high,ultra})
   assert.equal(renderScale(1920,1080,1),expected)
  }
 }finally{Object.assign(graphics,previous)}
})

test('DPR 2 and denser displays cap Standard at 1.6× and Ultra at 2×',()=>{
 for(const dpr of [2,3]){
  assert.deepEqual(buffer(960,540,dpr,false),[1536,864])
  assert.deepEqual(buffer(960,540,dpr,true),[1920,1080])
  assert.deepEqual(buffer(1920,1080,dpr,false),[1920,1080])
  assert.deepEqual(buffer(1920,1080,dpr,true),[3840,2160])
 }
})

test('Ultrawide viewports preserve field proportions at the width limit',()=>{
 for(const dpr of [1,2]){
  assert.deepEqual(buffer(5120,1440,dpr,false),[1920,540])
  assert.deepEqual(buffer(5120,1440,dpr,true),[3840,1080])
  assert.deepEqual(buffer(3440,1440,dpr,true),[3840,1607])
 }
})

test('Portrait viewports reach the Ultra height limit before the width limit',()=>{
 assert.deepEqual(buffer(1080,1920,1,false),[1080,1920])
 assert.deepEqual(buffer(1080,1920,2,false),[1215,2160])
 for(const dpr of [1,2]){
  assert.deepEqual(buffer(1440,3200,dpr,false),[972,2160])
  assert.deepEqual(buffer(1080,1920,dpr,true),[1215,2160])
  assert.deepEqual(buffer(1440,3200,dpr,true),[972,2160])
  assert.ok(renderScale(1080,1920,dpr,true)>=renderScale(1080,1920,dpr,false))
 }
})

test('Ultra stays within 3840×2160 at the limit and above it',()=>{
 for(const [w,h] of [[2560,1440],[3840,2160],[7680,4320]]){
  assert.deepEqual(buffer(w,h,1,false),[1920,1080])
  assert.deepEqual(buffer(w,h,1,true),[3840,2160])
 }
 for(const [w,h] of [[3841,2160],[3840,2161],[8191,2039],[2347,6119]]){
  const [x,y]=buffer(w,h,2,true)
  assert.ok(x<=3840&&y<=2160)
  assert.ok(x>=3839||y>=2159)
  assert.ok(Math.abs(x*h-y*w)<Math.max(w,h))
 }
})
