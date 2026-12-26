import {cards, clamp,pt, type Terrain,type Point} from './plan.ts'
import type {State,Unit} from './sim.ts'

// Nominal ranks used by guides, deployment and tactical targeting.
export const rowPitch=(u:Pick<Unit,'type'>)=>cards[u.type].mounted?3.5:1.2
export const fieldWidth=(u:Unit)=>Math.min(u.cols,u.n)*u.spacing
export const rows=(u:Unit)=>Math.ceil(u.n/u.cols)*rowPitch(u)
export function files(a:Pick<Unit,'x'|'y'|'cols'|'spacing'>,land:Pick<Terrain,'size'>){
 if(land.size===1200){
  if(Math.abs(a.y-900)<22&&Math.abs(a.x-610)<25)return Math.max(2,Math.floor(5/a.spacing))
  if(Math.abs(a.y-485)<17&&Math.min(Math.abs(a.x-405),Math.abs(a.x-705))<30)return Math.floor(21/a.spacing)
 }
 return a.cols
}
export function footprint(a:Unit,land:Terrain){
 const cols=Math.min(a.n,files(a,land))
 const w=cols*a.spacing*.5,d=Math.ceil(a.n/Math.max(1,cols))*rowPitch(a)*.5
 const c=Math.cos(a.angle),s=Math.sin(a.angle)
 // A wedge projects backwards from its apex.
 const back=a.stance==='wedge'?(cols-1)*.3075:0
 return {x:a.x-s*back,y:a.y-c*back,w,h:d+back,c,s,r:Math.hypot(w,d+back)}
}
export type Box=ReturnType<typeof footprint>
export function local(p:Point,b:Box){
 const dx=p.x-b.x,dy=p.y-b.y
 return pt(dx*b.c-dy*b.s,dy*b.c+dx*b.s)
}
export function distanceToLine(p:Point,b:Box){
 const q=local(p,b),x=Math.abs(q.x)-b.w,y=Math.abs(q.y)-b.h
 return Math.max(x,y)<=0?Math.max(x,y):Math.hypot(Math.max(x,0),Math.max(y,0))
}
// Minimum separating axis for two oriented ranks. The normal points from a to b.
export function separation(a:Box,b:Box){
 const dx=b.x-a.x,dy=b.y-a.y
 const along=Math.abs(a.s*b.s+a.c*b.c),across=Math.abs(a.s*b.c-a.c*b.s)
 let gap=-Infinity,x=0,y=0
 const test=(u:number,v:number,length:number)=>{
  const d=dx*u+dy*v,k=Math.abs(d)-length
  if(k>gap){gap=k;x=d>=0?u:-u;y=d>=0?v:-v}
 }
 test(a.s,a.c,a.h+along*b.h+across*b.w)
 test(a.c,-a.s,a.w+along*b.w+across*b.h)
 test(b.s,b.c,b.h+along*a.h+across*a.w)
 test(b.c,-b.s,b.w+along*a.w+across*a.h)
 return {x,y,gap}
}
export const onField=(a:Unit)=>a.n>0&&a.mode!=='gone'&&a.mode!=='lost'
// Do not trap a commander at an edge if a file turns into him. A path can
// always lead out of an overlap. Test every substep, even at 8x time.
export function passage(land:Terrain,s:State,from:Point,to:Point,mounted:boolean,side=0){
 const r=mounted?1.32:.36,open=s.gate>=1,margin=mounted?.54:.3
 const dx=to.x-from.x,dy=to.y-from.y
 const n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.36))
 let blocked=-1
 const p=pt(from.x,from.y)
 if(!dx&&!dy)return {...p,blocked}
 const boxes:{b:Box,id:number,friendly:boolean}[]=[]
 const bodies:{x:number,y:number,nx:number,ny:number,r:number,side:number}[]=[]
 if(s.people){
  // Match the worker's fixed IDs even after the ranks have closed up.
  // Stragglers can be well outside the projected rectangle.
  const people=s.people,pad=r+1.5
  const minX=Math.min(from.x,to.x)-pad,maxX=Math.max(from.x,to.x)+pad
  const minY=Math.min(from.y,to.y)-pad,maxY=Math.max(from.y,to.y)+pad
  let j=0
  for(const a of s.units){
   const end=j+12*a.max
   if(!onField(a)){j=end;continue}
   const horse=cards[a.type].mounted
   for(;j<end;j+=12){
    const x=people[j],y=people[j+1]
    if(x<minX||x>maxX||y<minY||y>maxY||!(people[j+7]>0))continue
    const yaw=people[j+2]
    bodies.push({x,y,nx:horse?Math.sin(yaw):0,ny:horse?Math.cos(yaw):0,r:r+(horse?.812:.447),side:a.side})
   }
  }
 }else for(const a of s.units){
  if(!onField(a)||Math.abs(a.x-p.x)>155||Math.abs(a.y-p.y)>155)continue
  const b=footprint(a,land)
  if(Math.hypot(p.x-b.x,p.y-b.y)>b.r+r+9)continue
  boxes.push({b,id:a.id,friendly:a.side===side})
 }
 for(let i=0;i<n;i++){
  const q=pt(p.x+dx/n,p.y+dy/n)
  for(const b of bodies){
   // Closest point on the moving horse's spine (a point for infantry).
   const t=clamp((q.x-b.x)*b.nx+(q.y-b.y)*b.ny,-.604,.604)
   const x=q.x-b.x-t*b.nx,y=q.y-b.y-t*b.ny
   if(x*x+y*y>=b.r*b.r)continue
   const u=clamp((p.x-b.x)*b.nx+(p.y-b.y)*b.ny,-.604,.604)
   const prev=Math.hypot(p.x-b.x-u*b.nx,p.y-b.y-u*b.ny)
   const next=Math.hypot(x,y)
   if(next>=prev)continue
   const k=Math.min(b.r,prev)/Math.max(.00001,next)-1
   if(next<.00001){q.x=p.x;q.y=p.y}
   else{q.x+=k*x;q.y+=k*y}
   blocked=Math.max(blocked,b.side===side?0:1)
  }
  for(const {b,id,friendly} of boxes){
   const prev=distanceToLine(p,b),next=distanceToLine(q,b)
   if(next>=r||next>=prev)continue
   const v=local(q,b)
   const ax=Math.abs(v.x)-b.w,ay=Math.abs(v.y)-b.h
   const w=Math.min(r,prev)
   const wide=ax>ay
   const nx=wide?b.c:b.s,ny=wide?-b.s:b.c
   const sign=(wide?v.x:v.y)<0?-1:1
   const depth=w-Math.max(ax,ay)
   q.x+=nx*depth*sign;q.y+=ny*depth*sign
   blocked=friendly?0:1
  }
  if(!land.wall(p,q,open,margin)){p.x=q.x;p.y=q.y}
  else if(!land.wall(p,pt(q.x,p.y),open,margin))p.x=q.x
  else if(!land.wall(p,pt(p.x,q.y),open,margin))p.y=q.y
 }
 return {x:clamp(p.x,2,land.size-2),y:clamp(p.y,2,1198),blocked}
}

// Mounting tests the space for the actual footfall among standing troops.
export function occupied(land:Terrain,s:State,at:Point,r:number){
 const p=s.people
 if(!p)return s.units.some(u=>onField(u)&&distanceToLine(at,footprint(u,land))<r)
 let j=0
 for(const u of s.units){
  const end=j+12*u.max,horse=cards[u.type].mounted
  if(!onField(u)){j=end;continue}
  for(;j<end;j+=12){
   const dx=at.x-p[j],dy=at.y-p[j+1]
   if(Math.abs(dx)>r+1.5||Math.abs(dy)>r+1.5||p[j+7]<=0)continue
   const sn=horse?Math.sin(p[j+2]):0,cs=horse?Math.cos(p[j+2]):0
   const along=clamp(dx*sn+dy*cs,-.604,.604)
   if(Math.hypot(dx-along*sn,dy-along*cs)<r+(horse?.812:.447))return true
  }
 }
 return false
}

// World x/z in the renderer corresponds to east/-north. Only test terrain
// height for bodies in the very narrow cone around the centre of the screen.
export function pickPeople(land:Terrain,s:State,
 origin:{x:number,y:number,z:number},ray:{x:number,y:number,z:number},range:number){
 const p=s.people!,flat=ray.x*ray.x+ray.z*ray.z
 let id=-1,j=0
 if(flat<1e-8)return {id,range}
 for(const u of s.units){
  const end=j+u.max*12
  if(!onField(u)){j=end;continue}
  const horse=cards[u.type].mounted
  for(;j<end;j+=12){
   if(p[j+7]<=0)continue
   const x=p[j]-origin.x,z=-p[j+1]-origin.z
   const t=(x*ray.x+z*ray.z)/flat
   if(t<.4||t>range+1.6)continue
   const dx=x-t*ray.x,dz=z-t*ray.z
   const slack=Math.min(.52,t*.002)
   const radius=(horse?.79:.50)+slack
   if(dx*dx+dz*dz>radius*radius)continue
   const near=Math.max(.31,t-Math.sqrt((radius*radius-dx*dx-dz*dz)/flat))
   if(near>=range)continue
   const h=origin.y+near*ray.y-land.z(p[j],p[j+1])
   if(h<-.08||h>(horse?2.89:1.9)+slack)continue
   id=u.id;range=near
  }
 }
 return {id,range}
}
