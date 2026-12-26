import {Vector3} from 'three'
import {clamp,clock} from './plan.ts'
import type {State} from './sim.ts'
import type {Field} from './field.ts'
import type {DebugView} from './debugView.ts'
import {draw as grid} from './gridLayer.ts'
import {draw as physics} from './physicsLayer.ts'
import {draw as nav} from './navLayer.ts'
import {draw as melee} from './meleeLayer.ts'
import {draw as ai} from './aiLayer.ts'
import {WearLayer} from './wearLayer.ts'
const layers=[grid,physics,melee,nav,ai],names=['Сетка','Давление','Поединки','Пути','Приказы','Трава']
export class Inspect{
 private grass?:WearLayer
 canvas=document.createElement('canvas')
 active=false;fly=false;auto=false;mask=0;focus=-1
 cam={x:0,y:0,yaw:0,pitch:-.36,h:8}
 constructor(){
  this.canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none'
  this.canvas.hidden=true;document.body.append(this.canvas)
 }
 reset(){
  this.grass=undefined
  this.active=this.fly=this.auto=false;this.canvas.hidden=true;this.mask=0;this.focus=-1
  document.body.classList.remove('flying','cleanView')
 }
 detach(f:Field){
  document.body.classList.remove('cleanView');this.fly=!this.fly;this.active=true
  if(this.fly)this.cam={...f.view,h:Math.min(180,f.view.h+2)}
  else this.auto=false
  document.body.classList.toggle('flying',this.fly)
 }
 next(s:State){
  // Sort active contacts by the number of people actually fighting nearby.
  const p=s.people
  if(!p)return
  let k=0
  const groups=s.units.map(u=>{
   let x=0,y=0,n=0
   for(let j=0;j<u.max;j++,k+=12)if(p[k+7]>0&&p[k+8]>=0){
    x+=p[k];y+=p[k+1];n++
   }
   return {u,x:x/Math.max(1,n),y:y/Math.max(1,n),n}
  })
  let items=groups.filter(v=>v.n&&!v.u.side)
  if(!items.length)items=groups.filter(v=>v.u.n&&v.u.mode==='ready'&&!v.u.side).map(v=>({...v,x:v.u.x,y:v.u.y}))
  const v=items.find(a=>a.u.id>this.focus)||items[0]
  if(!v)return
  this.focus=v.u.id
  const a=v.u.angle
  this.cam={x:v.x+Math.cos(a)*11,y:v.y-Math.sin(a)*11,h:9,yaw:a-Math.PI/2,pitch:-.65}
 }
 move(dt:number,keys:Set<string>,f:Field){
  const k=(key:string)=>Number(keys.has(key))
  const v=this.cam
  v.yaw+=(k('ArrowRight')-k('ArrowLeft'))*1.52*dt
  v.pitch=clamp(v.pitch+(k('ArrowUp')-k('ArrowDown'))*dt,-Math.PI/2,1.48)
  const speed=(k('ShiftLeft')||k('ShiftRight')?6:1)*(5+v.h*.68)*dt
  const forward=(k('KeyW')-k('KeyS'))*speed,side=(k('KeyD')-k('KeyA'))*speed
  const c=Math.cos(v.yaw),r=Math.sin(v.yaw)
  v.x=clamp(v.x+r*forward+c*side,1,f.land.size-1)
  v.y=clamp(v.y+c*forward-r*side,1,1199)
  v.h=clamp(v.h+(k('KeyE')-k('KeyQ'))*speed,.55,1150)
 }
 paint(s:State,f:Field,replay:boolean,rate:number){
  const cv=this.canvas
  cv.hidden=!this.active
  if(!this.active)return
  const w=innerWidth,h=innerHeight
  if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
  const ctx=cv.getContext('2d')!,v=new Vector3()
  ctx.clearRect(0,0,w,h)
  const project=(x:number,y:number,height=0,margin=1)=>{
   v.set(x,f.land.z(x,y)+height,-y).project(f.camera)
   if(Math.abs(v.x)>margin||Math.abs(v.y)>margin||Math.abs(v.z)>1)return null
   return {x:(1+v.x)*w*.5,y:(1-v.y)*h*.5}
  }
  const lines:string[]=[]
  const d:DebugView={ctx,view:f.view,s,land:f.land,project,
   line:(a,b,color,height=.12,width=1)=>{
    const p=project(a.x,a.y,height),q=project(b.x,b.y,height)
    if(!p||!q)return
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke()
   },
   text:(a,label,color,height=2.4)=>{
    const p=project(a.x,a.y,height)
    if(!p)return
    ctx.save();ctx.font='bold 12px Arial';ctx.textAlign='center'
    const size=ctx.measureText(label).width+14
    ctx.fillStyle='#061718de';ctx.fillRect(p.x-size/2,p.y-13,size,19)
    ctx.fillStyle=color;ctx.fillText(label,p.x,p.y);ctx.restore()
   },
   stat:t=>lines.push(t)
  }
  ctx.save()
  let right=w,bottom=h
  if(replay&&!document.body.classList.contains('cleanView')){
   if(!this.fly)right=document.querySelector('.analysis')?.getBoundingClientRect().left??w
   bottom=document.querySelector('.strip')?.getBoundingClientRect().top??h
   ctx.beginPath();ctx.rect(0,0,right,bottom);ctx.clip()
  }
  if(this.mask&32){
   this.grass??=new WearLayer()
   // Allow offscreen corners so the canvas clips a partial ground cell at
   // the viewport edge instead of losing the entire cell under the camera.
   this.grass.draw({...d,project:(x,y,h)=>project(x,y,h,3)},f.sward?.wear,right,bottom,replay)
  }
  layers.forEach((draw,i)=>{if(this.mask&(1<<i)){ctx.save();draw(d);ctx.restore()}})
  ctx.restore()
  ctx.save()
  const scale=Math.min(1,(right-28)/647);ctx.translate(14,14);ctx.scale(scale,scale)
  ctx.fillStyle='#08191bf0';ctx.fillRect(0,0,647,80+lines.length*19)
  ctx.fillStyle='#70dcc6';ctx.fillRect(0,0,3,80+lines.length*19)
  ctx.font='bold 13px Arial'
  ctx.fillText((replay?'ПОВТОР':'БОЙ')+'    '+clock(s.time)+'    '+rate+'×     /     '+(this.fly?'СВОБОДНАЯ КАМЕРА':'НАБЛЮДЕНИЕ')+(this.auto?'    ·    АВТО':'')+'    /    '+Math.round(f.view.h)+' м',14,21)
  ctx.fillStyle='#bed2cf';ctx.fillText('F2   слои     F3   камера',472,21)
  names.forEach((name,i)=>{
   const on=this.mask&(1<<i),x=14+i*104
   ctx.fillStyle=on?'#f0ca85':'#203536';ctx.fillRect(x,31,99,23)
   ctx.fillStyle=on?'#102122':'#d7e4df';ctx.fillText(i+1+'   '+name,x+8,47,83)
  })
  ctx.font='13px Arial';ctx.fillStyle='#ede8d5'
  lines.forEach((l,i)=>ctx.fillText(l,14,72+i*19,613))
  ctx.fillStyle='#b4c5c3';ctx.font='12px Arial'
  ctx.fillText(this.fly?'WASD   полёт     Q/E   высота     Shift   ускорение     G   к схватке     0   очистить'+(replay?'     H   шкала':'     F4   автоприказы'):'1–6   переключить слои     0   очистить     F3   отцепиться     F2   скрыть',14,71+lines.length*19)
  ctx.restore()
 }
}
