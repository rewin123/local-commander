import type {Field} from './field.ts'
import type {State} from './sim.ts'
import {clamp} from './plan.ts'

// The two filmed deployments share coordinates and permanent actor IDs.
// These cameras only belong to the drill. No overhead view during play.
export function chargeView(s:State,view:string,wall:boolean){
 const t=s.time
 if(view==='sky')return {x:495,y:791,h:22.5,yaw:0,pitch:-1.42}
 if(view==='close')return {x:487.2,y:792.56,h:3.02,yaw:.953,pitch:-.46}
 if(view==='rank')return {x:492.7,y:795.55,h:2.86,yaw:-2.68,pitch:-.51}
 if(view==='fallen')return {x:510.5,y:796.75,h:3.11,yaw:-1.79,pitch:-.79}
 if(view==='edge')return {x:478.9,y:794.5,h:2.78,yaw:1.63,pitch:-.255}
 const ride=view==='rider',p=s.people!,i=(ride?(wall?4:13):131)*12
 const down=p[i+7]<=0,fallen=down||p[i+9]===6
 const progress=clamp((t-5.8)/1.52,0,1)
 const yaw=p[i+2],base=ride?0:Math.PI
 const distance=ride?.41:.14
 const pitch=ride?-.256-.157*progress*progress*(3-2*progress):.05
 const eye=ride?2.23:1.65
 const drop=fallen?clamp(p[i+10]*(ride?1.13:1.76),0,1)*clamp((down?2:4.2-p[i+10])*.91,0,1):0
 // A falling mount rolls onto its right shoulder. Clear the neck before
 // descending from the saddle so that the eye stays outside the mesh.
 const slip=ride&&down?clamp(p[i+10]/.43,0,1):0
 const side=-.79*slip*slip*(3-2*slip)
 return {actor:i/12,x:p[i]+distance*Math.sin(yaw)+side*Math.cos(yaw),y:p[i+1]+distance*Math.cos(yaw)-side*Math.sin(yaw),
  yaw:base+Math.atan2(Math.sin(yaw-base),Math.cos(yaw-base))*(ride?.74:.39),
  h:eye-(eye-.46)*(ride?drop*drop*(3-2*drop):drop),pitch:pitch+(.1-pitch)*drop}
}

// Only the current state counts. A recovered soldier loses his marker,
// a later sword casualty never becomes a charge casualty by mistake.
export function chargeMarks(canvas:HTMLCanvasElement,s:State,f:Field){
 const w=innerWidth,h=innerHeight
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 const c=canvas.getContext('2d')!,p=s.people
 c.clearRect(0,0,w,h)
 if(!p)return
 const v=f.camera.position.clone(),cold='#76edff',warm='#ffbd50'
 let horses=0,men=0
 for(let i=0;i<p.length;i+=12){
  const k=p[i+9]
  if(k!==6&&k!==7&&k!==8)continue
  if(k===7)horses++;else men++
  const x=p[i],y=p[i+1],age=p[i+10]
  v.set(x,f.land.z(x,y)+.36,-y).project(f.camera)
  if(v.z>1||v.z< -1)continue
  c.beginPath()
  c.arc((1+v.x)*w/2,(1-v.y)*h/2,h/1080*((k===7?37:21)+8*Math.exp(-7*Math.max(0,age))),0,2*Math.PI)
  c.strokeStyle='#120e0aaa';c.lineWidth=Math.max(3,7*h/1080);c.stroke()
  c.strokeStyle=k===7?warm:cold;c.lineWidth=Math.max(1.6,3.7*h/1080);c.stroke()
 }
 c.font='600 14px system-ui'
 const lines:[string,string][]=[['Пехота на земле'+'   '+men,cold],['Кони на земле'+'   '+horses,warm]]
 c.fillStyle='#061413db'
 c.fillRect(18,18,24+Math.ceil(Math.max(...lines.map(([s])=>c.measureText(s).width))),58)
 lines.forEach(([text,color],i)=>{c.fillStyle=color;c.fillText(text,30,41+i*22)})
}
