import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Battle} from '../src/sim.ts'
import {pt,dist,Terrain,width,setup} from '../src/plan.ts'
import {formEscort} from '../src/escort.ts'
import {readFileSync} from 'node:fs'

function battle(side='FC',flat=false){
 const size=width(side)
 const grid=flat?new Int16Array((size/2+1)*601):new Int16Array(Buffer.from(readFileSync(new URL('../data/'+side[0]+'Z.js',import.meta.url),'utf8').split("'")[3],'base64').buffer)
 const b=new Battle(setup(side),new Terrain(size,grid))
 b.nextAI=b.nextScout=Infinity
 return b
}
const advance=(b,n)=>{for(let i=0;i<n;i++)b.step()}
const isolate=(b,...units)=>{for(const u of b.s.units)if(!units.includes(u))u.mode='gone'}

test('Слух проверяется в момент доставки, одно предупреждение без сведений о дальних частях',()=>{
 const b=battle('FC',true),[h,u]=b.team(0)
 const cmd={via:'voice',to:[h.id,u.id],act:'stop'}
 b.issue(cmd);advance(b,8)
 const misses=b.events.filter(e=>e.kind==='warning'&&e.local)
 assert.equal(misses.length,1);assert.equal(misses[0].id,-1)
 assert.equal(misses[0].text,'Слишком далеко для голоса')
 b.issue(cmd)
 Object.assign(b.s.chief[0],pt(h.x,h.y-8));advance(b,8)
 assert.equal(h.task,'stop');assert.equal(u.task,'stop')
 assert.equal(b.events.filter(e=>e.kind==='warning'&&e.local).length,1)
})

test('Удерживать точку через два рубежа, затем стоять лицом в заданную сторону',()=>{
 const b=battle('FC',true),u=b.team(0)[0],enemy=b.team(1)[0]
 isolate(b,u,enemy)
 Object.assign(b.s.chief[0],pt(u.x,u.y-8))
 const at=pt(u.x+22,u.y+45)
 b.issue({via:'voice',to:[u.id],act:'hold',at,route:[pt(u.x,u.y+28)],face:1.4})
 advance(b,20)
 assert.equal(u.path.length,2)
 advance(b,500)
 assert.equal(u.task,'hold')
 assert.ok(dist(u,at)<4)
 assert.ok(Math.abs(u.angle-1.4)<.05)
 assert.equal(u.speed,0)
})

test('Старый сигнал не пишет квитанцию поверх нового персонального приказа',()=>{
 const b=battle('FC',true),u=b.team(0)[0]
 b.p[0].unitSigns[u.key]=['charge']
 b.issue({via:'horn',sign:0})
 b.deliver(u,'stop',++b.seq)
 advance(b,70)
 assert.ok(b.events.some(e=>e.text.includes(' · Штаб')))
 assert.ok(b.events.some(e=>e.id===u.id&&e.kind==='miss'&&e.text.includes('старый приказ')))
 assert.ok(!b.events.some(e=>e.id===u.id&&e.kind==='receipt'))
 assert.equal(u.task,'stop')
})

test('Гонец, опоздавший после отмены, тоже не создаёт ложное «передал»',()=>{
 const b=battle('FC',true),u=b.team(0)[0],me=b.s.chief[0]
 Object.assign(me,pt(u.x,u.y-40));b.s.escorts[0]=formEscort(me)
 b.issue({via:'courier',to:[u.id],act:'charge'})
 b.deliver(u,'stop',++b.seq)
 advance(b,180)
 assert.equal(u.task,'stop')
 assert.ok(b.events.some(e=>e.kind==='miss'&&e.id===u.id&&e.text.includes('старый приказ')))
 assert.ok(!b.events.some(e=>e.kind==='receipt'&&e.id===u.id))
})

test('Римляне не преследуют беглеца мимо свежей пехоты, конница преследует',()=>{
 const b=battle('FC',true),u=b.team(0)[0],c=b.leader(0,2),[flee,line]=b.team(1)
 isolate(b,u,c,flee,line)
 Object.assign(u,pt(400,200));Object.assign(c,pt(435,200))
 Object.assign(flee,{...pt(420,265),mode:'rout'});Object.assign(line,pt(420,295))
 b.act(u,'charge');b.act(c,'charge');b.perceive(u);b.perceive(c)
 assert.equal(u.enemy,line.id);assert.equal(c.enemy,flee.id)
})

test('Повторный сигнал «Залп» разрешает очередной выстрел после экономии',()=>{
 const b=battle('GG',true),u=b.leader(0,5),foe=b.team(1)[0]
 isolate(b,u,foe)
 Object.assign(u,{...pt(610,720),angle:Math.PI,heading:Math.PI})
 Object.assign(foe,pt(610,610))
 const count=u.ammo
 for(let i=0;i<2;i++){
  b.issue({via:'horn',sign:1});advance(b,105)
  assert.equal(u.fire,'save');assert.equal(u.ammo,count-i-1)
 }
 assert.equal(b.events.filter(e=>e.kind==='volley'&&e.id===u.id).length,2)
})

test('Герговия · IV доходит до портала y=913,5, открывает за 6 с и выходит',()=>{
 const b=battle('GG'),u=b.leader(0,3),foe=b.team(1)[0]
 isolate(b,u,foe)
 Object.assign(u,pt(610,913.5))
 b.act(u,'march',{via:'voice',at:pt(610,830)})
 advance(b,60);assert.equal(b.s.gate,0)
 advance(b,1);assert.equal(b.s.gate,1)
 advance(b,310);assert.ok(u.y<880,u.y)
 assert.equal(b.events.filter(e=>e.kind==='gate').length,1)
})

test('Герговия · бегущие галлы не ломают свои ворота, два подразделения не удваивают рабочие места',()=>{
 const b=battle('GR'),[a,c]=b.team(0),[foe,guard]=b.team(1)
 isolate(b,a,c,foe,guard)
 Object.assign(foe,{...pt(610,889),mode:'broken',morale:0,task:'escape'})
 advance(b,50);assert.equal(b.s.gate,0)
 foe.mode='gone'
 Object.assign(a,pt(608,889));Object.assign(c,pt(612,889))
 b.act(a,'break');b.act(c,'break')
 advance(b,399);assert.ok(Math.abs(b.s.gate-.9975)<.00001,b.s.gate)
 advance(b,1);assert.equal(b.s.gate,2)
 assert.equal(b.events.filter(e=>e.kind==='gate').length,1)
})

test('Нет наблюдения — ветка «иначе» ещё не потрачена, решение возможно после разведки',()=>{
 const b=battle('FC',true),u=b.leader(0,0),foe=b.team(1)[0]
 isolate(b,u,foe)
 b.group(u).rules=[{when:0,then:'charge',otherwise:'march'}]
 b.decide(u)
 assert.equal(u.task,'hold')
 assert.equal(b.fired.size,0)
 u.enemy=foe.id;b.decide(u)
 assert.equal(u.task,'march')
 Object.assign(foe,pt(u.x,u.y+95));b.decide(u)
 assert.equal(u.task,'charge')
 assert.equal(b.fired.size,2)
})

test('Посыльный возвращает снимок обстановки с возрастом, новая разведка приоритетна',()=>{
 const b=battle('FC',true),u=b.leader(0,0),hq=b.s.chief[0]
 Object.assign(u,pt(108,920))
 b.issue({via:'courier',to:[u.id],act:'report'})
 const r=b.s.runners[0]
 Object.assign(r,pt(u.x,u.y));r.wait=0
 advance(b,24)
 assert.ok(r.back)
 assert.deepEqual(b.known[u.id],u.origin)
 assert.equal(r.report,'Стена · держим строй')
 u.morale=32
 b.known[u.id]=pt(110,914);b.knownAt[u.id]=b.t
 Object.assign(r,pt(hq.x,hq.y))
 advance(b,1)
 const msg=b.events.find(e=>e.kind==='report'&&e.local)
 assert.match(msg.text,/Стена · держим строй · \d+ с назад/)
 assert.deepEqual(b.known[u.id],pt(110,914))
})

test('I остаётся в линии, II экономит силы при движении до рубежа',()=>{
 const b=battle('FC',true),a=b.leader(0,0),d=b.leader(0,1),foe=b.team(1)[0]
 isolate(b,a,d,foe)
 Object.assign(a,{...pt(440,240),enemy:foe.id})
 Object.assign(d,pt(550,240));Object.assign(foe,pt(440,312))
 b.decide(a);assert.equal(a.task,'hold')
 for(const u of [a,d]){
  b.act(u,'march',{at:pt(u.x,420)})
  u.enemy=-1
  for(let i=0;i<100;i++)b.advance(u)
 }
 assert.ok(Math.abs(a.fatigue*.9-d.fatigue)<1e-6&&d.fatigue>0)
})

test('III сам начинает атаку, но повинуется приказу «Держать» с точкой',()=>{
 const b=battle('FC',true),a=b.leader(0,2),foe=b.team(1)[0]
 isolate(b,a,foe);Object.assign(foe,pt(a.x,a.y+83));b.perceive(a)
 b.decide(a)
 assert.equal(a.task,'charge');assert.equal(a.target,foe.id)
 b.deliver(a,'hold',++b.seq,{at:pt(a.x,a.y)})
 advance(b,140);assert.equal(a.task,'hold')
})

test('IV прикрывает соседей с низкой моралью, после гибели головы решение не дублируется',()=>{
 const b=battle('FC',true),a=b.leader(0,3),wing=b.team(0).find(u=>u.g===3&&!u.head),weak=b.leader(0,0),foe=b.team(1)[0]
 isolate(b,a,wing,weak,foe)
 Object.assign(weak,{...pt(a.x+35,a.y),morale:31})
 Object.assign(foe,pt(a.x,a.y+85))
 b.perceive(a);b.decide(a)
 assert.equal(a.task,'guard');assert.equal(a.target,weak.id)
 a.damage=a.n;b.casualties(a)
 assert.equal(wing.officer,false)
 b.perceive(wing);b.decide(wing)
 assert.equal(wing.task,'hold')
})

test('V не отходит на месте, когда бой приблизился к исходному рубежу',()=>{
 const b=battle('FC',true),a=b.leader(0,4),foe=b.team(1)[0]
 isolate(b,a,foe)
 Object.assign(a,a.origin)
 Object.assign(foe,pt(a.x,a.y+43))
 b.perceive(a);b.decide(a)
 assert.equal(a.task,'retreat')
 assert.ok(a.path[0].y<a.y-20)
 advance(b,160)
 assert.ok(a.y<a.origin.y-12)
 assert.equal(b.events.filter(e=>e.kind==='decision'&&e.id===a.id).length,1)
})

test('VI выбирает стрелков при обходе, лучники галлов экранируют',()=>{
 for(const side of ['FC','GG']){
  const b=battle(side,true),a=b.leader(0,5),[line,archer]=b.team(1)
  isolate(b,a,line,archer)
  Object.assign(a,pt(560,675))
  Object.assign(line,pt(560,783))
  Object.assign(archer,{...pt(560,814),type:'A'})
  b.act(a,'charge');b.tick=1;b.wings.plan(b)
  assert.equal(a.wing.intent,side==='GG'?'screen':'flank')
  assert.equal(a.wing.mark,side==='GG'?line.id:archer.id)
 }
})

test('Доклады всех шести подкомандиров приходят с гонцом после обратного пути',()=>{
 for(const side of ['FC','FP','GR','GG'])for(let i=0;i<6;i++){
  const b=battle(side,true),u=b.leader(0,i),foe=b.team(1)[0],hq=b.s.chief[0]
  isolate(b,u,foe)
  Object.assign(hq,pt(600,680));b.s.escorts[0]=formEscort(hq)
  Object.assign(u,pt(600,760));Object.assign(foe,pt(400,200))
  b.issue({via:'courier',to:[u.id],act:'report'})
  advance(b,180)
  assert.equal(b.events.filter(e=>e.kind==='report'&&e.local).length,0)
  advance(b,200)
  const reports=b.events.filter(e=>e.kind==='report'&&e.local)
  assert.equal(reports.length,1,side+' '+i)
  assert.ok(reports[0].text.startsWith(b.officer(u)+' · держим строй · '))
  assert.match(reports[0].text,/1[01] с назад/)
 }
})

test('После подтверждённой потери штаба изолированный ИИ выводит людей по голосу до края карты',()=>{
 const b=battle('FC',true),u=b.leader(0,0),[a,m,far]=b.team(1)
 isolate(b,u,a,m,far)
 Object.assign(u,pt(300,230));Object.assign(a,pt(630,1090));Object.assign(m,pt(667,1090));Object.assign(far,pt(735,1090))
 b.s.chief[0].wounds=2
 const hq=b.s.chief[1]
 Object.assign(hq,{...pt(700,1010),wounds:2})
 b.threat=()=>u;b.random=()=>0;b.hq(hq,1);b.threat=undefined
 assert.equal(hq.wounds,3)
 advance(b,150)
 assert.equal(b.hqNews.has(a.id),false)
 advance(b,100)
 assert.ok(b.hqNews.has(a.id))
 advance(b,480)
 assert.equal(a.task,'hold')
 while(a.task==='hold'&&b.t<90)b.step()
 assert.equal(a.task,'escape')
 assert.equal(m.task,'hold')
 advance(b,8)
 assert.equal(m.task,'escape')
 assert.equal(far.task,'hold')
 assert.ok(b.events.some(e=>e.kind==='decision'&&e.id===a.id&&e.text.includes('штаб погиб')&&!e.local))
 advance(b,700)
 assert.equal(a.mode,'gone');assert.ok(a.y>=1198)
 assert.equal(m.mode,'gone');assert.equal(far.mode,'ready')
 assert.equal(b.s.result,'')
})

test('Одиноких без офицера, соседей подкрепления и сражающихся не снимают с рубежа',()=>{
 const b=battle('FC',true),a=b.leader(1,0),d=b.leader(1,1),foe=b.leader(0,0)
 isolate(b,a,d,foe)
 Object.assign(a,pt(490,740));Object.assign(d,pt(530,840));Object.assign(foe,pt(610,220))
 b.s.chief[1].wounds=3;b.hqNews.set(a.id,0)
 b.s.time=90
 b.decide(a);assert.equal(a.task,'hold')
 d.mode='gone';a.officer=false;b.decide(a);assert.equal(a.task,'hold')
 a.officer=true;a.combat=b.t-4;b.decide(a);assert.equal(a.task,'hold')
 a.combat=0;a.ordered=b.t-18;b.decide(a);assert.equal(a.task,'hold')
 a.ordered=0;Object.assign(foe,pt(590,745));b.decide(a);assert.equal(a.task,'hold')
})

test('После сбора готовые части ждут, сообщение о гибели штаба само по себе не приказ',()=>{
 const b=battle('FC',true),a=b.leader(1,0),foe=b.leader(0,0)
 isolate(b,a,foe,b.leader(1,1))
 Object.assign(a,{...pt(480,650),mode:'rout',panic:0,morale:30,safe:0,task:'escape'})
 Object.assign(foe,pt(215,210))
 b.s.chief[1].wounds=3;b.hqNews.set(a.id,0)
 advance(b,650)
 assert.equal(a.mode,'ready');assert.equal(a.task,'hold')
 const t=b.events.find(e=>e.kind==='rally'&&e.id===a.id).time
 advance(b,280)
 const e=b.events.find(e=>e.kind==='decision'&&e.id===a.id)
 assert.ok(e.time>=t+60);assert.equal(a.task,'escape')
})

test('Пустой фланг проверяет фронт только по общему приказу в атаку и реагирует на реальную цель',()=>{
 const b=battle('FP',true),a=b.leader(0,4),foe=b.leader(1,0)
 isolate(b,a,foe)
 Object.assign(a,pt(1430,410));Object.assign(foe,pt(160,150))
 b.deliver(a,'charge',++b.seq)
 a.path=[];b.s.time=65
 b.perceive(a);b.decide(a)
 assert.equal(a.enemy,-1);assert.equal(a.path.length,2)
 const station=a.path[1]
 assert.equal(a.path[0].x,800+a.origin.x-b.group(a).x)
 Object.assign(foe,pt(1370,405));b.perceive(a);b.advance(a)
 assert.equal(a.enemy,foe.id)
 assert.deepEqual(a.nav.goal,pt(foe.x,foe.y))
 Object.assign(a,station);a.path=[];foe.mode='gone';b.s.time=205
 b.perceive(a);b.decide(a);assert.equal(a.path.length,0)
 b.deliver(a,'charge',++b.seq,{at:pt(1225,236)})
 a.path=[];b.s.time=300;b.decide(a)
 assert.equal(a.path.length,0)
})
