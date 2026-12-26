import test from 'node:test'
import assert from 'node:assert/strict'
import {RedFormat,LinearFilter} from 'three'
import {GrassWear} from '../src/grassWear.ts'
import {Tape,Player} from '../src/tape.ts'

const units=[{type:'L',max:1}]
const unit=(x,y,hp=1)=>[x,y,0,0,0,0,0,hp,-1,0,0,0]
const make=(...frames)=>{
 const t=new Tape()
 return frames.map((rows,i)=>t.sample(i*.4,new Float32Array(rows.flat())))
}
const byte=(wear,x,y)=>Math.round(wear.at(x,y)*255)

test('Each metre is a permanent RED texel, proportional to segment length and troop type',()=>{
 for(const width of [1200,1600]){
  const wear=new GrassWear(width)
  const tape=make([unit(0,0),unit(0,1),unit(10,8)],[unit(3,0),unit(3,1),unit(10,8)])
  const groups=[...units,{type:'E',max:1},{type:'J',max:1}]
  assert.equal(wear.pixels.length,width*1200)
  assert.equal(wear.texture.format,RedFormat)
  assert.equal(wear.texture.magFilter,LinearFilter)
  assert.equal(wear.texture.image.data,wear.pixels)
  wear.update(tape,groups,0)
  assert.equal(wear.count,0)
  wear.update(tape,groups,.4)
  assert.equal(wear.count,6)
  for(const x of [0,1,2.999]){
   assert.equal(byte(wear,x,.99),32)
   assert.equal(byte(wear,x,1),96)
  }
  assert.equal(wear.at(3,0),0)
  const version=wear.texture.version
  wear.update(tape,groups,300)
  assert.equal(wear.texture.version,version)
  assert.equal(wear.time,.4)
  wear.reset()
  assert.equal(wear.count,0)
  assert.ok(!wear.pixels.some(Boolean))
  wear.dispose()
 }
})

test('Reverse travel, fractional edges and exact corner crossings leave no holes or phantom cells',()=>{
 const w=new GrassWear(1200)
 w.update(make([unit(13.5,50)],[unit(10.75,50)]),units,1)
 assert.deepEqual([9,10,11,12,13,14].map(x=>byte(w,x,50)),[0,8,32,32,16,0])
 w.update(make([unit(2,2)],[unit(0,0)]),units,1)
 assert.equal(w.count,2)
 assert.equal(byte(w,0,0)+byte(w,1,1),Math.round(32*Math.sqrt(8)))
 assert.equal(w.at(1,0),0)
 w.update(make([unit(1200,1200)],[unit(1199,1199)]),units,1)
 assert.equal(w.count,1)
 assert.ok(w.at(1199.99,1199.99)>0)
 assert.equal(w.at(-.01,1199),0)
 assert.equal(w.at(0,1200),0)
 assert.equal(w.at(1200,1199),0)
})

test('No stationary, removed, dead, teleported or future strokes, even across a rewind',()=>{
 const w=new GrassWear(1200)
 const tape=make(...[unit(1,1),unit(1,1),unit(2,1,0),unit(3,1,-10),unit(4,1),
  unit(100,1),unit(101,1),unit(102,1)].map(p=>[p]))
 w.update(tape,units,2.4-1e-10)
 assert.equal(w.count,0)
 w.update(tape,units,2.4)
 assert.equal(w.count,1)
 assert.equal(byte(w,100,1),32)
 w.update(tape,units,2.8)
 assert.equal(w.count,2)
 w.update(tape,units,1.5)
 assert.equal(w.count,0)
 assert.ok(!w.pixels.some(Boolean))
 w.update(tape,units,-1)
 assert.equal(w.time,0)
 w.update(tape,units,2.8)
 assert.equal(w.count,2)
 w.update([],units,3)
 assert.equal(w.count,0)
 assert.equal(w.time,0)
})

test('Legacy 12-byte GPU rows and modern changed-ID data produce identical wear',()=>{
 const row=x=>{
  const p=new Float32Array(128*12)
  p.set(unit(x,2),0)
  p.set(unit(x,4),7*12)
  p.set(unit(x,6),127*12)
  return p
 }
 const encoder=new Tape(),groups=[{type:'V',max:128}]
 const now=[1,1.5,2].map((x,i)=>encoder.sample(.4*i,row(x)))
 const old=now.map(({t,key,data})=>{
  const bytes=[...data.subarray(0,16)]
  for(let j=16;j<data.length;j+=13)bytes.push(...data.subarray(j,j+12))
  return {t,key,data:new Uint8Array(bytes)}
 })
 const a=new GrassWear(1200),b=new GrassWear(1200)
 a.update(old,groups,1)
 b.update(now,groups,1)
 assert.equal(a.count,3)
 assert.deepEqual(a.pixels,b.pixels)
})

test('Recorded guards, chiefs, couriers and standards keep distinct IDs and contribute once',()=>{
 const w=new GrassWear(1200),encoder=new Tape()
 const rows=[1,2].map((x,j)=>{
  const p=new Float32Array(128*12)
  p.set(unit(x,8),12) // first guard, after one stationary formation slot
  const party=Array.from({length:17},(_,i)=>({x,y:20+i}))
  const s={chief:[{x,y:1,mounted:true,wounds:0}],escorts:[party],
   posts:[[{x:500,y:500,attach:-1}]],absent:[1],runners:[{team:0,id:0,x,y:5}]}
  return encoder.sample(.4*j,p,s)
 })
 assert.equal(rows[0].tracks.byteLength,88)
 w.update(rows,units,.4)
 assert.equal(byte(w,1,1),96)
 assert.equal(byte(w,1,5),96)
 assert.equal(byte(w,1,8),32)
 assert.equal(byte(w,1,20),0) // guard is already in the combat buffer
 assert.equal(byte(w,1,32),32)
 assert.equal(byte(w,1,33),0) // courier is riding elsewhere
 assert.equal(byte(w,1,34),0) // absent courier
 assert.equal(byte(w,1,35),96)
 assert.equal(byte(w,1,36),32)
 assert.equal(w.count,8)
 const player=new Player(rows,1)
 assert.equal(player.read(.4)[12],2)
})

test('A shared HQ bearer leaves one trail per army, independent posts keep their own tracks',()=>{
 const encoder=new Tape(),w=new GrassWear(1200)
 const tape=[1,2,3].map((x,i)=>{
  const escorts=[[],[]]
  escorts[0][16]={x,y:1}
  escorts[1][16]={x,y:2}
  const hq=()=>({attach:-1,x,y:10})
  const posts=[
   [hq(),hq(),hq()],
   [{attach:0,x,y:3},hq(),{attach:1,x,y:i===2?4:3}]
  ]
  const s={chief:[{x:0,y:0,wounds:0},{x:0,y:0,wounds:0}],escorts,posts,absent:[],runners:[]}
  return encoder.sample(i*.4,new Float32Array(unit(0,0)),s)
 })
 w.update(tape,units,.8)
 for(const x of [1,2]){
  assert.equal(byte(w,x,1),32)
  assert.equal(byte(w,x,2),32)
  assert.equal(byte(w,x,10),0)
 }
 assert.equal(byte(w,1,3),64) // two distinct bearers on the same path
 assert.equal(byte(w,2,3),32+Math.round(32*Math.SQRT2)) // then one goes diagonally
})

test('Live append, cold playback, frame skips and a resumed recording agree byte for byte',()=>{
 const live=new GrassWear(1600),review=new GrassWear(1600),rows=[]
 const tape=make(...Array.from({length:303},(_,i)=>[unit(100+i*.5,900),unit(1598-i*.8,1020)]))
 const groups=[...units,{type:'K',max:1}]
 const before=structuredClone(tape)
 const rolling=live.pixels
 for(let i=0;i<tape.length;i++){
  rows.push(tape[i])
  live.update(rows,groups,tape[i].t)
  if(i===159){
   live.update(rows,groups,11)
   live.update(rows,groups,tape[i].t)
  }
 }
 review.update(tape,groups,500)
 assert.equal(live.pixels,rolling)
 assert.deepEqual(live.pixels,review.pixels)
 for(const i of [141,40,39,41,20,78,79,80,81,1,0,224,302]){
  const reference=new GrassWear(1600)
  reference.update(tape,groups,tape[i].t)
  review.update(tape,groups,tape[i].t)
  assert.equal(review.count,reference.count)
  assert.equal(review.time,tape[i].t)
  assert.deepEqual(review.pixels,reference.pixels)
 }
 assert.deepEqual(tape,before)
})

test('Long cache compaction preserves worn cells, saturation and backward seeks',()=>{
 const w=new GrassWear(1200),tape=new Tape(),frames=[]
 for(let i=0;i<=20550;i++){
  const p=new Float32Array(unit(300+(i%2),Math.floor(i/40)))
  frames.push(tape.sample(.4*i,p))
 }
 w.update(frames,units,1e6)
 assert.equal(w.at(300,0),1)
 assert.equal(w.at(300,505),1)
 for(const i of [20470,1,4001,0,20480,20550]){
  const t=frames[i].t
  w.update(frames,units,t)
  const cold=new GrassWear(1200)
  cold.update(frames,units,t)
  assert.equal(w.count,cold.count)
  assert.deepEqual(w.pixels,cold.pixels)
 }
})

test('Forward pressure eases visually, without editing the metre grid on pause or seek',()=>{
 const tape=make([unit(0,0)],[unit(2,0)],[unit(4,0)])
 const wear=new GrassWear(1200)
 const see=t=>wear.update(tape,units,t)
 see(.385);see(.4)
 assert.equal(wear.pressureBlend,0)
 assert.equal(wear.previousTexture.image.data[0],0)
 assert.equal(byte(wear,0,0),32)
 see(.47)
 const weight=wear.pressureBlend
 assert.ok(weight>.45&&weight<.6)
 see(.47)
 assert.equal(wear.pressureBlend,weight)
 see(.56)
 assert.equal(wear.pressureBlend,1)
 see(.78);see(.80)
 assert.equal(wear.previousTexture.image.data[0],32)
 assert.equal(wear.previousTexture.image.data[2],0)
 assert.equal(byte(wear,2,0),32)
 see(.4)
 assert.equal(wear.pressureBlend,1)
 assert.equal(byte(wear,2,0),0)
 see(.8)
 assert.equal(wear.pressureBlend,1)
 assert.equal(byte(wear,2,0),32)
 wear.reset()
 assert.equal(wear.pressureBlend,1)
 wear.dispose()
})
