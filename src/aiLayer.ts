import {dist,actions} from './plan.ts'
import type {DebugView} from './debugView.ts'
const roles={press:'Натиск',line:'Линия',screen:'Заслон',flank:'Обход',cover:'Прикрытие'}
export function draw(d:DebugView){
 const {s,view}=d
 const live=s.units.filter(u=>u.n&&u.mode!=='gone')
 let assigned=0,commands=0
 const labels:{x:number,y:number,show:()=>void}[]=[]
 const byDistance=live.sort((a,b)=>dist(a,view)-dist(b,view))
 for(const u of byDistance){
  const h=live.find(a=>a.side===u.side&&a.g===u.g&&a.officer&&a.head&&a.mode==='ready')
  const wing=u.wing,active=h&&wing&&wing.ordered===u.ordered&&wing.expires>s.time&&u.officer&&u.mode==='ready'&&u.target<0&&!u.personal
  if(u===h)commands++
  if(active)assigned++
  const tint=u.side?'#ff8b79':'#75e4ff'
  if(h&&u!==h&&dist(u,h)<150&&d.land.clear(h,u,1.65,1.65,s.gate>=1))
   d.line(h,u,active?tint:u.side?'#ff8b7966':'#75e4ff66',3,active?2:1)
  const target=s.units[active?wing.mark:u.target]
  if(target?.n&&target.mode!=='gone'&&d.land.clear(u,target,1.65,1.65,s.gate>=1)){
   const tint=active?'#ffe571':'#ffffff'
   // Draw a partial bearing even if the destination falls outside the frustum.
   const n=Math.max(1,Math.ceil(dist(u,target)/12))
   let a={x:u.x,y:u.y}
   for(let j=1;j<=n;j++){
    const q={x:u.x+(target.x-u.x)*j/n,y:u.y+(target.y-u.y)*j/n}
    d.line(a,q,tint,2.2,1.8);a=q
   }
   const v=3.5/Math.max(1,dist(u,target)),x=(target.x-u.x)*v,y=(target.y-u.y)*v
   for(const k of [-.5,.5])d.line(target,{x:target.x-x-k*y,y:target.y-y+k*x},tint,2.2,2.3)
  }
  const p=d.project(u.x,u.y,3.8)
  if(!p||labels.length>=12||labels.some(q=>Math.abs(p.x-q.x)<202&&Math.abs(p.y-q.y)<28))continue
  const title=active?roles[wing.intent]+' → '+target.label:u.personal?'Лично':!h?'Без командира':actions[u.task]||u.task
  labels.push({...p,show:()=>d.text(u,(u===h?'◆ ':'')+u.label+' · '+title,active?'#ffec92':tint,3.8)})
 }
 for(const label of labels)label.show()
 d.stat('Командиров '+commands+'  ·  местных целей '+assigned)
}
