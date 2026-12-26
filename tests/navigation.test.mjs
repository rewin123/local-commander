import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Navigator,crossesRubble} from '../src/navigation.ts'
import {Terrain,pt,dist,width,setup} from '../src/plan.ts'
import {Battle} from '../src/sim.ts'
import fs from 'node:fs'

function land(side){
 const b=Buffer.from(fs.readFileSync(new URL('../data/'+side[0]+'Z.js',import.meta.url),'utf8').split("'")[3],'base64')
 return new Terrain(width(side),new Int16Array(b.buffer,b.byteOffset,b.byteLength/2))
}
test('Дейкстра · достижимые соседи строго спускаются по стоимости, тайл используется повторно',()=>{
 const n=new Navigator(land('FC'))
 const a=pt(600,415),b=pt(600,650)
 const x=n.steer(a,b,true),y=n.steer(pt(601,416),b,true)
 assert.deepEqual(x.anchor,y.anchor)
 assert.ok(x.anchor)
 assert.equal(n.integrations,1)
 const f=n.field(x.anchor,true)
 assert.ok(f.sample(a))
 for(let i=0;i<f.next.length;i++)if(f.next[i]>=0)assert.ok(f.cost[i]>f.cost[f.next[i]])
})
test('Герговия · два разрыва и ворота проходимы с обеих сторон без шага сквозь камень',()=>{
 const z=land('GR'),n=new Navigator(z)
 for(const [x,y,a,b] of [[532,374,516,605],[520,399,600,598],[450,160,590,1120],[320,520,430,330],[670,920,450,460],[851,403,619,690]]){
  const u=pt(x,y),dest=pt(a,b)
  for(let i=0;i<3400&&dist(u,dest)>2;i++){
   const q=n.steer(u,dest,true).aim,v=.5/Math.max(.5,dist(u,q))
   const next=pt(u.x+(q.x-u.x)*v,u.y+(q.y-u.y)*v)
   assert.ok(!crossesRubble(u,next,.25)&&!z.wall(u,next,true))
   Object.assign(u,next)
  }
  assert.ok(dist(u,dest)<=2)
 }
})
test('Герговия · закрытие ворот разделяет потоки и инвалидирует маршрут',()=>{
 const n=new Navigator(land('GR')),p=pt(610,892),dest=pt(610,922)
 const k=pt(610,920),open=n.field(k,true),shut=n.field(k,false)
 assert.ok(Number.isFinite(open.cost[open.index(p)]))
 assert.equal(shut.cost[shut.index(p)],Infinity)
 assert.ok(n.steer(p,dest,false).aim.y<899.5)
 assert.ok(n.steer(p,dest,true).aim.y>903.5)
})
test('Марш · в архив попадают реальный курс, цель и центр локального поля',()=>{
 const b=new Battle(setup('FC'),land('FC')),u=b.s.units[0]
 b.act(u,'march');b.step();b.snap()
 assert.ok(u.nav?.anchor)
 assert.deepEqual(b.record.at(-1).units[0].nav,u.nav)
 assert.equal(u.heading,Math.atan2(u.nav.aim.x-u.x,u.nav.aim.y-u.y))
 b.act(u,'hold');b.step()
 assert.equal(u.nav,undefined)
})
