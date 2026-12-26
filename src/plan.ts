export type Side = 'FC'|'FP'|'GR'|'GG'
export type Point = {x:number,y:number}
export type Roster = Record<string,number>
export const roman=['I','II','III','IV','V','VI']
export const cap=[8,6,5,5,4,3],budget=[2,4,4,4,6,6]
export const sig=['T1','T2','T3','T4','B1','B2','B3'],length=[1.2,.95,1.8,1.55,2,2,2]
import {defaultCalls as terms} from './locale.ts'
export {terms}
export const rhythms=['━','●  ●','●  ━','●  ●  ●','↑','↙  ↙','↓↑  ↓↑']
export const actions:Record<string,string>={march:'К рубежу',charge:'В атаку',retreat:'Отойти',rally:'Сбор',flank:'Обойти',relieve:'Сменить линию',hold:'Держать',ignore:'Пропустить',volley:'Залп',follow:'За мной',guard:'Прикрыть',fire:'Обстрел',stop:'Стой',run:'Бегом',tight:'Плотнее',loose:'Рассыпаться',wall:'Сомкнуть щиты',brace:'Против конницы',wedge:'Клин',distance:'Держать дистанцию',save:'Беречь снаряды',free:'Огонь по готовности',report:'Доложить',take:'Принять командование',give:'Вернуть командование',gate:'Управлять воротами',break:'Проломить ворота',escape:'Покинуть поле'}
export const conditions=['Противник ближе 120 м','Линия дрогнула','Усталость выше 60','Враг бежит','Конница ближе 180 м','Прошло три минуты','Потеряно 25 %']
export type Card={name:string,n:number,cost:number,training:number,atk:number,def:number,ammo:number,range:number,mounted:boolean}
const card=(name:string,cost:number,training:number,atk:number,def:number,ammo:number,range:number,n=240):Card=>({name,cost,training,atk,def,ammo,range,n,mounted:!ammo})
export const cards:Record<string,Card>={
 V:card('Ветераны',300,1,5,6,2,28),L:card('Линейная когорта',240,0,5,6,2,28),N:card('Новобранцы',180,-1,5,5,1,28),
 J:card('Застрельщики',105,0,2,2,5,45,120),A:card('Лучники',140,0,1,1,24,145,120),S:card('Пращники',110,0,1,1,28,160,120),
 E:card('Конница',200,0,4,3,0,0,120),K:card('Отборная конница',260,1,5,5,0,0,120),
 W:card('Щитоносцы',205,0,5,4,1,35),D:card('Дружина',260,1,6,5,1,35),H:card('Метатели',105,0,2,2,5,45,120),F:card('Всадники',210,0,5,3,0,0,120)}
export const read=(s:string):Roster=>Object.fromEntries(s.split(' ').map(w=>[w.slice(-1),Number(w.slice(0,-1))]))
export const line=(r:Roster)=>Object.entries(r).filter(([,n])=>n).map(([k,n])=>n+k).join(' ')
export const count=(r:Roster,k:'n'|'cost')=>Object.keys(r).reduce((a,t)=>a+cards[t][k]*r[t],0)
export const pt=(x:number,y:number):Point=>({x,y})
export const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
export const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(n,b))
export const num=(n:number)=>Math.round(n).toLocaleString('ru-RU')
export const clock=(t:number)=>[Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join('∶')
export type Rule={when:number,then:string,otherwise:string}
export type Post=Point & {attach:number,map:number[]}
export type Group=Point & {units:string[],signs:string[],echo:number[],rules:Rule[],route:Point,task:string}
export type Plan={side:Side,free:boolean,equal:boolean,teams:[Roster,Roster],groups:Group[],posts:Post[],calls:string[],unitSigns:Record<string,string[]>,speech:boolean}
type SideInfo={title:string,subtitle:string,foe:Side,staff:Point,names:string[],limits:Roster,groups:[string,number,number][],note:string}
export const info:Record<Side,SideInfo>={
 FC:{title:'Цезарь',subtitle:'Четвёртая линия',foe:'FP',staff:pt(680,210),names:['Стена','Мерный шаг','Первый копьём','Щит','Сова','Лис'],limits:read('6V 14L 6J 5E 3K'),groups:[['5L',490,435],['3L 1V',500,300],['2E 1K',1165,470],['1V 1J',770,450],['2J',690,520],['2V',1010,305]],note:'Вымани конницу к гребню. Дай Лису знак B1, когда она откроет бок. Для свежей линии оставь B2.'},
 FP:{title:'Помпей',subtitle:'Открытый фланг',foe:'FC',staff:pt(980,1020),names:['Камень','Счётчик','Буран','Брат','Коршун','Двуликий'],limits:read('4V 12L 14N 6A 6S 10E 6K'),groups:[['7L 1N',495,800],['4N 2V',515,945],['4E 1K',1210,805],['3A 2S',865,745],['4E',1370,950],['3K',1045,925]],note:'Свяжи центр стрелками. Сначала выведи Бурана, затем дай Коршуну B1 для обхода. Ударную конницу береги до T2.'},
 GR:{title:'Цезарь',subtitle:'Лагеря на склоне',foe:'GG',staff:pt(450,160),names:['Утёс','Тихий','Красный плащ','Опора','Часовой','Змей'],limits:read('6V 12L 3W 6J 4A 5E'),groups:[['6L',465,310],['2L 2V',370,210],['2E',820,220],['2V',715,310],['3J 1A',560,390],['2W',960,310]],note:'Пройди два разрыва и захвати лагеря. Если скат заглушит отбой, передай B3 через пост на уступе.'},
 GG:{title:'Верцингеториг',subtitle:'Высота над дорогой',foe:'GR',staff:pt(685,955),names:['Дуб','Долгий шаг','Вепрь','Старший','Ворон','Куница'],limits:read('6D 16W 7H 5A 6F'),groups:[['6W',545,795],['4W 2D',335,1015],['3F',952,850],['2W 2D',790,1010],['4H',540,595],['3A',660,850]],note:'Удерживай проходы. Выпусти Вепря на фланг по B1. Вторая линия у ворот ждёт B2.'}}
export const battle=(s:Side)=>s[0]==='F'?'Фарсал':'Герговия'
export const dir=(s:Side)=>s==='FC'||s==='GR'?1:-1
export const width=(s:Side)=>s[0]==='F'?1600:1200
export const home=(s:Side)=>readSum(info[s].groups.flatMap(([l])=>expand(read(l))))
export const readSum=(codes:string[])=>codes.reduce<Roster>((a,t)=>{a[t]=(a[t]||0)+1;return a},{})
export const expand=(r:Roster)=>Object.entries(r).flatMap(([k,n])=>Array<string>(n).fill(k))
export const team=(p:Plan,j:number)=>j?info[p.side].foe:p.side
export const total=(p:Plan)=>40+count(p.teams[0],'n')+count(p.teams[1],'n')
export const money=(p:Plan,j:number)=>Math.min(...(p.equal?[0,1]:[j]).map(i=>count(home(team(p,i)),'cost')))
export function valid(p:Plan){
 if(total(p)>10000)return 'Превышен предел 10 000 человек'
 for(const j of [0,1]){
  const r=p.teams[j],budget=money(p,j),lim=info[team(p,j)].limits
  if(Object.keys(r).some(k=>!Number.isInteger(r[k])||r[k]>(lim[k]||0)||r[k]<0))return 'Часть недоступна'
  if(count(r,'n')===0)return 'Каждой стороне нужна хотя бы одна часть'
  if(count(r,'cost')>budget)return info[team(p,j)].title+' · не хватает '+num(count(r,'cost')-budget)+' очков'
 }
 return ''
}
export const planCost=(a:Group)=>a.rules.reduce((n,r)=>n+1+Number(!!r.otherwise),0)
export const baseSigns=['march','charge','retreat','rally','flank','relieve','hold']
// A banner needs a living formation to travel with. At deployment, detach
// orphaned posts to distinct positions in the staging area at HQ. Preserve
// the signal table and never touch a deliberately placed stationary post.
export function normalizePosts(p:Plan):Plan{
 const h=info[p.side].staff
 p.posts.forEach((post,i)=>{
  const j=post.attach
  if(j===-1||j===-2||j<roman.length&&p.groups[j]?.units.length)return
  post.attach=-2
  post.x=h.x+[0,-42,42][i]
  post.y=h.y+dir(p.side)*(i===0?36:14)
 })
 return p
}
export function setup(side:Side,own=home(side),other=home(info[side].foe)):Plan{
 const left={...own}
 const groups=info[side].groups.map(([composition,x,y],j)=>{
  const units=expand(read(composition)).filter(t=>left[t]>0&&!!(left[t]--))
  const signs=baseSigns.slice()
  const wave:Record<Side,number[]>={FC:[0,2,3,4],FP:[2,3],GR:[0,3,4,5],GG:[4,5]}
  if(!wave[side].includes(j))signs[0]='ignore'
  if(side==='FC'&&j===2)signs[0]='retreat'
  if((side==='FP'&&j===3)||(side==='GG'&&j===5)||(side!=='FP'&&j===4))signs[1]='volley'
  if(j===1)signs[1]='ignore'
  if(j!==1&&j!==0)signs[5]='ignore'
  if(j===0)signs[5]='retreat'
  if(!({FC:[2,5],FP:[4],GR:[2],GG:[2]}[side]).includes(j))signs[4]='ignore'
  if(side==='GR')signs[6]=signs[2]=[1,2].includes(j)?'hold':'retreat'
  const route=pt(x,side==='FC'?([602,535,535,614,668,505][j]):side==='FP'?[580,696,443,638,394,467][j]:side==='GR'?[645,495,630,634,676,740][j]:[667,789,454,804,512,805][j])
  if(side==='GR')route.x=[405,403,865,705,565,996][j]
  const echo=[0,1,2,3,-1,-1,side==='GR'&&j===3?2:-1]
  return {x,y,units,route,signs,echo,task:'hold',rules:[] as Rule[]}
 })
 for(const k of expand(left)){
  let a=groups.find((g,i)=>g.units.includes(k)&&g.units.length<(cap[i]??Infinity))||groups.find((g,i)=>g.units.length<(cap[i]??Infinity))
  if(!a){a={...groups[1],x:info[side].staff.x,y:info[side].staff.y+dir(side)*64,units:[],rules:[],echo:Array(7).fill(-1),signs:baseSigns.slice()};groups.push(a)}
  a.units.push(k)
 }
 if(groups.length===6)groups.push({...groups[0],x:info[side].staff.x,y:info[side].staff.y+dir(side)*64,units:[],rules:[],signs:baseSigns.slice(),echo:Array(7).fill(-1)})
 const post=(attach:number,x=0,y=0):Post=>({attach,x,y,map:Array(7).fill(-1)})
 const posts={FC:[post(-1),post(-2,980,410),post(0)],FP:[post(-1),post(3),post(-2,1150,895)],GR:[post(-1),post(3),post(-2,805,395)],GG:[post(-1),post(-2,655,910),post(4)]}[side]
 for(const k of ({FC:[4,5],FP:[4],GR:[6],GG:[4,5]})[side])posts.find(b=>b.attach===-2)!.map[k]=k
 return normalizePosts({side,teams:[own,other],free:false,equal:false,groups,posts,calls:terms.slice(),unitSigns:{},speech:true})
}
export function stress(s:Side){
 const p=setup(s)
 const r:Record<Side,Roster>={FC:home('FC'),FP:read('2V 7L 13N 3A 2S 4E'),GR:read('3W 12L 6J 1E'),GG:read('16W 4D 6H')}
 return {...setup(s,r[s],r[team(p,1)]),free:true}
}
// Preserve personal signal exceptions when a unit changes commander or becomes the escort.
export function transfer(p:Plan,from:number,index:number,to:number){
 const a=p.groups[from].units,b=p.groups[to].units
 if(index<0||index>=a.length||from!==to&&b.length>=(cap[to]??Infinity))return false
 const codes=p.groups.map((g,j)=>g.units.map((_,k)=>p.unitSigns[j+'.'+k]))
 const [unit]=a.splice(index,1),[signs]=codes[from].splice(index,1)
 const slot=from===to?0:b.length
 b.splice(slot,0,unit);codes[to].splice(slot,0,signs)
 p.unitSigns={}
 codes.forEach((g,j)=>g.forEach((v,k)=>{if(v)p.unitSigns[j+'.'+k]=v}))
 normalizePosts(p)
 return true
}
export class Terrain{
 size:number;data:Int16Array
 constructor(w:number,grid:Int16Array){this.size=w;this.data=grid}
 z(x:number,y:number){
  const u=clamp(x*.5,0,this.size*.5-.0001),v=clamp(y*.5,0,600-.0001)
  const l=this.size/2+1,i=Math.floor(u),j=Math.floor(v),n=i+j*l,s=u-i,t=v-j,d=this.data
  return ((d[n]*(1-s)+d[n+1]*s)*(1-t)+(d[n+l]*(1-s)+d[n+l+1]*s)*t)*.01
 }
 // M26 spans the whole plateau. Intersect the complete movement segment with
 // the thickness of the wall, so a long diagonal step cannot skip a gatepost.
 wall(a:Point,b:Point,open:boolean,pad=.25,za=0,zb=0){
  const lo=899.5-pad,hi=903.5+pad
  if(this.size!==1200||Math.max(a.y,b.y)<lo||Math.min(a.y,b.y)>hi)return false
  const dy=b.y-a.y,dx=b.x-a.x
  const entry=dy?clamp((lo-a.y)/dy,0,1):0,exit=dy?clamp((hi-a.y)/dy,0,1):1
  const t0=Math.min(entry,exit),t1=Math.max(entry,exit)
  const z0=za+(zb-za)*t0,z1=za+(zb-za)*t1
  if(Math.min(z0,z1)>86.6)return false
  return !open||Math.max(z0,z1)>=84.81||Math.max(Math.abs(a.x+dx*t0-610),Math.abs(a.x+dx*t1-610))>3-pad
 }
 clear(a:Point,b:Point,ha=1.65,hb=1.7,open=false){
  const d=dist(a,b);if(d>1100)return false
  const za=this.z(a.x,a.y)+ha,zb=this.z(b.x,b.y)+hb,n=Math.ceil(d/3)
  if(this.wall(a,b,open,0,za,zb))return false
  for(let i=1;i<n;i++){
   const k=i/n,x=a.x+(b.x-a.x)*k,y=a.y+(b.y-a.y)*k
   if(this.z(x,y)>za+(zb-za)*k+.02)return false
  }
  return true
 }
}
