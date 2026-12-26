import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Terrain,pt,setup} from '../src/plan.ts'
import {Battle} from '../src/sim.ts'

function fixture(code='FC'){
 const width=code==='FC'?1600:1200
 const b=new Battle(setup(code),new Terrain(width,new Int16Array((width/2+1)*601)))
 b.nextAI=b.nextScout=Infinity
 const [head,u]=b.team(0),[a,f]=b.team(1)
 for(const x of b.s.units)if(![head,u,a,f].includes(x))x.mode='gone'
 Object.assign(head,pt(400,200));Object.assign(u,pt(437,200))
 Object.assign(a,pt(422,320));Object.assign(f,pt(459,329))
 b.act(head,'charge');b.act(u,'charge')
 return {b,head,u,a,f}
}
function advance(b,n){for(let i=0;i<n;i++)b.step()}

test('Крыло · командир распределяет две цели по полосам после задержки голосового приказа',()=>{
 const {b,head,u,a,f}=fixture()
 advance(b,1)
 assert.equal(head.wing.mark,a.id);assert.equal(u.wing,undefined)
 assert.equal(u.enemy,a.id)
 advance(b,13)
 assert.equal(u.wing.head,head.id);assert.equal(u.wing.mark,f.id)
 assert.equal(u.wing.via,'voice');assert.equal(u.enemy,f.id)
 assert.equal(u.target,-1);assert.equal(u.task,'charge')
 // A nearer enemy inside the immediate line cannot be ignored.
 Object.assign(a,pt(u.x+1,u.y+23));b.perceive(u)
 assert.equal(u.enemy,a.id)
})
test('Крыло · зрительный знак требует времени и не проходит сквозь стену',()=>{
 const {b,u}=fixture()
 u.x+=40
 advance(b,16);assert.equal(u.wing,undefined)
 advance(b,12);assert.equal(u.wing.via,'sign')
 const blind=fixture('GR')
 for(const unit of [blind.head,blind.u])unit.y=833
 for(const unit of [blind.a,blind.f])unit.y=970
 advance(blind.b,30)
 assert.equal(blind.head.wing,undefined);assert.equal(blind.u.wing,undefined)
})
test('Крыло · смерть командира отключает назначение, задача подразделения сохраняется',()=>{
 const {b,u,head,a}=fixture()
 advance(b,15);assert.ok(u.wing)
 head.damage=head.max;b.casualties(head);b.perceive(u)
 assert.equal(u.wing,undefined);assert.equal(u.enemy,a.id);assert.equal(u.task,'charge')
})
test('Крыло · новый приказ старшего и личное командование отменяют локальную цель',()=>{
 for(const personal of [true,false]){
  const {b,u,a}=fixture()
  advance(b,1)
  if(personal)u.personal=true
  else b.deliver(u,'charge',++b.seq,{via:'courier',at:pt(a.x,a.y),target:a.id})
  advance(b,36)
  assert.equal(u.wing,undefined)
  if(!personal)assert.equal(u.target,a.id)
 }
})
