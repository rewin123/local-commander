import {report,drillSummary} from './locale.ts'
import {safe,callName,signalTask} from './signals.ts'
import {Battle} from './sim.ts'
import {type Plan,type Terrain,info,roman,actions,sig} from './plan.ts'

// Use the same formations, terrain probes, officer positions and relay rules
// as combat. Advance only the signal queue on an isolated, stationary army.
export function rehearse(plan:Plan,land:Terrain,sign:number){
 const drill=new Battle(plan,land)
 const arrivals=new Map<number,{sign:number,task:string,at:number}>()
 drill.pulse(0,sign,(u,k,task)=>arrivals.set(u.id,{sign:k,task:signalTask(u.type,task),at:drill.t}))
 while(drill.pending.length){
  const next=drill.pending.reduce((t,p)=>Math.min(t,p.when),Infinity)
  drill.s.time=Math.ceil((next-.00001)*10)/10
  drill.flush()
 }
 const units=drill.team(0)
 return {warning:drill.events.find(e=>e.kind==='warning')?.text,units:units.map(u=>({
   group:u.g,unit:u.type+(u.index+1),delivery:arrivals.get(u.id)
 }))}
}
export function rehearsalRows(p:Plan,z:Terrain,k:number){
 const {units,warning}=rehearse(p,z,k)
 if(warning)return '<p>'+safe(report(warning).replace(/\.$/,''))+'. Верни один пост к свите.</p>'
 const n=units.filter(u=>u.delivery).length
 const acting=units.filter(u=>u.delivery&&u.delivery.task!=='ignore').length
 const rows=p.groups.map((g,i)=>{
  if(!g.units.length)return ''
  const parts=units.filter(u=>u.group===i),byTask=new Map<string,string[]>(),times:number[]=[]
  for(const u of parts){
   const d=u.delivery
   if(d)times.push(d.at)
   const task=d?safe(callName(p,d.sign))+' · '+(d.task==='ignore'?'Пропустят по плану':actions[d.task]):'Нет связи'
   byTask.set(task,[...(byTask.get(task)||[]),u.unit])
  }
  const lines=[...byTask].map(([task,ids])=>'<em>'+(ids.length===parts.length?'':ids.join(', ')+' · ')+task+'</em>').join('')
  const lo=Math.min(...times),hi=Math.max(...times)
  return '<div class="slot"><span>'+(roman[i]||'')+' '+(info[p.side].names[i]||'Свободные')+lines+'</span><b>'+(times.length?lo.toFixed(1)+(lo===hi?'':'–'+hi.toFixed(1))+' с':'—')+'</b></div>'
 }).join('')
 return '<p>'+drillSummary(n,units.length,acting)+'</p>'+rows
}
