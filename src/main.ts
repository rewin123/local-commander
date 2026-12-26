import {grassBackend} from './grassBackend.ts'
import {decimal,report} from './locale.ts'
import {caption,callName,safe} from './signals.ts'
import {opening,dispatches,objective} from './briefing.ts'
import {raw} from './assets.ts'
import {graphics,ImagePanel} from './graphics.ts'
import {Inspect} from './debug.ts'
const debug=new Inspect()
let nextAuto=0,moveTime=0
import {chargeView,chargeMarks} from './chargeView.ts'
import {LiveMotion,drillView,participant,occupiedCentre} from './motion.ts'
const motion=new LiveMotion()
import {Player,type Sample} from './tape.ts'
let tape:Sample[]=[],reader:Player|undefined
function playback(t:number){
 const s=lookup(last!.frames,t)
 return reader?{...s,people:reader.read(t),gaitPeriod:(reader.tape[0].stride??12)===12?16:2048}:s
}
import {passage,occupied} from './formation.ts'
import {type Plan,cards,info,battle,sig,clock,num,clamp,pt,dist,Terrain,actions,total,team,roman,dir} from './plan.ts'
import {type State,type Body,type Entry,type Payload,type Command} from './sim.ts'
import {by,screen,overlay,brand,Council,sound,help,button,toast,save,readSave} from './ui.ts'
import {mountPose,approach,ride,type Mounting} from './mount.ts'
import {overview,pick} from './overview.ts'
import {Field,height} from './field.ts'
import {Orders} from './orders.ts'
import {archive,lookup,type Archive} from './history.ts'
declare const WORKER_BUILD:string
const canvas=by('field') as HTMLCanvasElement
const imagePanel=new ImagePanel(()=>showImage(false),()=>field?.resize())
function showImage(open:boolean){
 imagePanel.el.hidden=!open
 if(open){release();imagePanel.refresh()}
 else if(mode==='playing')capture()
}
const menu=new Council(start,past)
let mode:'menu'|'loading'|'ready'|'playing'|'pause'|'end'|'review'='menu'
let field:Field,worker:Worker|undefined,orders:Orders,plan:Plan,state:State,me:Body,last:Archive|undefined
let events:Entry[]=[],blow:[number,number]=[1,-12],speed=1,scale=1,keys=new Set<string>()
let obstruction=-5,followUnit=false,overviewShift=0
let demo=false,drill=false,closeView=false,personal:Archive|undefined
let sinceFrame=0,displayScale=1
let dismounting=false,mounting:Mounting|undefined
let old=0,sent=0,moved=0,pressed=false,mouse=false,steady=!!readSave('steady'),lockWanted=false
let reviewTime=0,playing=false,view='sky',track=-1,filter='all',reviewSpeed=1,reviewAt=0
let camera={x:780,y:590,yaw:0,pitch:-1.45,h:820}
let samples:number[]=[],lastStat=0
const result:Record<string,string>={defeat:'Поражение',victory:'Победа',retire:'Бой прерван',draw:'Взаимный разгром'}
const say=(type:string,data:object={})=>worker?.postMessage({type,...data})
archive().then(a=>{if(a?.version===1&&a.frames.length){if(!personal)personal=a;if(!demo&&!last)last=personal;menu.savedReplay=true;if(mode==='menu'&&menu.view==='title')menu.title()}}).catch(()=>{})
let reading=false
function notes(show:boolean){
 reading=show
 const book=by('notes')
 if(!book)return
 book.hidden=!show
 if(show){
  book.innerHTML=dispatches(plan,events)
  by('toast').classList.remove('show')
  me.guard=false;me.step=0
  say('position',{value:{step:0,guard:false}})
 }
}
function pace(){
 const rate=reading||orders?.active?1:speed
 if(scale!==rate){scale=rate;say('speed',{value:rate})}
}
const clear=()=>{notes(false);keys.clear();pressed=false;mouse=false;me&&(me.guard=false);if(orders?.active&&by('order'))orders.close();pace()}
function release(){
 lockWanted=false
 if(document.pointerLockElement)document.exitPointerLock()
 clear()
}
function capture(){
 if(!canvas.requestPointerLock||document.pointerLockElement||mode!=='playing')return
 lockWanted=true
 try{canvas.requestPointerLock()?.catch(()=>{lockWanted=false})}catch{lockWanted=false}
}
function switchOut(){
 imagePanel.el.hidden=true;debug.reset()
 release();sound.silence();worker?.terminate();worker=undefined
 canvas.hidden=true;by('landscape').hidden=false
 screen.onclick=null;screen.onchange=null;overlay.innerHTML='';overlay.onclick=null
 by('toast').classList.remove('show');screen.innerHTML=''
}
function restart(){
 const copy=structuredClone(plan),land=field.land
 if(demo){demo=drill=false;chargeDrill=undefined;last=personal}
 menu.set(structuredClone(copy))
 void start(copy,land)
}
function home(keep:boolean){
 switchOut();mode='menu';if(demo){demo=drill=false;chargeDrill=undefined;last=personal}
 if(keep){menu.set(structuredClone(plan));menu.tab=0;menu.show();sound.council(plan.side)}
 else menu.title()
}
let chargeDrill:'line'|'wall'|undefined
let lens='edge'
async function past(example=false,exercise=false,trial?:'line'|'wall',comparing=false){
 const resume=reviewTime,rate=reviewSpeed,play=playing
 chargeDrill=trial
 if(trial)void sound.unlock()
 if(!comparing)lens='edge'
 drill=exercise;closeView=false
 if(example){
  demo=true;mode='loading'
  overlay.innerHTML='<div class="veil"><section class="loading"><h2>Фарсал</h2><p>'+(trial?'Удар конницы':drill?'Манёвр строя':'Загружаем запись столкновения')+'</p><div class="progress"></div></section></div>'
  try{
   const stream=new Blob([await raw(trial??(drill?'march':'demo'))]).stream().pipeThrough(new DecompressionStream('gzip'))
   const saved:Archive=await new Response(stream).json()
   for(const sample of saved.tape||[]){
    if(sample.tracks)sample.tracks=Int32Array.from(sample.tracks)
    const str=sample.data as unknown as string
    sample.data=(Uint8Array as any).fromBase64?.(str)??Uint8Array.from(atob(str),ch=>ch.charCodeAt(0))
   }
   last=saved
   await start(saved.plan,new Terrain(1600,new Int16Array(await raw('FZ'))),saved)
   if(!by('seek'))return
   if(drill){
    view='march';focusOn(state.units.find(u=>cards[u.type].mounted)!.id)
    if(trial){
     reviewTime=comparing?resume:4;reviewSpeed=comparing?rate:.5
     ;(by('rate') as HTMLSelectElement).value=String(reviewSpeed)
     ;(by('lens') as HTMLSelectElement).value=lens
     refresh()
     if(play||!comparing)playReview()
     return
    }
    refresh();playReview();toast('Пробел · пауза  /  Б и Ю · шаг  /  F3 · полёт  /  H · шкала',4800)
    return
   }
   reviewTime=121.5;view='eyes';reviewSpeed=.5
   ;(by('rate') as HTMLSelectElement).value='0.5'
   ;(by('view') as HTMLSelectElement).value=view
   refresh();debug.detach(field);debug.active=false
   Object.assign(debug.cam,{x:568.15,y:794.72,h:1.72,pitch:-.116,yaw:-1.45})
   playReview();toast('Пробел · пауза    , и . · шаг    F2 · слои    F3 · к командиру    F6 · свет    H · шкала',4800)
  }catch(e){showError(String(e))}
  return
 }

 if(personal)last=personal
 if(!last)return
 menu.set(structuredClone(last.plan))
 await start(last.plan,await menu.terrain(),last)
}
async function start(p:Plan,z:Terrain,review?:Archive){
 switchOut();plan=p;mode='loading';speed=scale=1;blow=[1,-12];events=[];samples=[];track=-1
 const f=info[p.side]
 overlay.innerHTML=`<div class="veil"><section class="loading">${brand}<small>${battle(p.side)} &nbsp;·&nbsp; ${num(total(p))} участников</small><h2>${f.subtitle}</h2>${review?'<p>Подготовка повтора</p>':opening(p)}<div class="progress"></div><small id="status">Готовим поле и расстановку</small></section></div>`
 screen.className='game';screen.innerHTML='<div id="order"></div><div id="condition"></div><div id="caption"></div><article id="notes" class="card" hidden></article>'
 canvas.hidden=false
 try{
  obstruction=-5
  await grassBackend.init(new URLSearchParams(location.search).get('grass'))
  if(field&&field.side!==p.side){field.dispose();field=undefined!}
  if(!field){field=new Field(canvas,z,p.side);await field.load()}
  field.camera.near=.065;field.camera.clearViewOffset();field.resize();field.crowd.reset=true;field.crowd.slots=[];field.crowd.hero=-8
  by('landscape').hidden=true
  tape=review?.tape??[];field.sward.reset(tape)
  if(review){state=review.frames[0];me=state.chief[0];events=review.events;reviewMode();return}
  reader=undefined;moveTime=0
  orders=new Orders(p,field,order=>say('command',{cmd:order}))
  const url=URL.createObjectURL(new Blob([WORKER_BUILD],{type:'text/javascript'}))
  worker=new Worker(url);URL.revokeObjectURL(url)
  worker.onerror=e=>showError(report(e.message))
  worker.onmessage=({data}:MessageEvent<Payload>)=>{
   const initial=mode==='loading'
   if(data.samples)tape.push(...data.samples)
   const s=data.state,b=s.chief[0]
   if(initial){
    me={...b,steed:{x:b.x+4.9*Math.cos(b.yaw),y:b.y,yaw:b.yaw}};mounting=undefined;dismounting=false;mode='ready';by('status').textContent='Выходим из штаба'
   }else if(mode!=='end'&&mode!=='review'){
    me.men=b.men;me.wounds=b.wounds
    if(b.fall>me.fall){me.fall=b.fall;me.fallen=b.fallen;dismounting=false;me.step=0;me.mounted=false;me.steed=undefined;mounting=undefined;clear()}
   }
   if(mode==='review'||mode==='end')return
   if(initial||s.time!==state.time)sinceFrame=performance.now()
   motion.push(s,initial)
   state=s
   for(const e of data.events){
    events.push(e)
    if(e.local){
     if(reading&&by('notes')){
      const list=by('notes').querySelector('.notes-body')!
      const top=list.scrollTop
      by('notes').innerHTML=dispatches(plan,events)
      by('notes').querySelector('.notes-body')!.scrollTop=top
     }
     if(e.kind==='signal'&&e.sound)blow=[Number(e.sound[1]),s.time]
     if(e.kind==='order'||e.kind==='wound'){
      field.crowd.hero=s.time;field.crowd.heroClip=e.kind==='wound'?'hit':'point.pov'
     }
     if(e.kind!=='signal'&&e.kind!=='relay'||e.kind==='signal')toast(caption(e.text,plan,e.team),2700)
    }
    sound.play(e,s,team(plan,e.team)==='GG')
   }
   sound.battle(state)
   if(initial){
    draw(0);by('status').innerHTML=button('enter','На поле &nbsp; →','gold wide')
    overlay.onclick=e=>{if((e.target as HTMLElement).closest('[data-do=enter]'))resume()}
   }
   if(s.result&&data.record){
    last={plan:p,version:1,tape,events,frames:data.record}
    if(s.result==='victory'&&!s.pursuing)decide()
    else summary()
   }
  }
  say('init',{plan:p,grid:z.data})
 }catch(e){showError(String(e))}
}
function showError(msg:string){
 overlay.innerHTML='<div class="veil"><div class="card pause"><h2>Поле не загрузилось</h2><p id="fail"></p>'+button('home','Вернуться')+'</div></div>'
 by('fail').textContent=msg;overlay.onclick=()=>home(false);console.error(msg)
}
function resume(){
 const first=mode==='ready'
 mode='playing';overlay.innerHTML='';overlay.onclick=null
 capture();old=performance.now();say('play');sound.unlock();sound.battle(state)
 if(first)toast(plan.side==='GG'?'К башне впереди справа · Подойди пешком и нажми E · Tab — план':'«'+callName(plan,0)+'» · Удерживай C и нажми 1, 1 · Tab — план · P — пауза',7000)
}
function pause(guide=false){
 if(mode!=='playing'&&mode!=='pause')return
 imagePanel.el.hidden=true;say('pause');mode='pause';release();sound.silence();by('toast').classList.remove('show')
 overlay.innerHTML=`<div class="veil"><section class="card pause">${guide?help:`<small>${battle(plan.side)} · ${info[plan.side].title}</small><h2>Пауза</h2><p class="goal">${objective}</p>
  <div class="segment">${[1,2,4,8].map(v=>button('speed'+v,v+'×',v===speed?'on':'')).join('')}</div>
  ${button('guide','Управление','wide')}${button('steady','Качание камеры &nbsp; · &nbsp; '+(steady?'выкл.':'вкл.'),'wide')}
  ${button('audio','Звук &nbsp; · &nbsp; '+(sound.enabled?'вкл.':'выкл.'),'wide')}
  ${button('retry','Начать заново','wide')}
  ${button('finish',state.pursuing?'Завершить преследование':'Завершить бой и разобрать','wide')}`}${button('resume','Продолжить','gold wide')}</section></div>`
 overlay.onclick=e=>{
  const id=(e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do||''
  if(id.startsWith('speed')){speed=Number(id.slice(5));say('speed',{value:speed});pause()}
  if(id==='guide')pause(true)
  if(id==='retry'){
   overlay.innerHTML=`<div class="veil"><section class="card pause"><h2>Начать заново?</h2><p>Расстановка и план сохранятся. Текущий бой будет потерян. Чтобы сохранить его повтор, сначала заверши бой.</p>${button('confirm','Начать тот же бой','wide')}${button('stay','Вернуться к паузе','gold wide')}</section></div>`
  }
  if(id==='confirm'){restart();return}
  if(id==='stay')pause()
  if(id==='steady'){steady=!steady;save('steady',steady);pause()}
  if(id==='audio'){sound.toggle();pause()}
  if(id==='resume')resume()
  if(id==='finish')say('end')
 }
}
function decide(){
 imagePanel.el.hidden=true;debug.reset()
 mode='end';release();sound.silence()
 overlay.innerHTML=`<div class="veil"><section class="card pause"><small>${battle(plan.side)} · ${clock(state.time)}</small><h2>Победа</h2><p>Противник разгромлен. Продолжая погоню, ты рискуешь бойцами и своей жизнью.</p>${button('end','Завершить','gold wide')}${button('hunt','Преследовать','wide')}</section></div>`
 overlay.onclick=e=>{
  const id=(e.target as HTMLElement).dataset.do
  if(id==='end')summary()
  if(id==='hunt'){mode='playing';overlay.innerHTML='';capture();say('pursuit')}
 }
}
function summary(){
 if(drill){home(false);return}
 imagePanel.el.hidden=true;debug.reset()
 mode='end';release();sound.silence();worker?.terminate();worker=undefined
 state=last!.frames.at(-1)!
 const preserved=!demo&&state.result==='retire'&&personal&&personal!==last&&personal.frames.at(-1)?.result!=='retire'
 if(!demo&&personal!==last&&!preserved){
  personal=last;menu.savedReplay=true
  archive(last).catch(()=>toast('Повтор доступен до закрытия страницы'))
 }
 const armies=(j:number)=>state.units.filter(a=>a.side===j)
 const bucket=(j:number,k:number)=>armies(j).reduce((n,u)=>n+(k===0?u.max:k===1?u.loss:k===2?(u.withdrawn??(u.mode==='gone'?u.n:0)):u.mode!=='gone'?u.n:0),0)
 const battleLoss=(side:number)=>lookup(last!.frames,state.choiceAt).units.filter(u=>u.side===side).reduce((n,u)=>n+u.loss,0)
 const pursuitLoss=state.pursuing?`<tr><td>Потери в погоне</td><td>${num(bucket(0,1)-battleLoss(0))}</td><td>${num(bucket(1,1)-battleLoss(1))}</td></tr>`:''
 const panics=(side:number)=>new Set(events.filter(e=>e.kind==='panic'&&e.team===side).map(e=>e.id)).size
 const ready=[0,1].map(side=>armies(side).reduce((n,u)=>n+(u.mode==='ready'?u.n:0),0))
 const routed=state.result==='victory'?1:0
 const why=state.chief[0].wounds===3&&!state.pursuing?'Главнокомандующий погиб.':state.pursuing?'Победа объявлена в '+clock(state.choiceAt)+'. Погоня окончена.':state.result==='retire'?(preserved?'Бой прерван. Можно разобрать его сейчас. В архиве сохранён прошлый полный бой.':'Ты остановил сражение. Итог не засчитан.'):state.result==='draw'?'Обе армии утратили боеспособность.':ready[routed]?'Превосходство '+(routed?'твоей армии':'противника')+' достигло 100 к 1 с учётом свиты.':(routed?'У врага':'У тебя')+' не осталось ни одной боеспособной части.'
 overlay.innerHTML=`<div class="veil"><section class="card pause results"><small>${battle(plan.side)} · ${clock(state.time)}</small><h2>${result[state.result]}</h2><p>${why}</p>
 <table><thead><tr><th>Строевые части</th><th>Свои</th><th>Враг</th></tr></thead><tbody>${['Перед боем','Общие потери','Вышли с поля','Остались'].map((l,k)=>`<tr><td>${l}</td><td>${num(bucket(0,k))}</td><td>${num(bucket(1,k))}</td></tr>${k===1?pursuitLoss:''}`).join('')}<tr><td>Боеспособны</td><td>${num(ready[0])}</td><td>${num(ready[1])}</td></tr><tr><td>Свита в строю</td><td>${state.chief[0].men}</td><td>${state.chief[1].men}</td></tr><tr><td>Паниковало частей</td><td>${panics(0)}</td><td>${panics(1)}</td></tr></tbody></table>
 ${button('review','Разобрать сражение &nbsp; →','gold wide')}<div class="row">${button('retry',demo?'Сыграть этот бой':'Повторить бой')}${button('back','Изменить план')}</div>${button('menu','Сменить сторону','flat wide')}</section></div>`
 overlay.onclick=e=>{const k=(e.target as HTMLElement).dataset.do;if(k==='retry')restart();if(k==='back'||k==='menu')home(k==='back');if(k==='review')reviewMode()}
}
function layoutReview(){
 const panel=document.querySelector<HTMLElement>('.analysis')!
 const strip=document.querySelector<HTMLElement>('.strip')!
 const width=innerWidth,height=innerHeight
 const right=width-panel.offsetLeft+10,bottom=height-strip.offsetTop
 const u=2*Math.tan(field.camera.fov*Math.PI/360)
 const maxH=Math.max(1215*height/(height-bottom-60),field.land.size*height/(width-right-42))/u
 return {x:right/2,y:(bottom-18)/2,maxH:clamp(maxH,1050,3900)}
}
function reviewMode(){
 reader=last?.tape?.length?new Player(last.tape,last.frames[0].units.reduce((n,u)=>n+u.max,0)):undefined
 mode='review';overlay.innerHTML='';overlay.onclick=null;reviewTime=0;playing=false;view='sky';filter='all';track=-1;reviewSpeed=1
 followUnit=false
 camera={x:field.land.size*.5,y:600,yaw:0,pitch:-Math.PI/2,h:Math.max(1100,field.land.size/field.camera.aspect*.965)}
 const length=last!.frames.at(-1)!.time
 screen.innerHTML=`<div id="analysis"><canvas id="marks" style="position:absolute;inset:0;pointer-events:none"></canvas><section class="analysis"><small>Разбор · ${battle(plan.side)}</small>
  <select id="view"><option value="sky">Всё поле</option><option value="eyes">Моими глазами</option><option value="observer">Глазами участника</option></select>
  <select id="tracking"><option value="-1">Штаб</option>${state.units.map(u=>`<option value="${u.id}">${u.side?'Противник':'Свои'} · ${u.label}</option>`).join('')}</select>
  <div id="readout"></div><div style="font-size:12px" id="trends"></div>
  ${events.some(e=>e.kind==='contact'&&e.id>=0)?button('contact','Первая схватка &nbsp; ↗','review-contact'):''}
  <select id="filter"><option value="all">Все события</option><option value="command">Цепочка приказов</option><option value="contact">Схватки</option><option value="morale">Потери и мораль</option><option value="officer">Решения офицеров</option><option value="part">Только выбранная часть</option></select>
  <div id="chain"></div></section>
  <div class="strip"><input id="seek" type="range" min="0" max="${length}" value="0" step=".1">
  <div class="row spread"><div class="row">${button('prev','‹','',false,drill?'Предыдущий приказ':'Предыдущее событие')}${button('play','▶')}${button('next','›','',false,drill?'Следующий приказ':'Следующее событие')}<span id="time"></span>
  <select id="rate">${[.25,.5,1,2,4].map(v=>`<option value="${v}" ${v===1?'selected':''}>${v}×</option>`).join('')}</select></div>
  ${chargeDrill?`<span id="phase"></span><select id="lens" aria-label="Ракурс"><option value="close">У линии щитов</option><option value="rank">Из строя</option><option value="fallen">Вплотную</option><option value="edge">С фланга</option><option value="rider">Всадник</option><option value="soldier">Легионер</option><option value="sky">Вид сверху</option></select>`:drill?'<span id="phase"></span>':''}
  <div class="row">${chargeDrill?button('strike','К удару')+button('compare',chargeDrill==='line'?'Показать упор':'Показать линию')+button('summary','Меню','gold'):drill?button('changeUnit','Сменить отряд')+button('zoom','Сменить план')+button('summary','Меню','gold'):button('summary','Итог')+button('retry',demo?'Сыграть':'Повторить бой')+button('again','На совет','gold')}</div></div></div>
  <div class="legend">WASD · движение &nbsp; / &nbsp; Колесо · приблизить к курсору &nbsp; / &nbsp; ЛКМ · следить &nbsp; / &nbsp; Home · всё поле<br><span style="color:#ffcb90">▰ свои</span> &nbsp; <span style="color:#b4ddef">▰ противник</span> &nbsp; ★ штаб · ● гонец · пунктир у бегущих</div></div>`
 if(drill)by('analysis').classList.add('drill')
 screen.onchange=e=>{
  const x=e.target as HTMLSelectElement
  if(x.id==='lens'){
   lens=x.value;field.crowd.reset=true
   if(debug.fly){debug.reset();document.body.classList.remove('cleanView')}
  }
  if(x.id==='rate')reviewSpeed=Number(x.value)
  if(x.id==='view')view=x.value
  if(x.id==='tracking')focusOn(Number(x.value))
  if(x.id==='filter')filter=x.value
  refresh()
 }
 by('seek').oninput=e=>{reviewTime=Number((e.target as HTMLInputElement).value);field.crowd.reset=true;refresh()}
 screen.onclick=e=>{
  const k=(e.target as HTMLElement).closest<HTMLElement>('[data-do]')?.dataset.do
  if(!k)return
  if(chargeDrill&&k==='compare'){
   void past(true,true,chargeDrill==='line'?'wall':'line',true)
   return
  }
  if(chargeDrill&&k==='strike'){
   reviewTime=6.3;field.crowd.reset=true
   if(!playing)playReview()
  }
  if(k==='contact'){
   const first=events.find(e=>e.kind==='contact'&&e.id>=0)
   if(first){
    if(playing)playReview()
    reviewTime=Math.max(0,first.time-2);state=playback(reviewTime)
    view='sky';filter='contact'
    ;(by('view') as HTMLSelectElement).value=view
    ;(by('filter') as HTMLSelectElement).value=filter
    focusOn(first.id);camera.h=52;field.crowd.reset=true
    refresh();playReview();return
   }
  }
  if(k==='play')playReview()
  if(drill&&(k==='zoom'||k==='changeUnit')){
   if(debug.fly){debug.reset();document.body.classList.remove('cleanView')}
   if(k==='zoom')closeView=!closeView
   else focusOn((track+1)%state.units.length)
   field.crowd.reset=true
  }
  if(k==='retry'){restart();return}
  if(k==='again'){home(true);return}
  if(k==='summary'){screen.innerHTML='';summary();return}
  if(k==='prev'||k==='next')jump(k==='next')
  if(k.startsWith('at')){reviewTime=Number(k.slice(2));field.crowd.reset=true}
  refresh()
 }
 camera.h=layoutReview().maxH;refresh();field.crowd.reset=true
}
function jump(forward:boolean){
 field.crowd.reset=true
 if(chargeDrill){
  const marks=[0,3,5.5,6.8,7.3,8.2,11.5,last!.frames.at(-1)!.time]
  reviewTime=forward?(marks.find(t=>t>reviewTime+.01)??marks.at(-1)!):(marks.reverse().find(t=>t<reviewTime-.01)??0)
  return
 }
 const list=drill?events.filter(e=>e.kind==='order'):matching()
 reviewTime=forward?(list.find(x=>x.time>reviewTime+.025)?.time??last!.frames.at(-1)!.time):(list.filter(x=>x.time<reviewTime-.025).at(-1)?.time||0)
}
function playReview(){
 if(!playing&&chargeDrill)void sound.unlock()
 if(reviewTime>=last!.frames.at(-1)!.time)reviewTime=0
 playing=!playing;document.querySelector<HTMLElement>('[data-do="play"]')!.textContent=playing?'Ⅱ':'▶'
}
function focusOn(i:number){
 track=i
 ;(by('tracking') as HTMLSelectElement).value=String(i)
 const p=state.units[i]||state.chief[0]
 camera.x=p.x;camera.y=p.y;camera.h=i<0?24:Math.min(96,camera.h);followUnit=true
}
function matching(){
 return events.filter(e=>filter==='all'||filter==='contact'&&e.kind==='contact'||filter==='command'&&['signal','order','receipt','reply','relay','miss','report'].includes(e.kind)||filter==='morale'&&['panic','loss','shock','rally','death','wound'].includes(e.kind)||filter==='officer'&&e.kind==='decision'||filter==='part'&&e.id===track)
}
function refresh(){
 state=playback(reviewTime);me=state.chief[0]
 ;(by('seek') as HTMLInputElement).value=String(reviewTime)
 by('time').textContent=clock(reviewTime)+(playing?'':decimal+Math.floor((reviewTime+.00001)*10)%10)+' / '+clock(last!.frames.at(-1)!.time)
 if(chargeDrill){
  by('phase').textContent=chargeDrill==='line'?'Обычная линия':'Упор пилумов'
 }else if(drill){
  const cavalry=cards[state.units[track]?.type]?.mounted
  by('phase').textContent=reviewTime<2?'Перед маршем':reviewTime<12?'На марше':reviewTime<(cavalry?23:28)?'Поворот 112°':reviewTime<30?'На марше':reviewTime<34?'Остановка':'Строй собран'
 }
 const ordered=matching(),list=ordered.filter(e=>e.time<=reviewTime+.0001)
 by('chain').innerHTML=list.slice(-42).reverse().map(e=>button('at'+e.time,'<i>'+clock(e.time)+'</i><span>'+safe(caption(e.text,plan,e.team))+'</span>',e.team?'foe':'')).join('')
 if(!list.length){
  const next=ordered[0]
  by('chain').innerHTML=next?button('at'+next.time,'<i>'+clock(next.time)+'</i><span>Перейти к событию → '+safe(caption(next.text,plan,next.team))+'</span>'):'Нет событий по этому фильтру'
 }
 const a=state.units[track]
 if(a){
  const summary=last!.frames.filter(x=>x.time<=reviewTime)
  const stride=Math.max(1,Math.floor(summary.length/185)),history=summary.filter((_,i)=>!(i%stride)).map(f=>f.units[track])
  const curve=(what:(v:typeof a)=>number)=>history.map((v,i)=>[i*256/Math.max(1,history.length-1),42-40*what(v)].join(',')).join(' ')
  by('trends').innerHTML='<svg viewBox="0 0 256 45" width="100%" aria-label="Численность и мораль"><path d="M0 36H256" stroke="#925941" stroke-dasharray="4 4"/><polyline fill="none" stroke="#e0b66f" stroke-width="1.8" points="'+curve(v=>v.morale/100)+'"/><polyline fill="none" stroke="#90c8c0" stroke-width="1.8" points="'+curve(v=>v.n/v.max)+'"/></svg><span style="color:#e0b66f">Мораль</span> &nbsp; <span style="color:#90c8c0">Численность</span> &nbsp; · &nbsp; до '+clock(reviewTime)
 }else by('trends').textContent=''
 by('readout').innerHTML=a?`<strong>${a.n} / ${a.max} · ${a.mode==='ready'?actions[a.task]:({rout:'Паника',broken:'Сломлены',lost:'Уничтожены',gone:'Покинули поле',rally:'Собираются'} as Record<string,string>)[a.mode]} </strong><br>Мораль ${Math.round(a.morale)} · усталость ${Math.round(a.fatigue)}<br>${a.officer?info[team(plan,a.side)].names[a.g]:'Младший офицер'} · ${a.enemy>=0?'видит '+state.units[a.enemy].label:'нет контакта'}`:'Выбери часть, чтобы увидеть её задачу и сведения.'
}
function move(dt:number){
 if(mode==='playing'){pace();displayScale=motion.pace(dt,scale);if(reading)return}
 if(debug.fly){
  debug.move(dt,keys,field)
  if(debug.auto&&mode==='playing'&&state.time>=nextAuto){
   const sign=state.time<22?0:1
   say('command',{cmd:{via:'horn',sign}});nextAuto=state.time+(sign?65:25)
  }
  return
 }
 const b=mode==='review'?camera:me
 if(mode==='review'&&view!=='sky')return
 if(mode==='playing'&&state.time<state.locked)return
 if(mode==='playing'&&mounting){
  const done=mountPose(mounting,state.time+Math.min(.1,(performance.now()-sinceFrame)*.001*speed),me)
  me.heading=mounting.horse.yaw
  if(done){me.step=0;moveTime=state.time;mounting=undefined;toast(me.mounted?'В седле':'Пешком',1300)}
  sendPosition()
  return
 }
 const down=(key:string)=>Number(keys.has(key))
 const aim=(down('ArrowRight')-down('ArrowLeft'))*1.52*dt
 if(mode==='review'){b.pitch=-Math.PI/2;b.yaw=0}
 else if(!orders?.active||!orders.menu){
  b.yaw+=aim;b.pitch=clamp(b.pitch+dt*(down('ArrowUp')-down('ArrowDown')),-1.558,1.31)
 }
 const forward=down('KeyW')-down('KeyS'),side=down('KeyD')-down('KeyA')
 const fast=keys.has('ShiftLeft')||keys.has('ShiftRight')
 const stride=mode==='review'?camera.h*.63+9:me.tower?0:me.mounted?(fast?8:4):fast&&!me.wounds?4:1.8
 // Do not outrun the worker on an overloaded frame or at accelerated time.
 // Spend time continuously across worker updates. Do not lose most of a
 // horse's stride when two or three accelerated ticks arrive together.
 const gap=state.time-moveTime
 const seconds=mode==='review'?dt:clamp(dt*displayScale*clamp(1+1.5*gap,.80,1.25),0,Math.max(0,gap+.14))
 if(mode==='playing')moveTime=Math.max(state.time-.36,moveTime+seconds)
 const norm=Math.hypot(forward,side),step=seconds*stride/Math.max(1,norm)
 const f=Math.sin(b.yaw),c=Math.cos(b.yaw)
 const x=clamp(b.x+(forward*f+side*c)*step,2,field.land.size-2)
 const y=clamp(b.y+(forward*c-side*f)*step,2,1198)
 if(mode==='review'){if(norm)followUnit=false;b.x=x;b.y=y;return}
 const start=pt(me.x,me.y)
 const mount=me.mounted?ride(me,seconds,dismounting?0:forward,dismounting?0:side,stride):undefined
 const hit=passage(field.land,state,start,mount??pt(x,y),me.mounted)
 b.x=hit.x;b.y=hit.y
 const actual=dist(start,b)
 me.travel=(me.travel||0)+actual
 if(mount){
  me.heading=mount.yaw
  const intended=dist(start,mount)
  me.step=mount.speed*(intended>1e-6?Math.min(1,actual/intended):1)
 }else if(seconds>0)me.step=actual/seconds
 if(!mount&&actual>.0001){
  const wanted=Math.atan2(b.x-start.x,b.y-start.y)
  const prev=me.heading??me.yaw,limit=seconds*4.7
  me.heading=prev+clamp(Math.atan2(Math.sin(wanted-prev),Math.cos(wanted-prev)),-limit,limit)
 }
 if(dismounting&&me.step<=.05){
  dismounting=false
  if(me.mounted)use()
 }
 if(hit.blocked!==-1&&norm&&state.time-obstruction>6&&me.step<.28&&!orders.active){
  obstruction=state.time
  toast(hit.blocked?'Впереди вражеский строй':'Плотный строй · пройди между частями',1400)
 }
 sendPosition()
}
function sendPosition(){
 if(performance.now()-sent>33){
  const {x,y,yaw,pitch,heading,travel,mounted,guard,step,tower,eye,steed}=me
  say('position',{value:{x,y,yaw,pitch,heading,travel,mounted,guard,step,tower,eye,steed}});sent=performance.now()
 }
}
function use(){
 if(state.locked>state.time||mounting)return
 if(me.mounted&&me.step>.05){dismounting=true;return}
 const tower=pt(655,910)
 if(!me.mounted&&field.land.size===1200&&(me.tower||me.y>903.5&&dist(me,tower)<16)){
  me.tower=!me.tower;me.x=655;me.y=me.tower?908.25:919
  if(me.tower){me.yaw=me.heading=Math.PI;me.pitch=-.17}else me.pitch=-.04
  sent=-Infinity;sendPosition()
  toast(me.tower?'Дозорная площадка':'Спустились со стены')
 }else if(!me.mounted&&!me.steed)toast('Конь пал')
 else if(!me.mounted&&dist(me.steed!,me)>7)toast('Конь остался там, где ты спешился')
 else{
  const horse=me.mounted?{x:me.x,y:me.y,yaw:me.heading??me.yaw}:me.steed!
  const foot=pt(horse.x-.714*Math.cos(horse.yaw),horse.y+.714*Math.sin(horse.yaw))
  if(field.land.wall(me,foot,field.open,.3)||field.land.wall(foot,horse,field.open,.5)){toast('У стены нет места для посадки');return}
  if(occupied(field.land,state,foot,.55)){
   toast('Рядом со строем нет места для посадки');return
  }
  me.step=0;me.guard=false;mounting=approach(me,horse,state.time)
  toast(me.mounted?'Спешиваемся':'К коню',1300)
 }
}
function draw(dt:number){
 if(mode==='review'){
  if(playing){
   const end=last!.frames.at(-1)!.time
   reviewTime=Math.min(end,reviewTime+dt*reviewSpeed)
   if(reviewTime>=end){playing=false;document.querySelector<HTMLElement>('[data-do="play"]')!.textContent='▶'}
   state=playback(reviewTime);me=state.chief[0]
   if(performance.now()-reviewAt>200||!playing){reviewAt=performance.now();refresh()}
  }
  const shift=layoutReview()
  const u=state.units[track]
  if(view==='sky'&&!debug.fly){
   overviewShift=shift.x
   if(field.camera.view?.offsetX!==shift.x||field.camera.view?.offsetY!==shift.y||!field.camera.view?.enabled||field.camera.view?.fullWidth!==innerWidth)field.camera.setViewOffset(innerWidth,innerHeight,shift.x,shift.y,innerWidth,innerHeight)
   camera.h=Math.min(camera.h,shift.maxH)
  }else if(field.camera.view?.enabled)field.camera.clearViewOffset()
  if(followUnit){
   const f=u?occupiedCentre(state,track):me;camera.x=f.x;camera.y=f.y
  }
  const pov=view==='eyes'||view==='observer'&&!u
  const eye=cards[u?.type]?.mounted?2.36:1.68
  const p=chargeDrill?chargeView(state,lens,chargeDrill==='wall'):drill?drillView(state,track,closeView):pov?{...me,h:height(me)}:view==='observer'?participant(state,track,eye):camera
  const near=chargeDrill&&lens==='rider'&&!debug.fly?.22:.065
  if(field.camera.near!==near){field.camera.near=near;field.camera.updateProjectionMatrix()}
  field.render(state,debug.fly?debug.cam:p,playing?dt*reviewSpeed:0,true,pov&&!debug.fly,blow,steady)
  sound.charge(state,debug.fly?debug.cam:p,playing?reviewSpeed:0)
  debug.paint(state,field,true,playing?reviewSpeed:0)
  const map=by('marks') as HTMLCanvasElement
  const impacts=chargeDrill&&lens==='sky'&&!debug.active
  map.hidden=debug.fly||(!impacts&&view!=='sky')
  if(!map.hidden){
   if(impacts)chargeMarks(map,state,field)
   else overview(map,state,field,track)
  }
 }else{
  const v={...me,h:height(me)}
  if(me.fall&&state.time<me.fall+2){v.h=1.65-1.29*Math.sin(Math.PI*(state.time-me.fall)/2)}
  const scene=motion.sample(dt,displayScale)
  field.render({...scene,chief:[me,scene.chief[1]]},debug.fly?debug.cam:v,dt*scale,debug.fly,!debug.fly,blow,steady)
  sound.charge(scene,debug.fly?debug.cam:v,scale)
  debug.paint(scene,field,false,scale)
  if(orders.active)orders.tick({...state,people:scene.people})
  const info=by('condition')
  if(info){const tower=!debug.fly&&!me.mounted&&field.land.size===1200&&me.y>903.5&&dist(me,pt(655,910))<16
   const msg=[scale>1?scale+'×':speed>1&&!reading?'1× · приказ':'',me.wounds===1?'Ранен':me.wounds===2?'Тяжёлая рана':'',state.pursuing?'Погоня':'',tower?me.tower?'E · Спуститься':'E · На башню':''].filter(Boolean).join(' · ')
   if(info.textContent!==msg)info.textContent=msg
  }
 }
}
function loop(t:number){
 const dt=clamp((t-old)*.001,0,.1)
 if(mode==='playing'||mode==='review'){
  if(old&&dt>0){samples.push(t-old);if(samples.length>360)samples.shift()}
  move(dt);draw(dt)
 }
 old=t;requestAnimationFrame(loop)
}
requestAnimationFrame(loop)
function cancel(){
 if(reading){notes(false);pace()}
 else if(mode==='playing'&&orders.active)orders.close()
 else if(mode==='playing')pause()
 else if(mode==='pause')resume()
 else if(mode==='review'){screen.innerHTML='';summary()}
}
document.addEventListener('keydown',e=>{
 if(mode==='menu'||mode==='loading'||mode==='end')return
 if(mode==='playing'||mode==='review'){
  if(e.code==='F6'){e.preventDefault();if(!e.repeat)showImage(!!imagePanel.el.hidden);return}
  if(e.code==='F7'){e.preventDefault();if(!e.repeat)imagePanel.swap();return}
  if(!imagePanel.el.hidden){if(e.code==='Escape'){e.preventDefault();showImage(false)}return}
  if(e.code==='KeyH'&&(debug.fly||drill)&&mode==='review'&&!e.repeat)document.body.classList.toggle('cleanView')
 }
 if(e.code==='Escape'){e.preventDefault();if(!e.repeat)cancel();return}
 if(mode==='review'&&(e.code==='Comma'||e.code==='Period')){
  e.preventDefault()
  if(playing)playReview()
  const step=e.shiftKey ? .4 : .1
  reviewTime=clamp(Math.round((reviewTime+(e.code==='Comma'?-step:step))*10)/10,0,last!.frames.at(-1)!.time)
  field.crowd.reset=true
  refresh()
  return
 }
 if(mode==='ready'&&e.code==='Enter'){resume();return}
 if(mode!=='playing'&&mode!=='review')return
 if(e.code==='F5'||e.code==='F12')return
 if(e.ctrlKey||['Space','ArrowLeft','ArrowUp','ArrowDown','ArrowRight','Tab'].includes(e.code))e.preventDefault()
 if(mode==='playing'&&!debug.fly&&e.code==='Tab'&&!orders.active){
  e.preventDefault()
  if(!e.repeat&&!mounting){clear();notes(true);pace()}
  return
 }
 if(reading){if(e.code==='KeyP')pause();return}
 keys.add(e.code);if(e.repeat)return
 if(['F2','F3','F4'].includes(e.code)){
  e.preventDefault()
  if(e.code==='F2'){debug.active=!debug.active;debug.canvas.hidden=!debug.active}
  if(e.code==='F3'&&!mounting){
   dismounting=false
   clear();debug.detach(field)
   if(mode==='playing'){me.step=0;say('position',{value:{step:0,guard:false}})}
  }
  if(e.code==='F4'&&debug.fly&&mode==='playing'){debug.auto=!debug.auto;nextAuto=0;debug.active=true}
  return
 }
 if(debug.active&&!(mode==='playing'&&orders.active)&&/^Digit[0-6]$/.test(e.code)){
  const i=Number(e.code.slice(5));debug.mask=i?debug.mask^(1<<(i-1)):0;return
 }
 if(debug.fly){
  if(e.code==='KeyG')debug.next(state)
  if(e.code==='Space'&&mode==='review')playReview()
  if(!['KeyF','KeyP','Minus','Equal','NumpadAdd','NumpadSubtract'].includes(e.code))return
 }
 if(e.code==='KeyF'){
  if(document.fullscreenElement)document.exitFullscreen()
  else document.documentElement.requestFullscreen().catch(()=>toast('Полный экран недоступен'))
 }
 if(mode==='review'){
  if(e.code==='Space')playReview()
  if(e.code==='Home'){
   followUnit=false;camera.x=field.land.size/2;camera.y=600;camera.h=layoutReview().maxH
  }
  if(e.code==='ArrowRight'||e.code==='ArrowLeft'){
   keys.delete(e.code);jump(e.code==='ArrowRight');refresh()
  }
  return
 }
 if(!mounting&&!dismounting&&['ControlLeft','ControlRight','KeyC'].includes(e.code)&&state.time>=state.locked){me.guard=false;orders.open();pace()}
 if(orders.active){
  if(e.code==='KeyP'){pause();return}
  if(orders.key(e.code,state,e.shiftKey)){e.preventDefault();return}
  if(e.code.startsWith('Digit')&&orders.menu)orders.choose(Number(e.code.slice(5))-1,state)
  if(e.code==='Enter'&&orders.menu)orders.choose(orders.item,state)
  return
 }
 if(e.code==='KeyE')use()
 if(e.code==='KeyP')pause()
 if(['Minus','Equal','NumpadAdd','NumpadSubtract'].includes(e.code)){
  speed=clamp(speed*(['Minus','NumpadSubtract'].includes(e.code)?.5:2),1,8)
  say('speed',{value:speed});toast('Ход боя · '+speed+'×')
 }
})
document.addEventListener('keyup',e=>{
 keys.delete(e.code)
 if(reading&&e.code==='Tab'){notes(false);pace();return}
 if(mode==='playing'&&['ControlLeft','ControlRight','KeyC'].includes(e.code))orders.close()
})
document.addEventListener('pointerlockchange',()=>{
 // A request made when closing Graphics can finish after the pause menu
 // opens. Don't let a late lock trap the cursor over an unrelated button.
 if(document.pointerLockElement===canvas&&(!lockWanted||mode!=='playing'||!imagePanel.el.hidden)){
  document.exitPointerLock();return
 }
 if(!document.pointerLockElement&&mode==='playing'&&lockWanted){
  lockWanted=false
  if(orders.active)orders.close();else pause()
 }
})
document.addEventListener('contextmenu',e=>{if(mode==='playing')e.preventDefault()})
document.addEventListener('mousedown',e=>{
 if(!imagePanel.el.hidden||reading)return
 if(mode==='review'&&e.target===canvas){
  pressed=true;moved=0;return
 }
 if(mode!=='playing')return
 if(debug.fly){if(!document.pointerLockElement&&e.target===canvas)capture();return}
 if(orders.active){e.preventDefault();orders.press(e,state);return}
 if(!document.pointerLockElement&&e.target===canvas&&e.button===0)capture()
 if(!mounting&&e.button===2&&state.time>=state.locked)me.guard=true
})
document.addEventListener('mouseup',e=>{
 if(!debug.fly&&mode==='review'&&pressed&&moved<5&&view==='sky'){
  const id=pick(e.clientX,e.clientY)
  if(id!==-1){focusOn(id===-2?-1:id);refresh()}
 }
 pressed=false
 if(mode!=='playing')return
 if(e.button===2)me.guard=false
 if(orders.active)orders.release(e,state,keys.has('ShiftLeft')||keys.has('ShiftRight'))
})
document.addEventListener('mousemove',e=>{
 if(!imagePanel.el.hidden||reading)return
 if(debug.fly){
  if((mode==='review'&&pressed||mode==='playing'&&(document.pointerLockElement||e.target===canvas))&&Math.abs(e.movementX)<280&&Math.abs(e.movementY)<280){
   debug.cam.yaw+=e.movementX*.003;debug.cam.pitch=clamp(debug.cam.pitch-e.movementY*.003,-Math.PI/2,1.48)
  }
  return
 }
 if(mode==='review'&&pressed&&view==='sky'){
  followUnit=false
  const factor=2*Math.tan(field.camera.fov*Math.PI/360)*camera.h/innerHeight
  camera.x=clamp(camera.x-factor*e.movementX,0,field.land.size)
  camera.y=clamp(camera.y+factor*e.movementY,0,1200);moved+=Math.abs(e.movementX)+Math.abs(e.movementY);return
 }
 if(mode!=='playing')return
 if(orders.active&&orders.move(e.movementX,e.movementY,e.clientX,e.clientY))return
 if(!document.pointerLockElement&&e.target!==canvas&&!orders.active)return
 if(Math.abs(e.movementX)>280||Math.abs(e.movementY)>280)return
 me.yaw+=e.movementX*.00285;me.pitch=clamp(me.pitch-e.movementY*.00285,-1.43,1.23)
})
window.addEventListener('wheel',e=>{
 if(reading){e.preventDefault();by('notes').querySelector('.notes-body')!.scrollTop+=e.deltaY;return}
 if(!imagePanel.el.hidden)return
 if(debug.fly&&e.target===canvas){e.preventDefault();debug.cam.h=clamp(debug.cam.h*Math.exp(clamp(e.deltaY*.0012,-.55,.55)),.55,1150);return}
 if(mode==='playing'){
  e.preventDefault();orders.scroll(Math.sign(e.deltaY),state)
 }else if(mode==='review'&&view==='sky'&&e.target===canvas){
  e.preventDefault()
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?innerHeight:1)
  const shift=layoutReview(),height=clamp(camera.h*Math.exp(clamp(delta*.0012,-.55,.55)),6,shift.maxH)
  if(!followUnit){
   const factor=2*Math.tan(field.camera.fov*Math.PI/360)*(camera.h-height)/innerHeight
   camera.x=clamp(camera.x+(e.clientX-innerWidth*.5+overviewShift)*factor,0,field.land.size)
   camera.y=clamp(camera.y-(e.clientY-innerHeight*.5+shift.y)*factor,0,1200)
  }
  if(height===shift.maxH){
   followUnit=false;camera.x=field.land.size/2;camera.y=600
  }
  camera.h=height
 }
},{passive:false})
window.addEventListener('blur',()=>{if(mode==='playing')pause()})
window.addEventListener('resize',()=>{field?.resize();if(!imagePanel.el.hidden)imagePanel.refresh()})
if(location.search.includes('test'))Object.assign(window,{trial:()=>({speed,scale,graphics,debug,tape,reader,playback,field,orders,menu,events,state,me,mode,samples,say,reviewTime})})

if(location.hash==='#line'||location.hash==='#wall')void past(true,true,location.hash==='#wall'?'wall':'line')
else if(location.hash==='#front'||location.hash==='#march')void past(true,location.hash==='#march')
