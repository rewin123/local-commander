import test from 'node:test'
import assert from 'node:assert/strict'
import {poolWear,WearLayer} from '../src/wearLayer.ts'
import {t} from '../src/english.ts'

for(const width of [1200,1600])test('Wear LOD · single tracks reach the final row/column · '+width,()=>{
 const src=new Uint8Array(width*1200),near=new Uint8Array(src.length/64),far=new Uint8Array(near.length/25)
 src[7+7*width]=63
 src[8]=125
 src[40]=92
 src[width*40]=79
 src[src.length-1]=255
 poolWear(src,width,8,near)
 poolWear(near,width/8,5,far)
 assert.deepEqual([near[0],near[1],near.at(-1)],[63,125,255])
 assert.deepEqual([far[0],far[1],far[width/40],far.at(-1)],[125,92,79,255])
 src.fill(0)
 poolWear(src,width,8,near)
 poolWear(near,width/8,5,far)
 assert.ok(!near.some(Boolean)&&!far.some(Boolean))
})

test('Wear debug · map orientation, bounded local projections, seek and missing replay tracks',()=>{
 let projections=0,updates=0,image,stat
 const labels=[],fills=[]
 const pen={
  createImageData:(w,h)=>({data:new Uint8ClampedArray(4*w*h)}),
  putImageData:im=>{image=im;updates++}
 }
 globalThis.document={createElement:()=>({getContext:()=>pen})}
 const layer=new WearLayer()
 delete globalThis.document
 const ctx=new Proxy({
  fillText:text=>labels.push(text),
  fill(){fills.push(this.fillStyle)},
  createLinearGradient:()=>({addColorStop(){}})
 },{get:(obj,key)=>obj[key]??(()=>{})})
 const width=1600,view={x:800.5,y:600.5,h:8,pitch:-Math.PI/2,yaw:0}
 const s={time:12.33,people:new Float32Array(12)}
 const d={view,s,land:{size:width},ctx,stat:v=>{stat=v},project:(x,y)=>{projections++;return {x,y}}}
 const pixels=new Uint8Array(width*1200)
 const wear={pixels,time:12,count:2,at:(x,y)=>pixels[Math.floor(x)+width*Math.floor(y)]/255}
 pixels[1199*width]=255
 pixels[800+600*width]=128
 for(const [h,res] of [[8,1],[50,8],[300,40]]){
  projections=0;fills.length=0;view.h=h
  layer.draw(d,wear,1280,720,true)
  if(res===40)assert.equal(projections,41*31)
  else assert.ok(projections>0&&projections<=900)
  assert.ok(fills.includes('rgb(255,203,87)'))
  assert.match(t(stat),/Grass 1 × 1 m .* affected 2 m² .* under camera 50%/)
  if(res>1)assert.ok(t(stat).includes('peak per '+res+' × '+res+' m'))
  s.time+=.01
 }
 assert.equal(updates,1)
 assert.deepEqual(Array.from(image.data.slice(0,4)),[255,81,57,255]) // NW at top left
 assert.deepEqual(labels.slice(0,3).map(t),['Map  ·  peak per 8 × 8 m','Fresh 0%','Flattened 100%'])
 wear.time=11.6;pixels[1199*width]=0;wear.count=1
 layer.draw(d,wear,1280,720,true)
 assert.equal(updates,2)
 assert.deepEqual(Array.from(image.data.slice(0,4)),[25,61,61,255])
 s.people=undefined;projections=0
 layer.draw(d,wear,1280,720,true)
 assert.match(t(stat),/older replay has no individual soldier tracks/)
 layer.draw(d,undefined,1280,720,false)
 assert.equal(t(stat),'No trampling data')
 assert.equal(projections,0)
})
