import {formEscort} from "../src/escort.ts"
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {Battle,outcome,reach} from '../src/sim.ts'
import {setup,width,info,stress,Terrain,planCost,cap,count,total,valid,transfer,pt,dist,readSum} from '../src/plan.ts'
import {lookup} from '../src/history.ts'
const lands={}
function land(side='FC'){
 const k=side[0]
 if(!lands[k]){
  const raw=fs.readFileSync(new URL('../data/'+k+'Z.js',import.meta.url),'utf8').split("'")[3]
  const buf=Buffer.from(raw,'base64')
  lands[k]=new Terrain(width(side),new Int16Array(buf.buffer,buf.byteOffset,buf.byteLength/2))
 }
 return lands[k]
}
function field(s='FC'){
 const b=new Battle(setup(s),land(s))
 b.nextAI=b.nextScout=Infinity
 return b
}
const pass=(b,t)=>{for(let i=0;i<Math.round(t*10);i++)b.step()}
const flat=new Terrain(1600,new Int16Array(801*601))
for(const side of Object.keys(info)){
 test(side+' · обе сметы, место в строю, численность',()=>{
  for(const p of [setup(side),stress(side)]){
   assert.equal(valid(p),'')
   assert.equal(p.groups.length,7)
   p.groups.slice(0,6).forEach((a,i)=>assert.ok(a.units.length<=cap[i]))
   if(p.free)assert.equal(total(p),10000)
   const b=new Battle(p,land(side))
   for(let j=0;j<2;j++){
    const r=readSum(b.team(j).map(u=>u.type))
    assert.equal(count(p.teams[j],'cost'),count(r,'cost'))
    assert.equal(count(p.teams[j],'n'),count(r,'n'))
   }
   assert.equal(b.s.units.reduce((n,a)=>n+a.n,0)+40,total(p))
   b.step()
   assert.ok(b.s.units.every(a=>isFinite(a.x+a.y+a.angle+a.morale)))
  }
 })
}
test('Предел 10 000, запрет пустой стороны, плата за ветку',()=>{
 const p=stress('FC')
 p.teams[0].V++;assert.match(valid(p),/10 000/)
 p.teams[0]={};assert.match(valid(p),/одна часть/)
 p.groups[0].rules.push({when:2,then:'march',otherwise:'hold'});assert.equal(planCost(p.groups[0]),2)
})
test('Своя реакция части сохраняется при смене носителя и офицера',()=>{
 const p=setup('FC');p.unitSigns={'0.2':['hold'],'1.0':['stop'],'0.0':['charge']}
 transfer(p,0,2,0);assert.deepEqual(p.unitSigns['0.0'],['hold'])
 transfer(p,0,0,6);assert.deepEqual(p.unitSigns,{'6.0':['hold'],'0.0':['charge'],'1.0':['stop']})
 assert.equal(transfer(p,0,91,2),false)
})
test('Т2 распознаётся через 2,05 с в тишине, стена заслоняет знамя',()=>{
 assert.equal(reach(flat,pt(50,150),pt(220,150),1),2.05)
 assert.equal(reach(flat,pt(50,150),pt(420,150),1,1),Infinity)
 const z=land('GR'),a=pt(610,891),b=pt(610,909)
 assert.equal(reach(z,a,b,4),Infinity)
 assert.equal(reach(z,a,b,4,0,true),2)
})
test('Фарсал · VI видит B1 только после повтора с гребня',()=>{
 for(const use of [false,true]){
  const b=field(),a=b.leader(0,5)
  if(!use)for(const p of b.s.posts[0])p.map.fill(-1)
  b.issue({via:'flag',sign:4});pass(b,2.4);assert.equal(a.task,'hold')
  pass(b,3);assert.equal(a.task,use?'flank':'hold')
  if(use)assert.equal(b.events.find(e=>e.kind==='receipt'&&e.id===a.id).time,4.8)
 }
})
test('Кольцо превращений делает только одну доставку на часть и одну передачу на узел',()=>{
 const b=field()
 for(const post of b.s.posts[0]){post.map[1]=4;post.map[4]=1}
 for(const g of b.p[0].groups){g.echo[1]=4;g.echo[4]=1}
 b.issue({via:'horn',sign:1});pass(b,26)
 const ids=b.events.filter(e=>e.kind==='receipt'&&!e.team).map(e=>e.id)
 assert.ok(ids.length>5);assert.equal(new Set(ids).size,ids.length)
 assert.ok(b.events.filter(e=>e.kind==='relay').length<=9)
})
test('Голос не доходит на дальний фланг, слышен рядом после задержки',()=>{
 const b=field(),u=b.team(0)[0],h=b.s.chief[0],order={via:'voice',act:'stop',to:[u.id]}
 b.issue(order);pass(b,2);assert.equal(u.task,'hold')
 h.x=u.x;h.y=u.y-8;b.issue(order);pass(b,.7);assert.equal(u.task,'hold')
 pass(b,.1);assert.equal(u.task,'stop')
})
test('Гонцу нужно доехать и вернуться. Штаб располагает тремя людьми',()=>{
 const b=field(),u=b.team(0)[0],h=b.s.chief[0]
 h.x=u.x;h.y=u.y-70;b.s.escorts[0]=formEscort(h)
 const c={via:'courier',act:'stop',to:[u.id]}
 b.issue(c);pass(b,11);assert.equal(u.task,'hold')
 pass(b,7);assert.equal(u.task,'stop');assert.equal(b.s.runners[0].back,true)
 pass(b,14);assert.equal(b.s.runners.length,0);assert.ok(b.events.some(e=>e.kind==='report'))
 for(let i=0;i<4;i++)b.issue(c)
 assert.equal(b.s.runners.length,3);assert.match(b.events.at(-1).text,/Свободных/)
})
test('Старое поручение не отменяет новое. После сбора нужен новый приказ',()=>{
 const b=field(),u=b.team(0)[0]
 b.seq=3;b.deliver(u,'stop',3);assert.equal(b.deliver(u,'charge',1),false);assert.equal(u.task,'stop')
 u.morale=14;b.casualties(u);assert.equal(u.mode,'rout')
 pass(b,8);assert.equal(u.mode,'rout');pass(b,41)
 assert.equal(u.mode,'ready');assert.equal(u.task,'hold')
 assert.equal(b.deliver(u,'charge',3),false);assert.equal(b.deliver(u,'charge',4),true)
})
test('Гибель офицера снимает бонус, не меняет доставленную задачу',()=>{
 const b=field(),[head,u]=b.team(0)
 b.act(u,'march');head.damage=999;b.casualties(head)
 assert.equal(u.officer,false);assert.equal(u.task,'march')
 assert.equal(b.leader(0,0),undefined);assert.ok(b.leader(0,1))
})
test('Без наблюдения перестановка скрытого врага не меняет реакцию',()=>{
 const a=field('GR'),b=field('GR')
 for(const v of [a,b]){
  const u=v.team(0)[0],foe=v.team(1)[0]
  Object.assign(u,pt(580,874));Object.assign(foe,pt(v===a?570:590,922))
  v.act(u,'charge',{target:foe.id,at:pt(580,888)});u.enemy=-1
  assert.equal(v.visible(u,foe),false);v.advance(u)
 }
 assert.deepEqual(a.team(0)[0],b.team(0)[0])
})
test('Разгром, точность 100 к 1, взаимная паника, приоритет смерти',()=>{
 for(const [a,b,res] of [[4999,50,''],[5000,50,'victory'],[5001,50,'victory'],[50,5000,'defeat'],[5000,150,''],[0,0,'draw'],[0,20,'defeat'],[20,0,'victory']])assert.equal(outcome(a,b),res)
 assert.equal(outcome(5000,0,false),'defeat')
 const b=field();for(const u of b.s.units)u.morale=0
 b.step();assert.equal(b.s.result,'draw')
})
test('Гибель врага не завершает бой. В погоне смерть не отменяет победу',()=>{
 const b=field();b.s.chief[1].wounds=3;b.step();assert.equal(b.s.result,'')
 b.team(1).forEach(u=>u.morale=0);b.step();assert.equal(b.s.result,'victory')
 b.pursuit();b.s.chief[0].wounds=3;b.step();assert.equal(b.s.result,'victory');assert.equal(b.s.pursuing,true)
})
test('Запись и перемотка не раскрывают будущую задачу до получения приказа',()=>{
 const b=field();b.issue({via:'horn',sign:0});pass(b,5)
 const moment=b.events.find(e=>e.kind==='receipt'&&e.id===0).time
 assert.equal(lookup(b.record,moment-.01).units[0].task,'hold')
 assert.equal(lookup(b.record,moment).units[0].task,'march')
 assert.equal(lookup(b.record,100).time,5)
 assert.ok(dist(lookup(b.record,5).units[0],b.record[0].units[0])>0)
})

import {approach,mountPose} from '../src/mount.ts'
test('A17 · подход, опора, толчок, седло и обратный путь по левую сторону',()=>{
 const b=field(),me=b.s.chief[0],horse={...pt(me.x+5,me.y),yaw:0}
 const start=approach(me,horse,0)
 mountPose(start,start.approach+1.05,me)
 assert.ok(me.eye<1.65&&me.x<horse.x-.6)
 const low=me.eye
 mountPose(start,start.approach+1.19,me);assert.ok(me.eye<low)
 mountPose(start,start.approach+1.9,me);assert.ok(me.eye>2.14&&me.x<horse.x)
 assert.equal(mountPose(start,start.approach+3.01,me),true)
 assert.equal(me.mounted,true);assert.equal(me.x,horse.x)
 const down=approach(me,horse,10)
 mountPose(down,13,me);assert.ok(!me.mounted&&me.x<horse.x-.7)
})
test('Своя передняя линия перекрывает сектор. Урон наступает после полёта',()=>{
 const b=new Battle(setup('FC'),flat)
 b.nextAI=b.nextScout=Infinity
 const [u,v]=b.team(0),foe=b.team(1)[0]
 Object.assign(u,pt(199,180));Object.assign(v,pt(199,190));Object.assign(foe,pt(199,207))
 for(const a of b.s.units)a.fire='save'
 const ammunition=u.ammo
 b.shoot(u,foe);assert.equal(u.ammo,ammunition)
 v.x+=95;b.shoot(u,foe);assert.equal(u.ammo,ammunition-1)
 pass(b,1.5);assert.equal(foe.loss,0);assert.equal(u.volley,undefined)
 pass(b,.1);assert.ok(u.volley.duration>.5);assert.equal(foe.loss,0)
 pass(b,1.5);assert.ok(foe.loss>0)
})
test('Гонец не знает о смещении скрытого за стеной получателя',()=>{
 const b=field('GR'),u=b.team(0)[0],h=b.s.chief[0]
 Object.assign(h,pt(552,865));b.s.escorts[0]=formEscort(h);Object.assign(u,pt(552,920))
 b.issue({via:'courier',act:'stop',to:[u.id]});assert.deepEqual(b.s.runners[0].destination,u.origin)
})
test('Нельзя приказать идти за закрытую стену или вызвать удалённого знаменосца',()=>{
 const b=field('GR'),h=b.s.chief[0];Object.assign(h,pt(529,884))
 b.issue({via:'courier',act:'march',to:[0],at:pt(529,919)})
 assert.equal(b.s.runners.length,0);assert.equal(b.events.at(-1).kind,'warning')
 b.issue({via:'flag',sign:5});assert.match(b.events.at(-1).text,/не слышит/)
})
test('Створки можно открыть изнутри только после работы у ворот',()=>{
 const b=field('GG'),u=b.team(0)[0]
 Object.assign(u,pt(610,910));b.act(u,'gate')
 pass(b,5.9);assert.equal(b.s.gate,0)
 pass(b,.1);assert.equal(b.s.gate,1)
})

test('Герговия · оба фланга закрыты для шага, взгляда и знамени',()=>{
 const z=land('GR'),b=field('GG')
 for(const x of [3,108,512,1020,1197]){
  const south=pt(x,896),north=pt(x,906)
  assert.ok(z.wall(south,north,true));assert.ok(z.wall(north,south,false))
  assert.equal(z.clear(south,north,1.65,1.65,true),false)
  assert.equal(reach(z,south,north,4,0,true),Infinity)
  assert.equal(b.way(north,south).x,610)
  assert.equal(land('FC').wall(south,north,false),false)
 }
 assert.equal(z.wall(pt(610,896),pt(610,906),false),true)
 assert.equal(z.wall(pt(610,896),pt(610,906),true),false)
 assert.equal(z.wall(pt(609,896),pt(615,906),true),true)
 assert.equal(z.wall(pt(610,902),pt(618,902),true),true)
 assert.equal(z.wall(pt(655,910),pt(655,886),false,0,90.65,85),false)
})
test('Герговия · нельзя закрыть ворота на гонце или восстановить выбитые створки',()=>{
 const b=field('GG'),u=b.team(0)[0]
 Object.assign(u,pt(610,918));b.s.gate=1
 b.issue({via:'courier',act:'hold',to:[u.id]});Object.assign(b.s.runners[0],{x:610,y:902,wait:10})
 b.act(u,'gate');pass(b,6.1);assert.equal(b.s.gate,1)
 b.s.gate=2;b.act(u,'gate');assert.equal(b.gateTimer,0)
})
import {footprint,separation,passage,distanceToLine} from '../src/formation.ts'
import {follow,HORN,STANDARD,RUNNERS} from '../src/escort.ts'

test('00:10 · движение головы не разворачивает свиту вместе с камерой',()=>{
 const b=field(),me=b.s.chief[0],start=structuredClone(b.s.escorts[0])
 me.mounted=true;me.yaw=Math.PI*.83;me.pitch=-1.24
 for(let j=0;j<20;j++)follow(b.s,0,b.land)
 assert.ok(start.every((p,i)=>dist(p,b.s.escorts[0][i])<.001))
 assert.equal(b.s.escorts[0][0].yaw,0)
})
test('00:20 · на скорости 8× конь упирается в ряд, проходит между двумя частями',()=>{
 const b=field(),u=b.team(0)[6]
 const block=passage(b.land,b.s,pt(u.x,276),pt(u.x,317),true)
 assert.equal(block.blocked,0)
 assert.ok(distanceToLine(block,footprint(u,b.land))>=1.319)
 const pass=passage(b.land,b.s,pt(u.x+18.5,276),pt(u.x+18.5,317),true)
 assert.equal(pass.blocked,-1);assert.ok(Math.abs(pass.y-317)<.001)
})
test('00:43 · нельзя срезать угол повёрнутого строя и идти сквозь врага',()=>{
 const b=field(),a=b.team(1)[0]
 a.angle=Math.PI*.25
 const box=footprint(a,b.land)
 const pos=(x,y)=>pt(box.x+x*box.c+y*box.s,box.y-x*box.s+y*box.c)
 const hit=passage(b.land,b.s,pos(box.w-1,box.h+6),pos(box.w-1,-3),true)
 assert.equal(hit.blocked,1);assert.ok(distanceToLine(hit,box)>1.3)
})
test('01:05 · при галопе пеший трубач и знаменосец отстают и возвращаются к штабу',()=>{
 const b=field(),h=b.s.chief[0],e=b.s.escorts[0]
 h.mounted=true
 for(let i=0;i<165;i++){
  const prev={...e[HORN]};h.y+=.8
  follow(b.s,0,b.land);assert.ok(dist(prev,e[HORN])<.416)
 }
 b.positionPosts()
 assert.ok(dist(e[HORN],h)>45&&dist(e[STANDARD],h)>45)
 assert.ok(dist(e[RUNNERS],h)<12)
 b.issue({via:'horn',sign:0});b.issue({via:'flag',sign:4})
 assert.equal(b.events.filter(e=>e.kind==='signal').length,0)
 assert.equal(b.events.filter(e=>e.kind==='warning').length,2)
 for(let i=0;i<245;i++)follow(b.s,0,b.land)
 b.positionPosts()
 assert.ok(dist(e[HORN],h)<4&&dist(e[STANDARD],h)<4)
 b.pulse(0,0)
 assert.ok(b.events.some(event=>event.kind==='signal'&&dist(event.origin,e[HORN])<.01))
})
test('01:40 · удалённая охрана не принимает удары за игрока, который её обогнал',()=>{
 const b=field(),h=b.s.chief[0],u=b.team(1)[0]
 Object.assign(h,pt(u.x,u.y-7));b.random=()=>.03
 b.hq(h,0)
 assert.equal(h.men,10);assert.equal(h.wounds,1)
})
test('02:21 · у повторов есть собственные позиции свиты между двумя снимками',()=>{
 const b=field(),h=b.s.chief[0],entry=b.s.escorts[0][HORN],t=structuredClone(entry)
 h.y+=10;pass(b,1)
 const now=lookup(b.record,.5).escorts[0][HORN]
 assert.ok(now.y>t.y&&now.y<entry.y)
 assert.equal(b.record[0].escorts[0][HORN].y,t.y)
})
test('03:06 · две повёрнутые конные части не стоят на одном месте',()=>{
 const b=field(),[a,q]=b.team(1).filter(u=>u.type==='E')
 Object.assign(a,{x:870,y:735,angle:.61});Object.assign(q,{x:884,y:740,angle:-.27})
 const gap=()=>separation(footprint(a,b.land),footprint(q,b.land)).gap
 assert.ok(gap()<-10)
 b.resolveRanks()
 assert.ok(gap()>=-.01)
})
