import type {DebugView} from './debugView.ts'

export interface WearData{
 pixels:Uint8Array
 count:number
 time?:number
 at(x:number,y:number):number
}

const depth=1200,block=8

// Keep even a single dark track in a coarse cell. Whole-field work is a
// linear read of bytes, done only while layer 6 is on. No per-metre objects.
export function poolWear(src:Uint8Array,width:number,step:number,dst:Uint8Array){
 const cols=width/step
 dst.fill(0)
 for(let row=0;row<src.length;row+=width){
  const j=Math.floor(row/width/step)*cols
  for(let x=0;x<width;x++){
   const value=src[row+x]
   if(value){
    const k=j+Math.floor(x/step)
    if(value>dst[k])dst[k]=value
   }
  }
 }
}

// Untouched ground, slight contact, half-flattened and fully flattened.
const colours=Array.from({length:256},(_,i)=>{
 const t=i<=128?i/128:(i-128)/127
 const a=i<=128?[61,213,183]:[255,203,87],b=i<=128?[255,203,87]:[255,81,57]
 const rgb=i?a.map((c,k)=>Math.round(c+(b[k]-c)*t)):[25,61,61]
 return {rgb,css:'rgb('+rgb.join(',')+')'}
})

export class WearLayer{
 private pixels?:Uint8Array
 private lastTime=-Infinity
 private lastCount=-1
 private map=document.createElement('canvas')
 private pen=this.map.getContext('2d')!
 private image?:ImageData
 private medium=new Uint8Array(0)
 private far=new Uint8Array(0)

 private refresh(data:WearData,width:number,time:number){
  const cols=width/block,rows=depth/block
  if(this.map.width!==cols||!this.image){
   this.map.width=cols;this.map.height=rows
   this.image=this.pen.createImageData(cols,rows)
   this.medium=new Uint8Array(cols*rows)
   this.far=new Uint8Array(cols*rows/25)
  }else if(this.pixels===data.pixels&&time===this.lastTime&&data.count===this.lastCount)return
  this.pixels=data.pixels
  this.lastCount=data.count;this.lastTime=time
  poolWear(data.pixels,width,block,this.medium)
  poolWear(this.medium,cols,5,this.far)
  const bytes=this.image.data
  // Simulation y increases northward, canvas y increases downward.
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const rgb=colours[this.medium[x+y*cols]].rgb
   const i=(x+(rows-1-y)*cols)*4
   bytes[i]=rgb[0];bytes[i+1]=rgb[1];bytes[i+2]=rgb[2];bytes[i+3]=255
  }
  this.pen.putImageData(this.image,0,0)
 }

 draw(d:DebugView,data:WearData|undefined,right:number,bottom:number,replay:boolean){
  const {s,land,view,ctx}=d,width=land.size
  if(replay&&!s.people?.length)return d.stat('У старого повтора нет индивидуальной траектории')
  if(!data||data.pixels.length!==width*depth)return d.stat('Нет данных о вытаптывании')
  // Use the tape sample time. Neither camera movement nor interpolation
  // between samples changes the field. A seek must update immediately.
  this.refresh(data,width,data.time??s.time)
  const step=view.h<48?1:view.h<265?block:block*5
  const cells=step===1?data.pixels:step===block?this.medium:this.far
  const range=Math.min(12*step,view.h/Math.tan(Math.max(.18,-view.pitch)))
  const cx=Math.floor((view.x+Math.sin(view.yaw)*range)/step)
  const cy=Math.floor((view.y+Math.cos(view.yaw)*range)/step)
  // The full 40 m grid fits in 40 × 30 cells on either battlefield.
  const whole=step>block
  const x0=whole?0:Math.max(0,cx-14),x1=whole?width/step:Math.min(width/step,cx+15)
  const y0=whole?0:Math.max(0,cy-14),y1=whole?depth/step:Math.min(depth/step,cy+15)
  const pct=Math.round(data.at(view.x,view.y)*100)
  d.stat('Трава 1 × 1 м  ·  затронуто '+data.count.toLocaleString('ru-RU')+' м²  ·  под камерой '+pct+'%'+
   (step>1?'  ·  максимум '+step+' × '+step+' м':''))
  // Only project a bounded grid around the camera's line of sight. Share
  // corners between neighbouring tiles, including on uneven terrain.
  const corners:ReturnType<DebugView['project']>[]=[]
  const stride=x1-x0+1
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)corners.push(d.project(x*step,y*step,.06))
  ctx.save()
  ctx.strokeStyle='#b9ffff4d';ctx.lineWidth=.65
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const k=x-x0+(y-y0)*stride
   const a=corners[k],b=corners[k+1],c=corners[k+1+stride],e=corners[k+stride]
   if(!a||!b||!c||!e)continue
   const q=cells[x+y*(width/step)]
   ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.lineTo(e.x,e.y);ctx.closePath()
   if(q){
    ctx.globalAlpha=whole?.21+.2*q/255:.31+.34*q/255;ctx.fillStyle=colours[q].css;ctx.fill()
    ctx.globalAlpha=1
   }
   ctx.stroke()
  }
  ctx.restore()

  // Fit inside the available replay area, clear of the event list and timeline.
  const w=Math.min(224,right-46,(bottom-188)*width/depth)
  if(w<122)return
  const h=w*depth/width
  ctx.save();ctx.translate(right-w-22,bottom-h-52)
  ctx.fillStyle='#061718f5';ctx.fillRect(-8,-25,w+16,h+64)
  ctx.font='12px Arial';ctx.fillStyle='#edf6ee';ctx.textAlign='left'
  ctx.fillText('Карта  ·  максимум 8 × 8 м',0,-8,w)
  ctx.imageSmoothingEnabled=false;ctx.drawImage(this.map,0,0,w,h)
  ctx.strokeStyle='#9acbc773';ctx.lineWidth=1;ctx.strokeRect(0,0,w,h)
  const scale=w/width
  if(!whole){
   ctx.strokeStyle='#ffffffa8'
   ctx.strokeRect(x0*step*scale,h-y1*step*scale,(x1-x0)*step*scale,(y1-y0)*step*scale)
  }
  ctx.save();ctx.translate(view.x*scale,h-view.y*scale);ctx.rotate(view.yaw)
  ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(5,5);ctx.lineTo(0,3);ctx.lineTo(-5,5);ctx.closePath()
  ctx.lineWidth=2;ctx.strokeStyle='#091e26';ctx.stroke();ctx.fillStyle='#fff';ctx.fill()
  ctx.restore()
  const ramp=ctx.createLinearGradient(0,0,w,0)
  for(const n of [0,1,128,255])ramp.addColorStop(n/255,colours[n].css)
  ctx.fillStyle=ramp;ctx.fillRect(0,h+7,w,6)
  ctx.font='12px Arial';ctx.fillStyle='#edf6ee';ctx.textAlign='left'
  ctx.fillText('Свежая 0%',0,h+29,w*.47)
  ctx.textAlign='right';ctx.fillText('Смятая 100%',w,h+29,w*.51)
  ctx.restore()
 }
}
