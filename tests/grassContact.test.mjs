import test from 'node:test'
import assert from 'node:assert/strict'
import {LinearFilter,RepeatWrapping} from 'three'
import {GrassContact} from '../src/grassContact.ts'

const eye={x:256,y:128}
const frame=(n=1,type='L')=>({
 time:5,people:new Float32Array(12*n),units:[{type,max:n}],
 chief:[],posts:[],runners:[],absent:[]
})
function put(s,id,x,y,yaw=0,vx=0,vy=0,hp=1){
 s.people.set([x,y,yaw,0,vx,vy,0,hp,-1,0,0,0],id*12)
}
const pixels=c=>c.texture.image.data
const at=(c,x,y,lane=2)=>pixels(c)[4*((Math.floor(x*4)&255)+(Math.floor(y*4)&255)*256)+lane]
function area(c){
 let sum=0
 for(let i=2;i<pixels(c).length;i+=4)sum+=pixels(c)[i]
 return sum
}

test('World-aligned RGBA8 tracks cross a texture seam and stay put on a paused camera turn',()=>{
 const c=new GrassContact(),s=frame()
 put(s,0,256,128)
 c.update(s,eye)
 assert.equal(c.count,1)
 assert.equal(c.texture,c.uniforms.lcFootprints.value)
 assert.equal(c.texture.minFilter,LinearFilter)
 assert.equal(c.texture.wrapT,RepeatWrapping)
 assert.equal(pixels(c).byteLength,256*256*4)
 const first=pixels(c).slice(),v=c.texture.version
 for(const x of [255.875,256.125])for(const y of [127.875,128.125])assert.ok(at(c,x,y)>90)
 c.update(s,{...eye,yaw:3})
 assert.equal(v,c.texture.version)
 c.update(s,{x:252,y:129})
 assert.deepEqual(pixels(c),first)
 c.update(s,{x:320,y:128})
 assert.equal(c.count,0)
 assert.equal(area(c),0)
 c.update(s,eye)
 assert.deepEqual(pixels(c),first)
 c.dispose()
})

test('Footprints move continuously through quarter-metre cells and bend with motion',()=>{
 const c=new GrassContact(),s=frame()
 function sample(x){
  c.reset()
  put(s,0,x,128.125,Math.PI/2,4,0)
  c.update(s,eye)
  return at(c,256.375,128.125)
 }
 const a=sample(256.249),b=sample(256.251)
 assert.ok(a>0&&Math.abs(a-b)<=3)
 assert.ok(sample(256.175)<a)
 assert.ok(at(c,256.125,128.125,0)>160)
 assert.ok(at(c,256.125,128.125,0)>at(c,256.125,128.125,1))
 put(s,0,255.875,128.125,Math.PI/2,-4,0)
 s.time+=.1;c.update(s,eye)
 assert.ok(at(c,255.875,128.125,0)<100)
})

test('Dead and departed slots leave fading tracks with no residual byte at high refresh rates',()=>{
 function fade(rate){
  const c=new GrassContact(),s=frame(3)
  put(s,0,256,128)
  put(s,1,254,128,0,0,0,0)
  put(s,2,258,128,0,0,0,-10)
  c.update(s,eye)
  assert.equal(c.count,1)
  const initial=at(c,256.125,128.125)
  s.people[7]=0
  for(let i=1;i<=rate;i++){s.time=5+i/rate;c.update(s,eye)}
  const one=at(c,256.125,128.125)
  assert.ok(one>0&&one<initial)
  for(let i=rate+1;i<=rate*6;i++){s.time=5+i/rate;c.update(s,eye)}
  assert.equal(area(c),0)
  assert.equal(pixels(c).some(Boolean),false)
  const v=c.texture.version
  s.time+=.1;c.update(s,eye)
  assert.equal(v,c.texture.version)
  return one
 }
 assert.equal(fade(20),fade(240))
})

test('Cavalry compresses a larger area and fills skipped steps without streaks across a seek',()=>{
 const c=new GrassContact(),s=frame()
 put(s,0,256,128,0,0,7)
 c.update(s,eye)
 const boot=area(c)
 assert.equal(at(c,256.125,128.625),0)
 c.reset();s.units[0].type='K'
 c.update(s,eye)
 assert.ok(area(c)>boot*2)
 assert.ok(at(c,256.125,128.625)>175)
 s.time+=.4;put(s,0,256,131,0,0,7);c.update(s,eye)
 assert.ok(at(c,256,129.5)>20)
 for(const t of [4,20]){
  s.time=t;put(s,0,256,135);c.update(s,eye)
  const fresh=new GrassContact()
  fresh.update(s,eye)
  assert.deepEqual(pixels(c),pixels(fresh))
  assert.equal(at(c,256,129.5),0)
  s.time+=.1;put(s,0,256,128);c.update(s,eye)
  assert.equal(at(c,256,131.5),0)
 }
})

test('Chief, spare mount, retinue, signalman and couriers contribute exactly once',()=>{
 const c=new GrassContact(),s=frame(1)
 const person=x=>({x,y:128,yaw:0,travel:0,speed:0})
 s.chief=[{...person(246),wounds:0,step:0,mounted:false,steed:person(249)}]
 s.escorts=[Array.from({length:17},()=>person(400))]
 const e=s.escorts[0]
 e[0]=person(252);e[1]={...person(253),down:1}
 e[12]=person(255);e[13]=person(258);e[14]=person(261);e[16]=person(264)
 s.posts=[[{attach:-1,...person(245)},{attach:-2,...person(267)}]]
 s.runners=[{team:0,id:0,...person(270),destination:eye,wait:0}]
 s.absent=[1]
 c.update(s,eye)
 assert.equal(c.count,7)
 for(const x of [246,252,255,264,267])assert.ok(at(c,x,128)>0)
 for(const x of [249,270])assert.ok(at(c,x,128.625)>0)
 for(const x of [245,253,258,261])assert.equal(at(c,x,128),0)
 s.people=new Float32Array(12*11)
 put(s,1,273,128)
 s.time=0
 c.update(s,eye)
 assert.equal(c.count,7)
 assert.ok(at(c,273,128)>0)
 assert.equal(at(c,252,128),0)
})

test('10,000 live slots reuse their original texture and overlapping actors cannot overflow pressure',()=>{
 const s=frame(10000),c=new GrassContact(),backing=pixels(c)
 for(let i=0;i<10000;i++)put(s,i,256,128)
 c.update(s,eye)
 assert.equal(c.count,10000)
 const one=new GrassContact(),solo=frame()
 put(solo,0,256,128)
 one.update(solo,eye)
 assert.deepEqual(pixels(c),pixels(one))
 for(let i=0;i<10000;i++)put(s,i,226.25+i%100*.6,98.25+Math.floor(i/100)*.6)
 for(let i=0;i<5;i++){
  s.time+=.1;c.update(s,eye)
  assert.equal(pixels(c),backing)
  assert.ok(c.count>8000)
 }
 c.reset()
 assert.equal(area(c),0)
})
