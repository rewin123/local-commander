import test from 'node:test'
import assert from 'node:assert/strict'
import {chargeOrder} from '../src/chargeOrder.ts'
import {braceLoad,braceOrder} from '../src/brace.ts'
import {Battle} from '../src/sim.ts'
import {setup,Terrain} from '../src/plan.ts'
import {blend,Tape,Player} from '../src/tape.ts'

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-5,`${x} ≠ ${y}`)
const riders={type:'E',side:0,mode:'ready',n:120,cols:30,spacing:2.16,x:400,y:400,angle:0,task:'charge',speed:7}
const cohort={...riders,type:'L',side:1,n:240,cols:24,spacing:1.17,angle:Math.PI,task:'hold',speed:0}
// Four mounted ranks place the leading file 5.25 m ahead of the guide.
// Ten foot ranks extend another 6 m toward it.
const ahead=gap=>({...cohort,y:riders.y+5.25+6+gap})
const order=(a,...others)=>{
 const out=new Float32Array(4).fill(NaN)
 chargeOrder(out,{units:[a,...others]},a)
 return [...out]
}

test('Lances lower progressively to meet the nearest front, in either direction',()=>{
 for(const [gap,weight] of [[35,0],[31,0],[23,.5],[15,1],[9,1]]){
  const [pose,distance,front]=order(riders,ahead(43),ahead(gap))
  near(pose,weight)
  near(distance,gap)
  near(front,riders.y+5.25)
 }
 const east={...riders,angle:Math.PI/2}
 const [pose,gap,front,yaw]=order(east,{...cohort,x:ahead(23).y,angle:-Math.PI/2})
 near(pose,.5)
 near(gap,23)
 near(front,east.x+5.25)
 near(yaw,east.angle)
 assert.equal(order({...riders,task:'hold',speed:0},ahead(15))[0],0)
})

test('Friends, empty ranks and enemies behind or off the flank do not trigger a charge',()=>{
 const close=ahead(6)
 const [pose,gap]=order(riders,{...close,side:0},{...close,n:0},{...close,mode:'gone'},
  {...close,mode:'lost'},{...close,y:395},{...close,x:460})
 assert.equal(pose,0)
 assert.equal(gap,64)
 for(const a of [cohort,{...riders,n:0},{...riders,mode:'rout'}])
  assert.deepEqual(order(a,close),[0,0,0,0])
})

const flat=new Terrain(1600,new Int16Array(801*601))
const battle=()=>new Battle(setup('FC'),flat)

test('Brace stops a moving cohort and supersedes old orders without replenishing pila',()=>{
 const b=battle()
 const u=b.leader(0,0)
 b.deliver(u,'charge',1,{target:b.leader(1,0).id,at:{x:550,y:800}})
 assert.ok(u.path.length&&u.run)
 u.ammo=0
 const spacing=u.spacing
 assert.equal(b.deliver(u,'brace',3),true)
 assert.equal(b.deliver(u,'volley',2),false)
 assert.deepEqual([u.task,u.stance,u.fire,u.ammo],['hold','wall','save',0])
 assert.ok(u.spacing<spacing)
 assert.deepEqual([u.run,u.path,u.target,u.last],[false,[],-1,undefined])
})

test('Stationary defenders need nine ticks from receipt, even with repeated signals',()=>{
 const b=battle(),u=b.leader(0,0)
 const enemy={...riders,side:1,angle:Math.PI,x:u.x,y:u.y+15}
 const pose=time=>{
  const out=new Float32Array(4)
  braceOrder(out,{time,units:[u,enemy]},u,0,'breath')
  assert.equal(out[0],1)
  return out[1]
 }
 b.s.time=32
 b.deliver(u,'brace',1)
 assert.equal(u.braceAt,32)
 assert.equal(pose(32),1)
 b.s.time=32.4
 b.deliver(u,'brace',2)
 assert.equal(u.braceAt,32)
 near(pose(32.225),1.15625)
 near(pose(32.45),1.5)
 near(pose(32.675),1.84375)
 assert.ok(braceLoad(u,32.8)<1)
 assert.equal(braceLoad(u,32.9),1)
 assert.equal(pose(32.9),2)
 near(pose(32.45),1.5) // Seeking backwards cannot accumulate pose state.
 u.ammo=0
 near(pose(32.45),-.5)
 assert.equal(pose(32.9),-1)
})

test('Wall and save may arrive in either order, releasing either resets the clock',()=>{
 const b=battle(),u=b.leader(0,0)
 b.act(u,'wall')
 assert.equal(u.braceAt,undefined)
 b.s.time=12
 b.act(u,'save')
 assert.equal(u.braceAt,12)
 b.act(u,'free')
 assert.equal(u.braceAt,undefined)
 assert.equal(braceLoad(u,15),0)
 b.act(u,'loose')
 b.act(u,'save')
 assert.equal(u.braceAt,undefined)
 b.s.time=15
 b.act(u,'wall')
 assert.equal(u.braceAt,15)
 assert.equal(braceLoad(u,15),0)
 const old={...u}
 delete old.braceAt
 assert.equal(braceLoad(old,15),1)
 b.act(u,'tight')
 assert.equal(u.braceAt,undefined)
 assert.equal(braceLoad(u,18),0)
})

test('A brace order skips skirmishers, cavalry and routing troops without replacing their orders',()=>{
 const b=battle()
 const light=b.team(0).find(a=>a.type==='J')
 const mounted=b.team(0).find(a=>a.type==='E')
 const routing=b.leader(0,0)
 routing.mode='rout'
 for(const u of [light,mounted,routing]){
  const before=structuredClone(u)
  assert.equal(b.deliver(u,'brace',5),false)
  assert.deepEqual(u,before)
  assert.equal(b.orders.has(u.id),false)
 }
})

test('A council brace order keeps the last pilum in throwing range until an explicit volley',()=>{
 const plan=setup('FC')
 plan.groups[0].task='brace'
 const b=new Battle(plan,flat),u=b.leader(0,0),foe=b.leader(1,2)
 assert.equal(u.braceAt,0)
 Object.assign(foe,{x:u.x,y:u.y+35})
 u.ammo=1
 u.enemy=foe.id
 b.advance(u)
 assert.deepEqual([u.stance,u.fire,u.ammo],['wall','save',1])
 b.deliver(u,'volley',1)
 b.advance(u)
 assert.equal(u.ammo,0)
})

test('An idle enemy officer braces against a visible frontal gallop with ammunition',()=>{
 const b=battle(),u=b.leader(1,0),foe=b.leader(0,2)
 b.group(u).rules=[]
 Object.assign(u,{task:'hold',path:[],ordered:-10,enemy:foe.id})
 Object.assign(foe,{x:u.x,y:u.y-50,speed:7,angle:0})
 for(const [speed,angle,ammo,visible,expected] of [
  [2,0,1,true,'line'],[7,Math.PI/2,1,true,'line'],[7,0,0,true,'line'],
  [7,0,1,false,'line'],[7,0,1,true,'wall']
 ]){
  Object.assign(foe,{speed,angle})
  u.ammo=ammo
  b.visible=()=>visible
  b.decide(u)
  assert.equal(u.stance,expected)
 }
 assert.equal(u.fire,'save')
})

// Twelve floats per persistent body, including hp, opponent, action and age.
const body=(act,age,hp=1,target=-1)=>Float32Array.of(400,400,0,0,0,0,0,hp,target,act,age,0)
test('The age inherited from an attacker never starts a block or swaps targets early',()=>{
 const a=body(1,.2,1,7),b=body(3,.5,1,18)
 for(const f of [0,.5,.999]){
  const p=blend(a,b,f,.1)
  assert.deepEqual([p[8],p[9]],[7,1])
  near(p[10],.2+.1*f)
 }
 assert.deepEqual(blend(a,b,1,.1),b)
})

test('A fall between sparse samples changes HP, opponent and pose at the same instant',()=>{
 const a=body(0,0),b=body(7,.1,0,312)
 const tape=new Tape(),replay=new Player([tape.sample(0,a),tape.sample(.4,b)],1)
 for(const t of [.29,.3,.35,.4,.15,.3]){
  const p=replay.read(t)
  assert.deepEqual([p[7],p[8],p[9]],t<.3?[1,-1,0]:[0,312,7])
  if(t>=.3)near(p[10],t-.3)
 }
})

test('Recorded knockdown, unseating and fatal impact clocks interpolate variable rates and stop at rest',()=>{
 for(const act of [6,7,8]){
  const tape=new Tape(),hp=act===6?1:0
  const rows=[3.7,3.825,4,4].map((age,k)=>tape.sample(.1*k,body(act,age,hp,27)))
  const replay=new Player(rows,1)
  for(const [t,age] of [[.05,3.7625],[.15,3.9125],[.25,4],[.299,4],[.1,3.825]]){
   const p=replay.read(t)
   assert.equal(p[9],act)
   near(p[10],age)
  }
 }
})
