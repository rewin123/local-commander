import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Terrain,setup,width} from '../src/plan.ts'
import {caption,callName,response} from '../src/signals.ts'
import {dispatches,opening} from '../src/briefing.ts'
import {rehearse,rehearsalRows} from '../src/rehearsal.ts'

function land(side){
 const buf=Buffer.from(readFileSync(new URL('../data/'+side[0]+'Z.js',import.meta.url),'utf8').split("'")[3],'base64')
 return new Terrain(width(side),new Int16Array(buf.buffer,buf.byteOffset,buf.byteLength/2))
}
test('Совет, приказ, архивная запись и донесения называют знак по замыслу',()=>{
 const p=setup('FC')
 assert.match(response(p,5),/Отойти — Стена. Сменить линию — Мерный шаг/)
 assert.equal(callName(p,5),'Смена линий')
 assert.match(caption('B2 · Смена · Знаменосец',p,0),/^Смена линий · знамя/)
 assert.equal(caption('I \/ V1 · B2 → Отойти',p,0),'I / V1 · Смена линий → Отойти')
 assert.doesNotMatch(dispatches(p,[])+opening(p),/\b[TB][1-4]\b/)
 p.groups.forEach(g=>g.signs[0]='wall')
 assert.equal(callName(p,0),'Сомкнуть щиты')
 assert.equal(response(p,0),'Сомкнуть щиты — вся армия')
 p.calls[0]='Рубеж у брода'
 assert.match(opening(p),/Рубеж у брода/)
})
test('Tab хранит услышанное, скрытые квитанции и перехваты остаются в разборе',()=>{
 const p=setup('GG')
 const log=dispatches(p,[
  {team:0,local:false,kind:'receipt',text:'секрет 1',time:4},
  {team:1,local:true,kind:'signal',text:'секрет 2',time:5},
  {team:0,local:true,kind:'relay',text:'секрет 3',time:6},
  {team:0,local:true,kind:'report',text:'Дуб · в бою · 26 с назад',time:7}
 ])
 assert.doesNotMatch(log,/секрет/)
 assert.match(log,/Дуб · в бою · 26 с назад/)
})
test('Репетиция использует приказы каждой части, видимость и ретрансляцию по реальному рельефу',()=>{
 const p=setup('GG'),z=land('GG')
 p.unitSigns['0.0']=['charge']
 const before=JSON.stringify(p)
 const result=rehearse(p,z,0)
 const group=result.units.filter(u=>u.group===0)
 assert.equal(group[0].delivery.task,'charge')
 assert.equal(group[1].delivery.task,'ignore')
 const banner=rehearse(p,z,5)
 assert.ok(banner.units.some(u=>u.group===0&&!u.delivery))
 assert.ok(banner.units.some(u=>u.group===1&&u.delivery?.task==='relieve'))
 assert.equal(JSON.stringify(p),before)
 p.calls[0]='<img src=x>'
 assert.doesNotMatch(rehearsalRows(p,z,0)+dispatches(p,[])+opening(p),/<img/)
 p.posts.forEach(post=>Object.assign(post,{attach:-2,x:14,y:10}))
 assert.match(rehearse(p,z,5).warning,/Знаменосец/)
})
