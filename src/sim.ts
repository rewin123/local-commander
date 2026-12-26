import {Wings,type WingOrder} from './wing.ts'
import {bracing} from './brace.ts'
import {Navigator,type NavTrace} from './navigation.ts'
import {fieldWidth,rows,separation,footprint,distanceToLine,files,onField,rowPitch} from './formation.ts'
import {formEscort,follow,HORN,RUNNERS,STANDARD,type Escort} from './escort.ts'
export {fieldWidth,rows} from './formation.ts'
import {type Plan,type Point,type Post,info,dir,cards,setup,normalizePosts,actions,roman,sig,length,clamp,dist,pt,Terrain} from './plan.ts'
export type Command={via:'horn'|'flag'|'voice'|'courier',sign?:number,to?:number[],act?:string,at?:Point,target?:number,route?:Point[],face?:number,cols?:number,run?:boolean}
export type Entry={time:number,kind:string,text:string,team:number,id:number,local:boolean,sound?:string,origin?:Point}
export type Volley={from:Point,to:Point,start:number,duration:number,heading:number,width:number,n:number}
export type Unit=Point&{braceAt?:number,wing?:WingOrder,pressure?:number,drag?:number,lag?:number,scattered?:number,withdrawn?:number,exitDir?:number,nav?:NavTrace,travel?:number,volley?:Volley,id:number,side:number,g:number,index:number,key:string,type:string,label:string,n:number,max:number,loss:number,origin:Point,angle:number,heading:number,speed:number,cols:number,spacing:number,stance:string,task:string,path:Point[],target:number,last?:Point,run:boolean,aim?:number,morale:number,fatigue:number,ammo:number,shot:number,combat:number,enemy:number,mode:string,ordered:number,panic:number,lastHit:number,exposed:number,officer:boolean,personal:boolean,safe:number,fire:string,rally:number,head:boolean,shock:boolean,damage:number}
export type Body=Point&{heading?:number,travel?:number,eye?:number,fallen?:Point&{yaw:number},steed?:Point&{yaw:number},yaw:number,pitch:number,mounted:boolean,guard:boolean,tower:boolean,wounds:number,men:number,step:number,fall:number}
export type Runner=Point&{team:number,destination:Point,arrived:number,to:number,serial:number,back:boolean,via:Command,start:number,wait:number,id:number,report:string,sighting?:Point&{time:number}}
export type State={gaitPeriod?:number,people?:Float32Array,escorts?:Escort[][],time:number,units:Unit[],chief:Body[],runners:Runner[],posts:(Post&{active:number,signal:number})[][],gate:number,result:string,pursuing:boolean,missing:number,absent:number[],locked:number,death:number,choiceAt:number}
export type Payload={samples?:import("./tape.ts").Sample[],state:State,events:Entry[],record?:State[]}
type Pending={when:number,run:()=>void}
const delta=.1
const frozen=(u:Unit)=>u.mode!=='ready'
const moving=(u:Unit)=>!['lost','gone'].includes(u.mode)
const walk=(p:Point,q:Point,v:number)=>{const a=Math.min(1,v/Math.max(.0001,dist(p,q)));p.x+=(q.x-p.x)*a;p.y+=(q.y-p.y)*a}
const turn=(p:Point,q:Point)=>Math.atan2(q.x-p.x,q.y-p.y)
const angle=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a))
export const inFront=(u:Unit,theta:number)=>.5*(Math.abs(Math.cos(theta-u.angle))*rows(u)+Math.abs(Math.sin(theta-u.angle))*fieldWidth(u))
export const isReady=(u:Unit)=>!frozen(u)&&u.n>0
export function outcome(a:number,b:number,alive=true,formations=[a,b]){
 if(!alive)return 'defeat'
 const x=!formations[0]||!a||a*100<=b,y=!formations[1]||!b||b*100<=a
 return x&&y?'draw':x?'defeat':y?'victory':''
}
export function reach(t:Terrain,a:Point,b:Point,sg:number,noise=0,gate=false){
 const r=dist(a,b),clear=t.clear(a,b,sg<4?1.8:3.47,sg<4?1.65:2.4,gate)
 const limit=sg<4?(600-300*noise)*(clear?1:.55):clear?480:0
 return r<=limit?length[sg]+(sg<4?r/340+.6:0):Infinity
}
// Shared by deployment validation and both army constructors. A second
// line can be on the wrong side of the rampart even if its centre is clear.
function startingRank(units:string[],index:number,d:number,size:number,x:number,y:number){
 const type=units[index],c=cards[type],m=c.mounted
 const line=units.length>5?Math.ceil(units.length/2):Math.min(5,units.length)
 const rank=Math.floor(index/line),w=Math.min(line,units.length-line*rank)
 return {type,n:c.n,cols:m?17:c.n===120?20:26,spacing:m?2.16:1.17,
  x:clamp(x+d*(index%line-(w-1)/2)*(m?43:37),22,size-22),
  y:clamp(y-rank*d*(m?32:22),25,1175)}
}
type Stone='wall'|'rubble'
function touchesStone(x:number,y:number,w:number,h:number,bank:number):Stone|undefined{
 if(bank<=901.5?y+h>=899.5:y-h<=903.5)return 'wall'
 if(Math.abs(y-485)<=.43+h&&(
  x+w>=250&&x-w<=393||x+w>=417&&x-w<=693||x+w>=717&&x-w<=825))return 'rubble'
}
function rankObstacle(a:ReturnType<typeof startingRank>,bank:number){
 const cols=files(a,{size:1200})
 return touchesStone(a.x,a.y,cols*a.spacing*.5,Math.ceil(a.n/cols)*rowPitch(a)*.5,bank)
}
export function deploymentObstacle(p:Plan,index:number,x:number,y:number):Stone|undefined{
 if(!p.side.startsWith('G'))return
 const post=touchesStone(x,y,.45,.45,y),units=p.groups[index]?.units
 if(post||!units)return post
 for(let i=0;i<units.length;i++){
  const obstacle=rankObstacle(startingRank(units,i,dir(p.side),1200,x,y),y)
  if(obstacle)return obstacle
 }
}
export class Battle{
 wings=new Wings()
 threat?:(side:number)=>Unit|undefined
 soldiers?:(s:State)=>void
 nav:Navigator
 p:Plan[];s:State;land:Terrain;events:Entry[]=[];record:State[]=[];pending:Pending[]=[]
 known:Point[]=[];knownAt:number[]=[];nextScout=60;probes=0;retinueWarning=-15
 hqNews=new Map<number,number>();swept=new Set<number>()
 tick=0;seq=0;seed=4142;fired=new Set<string>();orders=new Map<number,number>();nextAI=0;gateTimer=0;gateWorkers=0;repeats=[0,0]
 constructor(p:Plan,z:Terrain){
  this.land=z;this.nav=new Navigator(z);this.p=[normalizePosts(structuredClone(p)),setup(info[p.side].foe,p.teams[1],p.teams[0])]
  const units:Unit[]=[],chief:Body[]=[],posts:State['posts']=[]
  this.p.forEach((op,side)=>{
   const d=dir(op.side),base=info[op.side]
   chief.push({...base.staff,heading:d===1?0:Math.PI,travel:0,yaw:d===1?0:Math.PI,pitch:-.064,mounted:false,guard:false,tower:false,wounds:0,men:10,step:0,fall:0})
   posts.push(op.posts.map(x=>({...x,signal:-1,active:-5})))
   op.groups.forEach((g,j)=>{
    // Older plans or a roster edit can put only the rear files in stone.
    // Keep the entire group on its original bank and preserve its spacing.
    const stone=deploymentObstacle(op,j,g.x,g.y)
    if(stone){
     const step=g.y<=(stone==='wall'?901.5:485)?-1:1
     while(deploymentObstacle(op,j,g.x,g.y))g.y+=step
    }
    g.units.forEach((type,index)=>{
     const c=cards[type],{x,y,cols,spacing}=startingRank(g.units,index,d,z.size,g.x,g.y)
     const id=units.length,key=j+'.'+index,label=(roman[j]||'·')+' / '+type+(index+1)
     const u:Unit={x,y,id,side,exitDir:-d,g:j,index,key,label,type,n:c.n,max:c.n,loss:0,origin:pt(x,y),angle:d===1?0:Math.PI,heading:d===1?0:Math.PI,speed:0,cols,spacing,task:'hold',stance:'line',path:[],target:-1,morale:(c.training===1?85:70+12*c.training)+([0,3].includes(j)?8:0),fatigue:0,ammo:c.ammo,shot:-10,combat:-10,enemy:-1,mode:'ready',ordered:-10,panic:0,lastHit:-100,exposed:0,officer:j<6,personal:false,safe:0,run:false,fire:'free',rally:0,head:index===0&&j<6,shock:false,damage:0}
     units.push(u)
    })
   })
  })
  this.s={time:0,chief,escorts:chief.map(formEscort),units,posts,runners:[],gate:0,result:'',pursuing:false,missing:0,absent:[],locked:0,death:-1,choiceAt:-1}
  this.resolveRanks(true)
  this.known=units.map(u=>u.origin)
  this.knownAt=units.map(()=>0)
  this.positionPosts()
  for(const u of units){const g=this.group(u);if(g.task!=='hold')this.act(u,g.task)}
  this.note('start','Начало сражения',0)
  this.snap()
 }
 get t(){return this.s.time}
 random(){this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;return this.seed/4294967296}
 snap(){
  if(this.record.at(-1)?.time===this.t)this.record.pop()
  this.record.push(structuredClone(this.s))
 }
 note(kind:string,text:string,side=0,u?:Unit,local=false,sound?:string,origin?:Point){
  this.events.push({time:this.t,kind,text,team:side,id:u?.id??-1,local,sound,origin:origin&&pt(origin.x,origin.y)})
 }
 later(dt:number,run:()=>void){if(isFinite(dt))this.pending.push({when:this.t+dt,run})}
 group(u:Unit){return this.p[u.side].groups[u.g]}
 officer(u:Unit){return info[this.p[u.side].side].names[u.g]||'Свободные'}
 team(side:number){return this.s.units.filter(u=>u.side===side)}
 leader(side:number,g:number){return this.s.units.find(u=>u.side===side&&u.g===g&&u.head&&u.n>0&&u.officer)}
 visible(a:Point,b:Point,ha=1.65,hb=1.65){return this.land.clear(a,b,ha,hb,this.s.gate>=1)}
 heard(a:Point,b:Point){
  const wounded=this.s.chief.some(h=>(h===a||h===b)&&h.wounds===2)
  return dist(a,b)<=(wounded?6:this.noisy(a)||this.noisy(b)?18:45)*(this.visible(a,b)?1:.55)
 }
 noisy(p:Point){return this.s.units.some(u=>this.t-u.combat<1.6&&dist(p,u)<35)}
 positionPosts(){
  this.s.posts.forEach((arr,side)=>arr.forEach((b,i)=>{
   if(b.attach===-1){
    const p=this.s.escorts![side][STANDARD]
    b.x=p.x;b.y=p.y
   }else{
    const a=this.leader(side,b.attach)
    if(a){b.x=a.x+3*Math.cos(a.angle);b.y=a.y-3*Math.sin(a.angle)}
   }
  }))
 }
 act(u:Unit,task:string,cmd?:Command){
  if(task==='ignore'||!moving(u))return
  if(task==='brace'){
   // A local order to stop in place and close files. A spent projectile
   // is never restored, so an empty-handed cohort relies on shields.
   if(!'VLNWD'.includes(u.type)||frozen(u))return
   this.act(u,'hold')
   this.act(u,'wall')
   this.act(u,'save')
   return
  }
  if(task==='rally')u.rally=this.t+45
  if(frozen(u))return
  if(task==='take'||task==='give'){u.personal=task==='take';return}
  const formation=['loose','wall','tight','wedge','line'].includes(task)
  if(formation||['save','free','distance'].includes(task)){
   const before=bracing(u)
   if(formation){
    u.stance=task
    u.spacing=(cards[u.type].mounted?2.16:1.17)*(task==='tight'||task==='wall'?.8:task==='loose'?1.5:1)
   }else u.fire=task
   // Either order may be the last one received. A repeated signal must
   // never pull a point off the line or restart a partially completed set.
   if(bracing(u)!==before)u.braceAt=before?undefined:this.t
   return
  }
  if(task==='report'){return}
  if(task==='gate'){
   if(this.s.gate!==2&&dist(u,pt(610,900))<35&&u.y>903.5&&u.n>=2&&this.land.size===1200&&!this.gateTimer){
    this.gateTimer=this.t+6
    this.later(6,()=>{this.gateTimer=0;if(this.s.gate===2||!isReady(u)||u.n<2||dist(u,pt(610,900))>=35||u.y<903.5)return
     if(this.s.gate<1)this.s.gate=1
     else if(![...this.s.units.filter(moving),...this.s.chief,...this.s.runners].some(a=>dist(a,pt(610,900))<11))this.s.gate=0
     this.note('gate',this.s.gate>=1?'Ворота открыты':'Ворота закрыты',u.side,u)
    })
   }
   return
  }
  const g=this.group(u),d=dir(this.p[u.side].side)
  this.swept.delete(u.id)
  u.task=task;u.run=!!cmd?.run||['run','charge','flank','escape'].includes(task)
  u.target=cmd?.target??-1;u.last=cmd?.at;u.aim=cmd?.face;u.path=[]
  if(cmd?.cols)u.cols=clamp(cmd.cols,6,56)
  const offset=(cmd&&cmd.to&&cmd.to.length>1?(cmd.to.indexOf(u.id)-(cmd.to.length-1)*.5)*34*d:0)
  if(cmd?.at&&['march','run','charge','fire','volley','guard','retreat','break','hold'].includes(task)){
   u.path=[...(cmd.route||[]),pt(cmd.at.x+offset,cmd.at.y)]
  }else if(['march','run','relieve'].includes(task))u.path=[pt(g.route.x+u.origin.x-g.x,g.route.y+u.origin.y-g.y)]
  else if(task==='flank'){
   const f=this.p[u.side].side==='FC',a=f?1128:Math.min(this.land.size-70,g.x+114)
   u.path=[pt(a+u.origin.x-g.x,g.y+d*119),pt(f?1200:Math.max(270,g.x-182),g.y+d*336)]
  }else if(task==='charge')u.path=[(d>0?u.y>930:u.y<270)?pt(g.route.x,g.route.y):pt(u.x,clamp(u.y+d*435,25,1175))]
  else if(task==='retreat'||task==='rally')u.path=[u.origin]
  else if(task==='escape')u.path=[pt(u.x,d===1?-15:1215)]
  else if(task==='break')u.path=[pt(610,900)]
  u.ordered=this.t
 }
 deliver(a:Unit,act:string,serial:number,c?:Command){
  if(!moving(a)||act==='ignore'||act==='brace'&&!'VLNWD'.includes(a.type))return false
  if(serial<=(this.orders.get(a.id)??-1)){
   this.note('miss',a.label+' · старый приказ отклонён',a.side,a)
   return false
  }
  if(frozen(a)&&act!=='rally')return false
  if(!['report','take','give','tight','wall','loose','wedge','save','free','distance'].includes(act))this.orders.set(a.id,serial)
  this.act(a,act,c)
  return true
 }
 pulse(side:number,sign:number,onReceive?:(u:Unit,k:number,action:string)=>void){
  const origin=this.s.chief[side],p=this.p[side],id=++this.seq
  const waves=new Set<string>(),accepted=new Set<string>()
  const send=(node:Point,k:number,from:string,hops:number)=>{
   if(hops>8||waves.has(from))return
   if(from==='Штаб'&&origin.wounds>=3)return
   waves.add(from)
   const start=pt(node.x,node.y),audible=dist(start,this.s.chief[0])<=(k<4?600:50)
   this.note(hops?'relay':'signal',sig[k]+' · '+p.calls[k]+' · '+from,side,undefined,audible&&side===0,k<4?sig[k]:undefined,start)
   if(k>=4){
    const flag=this.s.posts[side].find(b=>b===node)
    if(flag){flag.active=this.t;flag.signal=k}
   }
   const delay=(b:Point)=>reach(this.land,start,b,k,Number(this.noisy(b)||this.noisy(start)),this.s.gate>=1)
   for(const a of this.team(side)){
    if(!moving(a))continue
    const dt=delay(a)
    if(!isFinite(dt)){if(!hops&&a.head)this.note('miss',sig[k]+' · '+this.officer(a)+' вне дальности или за скатом',side,a);continue}
    this.later(dt,()=>{
     const key=String(a.id)
     if(!moving(a)||accepted.has(key)||(k>=4&&!isFinite(delay(a))))return
     accepted.add(key)
     const g=this.group(a),act=p.unitSigns[a.key]?.[k]||g.signs[k]
     onReceive?.(a,k,act)
     const bypass=a.personal||frozen(a)
     if(!bypass&&this.deliver(a,act,id))this.note('receipt',a.label+' · '+sig[k]+' → '+actions[act],side,a)
     else if(bypass)this.note('miss',a.label+' · '+sig[k]+' → не исполняет',side,a)
     if(a.head&&a.officer&&!frozen(a)&&g.echo[k]>=0)this.later(.8,()=>{if(a.officer&&isReady(a))send(a,g.echo[k],roman[a.g],hops+1)})
    })
   }
   this.s.posts[side].forEach((post,j)=>{
    if(post===node||post.map[k]<0)return
    this.later(delay(post)+.8,()=>{if(post.map[k]>=0&&isFinite(delay(post)))send(post,post.map[k],'Пост '+(j+1),hops+1)})
   })
  }
  const horn=this.s.escorts![side][HORN]
  const first=sign<4?(this.heard(horn,origin)?horn:undefined):this.s.posts[side].find(b=>this.heard(b,origin))
  if(first)send(first,sign,sign<4?'Штаб':'Знаменосец',0)
  else this.note('warning',sign<4?'Трубач отстал и не слышит':'Знаменосец не слышит',side,undefined,side===0)
  return id
 }
 issue(c:Command){
  const me=this.s.chief[0]
  if(this.s.result||this.s.locked>this.t)return
  if(c.sign!==undefined){
   if(this.t<this.repeats[Number(c.sign>=4)]){this.note('warning','Сигнал ещё звучит',0,undefined,true);return}
   this.repeats[Number(c.sign>=4)]=this.t+length[c.sign]+.65
   this.pulse(0,c.sign);return
  }
  const ids=c.to||[],act=c.act||'hold',serial=++this.seq
  if(c.at&&!this.visible(me,c.at,me.tower?10.65:me.mounted?2.32:1.65,c.target!==undefined&&c.target>=0?1.48:.28))return this.note('warning','Цель скрыта склоном',0,undefined,true)
  const targets=ids.map(i=>this.s.units[i]).filter(a=>a&&a.side===0)
  if(!targets.length)return
  if(c.via==='voice'){
   this.note('order',actions[act]+'!',0,targets[0],true,'order')
   this.later(['stop','follow','rally','give'].includes(act)?.8:1.8,()=>{
    let heard=false
    for(const u of targets){
     const lead=this.leader(0,u.g),direct=this.heard(me,u)
     if(!moving(u)||!direct&&!(act!=='take'&&lead&&isReady(lead)&&this.heard(me,lead)&&this.heard(lead,u))){
      this.note('miss',u.label+' · голос не дошёл',0,u);continue
     }
     heard=true
     if(act==='take'&&this.team(0).some(a=>a.personal&&a.id!==u.id)){
      this.note('miss',u.label+' · требуется личная передача',0,u,true);continue
     }
     if(this.deliver(u,act,serial,c))this.note('receipt',u.label+' · '+(act==='report'?this.report(u):'Понял!'),0,u,direct)
    }
    if(!heard)this.note('warning','Слишком далеко для голоса',0,undefined,true)
   })
  }else{
   this.dispatch(0,targets.find(a=>a.head)||targets[0],c,serial)
  }
 }
 dispatch(team:number,u:Unit,c:Command,serial:number){
  const me=this.s.chief[team]
  const free=[0,1,2].filter(i=>!this.s.absent.includes(i+team*3)&&!this.s.runners.some(r=>r.team===team&&r.id===i))
  const slot=free.find(i=>this.heard(this.s.escorts![team][RUNNERS+i],me))
  if(slot===undefined)return this.note('warning',free.length?'Гонцы вне слышимости':'Свободных гонцов нет',team,undefined,!team)
  const rider=this.s.escorts![team][RUNNERS+slot]
  const spawn=pt(rider.x,rider.y)
  const destination=dist(me,u)<520&&this.visible(me,u)?pt(u.x,u.y):this.known[u.id]
  this.s.runners.push({team,...spawn,destination,arrived:-1,serial,to:u.id,back:false,via:c,start:this.t,wait:3,id:slot,report:''})
  this.note('order','Гонец · '+((c.to?.length||0)>1?this.officer(u):u.label)+' · '+actions[c.act!],team,u,!team,'order')
 }
 report(u:Unit){
  const state=frozen(u)?'отходим':u.morale<35?'строй дрогнул':this.t-u.combat<4?'в бою':
   u.n<u.max*.65?'большие потери':u.speed>.15?'в движении':u.fatigue>75?'изнурены':'держим строй'
  return (u.head&&u.officer?this.officer(u):u.label)+' · '+state
 }
 couriers(){
  const s=this.s
  for(const r of [...s.runners]){
   const u=s.units[r.to],hq=s.chief[r.team],to=r.back?hq:u
   const remove=()=>s.runners.splice(s.runners.indexOf(r),1)
   if(r.wait>0){r.wait-=delta;continue}
   const sees=dist(r,to)<260&&this.visible(r,to,2.32,1.75)&&(r.back||moving(u))
   if(sees)r.destination=pt(to.x,to.y)
   if(!r.back&&((r.arrived>=0&&this.t-r.arrived>45)||this.t-r.start>205)){
    r.report='Не нашёл '+u.label;r.back=true;r.destination=pt(hq.x,hq.y);continue
   }
   const danger=s.units.find(a=>a.side!==r.team&&isReady(a)&&dist(r,a)<33&&this.visible(r,a))
   if(danger&&dist(r,danger)<9&&this.random()<.14){
    this.note('loss','Перехвачен гонец к '+u.label,r.team,u,!r.team&&dist(r,hq)<45&&this.visible(r,hq))
    if(!r.team)s.missing++
    s.absent.push(r.id+r.team*3);remove();continue
   }
   if(!sees||dist(r,to)>3){
    if(dist(r,r.destination)<4&&!sees){
     if(r.back)r.destination=pt(hq.x,hq.y)
     else{
      if(r.arrived<0)r.arrived=this.t
      const witness=s.units.find(a=>a!==u&&a.side===r.team&&isReady(a)&&dist(r,a)<30&&moving(u)&&dist(a,u)<310&&this.visible(a,u))
      const q=this.group(u).route
      r.destination=witness?pt(u.x,u.y):dist(r,q)>5?q:this.known[u.id]
     }
    }
    let at=this.way(r,r.destination)
    if(danger&&dist(r,danger)>10&&dist(danger,at)<dist(r,at)){
     const a=turn(r,danger)+(r.id===1?1.34:-1.34)
     at=pt(r.x+Math.sin(a)*8,r.y+Math.cos(a)*8)
    }
    const next=pt(r.x,r.y);walk(next,at,.7)
    if(this.land.wall(r,next,s.gate>=1,.42)){
     if(r.arrived<0)r.arrived=this.t-30
    }else{r.x=next.x;r.y=next.y}
    continue
   }
   if(r.back){
    Object.assign(s.escorts![r.team][RUNNERS+r.id],{x:r.x,y:r.y,yaw:turn(r,hq),speed:0})
    // A witness brings back a snapshot, not a live feed. The dispatch
    // desk cannot redirect a second rider until the first one returns.
    const seen=r.sighting
    if(seen&&seen.time>this.knownAt[u.id]){
     this.knownAt[u.id]=seen.time
     this.known[u.id]=pt(seen.x,seen.y)
    }
    const age=seen?' · '+Math.round(this.t-seen.time)+' с назад':''
    this.note('report',r.report+age,r.team,u,!r.team,'reply');remove()}
   else if(!r.report){r.report='…';r.wait=2}
   else{
    const c=r.via
    r.sighting={...pt(u.x,u.y),time:this.t}
    r.report=this.report(u)
    for(const id of c.to||[]){
     const a=s.units[id]
     if(!a||a.side!==r.team||a!==u&&!u.officer)continue
     const delay=a===u?0:dist(a,u)<45&&this.visible(u,a)?.8:dist(a,u)/7+2
     const receive=()=>{
      if(a!==u&&(!u.officer||!isReady(u)))return
      if(this.deliver(a,c.act!,r.serial,c))this.note('receipt',a.label+' · гонец передал «'+actions[c.act!]+'»',r.team,a)
     }
     if(delay)this.later(delay,receive);else receive()
    }
    r.back=true;r.arrived=-1;r.destination=pt(hq.x,hq.y)
   }
  }
 }
 way(u:Point,q:Point){
  const step=this.nav.steer(u,q,this.s.gate>=1)
  if('stance' in u)(u as Unit).nav=step
  return step.aim
 }
 perceive(u:Unit){
  let found=-1,best=610
  // A screen of fugitives is not a new front. Cavalry and the
  // aggressive third wing can pursue a rout on an attack signal.
  const pursues=this.s.pursuing||u.task==='charge'&&(cards[u.type].mounted||u.officer&&u.g===2)
  for(const a of this.s.units){
   if(!moving(a)||a.side===u.side||a.n<=0)continue
   const d=dist(u,a)+(frozen(a)&&!pursues?65:0)
   if(d<best&&this.visible(u,a)){found=a.id;best=d}
  }
  u.enemy=this.wings.focus(this,u,found)
 }
 // A leader left without higher command may eventually withdraw a stranded
 // wing. He acts on actual news and local sightings, never on total strength.
 isolated(h:Unit){
  if(!h.side||!h.head||h.task!=='hold'||h.path.length)return false
  const news=this.hqNews.get(h.id)
  if(news===undefined||this.t-Math.max(news,h.ordered,h.lastHit,h.combat)<60)return false
  if(this.land.size===1200&&h.y<900&&this.p[h.side].side==='GG'&&this.s.gate<1)return false
  const near=this.s.units.filter(a=>isReady(a)&&dist(a,h)<180&&this.visible(h,a))
  if(near.some(a=>a.side!==h.side||a.g!==h.g||this.t-a.combat<12))return false
  const withdraw=(a:Unit)=>{
   this.act(a,'escape')
   this.note('decision',this.officer(h)+' · штаб погиб, нет поддержки · выводит '+a.label,h.side,a)
  }
  for(const a of near){
   if(a===h||!a.officer||!this.heard(h,a)||a.task!=='hold'||a.path.length||this.t-a.ordered<30)continue
   const ordered=a.ordered
   this.later(.8,()=>{
    if(isReady(h)&&h.officer&&h.task==='escape'&&isReady(a)&&a.officer&&a.ordered===ordered&&
       this.heard(h,a)&&a.task==='hold'&&this.t-a.combat>12)withdraw(a)
   })
  }
  withdraw(h)
  return true
 }
 decide(u:Unit){
  const g=this.group(u),foe=this.s.units[u.enemy],range=foe?dist(u,foe):Infinity
  if(!u.officer||!isReady(u)||u.personal||u.task==='escape'||this.isolated(u))return
  // Local routines never redirect a delivered point/target or leave a
  // commanded stop, rally point, or escort. Signals can still trigger rules.
  if(!u.side&&this.orders.has(u.id)&&(u.last||u.target>=0||['stop','follow','guard','escape','retreat'].includes(u.task)))return
  // Failing to see an enemy is not evidence that the planned negative
  // branch is true. Do not spend a one-shot branch on an unknown state.
  const seen=foe&&moving(foe)&&this.visible(u,foe)?foe:undefined
  const cond=[seen&&range<120,u.morale<35,u.fatigue>60,seen&&frozen(seen),seen&&cards[seen.type].mounted&&range<180,this.t>=180,u.n<=u.max*.75]
  for(let i=0;i<g.rules.length;i++){
   const r=g.rules[i],yes=cond[r.when],key=u.id+'-'+i+'-'+!!yes
   if(yes===undefined)continue
   const act=yes?r.then:r.otherwise
   if(act&&!this.fired.has(key)){
    this.fired.add(key);this.act(u,act)
    this.note('decision',this.officer(u)+' · условие '+(i+1)+' → '+actions[act],u.side,u)
    break
   }
  }
  // Rejoin a known landmark after losing contact, even if the last enemy ran out of sight at the edge.
  if(!seen&&['charge','flank'].includes(u.task)&&!u.last&&u.target<0&&this.t-Math.max(u.combat,u.ordered)>48){
   const station=pt(g.route.x+u.origin.x-g.x,g.route.y+u.origin.y-g.y)
   // Search inwards from an empty flank once per open attack order. The
   // only inputs are our own line, map bounds, and the agreed landmark.
   if(!u.path.length&&u.task==='charge'&&!this.swept.has(u.id)){
    this.swept.add(u.id)
    const d=dir(this.p[u.side].side),front=clamp(station.y+d*320,155,1045)
    const y=this.land.size===1200&&u.y<900&&this.s.gate<1?Math.min(860,front):front
    u.path=[pt(this.land.size*.5+u.origin.x-g.x,y),station]
    u.ordered=this.t;u.run=false
    this.note('decision',this.officer(u)+' · цель не видна, проверяет фронт и рубеж',u.side,u)
   }else if((!u.path.length||u.speed<.12)&&dist(u,station)>60&&(!u.path.length||dist(u.path[0],station)>20)){
    u.path=[station]
    u.ordered=this.t;u.run=false
    this.note('decision',this.officer(u)+' · нет контакта, возвращается к рубежу',u.side,u)
   }
  }
  if(!u.side&&this.orders.has(u.id)&&u.task==='hold')return
  if(!seen||this.t-u.ordered<8||u.mode!=='ready'||u.index>0&&this.t%2>1.5)return
  // A stationary officer with a clear view of a head-on charge may set
  // a reception. Respect explicit fire discipline and prearranged orders.
  if(u.side&&u.task==='hold'&&!u.path.length&&u.speed<.35&&u.fire==='free'&&u.ammo>0&&
     u.stance==='line'&&'VLNWD'.includes(u.type)&&cards[u.type].training>=0&&
     cards[foe.type].mounted&&foe.speed>4.7&&range<70&&range>22&&
     Math.cos(u.angle-turn(u,foe))>.82&&Math.cos(foe.angle-turn(foe,u))>.84){
   this.act(u,'brace')
   this.note('decision',this.officer(u)+' · '+actions.brace,u.side,u)
   return
  }
  if(u.task==='hold'&&range<95&&u.g===2&&!frozen(foe)){
   this.act(u,'charge',{via:'voice',target:foe.id,at:pt(foe.x,foe.y)});this.note('decision',this.officer(u)+' увидел цель и начал атаку',u.side,u)
  }else if(u.g===3&&u.task==='hold'&&range<120){
   const gap=this.team(u.side).find(a=>a!==u&&a.morale<36&&a.n&&dist(a,u)<86&&this.visible(u,a))
   if(gap){this.act(u,'guard',{via:'voice',target:gap.id});this.note('decision',this.officer(u)+' прикрывает разрыв',u.side,u)}
  }else if(u.g===4&&u.task!=='retreat'&&range<52&&cards[u.type].range>40){
   const away=turn(foe,u)
   const at=pt(clamp(u.x+36*Math.sin(away),15,this.land.size-15),clamp(u.y+36*Math.cos(away),15,1185))
   if(dist(at,foe)>range+12&&!this.land.wall(u,at,this.s.gate>=1)){
    this.act(u,'retreat',{via:'voice',at,run:true})
    this.note('decision',this.officer(u)+' уводит стрелков от схватки',u.side,u)
   }
  }
 }
 observe(){
  const own=this.s.chief[0],height=own.tower?10.65:own.mounted?2.32:1.65
  for(const a of this.s.units){
   const b=this.s.chief[a.side],d=dist(a,b)
   if(d<520&&moving(a)&&this.visible(b,a,a.side?1.65:height,1.7)){
    this.known[a.id]=pt(a.x,a.y);this.knownAt[a.id]=this.t
   }
   if(!a.side||!isReady(a)||this.t-this.retinueWarning<15||dist(a,own)>85||!this.visible(own,a,height,1.8))continue
   const z=angle(own.yaw,turn(own,a))
   this.retinueWarning=this.t
   this.note('watch','Дозорный · '+(Math.abs(z)>2.35?'Сзади':Math.abs(z)<.67?'Прямо':z<0?'Слева':'Справа')+(cards[a.type].mounted?' конница!':' пехота!'),0,undefined,true)
  }
 }
 enemyOrders(){
  this.wings.plan(this)
  const hq=this.s.chief[1]
  if(hq.wounds>=3)return
  if(this.t>=this.nextScout){
   this.nextScout=this.t+60
   const visible=this.team(0).find(a=>isReady(a)&&dist(a,hq)<400&&this.visible(hq,a))
   // The enemy HQ uses observations available to it and prearranged approaches.
   const seen=this.team(1).filter(u=>isReady(u)&&dist(hq,u)<480&&this.visible(hq,u))
   if(!visible||!seen.some(a=>this.t-a.combat<3)){
    const candidates=seen.filter(a=>a.task==='hold'||a.task==='volley'||a.task==='relieve')
    const cost=(a:Unit)=>dist(a,hq)+(cards[a.type].mounted?0:a.ammo?70:120)+(a.head?-30:0)
    const scout=candidates.sort((a,b)=>cost(a)-cost(b))[0]
    if(scout){
     const x=this.land.size===1200?[405,705]:[500,1120],at=visible?pt(visible.x,visible.y):pt(x[this.probes%2],600)
     const to=scout.head&&scout.officer?candidates.filter(a=>a.g===scout.g).map(a=>a.id):[scout.id]
     this.note('decision',this.officer(scout)+' · '+(visible?'закрыть подход к штабу':'проверить проход'),1,scout)
     this.dispatch(1,scout,{act:'charge',via:'courier',to,at},++this.seq)
     this.probes++
    }
   }
  }
  if(this.t<this.nextAI)return
  const attack=this.team(0).some(u=>isReady(u)&&dist(u,hq)<380&&this.visible(hq,u))
  if(!this.nextAI){
   this.pulse(1,0);this.nextAI=38
  }else if(!attack&&this.t<110)this.nextAI=this.t+15
  else{
   const k=this.t<118?4:this.t<171?1:this.t<205?5:1
   this.pulse(1,k);this.nextAI=this.t+37
  }
 }
 shoot(u:Unit,foe:Unit){
  const c=cards[u.type],dx=foe.x-u.x,dy=foe.y-u.y,d=Math.hypot(dx,dy)
  if(d<.1||Math.abs(angle(u.angle,turn(u,foe)))>1.3)return
  // Dense friendly ranks in the firing lane hold the volley.
  for(const a of this.s.units){
   if(a===u||a.side!==u.side||!isReady(a))continue
   const x=a.x-u.x,y=a.y-u.y,t=(x*dx+y*dy)/d
   if(t>3&&t<d-2&&Math.abs(x*dy-y*dx)/d<fieldWidth(a)*.38)return
  }
  u.shot=this.t;u.ammo--
  const prepare=u.type==='A'?2.15:u.type==='S'?2.45:1.6
  this.later(prepare,()=>{
   if(!isReady(u)||!moving(foe)||!this.visible(u,foe)||this.t-u.combat<1)return
   const speed=u.type==='A'?48:u.type==='S'?42:c.range>35?24:22
   const heading=turn(u,foe),offset=inFront(u,heading)-.5
   const from=pt(u.x+Math.sin(heading)*offset,u.y+Math.cos(heading)*offset)
   const duration=clamp(dist(from,foe)/speed,.24,4.6)
   const to=pt(foe.x+Math.sin(foe.angle)*foe.speed*duration*.7,foe.y+Math.cos(foe.angle)*foe.speed*duration*.7)
   const n=Math.min(u.n,u.cols*3)
   u.volley={from,to,heading,start:this.t,duration,width:fieldWidth(u),n}
   this.note('volley',u.label+' · залп по '+foe.label,u.side,u)
   if(u.task==='volley'){u.task='hold';this.act(u,'save');u.path=[]}
   this.later(duration,()=>{
    if(!moving(foe))return
    const landed=clamp(1.2-dist(foe,to)/Math.max(7,fieldWidth(foe)*.6),0,1)
    this.wound(foe,n*(.049+.019*c.training)*(foe.stance==='wall'?.44:1)*landed,u,false)
   })
  })
 }
 wound(u:Unit,v:number,foe:Unit,contact:boolean){
  if(v<=0||!u.n)return
  if(this.t-u.lastHit>10)u.exposed=0
  u.lastHit=this.t
  const relative=Math.abs(angle(u.angle,turn(u,foe))),flank=contact?(relative>2.36?20:relative>1.12?10:0):0
  if(flank>u.exposed){u.morale-=flank-u.exposed;u.exposed=flank;this.note('shock',u.label+(flank===20?' · удар в тыл':' · удар во фланг'),u.side,u)}
  u.damage+=v*(1+flank*.022)
 }
 advance(u:Unit){
  u.nav=undefined
  const s=this.s,c=cards[u.type],me=s.chief[u.side],foe=s.units[u.enemy],a=this.p[u.side],d=dir(a.side)
  const separate=foe?dist(foe,u):Infinity,theta=foe?turn(u,foe):u.angle
  const gap=foe&&separate<100?separation(footprint(u,this.land),footprint(foe,this.land)).gap:foe?separate-inFront(u,theta)-inFront(foe,theta):Infinity
  // Leave the last step to the fighters. An empty strip between the two
  // nominal fronts isn't contact if both ranks have fallen behind.
  const closing=foe&&moving(foe)&&gap<=(this.soldiers?-.25:.58)&&this.visible(u,foe)
  const defends=['hold','stop','retreat','escape','rally','guard'].includes(u.task)
  let target=u.path[0],run=u.run
  if(frozen(u)){
   if(u.mode!=='broken'){
    u.safe=(separate>80&&this.t-u.lastHit>=10&&this.t-u.panic>=10)?u.safe+delta:0
    if(u.safe>=.6){
     u.mode='rally'
     const led=this.leader(u.side,u.g)
     u.morale+=delta*(1+Math.max(led&&led!==u&&dist(led,u)<40&&this.visible(led,u)?.75:0,me.wounds<3&&dist(u,me)<40&&this.visible(me,u)?1.5:0))
     u.speed=0
     if(u.morale>=40){u.mode='ready';u.task='hold';u.path=[];u.target=-1;u.run=false;u.morale=40;u.ordered=this.t;this.orders.set(u.id,this.seq);this.note('rally',u.label+' · собрались, ждут приказа',u.side,u)}
     return
    }else u.mode='rout'
   }
   run=true;target=pt(u.x,d<0?1220:-20)
  }else{
   if(u.personal){
    if(dist(u,me)<45||dist(u,me)<120&&this.visible(u,me))u.ordered=this.t
    else if(this.t-u.ordered>15)u.personal=false
   }
   if(u.task==='follow'&&this.visible(u,me)){target=dist(u,me)>14?pt(me.x,me.y):undefined!}
   if(u.target>=0){
    const t=s.units[u.target]
    if(t&&moving(t)&&this.visible(u,t)){
     u.last=pt(t.x,t.y);target=u.last
     if(t.side===u.side&&dist(t,u)<25)target=undefined!
    }else if(u.last){
     target=u.last
     if(dist(u,target)<9||u.g===0||u.g===4){
      this.note('decision',this.officer(u)+' потерял цель · '+([2,5].includes(u.g)?'ищет бой':'удерживает место'),u.side,u)
      u.target=-1;u.task=[2,5].includes(u.g)&&u.officer?'charge':'hold';target=undefined!;u.path=[]
     }
    }
   }
   if(foe&&moving(foe)){
    if(u.task==='flank'&&!u.path.length&&u.officer&&gap<240){
     this.act(u,'charge',{via:'voice',target:foe.id,at:pt(foe.x,foe.y)})
     this.note('decision',this.officer(u)+' · закончил обход, атакует видимую цель',u.side,u)
    }
    const loose=c.range>40,retreat=u.task==='retreat'||u.task==='escape'
    // A previous volley restores ammunition discipline. An explicit new
    // volley still authorises one shot, including a turn towards the mark.
    if(u.task==='volley'&&u.ammo&&!closing&&gap<c.range&&!u.path.length)u.heading=theta
    if(u.ammo&&(u.fire!=='save'||u.task==='volley')&&gap<c.range&&gap>3&&this.t-u.shot>(loose?6:4.15)&&this.visible(u,foe)){
     this.shoot(u,foe)
    }
    if(!u.ammo&&loose&&['fire','volley'].includes(u.task)&&this.t-u.shot>=2.5){u.task='hold';u.path=[];target=undefined!}
    if(!retreat&&(u.task==='charge'||u.task==='fire'||u.task==='flank'&&gap<80||!defends&&gap<19)){
     if(u.target<0||gap<12){target=foe;u.run=u.task==='charge'||u.run}
     if(loose&&u.ammo&&gap<c.range*.82&&u.task!=='charge')target=undefined!
    }
    if(u.fire==='distance'&&gap<35&&!closing)target=pt(u.x-30*Math.sin(theta),u.y-30*Math.cos(theta))
    if(closing){
     const f=cards[foe.type],impact=c.mounted&&u.speed>5&&this.t-u.combat>5
     if(this.t-u.combat>5)this.note('contact',u.label+(impact?' · конный удар':' · столкновение')+' · '+foe.label,u.side,u)
     u.combat=this.t
     if(!retreat){
      target=undefined!;u.heading=theta
      if(this.soldiers&&!c.mounted&&Math.abs(angle(u.angle,theta))<1.17){
       // Match the opposing front, not the migrating centre of its bounding box.
       const diff=angle(u.angle,foe.angle+Math.PI)
       u.heading=u.angle+(Math.abs(diff)<1.17?clamp(diff*.5,-.009,.009):0)
      }
     }
     if(this.soldiers&&isReady(foe)){
      const attack=Math.abs(angle(foe.angle,theta+Math.PI))
      const shock=attack>2.36?20:attack>1.12?10:0
      if(shock>foe.exposed){foe.morale-=shock-foe.exposed;foe.exposed=shock;this.note('shock',foe.label+(shock===20?' · удар в тыл':' · удар во фланг'),foe.side,foe)}
     }
     const factor=(c.atk+c.training*.8+2)/(f.def+2)*(1-u.fatigue*.004)*(foe.stance==='wall'?.72:1)
     if(!this.soldiers)this.wound(foe,Math.min(u.n,u.cols,foe.cols+3)*.132*delta*factor*(.65+.65*this.random())+(impact?9:0),u,true)
    }
   }
   const enemy=s.chief[1-u.side]
   // The edge files may defend themselves. A commander riding along a
   // flank must not rotate a whole cohort away from an approaching line.
   const pinned=this.soldiers&&!c.mounted&&(separate<75||this.t-u.combat<2||defends&&dist(u,enemy)>6)
   if(!pinned&&enemy.wounds<3&&!enemy.tower&&dist(u,enemy)<51&&!closing&&u.task!=='escape'&&!u.personal&&this.visible(u,enemy)){
    const gap=distanceToLine(enemy,footprint(u,this.land))
    if(gap<(enemy.mounted?1.95:1.28)){
     target=undefined!;u.heading=turn(u,enemy);u.combat=this.t
    }else if(gap<(defends?12:30)){
     target=enemy;run=true
    }
   }
  }
  if(u.task==='break'&&s.gate>=1&&Math.abs(u.y-901.5)<14&&Math.abs(u.x-610)<10){
   this.act(u,'hold');target=undefined!
  }
  if(target&&dist(u,target)<4&&target===u.path[0]&&!(u.task==='break'&&s.gate<1)){
   u.path.shift();target=u.path[0]
   if(!target&&!['charge','flank','break','follow'].includes(u.task)){u.task='hold';u.run=false}
  }
  // The navigation portals lie 12 m either side of the centre at 901.5.
  // Both banks must be within reach of the gate interaction.
  if(target&&this.land.size===1200&&Math.abs(u.y-901.5)<14&&Math.abs(u.x-610)<10&&s.gate<1&&(target.y-900)*(u.y-900)<=0){
   if(u.y>903.5&&isReady(u)&&!this.gateTimer)this.act(u,'gate')
   if(u.y<899.5&&a.side==='GR'&&isReady(u)&&!c.mounted&&this.t-u.combat>=1&&
      (u.task==='charge'||u.task==='break')&&this.gateWorkers<6){
    const workers=Math.min(u.n,6-this.gateWorkers)
    this.gateWorkers+=workers
    s.gate+=delta*workers/240
    if(s.gate>=1-1e-8){s.gate=2;this.note('gate','Створки проломлены',u.side,u)}
   }
   target=undefined!
  }
  const light=c.n===120&&!c.mounted
  const step=c.mounted?(run?7.5:3.5):light?(run?3.6:1.7):run?3:1.4
  let v=step*(u.fatigue>=85?.57:u.fatigue>=60?.8:1)
  let clearRun=false
  if(target){
   u.nav=this.nav.steer(u,target,s.gate>=1)
   const q=u.nav.aim;u.heading=turn(u,q)
   clearRun=dist(u,u.nav.waypoint)>Math.max(32,fieldWidth(u)*1.3)&&files(u,this.land)===u.cols
   if(this.land.size===1200&&Math.abs(u.y-900)<10&&s.gate<1&&Math.abs(q.y-900)<15&&Math.abs(u.x-610)>9)u.heading=turn(u,pt(610,u.y))
  }else if(u.aim!==undefined&&!closing)u.heading=u.aim
  if(this.soldiers&&foe&&!frozen(u)&&!c.mounted&&!cards[foe.type].mounted&&gap<15&&gap>.58&&target===foe){
   const diff=angle(u.angle,foe.angle+Math.PI)
   if(Math.abs(diff)<.51&&Math.abs(angle(u.angle,theta))<.55)u.heading=u.angle+diff*.45
  }
  const r=angle(u.angle,u.heading)
  let omega=frozen(u)?1.7:c.mounted?.42:this.soldiers&&this.t-u.combat<1.6?.066:light?.48:.29
  if(this.soldiers&&!frozen(u)){
   // The guide sets a marching pace. On a wheel the outer files need
   // additional distance. Give them some of the speed budget and let
   // separated troops catch up without one straggler stalling the column.
   const span=Math.min(u.n,files(u,this.land))
   const flank=(span-1)*u.spacing*.5
   const depth=(Math.ceil(u.n/u.cols)-1)*rowPitch(u)*.5+(u.stance==='wedge'?(span-1)*.615:0)
   const radius=Math.max(1,Math.hypot(flank,depth))
   const trailing=Math.max(0,(u.drag||0)-(c.mounted?2.45:1.15))
   const spread=Math.max(0,(u.lag||0)-(c.mounted?1.8:1))
   const pace=clamp(1-trailing*(c.mounted?.12:.21)-spread*.045-(u.scattered||0)*.45,.32,1)
   const sweeping=clearRun&&Math.abs(r)<2.4&&this.t-u.combat>1.6
   const floor=sweeping?(c.mounted?.6:.56):0
   v*=target?pace*clamp((1.43-Math.abs(r))/1.03,floor,1):0
   const limit=c.mounted?10.6:light?5.8:5.05
   omega=Math.min(omega,Math.max(limit*.27,limit-u.speed)/radius)*(.6+.4*pace)
   // Pivot near the inner wing instead of demanding that half the
   // squadron reverse at a gallop. Keep room for tight turns at portals.
   if(sweeping)omega=Math.min(omega,Math.max(c.mounted?2.5:1.55,u.speed)/Math.max(1,flank*(c.mounted?1.11:.98)))
   // Smooth the entry/exit of a turn so a new waypoint doesn't reverse
   // the outer files' target velocity in a single simulation tick.
   omega=Math.min(omega,Math.abs(r)*2.8+.006)
  }else if(!target||Math.abs(r)>.8)v=0
  u.angle+=clamp(r,-delta*omega,delta*omega)
  if(s.pursuing&&u.side===0)v*=1.22
  u.speed+=clamp(v-u.speed,-.45,.25)
  let dx=Math.sin(u.angle)*u.speed,dy=Math.cos(u.angle)*u.speed
  const x=clamp(u.x+dx*delta,6,this.land.size-6),y=u.y+dy*delta
  if(!this.land.wall(u,pt(x,y),s.gate>=1)){u.x=x;u.y=y}
  else if(!this.land.wall(u,pt(x,u.y),s.gate>=1))u.x=x
  else if(!this.land.wall(u,pt(u.x,y),s.gate>=1))u.y=y
  if(!this.soldiers&&(u.y<=2||u.y>=1198)&&(frozen(u)||u.task==='escape')){
   u.mode='gone';this.note('loss',u.label+' · покинули поле',u.side,u)
  }
  u.y=clamp(u.y,1,1199)
  u.travel=(u.travel||0)+u.speed*delta
  const effort=u.speed>.6?(run?.42:.075):closing?.52:-.31
  const before=u.fatigue
  u.fatigue=clamp(before+delta*effort*([1,2].includes(u.g)&&u.officer?.9:1),0,100)
  for(const v of [60,85])if(before<v&&u.fatigue>=v)u.morale-=5
  else if(before>v-5&&u.fatigue<=v-5)u.morale+=5
 }
 resolveRanks(initial=false){
  // Resolve deployment before spawning. In play these boxes are just the
  // desired ranks. Bodies collide in the individual solver. Apply a small,
  // bounded lateral bias to moving guides to ease friendly congestion.
  const s=this.s,all=s.units.filter(onField)
  const live=!!this.soldiers&&!initial
  const budget=live?all.map(a=>Math.min(a.speed*.22,.68)*delta):[]
  const boxes=all.map(a=>footprint(a,this.land))
  const shift=(i:number,x:number,y:number)=>{
   if(live){
    const length=Math.hypot(x,y)
    if(!budget[i]||!length)return
    const k=Math.min(1,budget[i]/length)
    x*=k;y*=k;budget[i]-=k*length
   }
   const a=all[i],b=boxes[i],q=pt(clamp(a.x+x,6,this.land.size-6),clamp(a.y+y,1,1199))
   if(this.land.wall(a,q,s.gate>=1))return
   if(initial&&this.land.size===1200&&rankObstacle({...a,...q},a.y))return
   b.x+=q.x-a.x;b.y+=q.y-a.y
   a.x=q.x;a.y=q.y
  }
  for(let iter=0;iter<(initial?20:live?1:5);iter++){
   let largest=0
   for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
    const a=all[i],b=all[j],A=boxes[i],B=boxes[j],sum=A.r+B.r+.44
    if(Math.abs(A.x-B.x)>sum||Math.abs(A.y-B.y)>sum)continue
    if(files(a,this.land)!==a.cols||files(b,this.land)!==b.cols)continue
    // Let individuals filter past a friendly rout or converge on an
    // isolated survivor. Full-width rigid ranks used to lock three
    // squadrons in a triangle, out of reach of their last opponent.
    if(live){
     if(a.side!==b.side||frozen(a)||frozen(b)||(!budget[i]&&!budget[j]))continue
     if(a.enemy>=0&&a.enemy===b.enemy&&a.task==='charge'&&b.task==='charge'){
      const target=s.units[a.enemy]
      if(target.n<=Math.max(1,target.cols/2)&&dist(a,target)<A.r+12&&dist(b,target)<B.r+12)continue
     }
    }
    const n=separation(A,B)
    const depth=(live?-1.35:a.side===b.side?.32:.03)-n.gap
    if(depth<.002)continue
    if(this.land.size===1200&&this.land.wall(a,b,s.gate>=1))continue
    largest=Math.max(largest,depth)
    const x=n.x*depth*(live?.08:1),y=n.y*depth*(live?.08:1)
    const fixedA=a.speed<.1&&a.task==='hold',fixedB=b.speed<.1&&b.task==='hold'
    const k=initial||fixedA===fixedB?.5:fixedA?.04:.96
    shift(i,-x*k,-y*k);shift(j,x*(1-k),y*(1-k))
   }
   if(largest<.015)break
  }
 }
 casualties(u:Unit){
  if(u.damage>=1&&moving(u)){
   const k=Math.min(u.n,Math.floor(u.damage+1e-7))
   if(this.soldiers)u.lastHit=this.t
   u.morale=Math.max(0,u.morale-80*k/u.max)
   u.loss+=k;u.n-=k;u.damage-=k
   if(!u.n&&!u.withdrawn){u.mode='lost';this.note('loss',u.label+' · уничтожены',u.side,u)}
   if(u.officer&&u.head&&(!u.n&&!u.withdrawn||u.loss>u.max*.25&&this.random()<.006*k)){
    for(const a of this.team(u.side).filter(a=>a.g===u.g)){
     a.officer=false;if([0,3].includes(u.g))a.morale-=8
    }
    this.note('death',this.officer(u)+' погиб · части действуют самостоятельно',u.side,u)
   }
  }
  if(!moving(u))return
  if(!u.n&&u.withdrawn){
   u.mode='gone';this.note('loss',u.label+' · покинули поле',u.side,u)
   return
  }
  if(u.morale<=15&&isReady(u)){
   u.mode='rout';u.panic=this.t;u.safe=0;u.task='escape';u.path=[];u.personal=false
   this.note('panic',u.label+' · строй побежал',u.side,u)
   this.later(1,()=>this.team(u.side).forEach(a=>{if(isReady(a)&&dist(u,a)<100&&this.visible(u,a))a.morale-=5}))
  }
  if(u.morale<=0){u.mode='broken';u.morale=0}
 }
 hq(b:Body,i:number){
  if(b.wounds>=3)return
  if(b.tower)return
  const threat=this.threat?this.threat(i):this.s.units.find(a=>a.side!==i&&isReady(a)&&dist(a,b)<90&&distanceToLine(b,footprint(a,this.land))<3.25&&this.visible(a,b))
  if(threat&&this.random()<.12){
   const box=footprint(threat,this.land)
   const guard=this.s.escorts![i].slice(0,10).filter(p=>p.down===undefined&&dist(p,b)<7&&distanceToLine(p,box)<2.4)
    .sort((a,c)=>distanceToLine(a,box)-distanceToLine(c,box))[0]
   if(!this.threat&&b.men>0&&guard&&this.random()<.89){
    guard.down=this.t;b.men--;this.note('loss','Пал телохранитель',i,undefined,!i);return
   }
   if(!this.threat&&distanceToLine(b,box)>(b.mounted?2.36:1.75))return
   if(b.mounted&&this.random()<.5){
    b.mounted=false;b.fall=this.t;b.fallen={x:b.x,y:b.y,yaw:b.heading??b.yaw}
    if(!i){this.s.locked=this.t+2;this.note('wound','Конь упал',0,undefined,true)}
    return
   }
   if(b.guard&&Math.abs(angle(b.yaw,turn(b,threat)))<Math.PI/3&&this.random()<.5)return
   b.wounds++;this.note('wound',['','Лёгкая рана','Тяжёлая рана','Главнокомандующий погиб'][b.wounds],i,undefined,!i,'hit')
   if(b.wounds===3&&i){
    this.s.death=this.t
    for(const a of this.team(1))this.later(1+dist(a,b)/7,()=>{
     this.hqNews.set(a.id,this.t)
     a.morale-=18;this.note('death',a.label+' · весть о гибели полководца',1,a)
    })
   }
  }
 }
 end(result:string){
  if(this.s.result)return
  this.s.result=result
  if(this.s.choiceAt<0)this.s.choiceAt=this.t
  this.note('end',result==='victory'?'Победа':result==='draw'?'Взаимный разгром':result==='retire'?'Бой прерван':'Поражение')
  this.snap()
 }
 pursuit(){
  if(this.s.result!=='victory'||this.s.pursuing)return
  this.s.pursuing=true;this.s.result=''
  for(const u of this.team(0).filter(isReady))this.act(u,'charge')
 }
 flush(){
  const q=this.pending.filter(a=>a.when<=this.t+.00001);this.pending=this.pending.filter(a=>a.when>this.t+.00001);q.forEach(a=>a.run())
 }
 step(){
  const s=this.s;if(s.result)return
  this.gateWorkers=0
  s.time=++this.tick/10
  this.flush()
  this.positionPosts();if(this.tick%10===1)this.observe()
  this.couriers();this.enemyOrders()
  for(const u of s.units)if(moving(u)){
   if((this.tick+u.id)%5===0||this.tick===1)this.perceive(u)
   if((this.tick+u.id)%10===0)this.decide(u)
   this.advance(u)
  }
  this.resolveRanks()
  for(let i=0;i<2;i++)follow(s,i,this.land)
  this.positionPosts()
  this.soldiers?.(s)
  const alive=[0,0]
  for(const a of s.units){this.casualties(a);if(isReady(a))alive[a.side]+=a.n}
  s.chief.forEach((b,i)=>this.hq(b,i))
  if(s.pursuing){
   if(s.chief[0].wounds>=3||!alive[0]||!s.units.some(a=>a.side&&moving(a)))this.end('victory')
  }else{
   const v=outcome(alive[0]+s.chief[0].men,alive[1]+s.chief[1].men,s.chief[0].wounds<3,alive)
   if(v)this.end(v)
  }
  if(!s.result&&(this.tick%10===0||this.events.at(-1)?.time===this.t))this.snap()
 }
}
