import {cards} from './plan.ts'
import type {DebugView} from './debugView.ts'

// The colour records compression from the solver, never unit casualties.
// Project each footprint onto the same heightfield as the animated feet.
const cold='#5ce4cf',warm='#ffca64',hot='#ff6647'
const tone=(v:number)=>v>.41?hot:v>.085?warm:cold
const arc=Array.from({length:18},(_,i)=>[Math.cos(i*Math.PI/9),Math.sin(i*Math.PI/9)])
export function draw(d:DebugView){
 const {ctx,s,view}=d,p=s.people
 if(!p){d.stat('В этом повторе нет данных по бойцам');return}
 let offset=0,underLoad=0
 const marks:{x:number,y:number,r:number,mount:boolean,h:number,i:number,dist:number}[]=[]
 for(const u of s.units){
  const mount=cards[u.type].mounted,r=mount?.812:.447,h=mount?2.89:1.88
  for(let n=0;n<u.max;n++,offset+=12){
   const i=offset
   if(p[i+7]<=0)continue
   const x=p[i],y=p[i+1],load=p[i+6]
   if(load>.085)underLoad++
   const dist=(x-view.x)**2+(y-view.y)**2+view.h**2
   if(dist>Math.max(74**2,view.h**2*9)||!d.project(x,y,.06))continue
   marks.push({x,y,h,r,mount,i,dist})
  }
 }
 marks.sort((a,b)=>a.dist-b.dist)
 ctx.save()
 ctx.lineCap='round'
 let focus:typeof marks[number]|undefined
 for(let j=Math.min(1800,marks.length)-1;j>=0;j--){
  const m=marks[j],{x,y,r,i,mount,dist}=m
  const load=p[i+6],angle=p[i+2],c=Math.cos(angle),a=Math.sin(angle)
  const ink=tone(load)
  if(dist>42**2||j>=192){
   const q=d.project(x,y,.06)!
   if(view.h<8&&load<.085)continue
   ctx.globalAlpha=load>.085?.99:.4
   ctx.fillStyle=ink
   ctx.beginPath();ctx.arc(q.x,q.y,load>.085?2.65:1.4,0,Math.PI*2);ctx.fill()
   continue
  }
  ctx.globalAlpha=load>.085?.97:dist>17**2?.54:.83
  ctx.lineWidth=load>.085?2.5:1.4
  ctx.strokeStyle=ctx.fillStyle=ink
  ctx.beginPath()
  let started=false,closed=true
  for(const [side,front] of arc){
   const l=front*r+(mount?.604*Math.sign(front):0)
   const q=d.project(x+side*r*c+l*a,y-side*r*a+l*c,.06)
   if(!q){started=false;closed=false;continue}
   if(started)ctx.lineTo(q.x,q.y)
   else {ctx.moveTo(q.x,q.y);started=true}
  }
  if(closed)ctx.closePath()
  ctx.stroke()
  if(load>.085&&closed){
   ctx.globalAlpha=.13+load*.25
   ctx.fill()
   ctx.globalAlpha=.96
   if(!focus||load>p[focus.i+6])focus=m
   if(view.h<7&&j<44){
    const q=d.project(x,y,m.h)
    if(q){
     ctx.fillStyle='#13262f';ctx.fillRect(q.x-10,q.y-3,20,6)
     ctx.fillStyle=ink;ctx.fillRect(q.x-9,q.y-2,18*load,4)
    }
   }
  }
  const vx=p[i+4],vy=p[i+5]
  if(j<64&&vx*vx+vy*vy>.16){
   const k=Math.min(.33,1.3/Math.hypot(vx,vy))
   const end={x:x+k*vx,y:y+k*vy}
   d.line(m,end,ink,.1,1.9)
   for(const sign of [-.24,.24])d.line(end,{x:end.x-k*(.3*vx+sign*vy),y:end.y-k*(.3*vy-sign*vx)},ink,.1,1.9)
  }
 }
 ctx.restore()
 if(focus){
  const v=p[focus.i+6]
  d.text(focus,'№'+focus.i/12+'  ·  сжатие '+Math.round(v*100)+'%',tone(v),focus.h+.29)
 }
 d.stat('Под давлением '+underLoad+'  ·  жёлтый от 9%  ·  красный от 42%')
}
