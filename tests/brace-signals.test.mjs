import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Terrain,setup,width} from '../src/plan.ts'
import {callName,response,signalTask} from '../src/signals.ts'
import {rehearse} from '../src/rehearsal.ts'
function land(side){
 const buf=Buffer.from(readFileSync(new URL('../data/'+side[0]+'Z.js',import.meta.url),'utf8').split("'")[3],'base64')
 return new Terrain(width(side),new Int16Array(buf.buffer,buf.byteOffset,buf.byteLength/2))
}
test('Only eligible infantry appear in the signal preview and rehearsal',()=>{
 const p=setup('FC')
 p.groups.forEach(g=>g.signs[0]='brace')
 assert.equal(callName(p,0),'Против конницы')
 assert.equal(response(p,0),'Против конницы — Стена, Мерный шаг, Щит (V1), Лис')
 const result=rehearse(p,land('FC'),0)
 assert.ok(result.units.some(u=>u.delivery&&u.delivery.task==='ignore'))
 assert.ok(result.units.some(u=>u.delivery&&u.delivery.task==='brace'))
 for(const u of result.units)if(u.delivery)assert.equal(u.delivery.task,signalTask(u.unit[0],'brace'))
 p.unitSigns['3.1']=['charge']
 assert.match(response(p,0),/В атаку — Щит \(J2\)/)
 assert.equal(callName(p,0),'Вперёд')
 p.groups.forEach(g=>g.signs[0]='ignore')
 p.unitSigns={'2.1':['brace']}
 assert.equal(response(p,0),'Пропускают все группы')
 assert.equal(callName(p,0),'Без приказа')
})
