import test from 'node:test'
import assert from 'node:assert/strict'
import {passage} from '../src/formation.ts'
import {Battle} from '../src/sim.ts'
import {Tape,Player,blend} from '../src/tape.ts'
import {LiveMotion} from '../src/motion.ts'

const body=(x,y=400,yaw=0,vx=0,hp=1)=>[x,y,yaw,0,vx,0,0,hp,-1,0,0,0]
const terrain={size:1600,wall:()=>false}
const block={x:500,y:400,n:2,max:2,angle:0,type:'L',mode:'ready',side:0,cols:18,spacing:1.2}
test('Commander can cross an empty rank, but a straggler blocks him beyond the nominal frontage',()=>{
 const s={gate:0,units:[block],people:Float32Array.from([...body(498),...body(520)])}
 const path=x=>passage(terrain,s,{x,y:395},{x,y:405},false)
 assert.ok(Math.abs(path(500).y-405)<1e-8)
 assert.equal(path(520).blocked,0)
 assert.ok(path(520).y<399.2)
 s.people[19]=0
 assert.ok(Math.abs(path(520).y-405)<1e-8)
})
test('Passing a mounted opponent accounts for the direction of the horse and allows leaving an overlap',()=>{
 const h={...block,type:'E',side:1,max:1,n:1}
 const s={gate:0,units:[block,h],people:Float32Array.from([...body(473),...body(475),...body(500)])}
 const run=y=>passage(terrain,s,{x:500,y},{x:500,y:405},false)
 const head=run(396)
 assert.equal(head.blocked,1)
 assert.ok(head.y<398.3)
 assert.ok(Math.abs(run(400.9).y-405)<1e-8)
 s.people[26]=Math.PI/2
 assert.ok(run(396).y-head.y>.59)
})
test('Live rank pressure never teleports a waiting guide, even on a deep overlap',()=>{
 const a={...block,task:'hold',speed:0,n:200},b={...a,x:501,speed:2,task:'run'}
 const sim={land:terrain,s:{units:[a,b]},soldiers(){}}
 Battle.prototype.resolveRanks.call(sim)
 assert.deepEqual([a.x,a.y],[500,400])
 assert.ok(Math.hypot(b.x-501,b.y-400)<=.045)
})
test('The guide eases off for stragglers and wheels around its inner files in open ground',()=>{
 function march(lag,heading){
  const u={...block,n:150,enemy:-1,id:0,cols:25,path:[{x:500+180*Math.sin(heading),y:400+180*Math.cos(heading)}],heading:0,task:'run',speed:3,fatigue:0,
   target:-1,run:true,lag,scattered:lag?.5:0,combat:-20,aim:0}
  const sim={soldiers(){},s:{chief:[{}, {wounds:3}],units:[u]},t:10,p:[{side:'FC'}],land:terrain,nav:{steer:(_,p)=>({aim:p,waypoint:p})}}
  for(let i=0;i<15;i++)Battle.prototype.advance.call(sim,u)
  return u
 }
 const fast=march(0,0),slow=march(8,0),bend=march(0,1.96)
 assert.ok(slow.speed>0&&slow.speed<fast.speed*.75)
 assert.ok(bend.speed>1&&bend.angle>.10&&bend.angle<.34)
})
test('Replay velocities are continuous across seeks, nonuniform samples, keyframes and stops',()=>{
 const tape=new Tape(),rows=[]
 let t=0,x=50
 for(let k=0;k<23;k++){
  const p=Float32Array.from(body(x,110,6.21+.047*k))
  p[3]=2047+x-50
  rows.push(tape.sample(t,p))
  const dt=k===19?.16:.4;t+=dt
  x+=dt*(k<20?2.4+.12*k:0)
 }
 const player=new Player(rows,1)
 for(const i of [1,10,19,3,20,7,9,10,11,12,20,21]){
  const t=rows[i].t,v=player.read(t-.00001),w=player.read(t+.00001)
  assert.ok(Math.abs(v[4]-w[4])<.01)
  assert.ok(Math.abs(Math.sin(v[2]-w[2]))<.001)
  assert.deepEqual(w,new Player(rows,1).read(t+.00001))
  if(i>=20)assert.equal(w[4],0)
 }
})
test('Live blending limits outlying velocities, handles stops and never overshoots',()=>{
 const a=Float32Array.from(body(10,110,0,40)),b=Float32Array.from(body(10.3,110,0,-13))
 for(let i=0;i<=100;i++){
  const p=blend(a,b,i/100,.1)
  assert.ok(p[0]>=a[0]&&p[0]<=b[0]&&p[4]>=0)
 }
 assert.equal(blend(a,b,1,.1)[4],0)
})
test('Live clock survives uneven 90/120 ms updates, duplicate commands and restart',()=>{
 const m=new LiveMotion()
 const state=time=>({time,chief:[],units:[],runners:[],posts:[],people:Float32Array.from(body(50+time,100,0,1))})
 m.push(state(0),true)
 let last=0,tick=0
 for(let i=1;i<=360;i++){
  const wall=i/60,now=Math.floor(Math.floor((wall+1e-8)/.03)*.3+1e-8)/10
  if(now>tick){tick=now;m.push(state(now))}
  if(i%27===0)m.push(state(now))
  const s=m.sample(1/60,1)
  assert.ok(s.time>=last&&s.time<=tick)
  if(i>45)assert.ok(s.time-last>.009&&s.time-last<.024)
  assert.ok(Math.abs(s.people[0]-50-s.time)<.00001)
  last=s.time
 }
 m.push(state(0),true)
 assert.equal(m.sample(.05,1).time,0)
})

import {pickPeople,occupied} from '../src/formation.ts'
import {occupiedCentre,participant} from '../src/motion.ts'
test('Aiming, mounting and the replay observer use occupied ground even when the guide has moved away',()=>{
 const u={...block,id:0,x:610,y:900},h={...u,id:1,type:'E',side:1}
 const s={units:[u,h],people:Float32Array.from([...body(498),...body(500,400,0,0,0),...body(500,410),...body(505,412)])}
 const hit=(x,r)=>pickPeople({z:()=>0},s,{x,y:1.65,z:-385},{x:0,y:0,z:-1},r)
 assert.equal(hit(498,100).id,0)
 assert.equal(hit(500,100).id,1)
 assert.equal(hit(500,20).id,-1)
 assert.equal(hit(610,600).id,-1)
 assert.equal(occupied(terrain,s,{x:610,y:900},.4),false)
 assert.equal(occupied(terrain,s,{x:500,y:411},.4),true)
 assert.deepEqual(occupiedCentre(s,1),{x:502.5,y:411})
 assert.equal(participant(s,1,2.4).x,505)
 s.people[43]=-10
 assert.equal(participant(s,1,2.4).x,500)
 s.people[43]=1
 assert.equal(participant(s,1,2.4).x,505)
})
test('Escaped riders are absent from the casualty and morale counts',()=>{
 const notes=[],u={...block,withdrawn:3,n:2,max:5,damage:2,loss:0,morale:70}
 const sim={soldiers(){},t:200,note:(...a)=>notes.push(a)}
 Battle.prototype.casualties.call(sim,u)
 assert.deepEqual([u.n,u.loss,u.withdrawn,u.mode],[0,2,3,'gone'])
 assert.equal(notes.length,1)
 assert.equal(u.morale,38)
})

import {ride} from '../src/mount.ts'
test('The commander’s horse turns on a curve and braking is independent of frame rate',()=>{
 const me={x:200,y:200,yaw:0,heading:0,step:8}
 const steer=ride(me,.2,0,1,8)
 assert.ok(steer.y>201&&steer.x>200&&steer.x<200.25&&steer.speed<8)
 assert.ok(steer.yaw<.22&&steer.yaw>.15)
 let b={...me}
 for(let i=0;i<12;i++){
  const a=ride(b,1/60,0,1,8)
  b={...me,x:a.x,y:a.y,heading:a.yaw,step:a.speed}
 }
 assert.ok(Math.hypot(b.x-steer.x,b.y-steer.y)<.01)
 const stop=ride(me,1,0,0,8)
 assert.equal(stop.speed,0)
 assert.ok(Math.abs(stop.y-203.2)<.01)
 const turn=ride({...me,step:0},.2,-1,0,4)
 assert.equal(turn.y,200)
 assert.ok(turn.yaw>0)
})
