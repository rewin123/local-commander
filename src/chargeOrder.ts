import {cards,clamp} from './plan.ts'
import type {State,Unit} from './sim.ts'
import {rows,fieldWidth} from './formation.ts'

// Distance from the leading file to an opposing front projected onto the
// rider's axis. Width matters: a passing column off the flank is no target.
export function chargeOrder(out:Float32Array,s:State,a:Unit){
 out.fill(0)
 if(!cards[a.type].mounted||!a.n||a.mode!=='ready')return
 const sn=Math.sin(a.angle),cs=Math.cos(a.angle),extent=(rows(a)-3.5)*.5
 const width=fieldWidth(a)*.5
 let gap=64
 for(const b of s.units){
  if(a.side===b.side||!b.n||b.mode==='gone'||b.mode==='lost')continue
  const dx=b.x-a.x,dy=b.y-a.y,along=dx*sn+dy*cs
  if(along<0)continue
  const c=Math.abs(Math.cos(b.angle-a.angle)),d=Math.abs(Math.sin(b.angle-a.angle))
  const w=fieldWidth(b)*.5,h=rows(b)*.5
  const miss=Math.max(0,Math.abs(dx*cs-dy*sn)-width-c*w-d*h)
  if(miss>6)continue
  gap=Math.min(gap,Math.max(0,along-extent-c*h-d*w)+miss*3)
 }
 const advance=a.task==='charge'||a.task==='flank'||a.speed>3.1
 const u=clamp(advance?(31-gap)/16:(14-gap)/9,0,1)
 out[0]=u*u*(3-2*u)
 out[1]=gap
 out[2]=a.x*sn+a.y*cs+extent
 out[3]=a.angle
}
