import {clamp,dist,pt,type Point,type Terrain} from './plan.ts'
import type {Body,State} from './sim.ts'
import {distanceToLine,footprint,local,onField,type Box} from './formation.ts'

export type Escort=Point&{yaw:number,speed:number,travel:number,fight:boolean,down?:number}
export const HORN=12, RUNNERS=13, STANDARD=16
const wrap=(t:number)=>Math.atan2(Math.sin(t),Math.cos(t))
const shape=[[2.05,1.3],[2.43,-.55],[2.7,-2.32],[1.23,-3.5],[3.55,3.35],[4.32,-1.7]]
const offset=(i:number)=>{
 if(i===HORN)return [1.32,-1.68]
 if(i===STANDARD)return [-1.32,-1.86]
 if(i>=RUNNERS)return [(i-14)*2.21,-6.5]
 const [x,y]=shape[i>>1]
 return [i%2?x:-x,y]
}
function desired(b:Body,i:number){
 const a=b.heading??b.yaw,s=Math.sin(a),c=Math.cos(a),[x,y]=offset(i)
 return {x:b.x+x*c+y*s,y:b.y-x*s+y*c,yaw:a}
}
export function formEscort(b:Body){
 return Array.from({length:17},(_,i):Escort=>({...desired(b,i),speed:0,travel:0,fight:false}))
}
export function retired(s:State,team:number,i:number){
 return i>=RUNNERS&&i<STANDARD&&(s.absent.includes(i-RUNNERS+team*3)||s.runners.some(r=>r.team===team&&r.id===i-RUNNERS)) ||
  i===STANDARD&&!s.posts[team].some(p=>p.attach===-1)
}
// These people have world positions. Turning one's head cannot rotate a ring
// of soldiers instantaneously, nor can a man on foot keep up with a gallop.
export function follow(s:State,team:number,terrain:Terrain){
 const b=s.chief[team],party=s.escorts![team],open=s.gate>=1
 const near:{box:Box,hostile:boolean}[]=[]
 for(const u of s.units){
  if(!onField(u))continue
  const box=footprint(u,terrain)
  if(dist(box,b)>box.r+22&&!party.some(p=>dist(p,box)<box.r+8))continue
  near.push({box,hostile:!!(u.side!==team&&u.mode==='ready')})
 }
 const skipped=party.map((p,i)=>p.down!==undefined||retired(s,team,i))
 for(let i=0;i<party.length;i++){
  if(skipped[i])continue
  const p=party[i],to=desired(b,i),ride=i>=RUNNERS&&i<STANDARD
  const guard=i<10
  let threat:Box|undefined,closest=Infinity
  if(guard)for(const {box,hostile} of near){
   if(!hostile||distanceToLine(b,box)>7)continue
   const d=distanceToLine(p,box)
   if(d<closest&&d<9&&!terrain.wall(p,box,open)){closest=d;threat=box}
  }
  if(threat){
   const q=local(b,threat)
   const z=offset(i)
   const x=clamp(q.x+z[0]*.78,-threat.w,threat.w),y=clamp(q.y+z[1]*.78,-threat.h,threat.h)
   const ax=Math.abs(q.x)-threat.w>Math.abs(q.y)-threat.h
   const side=ax?Math.sign(q.x)*(threat.w+.69):x,fwd=ax?y:Math.sign(q.y)*(threat.h+.69)
   to.x=threat.x+side*threat.c+fwd*threat.s;to.y=threat.y-side*threat.s+fwd*threat.c
   to.yaw=Math.atan2(threat.x-p.x,threat.y-p.y)
  }
  p.fight=closest<1.22
  if(terrain.size===1200&&(p.y-901)*(to.y-901)<0&&open){
   to.x=610
   if(Math.abs(p.x-610)>2.1)to.y=p.y<901?897:906
  }
  let x=to.x,y=to.y
  // At a gallop the foot escort drops back. Couriers overtake on the outside
  // instead of trying to ride through the backs of the men ahead of them.
  if(ride&&dist(p,b)>9){
   const f=Math.sin(to.yaw),c=Math.cos(to.yaw)
   const blocked=party.slice(0,HORN+1).some((q,j)=>{
    if(skipped[j])return false
    const u=q.x-p.x,v=q.y-p.y,z=u*f+v*c
    return z>-.5&&z<10&&Math.abs(u*c-v*f)<2.6
   })
   if(blocked){
    const shift=(i===RUNNERS?-6.65:i===RUNNERS+1?6.65:9.1)
    x=b.x+c*shift-f*6.5;y=b.y-f*shift-c*6.5
    const along=(x-p.x)*f+(y-p.y)*c
    const aim=Math.abs((x-p.x)*c-(y-p.y)*f)>2?3.1:7
    if(along>aim){x-=f*(along-aim);y-=c*(along-aim)}
   }
  }
  // Go around friendly ranks on the near side of a corner, without cutting through.
  for(const {box} of near){
   const q=local(p,box),t=local({x,y},box)
   if(Math.abs(q.x)>box.w+1.6||Math.abs(q.y)>box.h+1.6)continue
   if(Math.abs(q.x)<box.w+.5&&Math.abs(q.y)>=box.h&&q.y*t.y<0&&Math.abs(t.y)>box.h){
    const l=(q.x+t.x>0?1:-1)*(box.w+1.45)
    x=box.x+l*box.c+q.y*box.s;y=box.y-l*box.s+q.y*box.c
   }
  }
  const gap=Math.hypot(x-p.x,y-p.y),run=ride?9.3:guard?4.7:4.15
  const want=gap<.24?0:Math.min(run,gap*1.83)
  const speed=p.speed+clamp(want-p.speed,-1.8,.72)
  const step=Math.min(1,speed*.1/Math.max(.001,gap))
  const next=pt(p.x+(x-p.x)*step,p.y+(y-p.y)*step)
  const avoid=(a:Point,r:number)=>{
   const d=dist(a,next)
   if(d<r&&d>.0001){
    const push=(r-d)/d
    next.x+=(next.x-a.x)*push;next.y+=(next.y-a.y)*push
   }
  }
  avoid(b,ride?2.45:b.mounted?1.57:1.04)
  if(b.steed)avoid(b.steed,ride?2.5:1.45)
  for(let k=0;k<party.length;k++)if(k!==i&&!skipped[k]){
   const horse=k>=RUNNERS&&k<STANDARD
   avoid(party[k],ride&&horse?1.92:ride||horse?1.55:.88)
  }
  for(const {box} of near){
   const q=local(next,box),ax=Math.abs(q.x)-box.w,ay=Math.abs(q.y)-box.h
   const margin=ride?1.3:.49
   if(Math.max(ax,ay)>=margin)continue
   const across=ax>ay,d=(margin-Math.max(ax,ay))*((across?q.x:q.y)<0?-1:1)
   next.x+=d*(across?box.c:box.s);next.y+=d*(across?-box.s:box.c)
  }
  const max=run*.1,move=dist(p,next)
  const scale=move>max?max/move:1
  next.x=clamp(p.x+(next.x-p.x)*scale,.6,terrain.size-.6)
  next.y=clamp(p.y+(next.y-p.y)*scale,.6,1199.4)
  if(terrain.wall(p,next,open,ride?.54:.32)){next.y=p.y;if(terrain.wall(p,next,open,.32))next.x=p.x}
  const moved=dist(p,next)
  const heading=moved>.03&&!p.fight?Math.atan2(next.x-p.x,next.y-p.y):to.yaw
  p.yaw+=clamp(wrap(heading-p.yaw),ride?-.23:-.47,ride?.23:.47)
  p.speed=moved*10;p.travel+=moved;p.x=next.x;p.y=next.y
 }
}
