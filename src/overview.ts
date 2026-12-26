import {Vector3} from 'three'
import {type State} from './sim.ts'
import type {Field} from './field.ts'
import {type Point,dist,pt} from './plan.ts'

import {footprint} from './formation.ts'
const hits=new Map<number,Point&{angle:number,w:number,h:number}>()
export function pick(x:number,y:number){
 let best=17,id=-1
 for(const [k,p] of hits){
  const a=Math.sin(p.angle),b=Math.cos(p.angle)
  const dx=x-p.x,dy=y-p.y
  const inRank=Math.abs(dx*b+dy*a)<=p.w&&Math.abs(dy*b-dx*a)<=p.h
  const d=inRank?Math.min(12,Math.hypot(dx,dy)*.1):dist(p,{x,y})
  if(d<best){best=d;id=k}
 }
 return id
}
// A separate replay layer. Never drawn or queried during play.
export function overview(canvas:HTMLCanvasElement,s:State,f:Field,track:number){
 const ctx=canvas.getContext('2d')!,w=innerWidth,h=innerHeight
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 ctx.clearRect(0,0,w,h);hits.clear()
 const project=(a:Point)=>{
  const v=new Vector3(a.x,f.land.z(a.x,a.y)+1,-a.y).project(f.camera)
  return pt(w*.5*(1+v.x),h*.5*(1-v.y))
 }
 const side=['#902f1c','#194e6a'],edge=['#ffdc95','#aedff1']
 // Outside the survey boundary use the same material as the replay panel.
 // Without this mask the sky dome shows through the cut edges of the terrain.
 const outline=new Path2D()
 const edgePoint=(x:number,y:number)=>{const a=project(pt(x,y));outline.lineTo(a.x,a.y)}
 for(let i=0;i<4;i++)for(let j=0;j<48;j++){
  const t=j/48
  edgePoint(f.land.size*[t,1,1-t,0][i],1200*[0,t,1,1-t][i])
 }
 outline.closePath()
 const mask=new Path2D();mask.rect(0,0,w,h);mask.addPath(outline)
 ctx.save();ctx.clip(mask,'evenodd')
 ctx.fillStyle='#132927';ctx.fillRect(0,0,w,h)
 ctx.strokeStyle='#e7d7980f';ctx.lineWidth=1;ctx.beginPath()
 for(let x=0;x<w;x+=36){ctx.moveTo(x,0);ctx.lineTo(x,h)}
 for(let y=0;y<h;y+=36){ctx.moveTo(0,y);ctx.lineTo(w,y)}
 ctx.stroke();ctx.restore()
 ctx.strokeStyle='#dbbc7e';ctx.lineWidth=1.5;ctx.stroke(outline)
 const ppm=h/(2*Math.tan(f.camera.fov*Math.PI/360)*f.view.h)
 ctx.lineJoin='round'
 for(const u of s.units){
  if(u.n===0||u.mode==='gone')continue
  const b=footprint(u,f.land),p=project(b)
  const x=Math.max(5,b.w*ppm),y=Math.max(3,b.h*ppm),size=Math.hypot(x,y)+20
  hits.set(u.id,{...p,angle:u.angle,w:x,h:y})
  if(p.x< -size||p.x>w+size||p.y< -size||p.y>h+size)continue
  if(f.view.h<38&&! (u.id===track))continue
  const focus=u.id===track,pan=u.mode!=='ready'
  if(focus){
   const path=u.path.map(project),target=s.units[u.target]
   if(target)path.push(project(target))
   ctx.strokeStyle='#ffdf8d';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.beginPath()
   ctx.moveTo(p.x,p.y);for(const q of path)ctx.lineTo(q.x,q.y)
   ctx.stroke();ctx.setLineDash([])
  }
  ctx.save();ctx.translate(p.x,p.y);ctx.rotate(u.angle)
  ctx.strokeStyle=focus?'#fff':edge[u.side];ctx.lineWidth=focus?2.5:1.2
  ctx.fillStyle=pan?'#604e42':side[u.side]
  ctx.globalAlpha=pan?.48:Math.min(.94,Math.max(.15,f.view.h/460))
  if(f.view.h>=38)ctx.fillRect(-x,-y,x*2,y*2);ctx.globalAlpha=1
  if(pan)ctx.setLineDash([3,3])
  ctx.strokeRect(-x,-y,x*2,y*2)
  ctx.beginPath();ctx.moveTo(-3,-y);ctx.lineTo(0,-y-5);ctx.lineTo(3,-y);ctx.fill();ctx.stroke()
  ctx.restore()
  if(f.view.h>=38&&(focus||ppm>1.9)){
   ctx.font='bold 12px Arial';ctx.textAlign='center'
   const l=u.label+'  '+u.n,r=ctx.measureText(l).width*.5+6
   ctx.fillStyle=side[u.side];ctx.fillRect(p.x-r,p.y-10,r*2,19)
   ctx.fillStyle='#fff5db';ctx.fillText(l,p.x,p.y+4)
   ctx.fillStyle='#d7bd77';ctx.fillRect(p.x-r,p.y+9,r*2*Math.max(0,u.morale)/100,3)
  }
 }
 for(const r of s.runners){
  const p=project(r),a=project(r.destination)
  ctx.strokeStyle=edge[r.team];ctx.setLineDash([4,3]);ctx.lineWidth=1.5
  ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(a.x,a.y);ctx.stroke();ctx.setLineDash([])
  ctx.fillStyle=edge[r.team];ctx.beginPath();ctx.arc(p.x,p.y,4,0,Math.PI*2);ctx.fill()
 }
 s.chief.forEach((b,j)=>{
  if(f.view.h<42)return
  const p=project(b)
  if(j===0)hits.set(-2,{...p,angle:0,w:11,h:11})
  ctx.font='bold 23px Georgia';ctx.fillStyle=side[j];ctx.strokeStyle=edge[j];ctx.lineWidth=3
  const label=b.wounds<3?'★':'×'
  ctx.strokeText(label,p.x-10,p.y+8);ctx.fillText(label,p.x-10,p.y+8)
 })
}
