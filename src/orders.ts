import {type Plan,cards,info,sig,rhythms,actions,roman,clamp,pt,type Point} from './plan.ts'
import {type State,type Command} from './sim.ts'
import {type Hit,Field} from './field.ts'
import {response,callName,safe,patterns,markSignal,canBrace} from './signals.ts'
import {by,toast} from './ui.ts'
const tau=2*Math.PI
const wheel=(p:number,n:number)=>Math.round(n*(p/tau+1))%n
const icons=[
 '<path d="M7 30L34 16 31 9l2-1 12 23-3 1-4-7-27 11zM8 28l4 10"/>',
 '<path d="M12 43V7M12 9c11-9 16 9 31 0v19c-15 9-20-9-31 0M7 42h10"/>',
 '<path d="M20 6c-13 1-12 9-10 15L6 27l5 2-1 5 5 2v7h12M30 19q6 5 1 11M36 13q12 11 1 22M42 8q16 16 1 32"/>',
 '<path d="M10 41l12-16-9-4-3 5-6-4 4-13 2-5 5 5q22 0 25 31H24M7 15l9 5M14 11l1 1M20 8q22-4 24 24"/>']
const mark=(i:number)=>'<svg viewBox="0 0 50 50" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1">'+icons[i]+'</svg>'
type Step='off'|'channel'|'signal'|'address'|'pick'|'target'
const needsPoint=['march','charge','guard','fire','volley','run','retreat','hold']
const canFace=['march','run','retreat','hold']
const nameOf=(k:string)=>k==='hold'?'Удерживать рубеж':actions[k]
import {countOf} from './locale.ts'
export class Orders{
 mode:Step='off';via:Command['via']='voice';pointer=pt(0,0);item=-1;sub=-1;to:number[]=[]
 route:Point[]=[];action=0;front?:Hit;turn=0;cols=26;face?:number;hover:Hit|null=null
 preview='';lost=false;prior=-1
 private intent='';private list=false;private armed=false;private picked=false;private confirm=false
 constructor(public plan:Plan,public field:Field,public send:(c:Command)=>void){}
 get active(){return this.mode!=='off'}
 get menu(){return ['channel','signal','address'].includes(this.mode)}
 get count(){return this.mode==='signal'?(this.via==='flag'?3:4):this.mode==='address'?(this.plan.groups[6].units.length?7:6):4}
 get channel(){return this.via==='courier'?'Гонец':'Голос'}
 open(){
  by('toast').classList.remove('show')
  if(!this.active){this.via='voice';this.stage('channel')}
 }
 stage(m:Step){
  this.mode=m;this.item=-1;this.sub=-1;this.pointer=pt(0,0);this.preview=''
  this.armed=this.list=this.lost=this.confirm=false
  this.route=[];this.action=0;this.cols=26;this.front=this.face=undefined;this.hover=null;this.prior=-1;this.intent=''
  if(m!=='target')this.to=[]
  by('order').innerHTML='';this.field.point(null,'')
  if(this.menu)this.paint()
 }
 close(){if(this.active)this.stage('off')}
 // The roster is the council's roll, not a live head count from distant units.
 private roster(units:string[],name:string){
  const first=clamp(this.sub-3,0,Math.max(0,units.length-8))
  const row=(j:number,id:string,txt:string)=>'<div class="'+(this.sub===j?'chosen':'')+'"><b>'+id+'</b>'+txt+'</div>'
  return '<aside class="orders-list roster"><small>'+name+'</small>'+
   row(-1,roman[this.item]||'·','Вся группа')+
   (first?'<small>↑ '+first+'</small>':'')+
   units.slice(first,first+8).map((u,i)=>row(first+i,u+(first+i+1),cards[u].name)).join('')+
   (first+8<units.length?'<small>↓ '+(units.length-first-8)+'</small>':'')+'</aside>'
 }
 paint(){
  const m=this.mode,c=this.count,k=this.via==='flag'?4:0
  const txt=m==='channel'?'Приказ':m==='signal'?(k?'Знамя':'Труба'):this.channel
  const labels=m==='channel'?['Труба','Знамя','Голос','Гонец']:m==='address'?[...info[this.plan.side].names,'Свободные']:sig.slice(k,k+c).map((_,i)=>safe(callName(this.plan,k+i)))
  const r=m==='address'?153:m==='signal'?146:124
  const choice=this.plan.groups[this.item]?.units
  const center=m==='signal'?'Назад':m==='address'?'Взгляд':'Голос'
  let tip='Мышь + ЛКМ · цифра при удержании C · отпусти для отмены'
  if(m==='address'){
   tip=choice?.length?'Колесо или [ ] · выбрать часть &nbsp; ЛКМ · подтвердить':'Сектор или ← → · командир &nbsp; Колесо · часть &nbsp; Центр · взгляд'
   if(choice&&this.sub>=0)tip='<strong>'+cards[choice[this.sub]].name+' · '+(this.sub+1)+' из '+choice.length+'</strong>'+tip
  }else if(m==='signal'){
   tip='Наведи на сигнал, чтобы сверить план &nbsp; · &nbsp; ЛКМ подаёт сигнал'
   if(this.item>=0)tip='<strong>По плану &nbsp; '+response(this.plan,k+this.item)+'</strong>ЛКМ · подать сигнал'
  }
  if(m!=='channel')tip+=' &nbsp; ПКМ · назад'
  by('order').innerHTML=`<div class="rose ${m}"><div class="rim"></div><button class="disk" data-index="-1"><small>${txt}</small><b>${center}</b></button>
   ${Array.from({length:c},(_,i)=>{
    const a=tau*i/c,x=Math.sin(a)*r,y=-Math.cos(a)*r,hot=i===this.item
    const group=this.plan.groups[i],empty=m==='address'&&!group.units.length
    if(m==='signal')return `<button data-index="${i}" style="left:calc(50% + ${x}px);top:calc(50% + ${y}px)" class="petal ${hot?'selected':''}">
     <kbd>${i+1}</kbd>${markSignal(i+k)}<span>${labels[i]}</span><em>${patterns[i+k]}</em></button>`
    return `<button data-index="${i}" style="left:calc(50% + ${x}px);top:calc(50% + ${y}px)" class="petal ${hot?'selected':''}" ${empty?'disabled':''}><small>${i+1} &nbsp; ${m==='address'?roman[i]||'·':''}</small>
     ${m==='channel'?mark(i):''}<span>${labels[i]}</span>
     ${m==='address'?'<em>'+(hot&&this.sub>=0?group.units[this.sub]+(this.sub+1):countOf(group.units.length))+'</em>':''}</button>`
   }).join('')}<span id="hand"></span></div>
   ${m==='address'&&choice?.length?this.roster(choice,labels[this.item]):''}
   <div class="prompt menu-tip">${tip}</div>`
  this.ink()
 }
 ink(){
  const hand=by('hand')
  hand.hidden=!document.pointerLockElement||Math.hypot(this.pointer.x,this.pointer.y)<14
  hand.style.transform='translate('+this.pointer.x+'px,'+this.pointer.y+'px)'
 }
 move(dx:number,dy:number,cx?:number,cy?:number){
  if(this.front){
   this.turn+=Math.abs(dx)+Math.abs(dy)
   if(this.turn>6)this.face=(this.face??this.field.view.yaw)+dx*.013
   return true
  }
  if(!this.menu)return this.armed
  let {x,y}=this.pointer;x+=dx;y+=dy
  if(!document.pointerLockElement&&cx!==undefined&&cy!==undefined){
   x=cx-innerWidth/2;y=cy-innerHeight/2
  }
  const radius=Math.hypot(x,y),q=Math.min(1,151/Math.max(radius,1))
  this.pointer=pt(x*q,y*q)
  const i=radius<49?-1:wheel(Math.atan2(x,-y),this.count)
  if(i!==this.item){this.item=i;this.sub=-1;this.paint()}else this.ink()
  return true
 }
 choose(i:number,s:State){
  if(i>=this.count)return
  if(this.mode==='channel'){
   this.via=(['horn','flag','voice','courier'] as const)[i<0?2:i]
   this.stage(this.via==='horn'||this.via==='flag'?'signal':'address')
  }else if(this.mode==='signal'){
   if(i<0){this.stage('channel');return}
   this.send({via:this.via,sign:i+(this.via==='flag'?4:0)});this.close()
  }else if(this.mode==='address'){
   if(i<0){this.stage('pick');this.tick(s);return}
   this.picked=false
   const sub=i===this.item?this.sub:-1
   this.to=s.units.filter(u=>!u.side&&u.g===i&&(sub<0||u.index===sub)).map(u=>u.id)
   if(!this.to.length){toast('Этому офицеру не назначены части');return}
   this.stage('target');this.tick(s)
  }
 }
 area(s:State){
  const u=this.hover&&s.units[this.hover.id]
  const set=u?(u.side?['charge','fire','volley','march']:this.to.includes(u.id)?['follow','march']:['guard','march']):['march','run','retreat','hold']
  return [...set,'stop',...(set.includes('follow')?[]:['follow']),'rally','tight','loose','wall',...(this.to.some(id=>canBrace(s.units[id]?.type??''))?['brace']:[]),'wedge','distance','free','save','report',...(this.to.length===1&&this.via==='voice'?['take']:[]),'give','escape',...(this.field.land.size===1200?['break','gate']:[])]
 }
 private select(action:number,s:State){
  const options=this.area(s)
  if(action<0||action>=options.length)return
  this.action=action;this.intent=options[action];this.lost=this.confirm=false
  this.face=undefined
 }
 scroll(step:number,s:State){
  if(!step||this.armed&&!this.front)return
  if(this.front){this.cols=clamp(this.cols-step*2,6,56);this.face??=this.field.view.yaw}
  else if(this.mode==='address'&&this.item>=0){
   const n=this.plan.groups[this.item].units.length+1;this.sub=(this.sub+step+1+n)%n-1;this.paint()
  }else if(this.mode==='target'){
   const n=this.area(s).length
   this.select((this.action+n+step)%n,s)
  }
 }
 private back(){
  if(this.armed){this.armed=false;this.front=this.face=undefined;return}
  if(this.mode==='target'){
   if(this.confirm){this.confirm=false;return}
   if(this.list){this.list=false;return}
   if(this.route.length){this.route.pop();return}
   this.stage(this.picked?'pick':'address')
  }else if(this.mode==='pick')this.stage('address')
  else if(this.mode==='channel')this.close()
  else this.stage('channel')
 }
 key(code:string,s:State,shift=false){
  if(code==='Backspace'){this.back();return true}
  const arrow=this.menu&&(code==='ArrowLeft'||code==='ArrowRight')
  if(arrow||code==='BracketLeft'||code==='BracketRight'){
   const step=code==='BracketRight'||code==='ArrowRight'?1:-1
   if(this.menu&&(this.mode!=='address'||arrow)){
    this.sub=-1
    this.item=(this.item<0?(step>0?0:this.count-1):(this.item+step+this.count)%this.count);this.paint()
   }else this.scroll(step,s)
   return true
  }
  if(code==='KeyV'&&['address','target','pick'].includes(this.mode)&&!this.armed){
   if(this.intent==='take'){toast('Принять командование можно только лично, в пределах голоса');return true}
   this.via=this.via==='courier'?'voice':'courier'
   if(this.menu)this.paint()
   if(this.mode==='target')this.action=Math.max(0,this.area(s).indexOf(this.intent))
   return true
  }
  if(this.menu||this.armed)return false
  if(code==='Enter'){
   if(this.mode==='pick')this.pick(s)
   else if(this.mode==='target')this.submit(s,shift)
   return true
  }
  if(this.mode!=='target')return false
  if(code==='Space'){this.list=!this.list;return true}
  if(/^Digit[0-9]$/.test(code)){
   this.select((Number(code.slice(-1))||10)-1,s);return true
  }
  return false
 }
 tick(s:State){
  if(this.menu||!this.active)return
  // Latch the selection on RMB down. A crossing soldier must not replace the
  // intended recipient or turn a non-spatial order into an attack on release.
  const hit=this.armed?this.hover:this.field.intersect(s),u=hit&&s.units[hit.id]
  this.hover=hit
  const options=this.area(s)
  if(this.prior!==(hit?.id??-1)){
   // Preserve deliberately chosen orders across a moving front. Losing an
   // attack target must never silently turn it into a march or a guard order.
   const last=s.units[this.prior]
   const sticky=this.intent||((last?.side||this.lost)&&!u?.side?'charge':'')
   this.lost=!!sticky&&!options.includes(sticky)
   this.action=Math.max(0,options.indexOf(sticky));this.prior=hit?.id??-1
  }
  const picking=this.mode==='pick',first=s.units[this.to[0]],k=options[this.action]
  const receiver=picking?'Выбор взглядом':this.to.length===1?first.label+' · '+cards[first.type].name:info[this.plan.side].names[first.g]||'Свободные'
  const other=this.via==='voice'?'Гонец':'Голос'
  const role=this.channel+(this.via==='voice'?' · вблизи':'')
  const visible=u&&!u.side
  const far=visible&&this.via==='voice'&&(picking||this.to.includes(u.id))&&hit.d>45
  const context=picking?visible?u.label+' · '+cards[u.type].name:'Наведи на свою часть':
   this.front?'Фронт · '+this.cols+' мест':this.confirm?'Уход с поля · повтори ПКМ или Enter':this.lost?'Цель потеряна · смени действие':
   needsPoint.includes(k)&&!hit?nameOf(k)+' · укажи видимую цель':nameOf(k)+(k==='guard'&&u?' · '+u.label:'')
  const way=needsPoint.includes(k)&&!this.lost&&!!hit
  const controls=picking?'ЛКМ · выбрать &nbsp; ПКМ · назад':this.front?'Мышь · поворот &nbsp; Колесо · ширина &nbsp; Отпусти ПКМ · отправить':
   (this.list?'Колесо или [ ] · выбор &nbsp; Пробел · скрыть &nbsp; ':'Колесо · действие &nbsp; Пробел · список &nbsp; ')+(way?'ЛКМ · путь ('+this.route.length+') &nbsp; ':'')+
   (this.lost||needsPoint.includes(k)&&!hit?'':canFace.includes(k)&&!u&&hit?'ПКМ · отправить или тянуть фронт':'ПКМ · отправить')
  const extra=this.front?'⌫ · отменить разворот':(this.intent==='take'?'Только лично':(far?'Далеко для голоса &nbsp; ':'')+'V · '+other)+' &nbsp; ⌫ · '+(this.confirm?'отменить уход':this.list?'закрыть список':this.route.length?'убрать точку':'назад')
  const text=role+' · '+receiver
  const preview=text+context+controls+extra+this.list+this.action+options[0]
  this.field.point(picking||way?hit:null,picking?'Focus':u&&k!=='march'?u.side?'Enemy':'Support':'Ground',way?this.route:[],this.face,this.cols)
  if(preview===this.preview)return
  this.preview=preview
  const list=this.list?'<aside class="orders-list">'+options.map((a,i)=>'<div class="'+(this.action===i&&!this.lost?'chosen':'')+'"><b>'+(i<10?(i+1)%10:'')+'</b>'+nameOf(a)+'</div>').join('')+'</aside>':''
  by('order').innerHTML='<div class="sight"></div>'+list+'<div class="prompt direct"><div class="who">'+text+'</div><strong>'+context+'</strong>'+controls+'<div class="switch">'+extra+'</div></div>'
 }
 private pick(s:State){
  if(!this.hover)this.tick(s)
  const a=this.hover&&s.units[this.hover.id]
  if(a&&!a.side){this.to=[a.id];this.picked=true;this.stage('target');this.tick(s)}
  else toast('Нужна видимая своя часть')
 }
 press(e:MouseEvent,s:State){
  if(e.button===2&&this.mode!=='target'){this.back();return}
  if(e.button===1){this.back();return}
  if(this.armed)return
  if(e.button===0&&this.menu){
   const i=(e.target as HTMLElement).closest<HTMLElement>('[data-index]')
   this.choose(i&&!document.pointerLockElement?Number(i.dataset.index):this.item,s)
  }else if(e.button===0&&this.mode==='pick')this.pick(s)
  else if(this.mode==='target'){
   const k=this.area(s)[this.action]
   if(e.button===0&&this.hover&&!this.lost&&needsPoint.includes(k)){
    this.route.push(pt(this.hover.x,this.hover.y))
   }
   if(e.button===2){
    this.armed=true
    if(this.hover&&this.hover.id<0&&canFace.includes(k)&&!this.lost){this.front=this.hover;this.turn=0}
   }
  }
 }
 release(e:MouseEvent,s:State,shift:boolean){
  if(e.button!==2||this.mode!=='target'||!this.armed)return
  this.armed=false
  this.submit(s,shift)
 }
 private submit(s:State,shift:boolean){
  const act=this.area(s)[this.action],h=this.front||this.hover
  const need=needsPoint.includes(act)
  if(this.lost||need&&!h){toast('Сначала укажи видимую цель');this.front=undefined;return}
  if(act==='escape'&&!this.confirm){this.confirm=true;return}
  const a:Command={act,via:this.via,to:this.to,run:shift}
  if(h&&need){
   a.at=pt(h.x,h.y)
   if(this.route.length)a.route=this.route
   if(this.face!==undefined){a.face=this.face;a.cols=this.cols}
   if(h.id>=0&&act!=='march')a.target=h.id
  }
  this.send(a);this.close()
 }
}
