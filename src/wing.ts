import {cards,dist} from './plan.ts'
import type {Battle,Unit} from './sim.ts'

export type WingOrder={
 head:number,mark:number,intent:'line'|'screen'|'cover'|'flank'|'press',
 expires:number,ordered:number,via:'head'|'voice'|'sign'
}
const active=(u:Unit)=>u.n>0&&u.mode==='ready'
const leader=(u:Unit)=>active(u)&&u.head&&u.officer
// A wing can distribute its existing task between visible opponents. It
// cannot substitute a new task, route, or target for the commander-in-chief.
const assignable=(u:Unit)=>active(u)&&u.officer&&!u.personal&&u.target<0&&!u.last&&
 ['charge','fire','volley'].includes(u.task)
const linked=(b:Battle,h:Unit,u:Unit)=>h===u||dist(h,u)<150&&b.visible(h,u)
const range=(h:Unit)=>cards[h.type].mounted?320:260
function intent(h:Unit,allies:Unit[],foes:Unit[]):WingOrder['intent']{
 if(allies.some(a=>a.morale<35&&foes.some(f=>dist(a,f)<75)))return 'cover'
 if(cards[h.type].range>40)return 'screen'
 if(cards[h.type].mounted||h.g===5)return 'flank'
 return h.g===0||h.g===1?'line':'press'
}
function utility(u:Unit,f:Unit,tactic:WingOrder['intent'],weak:Unit[],reserved:number){
 const card=cards[u.type],target=cards[f.type],d=dist(u,f)
 const dx=f.x-u.x,dy=f.y-u.y
 const lateral=Math.abs(dx*Math.cos(u.angle)-dy*Math.sin(u.angle))
 // A sign to close ranks must not pull the entire wing onto a single file.
 // Keep the front in its own lanes and favour existing contacts.
 let v=-d-lateral*(tactic==='line'?.9:.2)-reserved*(tactic==='press'?16:48)
 if(u.wing?.mark===f.id)v+=12
 if(tactic==='flank')v+=target.range>40?55:target.mounted?-12:0
 if(tactic==='cover'&&weak.some(a=>dist(a,f)<65))v+=64
 if(tactic==='screen')v+=target.mounted?30:0
 if(card.range>40&&d>card.range)v-=55
 return v
}
export class Wings{
 // Deliberation runs once per wing, not per man. The only shared evidence
 // is what the officer can see. Neither scouts nor HUD reveal other enemies.
 plan(b:Battle){
  if(b.tick!==1&&b.tick%20!==0)return
  const units=b.s.units
  for(const u of units)if(u.wing&&(!assignable(u)||u.wing.expires<b.t||u.wing.ordered!==u.ordered))u.wing=undefined
  for(const h of units){
   if(!leader(h)||h.personal)continue
   const members=units.filter(a=>a.side===h.side&&a.g===h.g&&active(a)&&linked(b,h,a))
   const available=members.filter(assignable)
   if(!available.length)continue
   const seen=units.filter(f=>f.side!==h.side&&active(f)&&dist(h,f)<range(h)&&b.visible(h,f))
   if(!seen.length)continue
   const tactic=intent(h,members,seen),weak=members.filter(a=>a.morale<35)
   const reserved=new Map<number,number>()
   // Explicit orders and combat already in progress reserve their opponents.
   for(const a of members){
    const id=a.target>=0?a.target:b.t-a.combat<2?a.enemy:-1
    if(id>=0)reserved.set(id,(reserved.get(id)||0)+1)
   }
   for(const a of available){
    if(b.t-a.combat<2)continue
    let best=-Infinity,mark:Unit|undefined
    for(const f of seen){
     if(!b.visible(a,f))continue
     const score=utility(a,f,tactic,weak,reserved.get(f.id)||0)
     if(score>best){best=score;mark=f}
    }
    if(!mark)continue
    reserved.set(mark.id,(reserved.get(mark.id)||0)+1)
    const voice=dist(h,a)<(b.noisy(h)||b.noisy(a)?18:45)
    const via=h===a?'head':voice?'voice':'sign'
    const delay=via==='head'?0:voice?.65+dist(h,a)/340:1.75+dist(h,a)/150
    const order:WingOrder={head:h.id,mark:mark.id,intent:tactic,expires:b.t+delay+4.5,ordered:a.ordered,via}
    const serial=b.orders.get(a.id)
    const receive=()=>{
     if(!leader(h)||h.personal||!assignable(a)||!linked(b,h,a))return
     if(a.ordered!==order.ordered||serial!==b.orders.get(a.id))return
     if(via==='voice'&&dist(h,a)>(b.noisy(h)||b.noisy(a)?18:45))return
     const f=units[order.mark]
     if(active(f)&&b.visible(a,f)&&(!a.wing||a.wing.expires<order.expires))a.wing=order
    }
    if(delay)b.later(delay,receive)
    else receive()
   }
  }
 }
 focus(b:Battle,u:Unit,nearest:number){
  const cmd=u.wing
  if(!cmd)return nearest
  const h=b.s.units[cmd.head],mark=b.s.units[cmd.mark]
  if(!assignable(u)||u.ordered!==cmd.ordered||!leader(h)||h.personal||!active(mark)||
     cmd.expires<b.t||dist(u,mark)>range(h)+75||!b.visible(u,mark)){
   u.wing=undefined;return nearest
  }
  // Facing a local threat takes precedence over a remote assignment.
  const close=b.s.units[nearest]
  if(close&&(dist(u,close)<38||b.t-u.combat<2||dist(u,mark)>dist(u,close)+78))return nearest
  return mark.id
 }
}
