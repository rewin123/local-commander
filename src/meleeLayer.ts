import type {DebugView} from './debugView.ts'
import {cards} from './plan.ts'

const tones=['#ecd996','#ffb54d','#ffb54d','#73dffe','#ff745d','#a99d95','#f8b884','#ff5e43','#d48b77']
const labels=['На сближении','Укол','Рубящий','Блок','Ранен','Пал','Сбит с ног','Падение коня','Сбит конём']
export function draw(d:DebugView){
 const {ctx,s,view}=d,p=s.people
 if(!p){d.stat('В этом повторе нет данных по бойцам');return}
 let swings=0,blocks=0,hits=0,offset=0
 const marks:{x:number,y:number,h:number,dist:number,i:number}[]=[]
 const overview=view.h>65
 for(const u of s.units){
  const top=cards[u.type].mounted?3.02:2.06
  for(let j=0;j<u.max;j++,offset+=12){
   const i=offset,act=p[i+9]
   if(p[i+7]<-1||p[i+7]<=0&&p[i+10]>1.05)continue
   if(act===1||act===2)swings++
   else if(act===3)blocks++
   else if(act===4)hits++
   else if(!act&&p[i+8]<0)continue
   const h=act>=6?.65+(top-.65)*(1-Math.min(1,p[i+10]*2)):top
   const x=p[i],y=p[i+1],dist=Math.hypot(view.x-x,view.y-y,view.h)
   if(dist>Math.max(145,view.h*3.2)||!d.project(x,y,h))continue
   marks.push({x,y,h,dist,i})
  }
 }
 marks.sort((a,b)=>a.dist-b.dist)
 const touched:{x:number,y:number}[]=[]
 ctx.save()
 for(let n=Math.min(marks.length,overview?900:180)-1;n>=0;n--){
  const m=marks[n],i=m.i,k=p[i+9],t=p[i+10],ink=tones[k]
  const pos=d.project(m.x,m.y,m.h)!
  const j=p[i+8]*12
  if(j>=0&&p[j+7]>0&&n<75&&m.dist<75){
   const to={x:p[j],y:p[j+1]}
   const swing=k===1||k===2
   const end=swing?Math.max(.15,Math.min(1,t/.6)):k===3?.4:.5
   d.line(m,{x:m.x+(to.x-m.x)*end,y:m.y+(to.y-m.y)*end},ink,m.h-.78,swing&&Math.abs(t-.6)<.12?3.6:1.55)
  }
  ctx.fillStyle=ink
  if(overview||m.dist>34||n>32){
   ctx.beginPath();ctx.arc(pos.x,pos.y,overview?1.9:2.7,0,Math.PI*2);ctx.fill()
   continue
  }
  if(touched.some(q=>Math.abs(pos.x-q.x)<55&&Math.abs(pos.y-q.y)<17))continue
  touched.push(pos)
  const w=Math.min(48,Math.max(20,360/m.dist)),x=pos.x-w/2,y=pos.y
  ctx.fillStyle='#061413db';ctx.fillRect(x-2,y-2,w+4,11)
  ctx.fillStyle=ink;ctx.fillRect(x,y,w*Math.max(0,p[i+7]),3)
  // Second line is the action clock. A white tick marks the precise
  // instant of impact, also readable when pausing the archived battle.
  if(k>=1&&k<=3){
   ctx.fillStyle='#f9f1d5';ctx.fillRect(x,y+5,w*Math.min(1,t/1.44),1.6)
   ctx.fillRect(x+w*.6/1.44,y+4,1.3,4)
  }
 }
 const focus=marks.find(m=>p[m.i+9]!==0&&p[m.i+9]!==5&&p[m.i+7]>0&&m.dist<28)
 if(focus){
  const i=focus.i,k=p[i+9]
  d.text(focus,'№'+i/12+'  ·  '+labels[k]+'  ·  '+Math.round(p[i+7]*100)+'%',tones[k],focus.h+.36)
 }
 ctx.restore()
 d.stat('Удары '+swings+'  ·  блоки '+blocks+'  ·  попадания '+hits)
}
