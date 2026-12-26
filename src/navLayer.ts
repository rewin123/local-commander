import {Navigator} from './navigation.ts'
import {pt,dist,type Point} from './plan.ts'
import type {DebugView} from './debugView.ts'

// The worker archives the active integration tile and actual steering vector.
// Recreate that deterministic tile, never replan using the camera position.
let planner:Navigator|undefined
export function draw(d:DebugView){
 const {land,s,view}=d
 if(!planner||planner.land!==land)planner=new Navigator(land)
 const active=s.units.filter(u=>u.nav&&u.n&&u.mode!=='gone')
 const picture=active.filter(u=>d.project(u.x,u.y,2.4)).sort((a,b)=>dist(a,view)-dist(b,view))
 const arrow=(a:Point,b:Point,color:string,h:number,width:number,head:number)=>{
  const length=dist(a,b)
  if(length<.1)return
  const dx=(b.x-a.x)/length*head,dy=(b.y-a.y)/length*head
  d.line(a,b,color,h,width)
  d.line(b,pt(b.x-dx-dy*.54,b.y-dy+dx*.54),color,h,width)
  d.line(b,pt(b.x-dx+dy*.54,b.y-dy-dx*.54),color,h,width)
 }
 const focus=picture.find(u=>u.nav?.anchor)??active.filter(u=>u.nav?.anchor).sort((a,b)=>dist(a,view)-dist(b,view))[0]
 if(focus){
  const f=planner.field(focus.nav!.anchor!,s.gate>=1)
  for(let i=0;i<f.tiles.length;i++){
   const j=f.next[i]
   if(j<0||view.h>120&&i%2)continue
   const a=f.tiles[i],b=f.tiles[j],p=d.project(a.x,a.y,.52)
   if(!p||view.h<6&&dist(a,view)>100)continue
   if(view.h<8&&dist(a,view)>38&&i%2!==0)continue
   const c=f.cost[i]-f.cost[j]>dist(a,b)*1.25?'#ffb457bf':'#68f6e8bf'
   arrow(a,pt(a.x+(b.x-a.x)*.58,a.y+(b.y-a.y)*.58),c,.52,1.3,.77)
  }
 }
 for(const u of picture){
  const {aim,waypoint}=u.nav!
  const shade=u.side?'#ffa28f':'#fcda7b'
  const range=dist(u,waypoint)
  // Follow the ground, including crests, with short, clipped segments.
  const steps=Math.ceil(range/9)
  let a:Point=u
  for(let j=1;j<=steps;j++){
   const b=pt(u.x+(waypoint.x-u.x)*j/steps,u.y+(waypoint.y-u.y)*j/steps)
   if(j===steps)arrow(a,b,shade,1.9,1.6,2.2)
   else d.line(a,b,shade,1.9,1.6)
   a=b
  }
  arrow(u,aim,'#ffffff',2.2,2.8,2.5)
 }
 const labels:Point[]=[]
 for(const u of picture){
  const pos=d.project(u.x,u.y,3.65)
  if(!pos||labels.some(p=>Math.abs(p.x-pos.x)<134&&Math.abs(p.y-pos.y)<24))continue
  if(labels.length>=(view.h>90?8:4))break
  labels.push(pos)
  d.text(u,u.label+'  ·  '+Math.round(dist(u,u.nav!.waypoint))+' м',u===focus?'#84fff2':'#ffeba7',3.65)
 }
 d.stat('A* 32 м  ·  в пути '+active.length+(focus?'  ·  поле 4 м  '+focus.label:''))
}
