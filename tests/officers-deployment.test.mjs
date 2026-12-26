import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Battle,deploymentObstacle} from '../src/sim.ts'
import {cards,setup,stress,Terrain,width,normalizePosts,home,dist,info,transfer} from '../src/plan.ts'
import {files,rowPitch} from '../src/formation.ts'

function checkBodies(plan){
 const size=width(plan.side),land=new Terrain(size,new Int16Array((size/2+1)*601))
 const b=new Battle(plan,land)
 for(const u of b.s.units){
  const cols=files(u,land),rows=Math.ceil(u.n/cols),dir=u.side?1:-1
  const r=cards[u.type].mounted?.812:.447
  for(let i=0;i<u.n;i++){
   const row=Math.floor(i/cols),col=i%cols
   const x=u.x-dir*u.spacing*(col-(Math.min(cols,u.n-row*cols)-1)*.5)
   const y=u.y+dir*rowPitch(u)*((rows-1)*.5-row)
   assert.ok(y+r<899.5||y-r>903.5,`${u.label} / ${i} in M26 @ ${x},${y}`)
   if(y+r>=484.57&&y-r<=485.43)for(const [lo,hi] of [[250,393],[417,693],[717,825]])
    assert.ok(x+r<lo||x-r>hi,`${u.label} / ${i} in M25 @ ${x},${y}`)
  }
 }
 return b
}

test('Герговия · вся конница остаётся у своего берега при загрузке старого плана',()=>{
 const p=setup('GG')
 for(const [x,y] of [[497,906],[610,906],[615,897],[700,915]]){
  Object.assign(p.groups[2],{x,y})
  assert.equal(deploymentObstacle(p,2,x,y),'wall')
  const b=checkBodies(p)
  assert.equal(p.groups[2].y,y)
  for(const u of b.team(0).filter(u=>u.g===2)){
   assert.equal(u.y>901.5,y>901.5)
   assert.equal(files(u,b.land),17)
   assert.equal(u.origin.y,u.y)
  }
 }
 assert.equal(deploymentObstacle(p,2,497,918),undefined)
 assert.equal(deploymentObstacle(p,2,610,922),undefined)
})

test('Герговия · второй эшелон не ставится по другую сторону стены',()=>{
 const p=setup('GG')
 for(const y of [877,881,890]){
  Object.assign(p.groups[0],{x:810,y})
  assert.equal(deploymentObstacle(p,0,810,y),'wall')
  const b=checkBodies(p)
  for(const u of b.team(0).filter(u=>!u.g))assert.ok(u.y<899.5)
 }
 assert.equal(deploymentObstacle(p,0,810,870),undefined)
 assert.equal(deploymentObstacle(p,-1,610,901),'wall')
 assert.equal(deploymentObstacle(p,-1,610,910),undefined)
 assert.equal(deploymentObstacle(setup('FP'),2,610,901),undefined)
})

test('Герговия · нижняя кладка не блокирует пост в просвете, ряды не пересекают камень',()=>{
 const p=setup('GG')
 for(const x of [405,705])assert.equal(deploymentObstacle(p,-1,x,485),undefined)
 for(const x of [250,390,417,558,780,825]){
  assert.equal(deploymentObstacle(p,-1,x,485),'rubble')
  Object.assign(p.groups[2],{x,y:485})
  assert.equal(deploymentObstacle(p,2,x,485),'rubble')
  checkBodies(p)
 }
 for(const make of [setup,stress]){
  const p=make('GG'),b=checkBodies(p)
  for(const [team,op] of b.p.entries())for(const [i,g] of op.groups.entries()){
   assert.equal(deploymentObstacle(op,i,g.x,g.y),undefined)
   if(!team)assert.equal(g.y,p.groups[i].y)
  }
 }
})

test('Пустой командир · знамя остаётся вблизи штаба при свободном наборе и загрузке совета',()=>{
 const p=setup('GG',{...home('GG'),H:0})
 const q=p.posts[2]
 assert.equal(p.groups[4].units.length,0)
 assert.equal(q.attach,-2);assert.ok(dist(q,info.GG.staff)<50)
 assert.ok(!deploymentObstacle(p,-1,q.x,q.y))
 Object.assign(q,{x:0,y:0,attach:4})
 q.map[0]=5
 const b=checkBodies(p)
 assert.equal(q.attach,4)
 assert.equal(b.s.posts[0][2].attach,-2)
 assert.equal(b.s.posts[0][2].map[0],5)
 const prior=structuredClone(p.posts.slice(0,2))
 assert.equal(normalizePosts(p),p)
 assert.deepEqual(p.posts.slice(0,2),prior)
 assert.deepEqual(q,b.p[0].posts[2])
 const normal=structuredClone(p)
 assert.deepEqual(normalizePosts(p),normal)
})

test('Уход последнего подразделения отвязывает пост без потери таблицы сигналов',()=>{
 const p=setup('FC'),q=p.posts[2]
 q.map[4]=1
 for(let i=0;i<4;i++){assert.ok(transfer(p,0,0,6));assert.equal(q.attach,0)}
 assert.ok(transfer(p,0,0,6))
 assert.equal(q.attach,-2)
 assert.ok(dist(q,info.FC.staff)<50)
 assert.equal(q.map[4],1)
})
