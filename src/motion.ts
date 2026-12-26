import {lookup} from './history.ts'
import {blend} from './tape.ts'
import type {State} from './sim.ts'
import {clamp,cards} from './plan.ts'

// The worker emits at ~10 Hz, commands can publish a duplicate tick and
// rendering has its own clock. Carry fractional time across packets. Keeping
// a third snapshot absorbs the normal 90/120 ms delivery cadence at 1x.
export class LiveMotion{
 private time=0
 private rate=1
 private scale=0
 private elapsed=0
 private start=0
 // Match measured throughput under load. A requested 8x frame rate may
 // exceed what the device can simulate, especially in a dense engagement.
 pace(dt:number,scale:number){
  const now=this.frames.at(-1)!.time
  if(scale!==this.scale){
   this.scale=this.rate=scale;this.elapsed=0;this.start=now
  }
  this.elapsed+=dt
  if(this.elapsed>=.45){
   const observed=(now-this.start)/this.elapsed
   if(observed>0&&scale>1)this.rate+=.6*(Math.min(observed,scale)-this.rate)
   this.elapsed=0;this.start=now
  }
  return this.rate
 }
 private frames:State[]=[]
 push(s:State,initial=false){
  const q=this.frames
  if(initial){q.length=0;this.time=s.time;this.scale=0}
  if(q.at(-1)?.time===s.time)q.pop()
  q.push(s)
  if(q.length>3)q.shift()
 }
 sample(dt:number,scale:number){
  const q=this.frames,end=q.at(-1)!
  if(q.length===1)return end
  const gap=end.time-this.time
  const delay=.09+.03*scale
  const rate=clamp(1+(gap-delay)*.9,.94,1.10)
  this.time=clamp(this.time+dt*scale*rate,q[0].time,end.time)
  const a=q.length===3&&this.time<q[1].time?q[0]:q[q.length-2]
  const b=a===q[0]?q[1]:end
  if(this.time<=a.time)return a
  if(this.time>=b.time)return b
  const s=lookup([a,b],this.time),span=b.time-a.time
  if(a.people&&b.people)s.people=blend(a.people,b.people,(this.time-a.time)/span,span)
  return s
 }
}

// Track the occupied ground. The guide may be metres away on a hard turn.
export function occupiedCentre(s:State,id:number){
 const u=s.units[id],p=s.people
 if(!p)return u
 let start=0,x=0,y=0,count=0
 for(let k=0;k<id;k++)start+=s.units[k].max
 for(let i=12*start;i<12*(start+u.max);i+=12)if(p[i+7]>0){x+=p[i];y+=p[i+1];count++}
 return count?{x:x/count,y:y/count}:u
}
export function drillView(s:State,id:number,close:boolean){
 const {x,y}=occupiedCentre(s,id)
 const horse=cards[s.units[id].type].mounted
 if(close)return horse?{x:x-25,y:y+7,h:2.52,pitch:-.127,yaw:1.86}:{x:x-19,y:y+6,h:2.08,pitch:-.111,yaw:1.92}
 if(!horse)return {x:x+4,y:y+17,h:26,pitch:-1.137,yaw:-2.91}
 return {x:x+5,y:y+32,h:36,pitch:-.96,yaw:-2.959}
}

// Prefer the same person on every seek. Use a fixed order of real IDs,
// independent of changing file counts or the guide's distance to the edge.
export function participant(s:State,id:number,h:number){
 const u=s.units[id],p=s.people
 if(p){
  let base=0
  for(let k=0;k<id;k++)base+=s.units[k].max
  const first=Math.min(8,u.max-1)
  for(let k=0;k<u.max;k++){
   const j=12*(base+(first+k)%u.max)
   if(p[j+7]<=0)continue
   const yaw=p[j+2]
   return {actor:j/12,x:p[j]+.13*Math.sin(yaw),y:p[j+1]+.13*Math.cos(yaw),yaw,h,pitch:-.08}
  }
 }
 return {x:u.x,y:u.y,h,pitch:-.08,yaw:u.angle}
}
