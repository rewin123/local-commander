import * as T from 'three'
import {cards,type Point} from './plan.ts'
import {RUNNERS,STANDARD} from './escort.ts'
import type {State} from './sim.ts'

// A 64 m world-aligned torus. Linear filtering spans its seam, and a blade
// always samples at the same coordinate, even when the observer turns.
const size=256, cells=size*size, scale=4, half=size/2
const maxPeople=10000, extra=64
export const grassContactGLSL=/* glsl */`
uniform sampler2D lcFootprints;
vec3 lcGrassContact(vec2 p){
 vec2 delta=p-vec2(cameraPosition.x,-cameraPosition.z);
 float fade=1.-smoothstep(27.*27.,31.*31.,dot(delta,delta));
 vec4 m=texture2D(lcFootprints,p/64.);
 // Alpha distinguishes occupied cells from an all-zero clear. Subtract
 // the bias after interpolation so an empty neighbour cannot pull south.
 vec2 v=m.rg*(255./127.)-m.a*(128./127.);
 return vec3(v*inversesqrt(max(1.,dot(v,v))),1.)*(m.b*fade);
}`

export class GrassContact{
 private pixels=new Uint8Array(cells*4)
 readonly texture=new T.DataTexture(this.pixels,size,size,T.RGBAFormat,T.UnsignedByteType)
 readonly uniforms={lcFootprints:{value:this.texture}}
 // Keep the decay in floating point. Repeated rounding of RGBA8 itself
 // would leave permanent tracks at high frame rates.
 private pressure=new Float32Array(cells)
 private active=new Int32Array(cells)
 private occupants=new Uint32Array(cells)
 private used=0
 private prevX=new Float32Array(maxPeople+extra)
 private prevY=new Float32Array(maxPeople+extra)
 private seen=new Uint32Array(maxPeople+extra)
 private tick=0
 private ox=0
 private oy=0
 private time=-Infinity
 private x=0
 private y=0
 private leaderX=0
 private leaderY=0
 count=0

 constructor(){
  const m=this.texture
  m.name='Grass · tracks'
  m.minFilter=m.magFilter=T.LinearFilter
  m.wrapS=m.wrapT=T.RepeatWrapping
  m.generateMipmaps=false
  m.needsUpdate=true
 }

 reset(){
  this.pressure.fill(0);this.pixels.fill(0);this.seen.fill(0);this.occupants.fill(0)
  this.count=this.used=this.tick=0
  this.time=-Infinity
  this.texture.needsUpdate=true
 }
 dispose(){this.texture.dispose()}

 private decay(dt:number){
  const keep=Math.exp(-1.35*dt),pixels=this.pixels,pressure=this.pressure,list=this.active
  let n=0
  for(let j=0;j<this.used;j++){
   // Absolute signed cell addresses prevent aliases when the window moves
   // across a world seam or travels an exact multiple of 64 metres.
   const cell=list[j],x=cell<<16>>16,y=cell>>16,i=(x&255)|((y&255)<<8)
   const w=pressure[i]*keep
   if(w<.5/255||((x-this.ox)>>>0)>=size||((y-this.oy)>>>0)>=size){
    pressure[i]=0;pixels[4*i]=pixels[4*i+1]=pixels[4*i+2]=pixels[4*i+3]=0
   }else{
    pressure[i]=w;pixels[i*4+2]=Math.round(255*w)
    list[n++]=cell
   }
  }
  this.used=n
 }

 private stamp(x:number,y:number,r:number,power:number,fx:number,fy:number){
  // Cell centres lie at (i + 0.5) / scale, not at i / scale. Compute
  // distances from the continuous footprint, never a rounded foot position.
  const cx=x*scale-.5,cy=y*scale-.5,rad=r*scale,inv=1/rad
  const x0=Math.max(this.ox,Math.ceil(cx-rad)),x1=Math.min(this.ox+size-1,Math.floor(cx+rad))
  const y0=Math.max(this.oy,Math.ceil(cy-rad)),y1=Math.min(this.oy+size-1,Math.floor(cy+rad))
  const pixels=this.pixels,pressure=this.pressure
  for(let iy=y0;iy<=y1;iy++){
   const dy=(iy-cy)*inv,row=(iy&255)<<8,b=1-dy*dy
   for(let ix=x0;ix<=x1;ix++){
    const dx=(ix-cx)*inv,u=b-dx*dx
    if(u<=0)continue
    const i=row|(ix&255),w=power*u*u*(3-2*u)
    // The strongest contact wins. Hundreds of overlapping ranks cannot
    // wrap the pressure byte or grow the active list beyond the grid.
    if(w<.5/255||pressure[i]>=w)continue
    if(!pressure[i])this.active[this.used++]=(iy<<16)|(ix&65535)
    pressure[i]=w
    pixels[i*4]=128+Math.round(127*Math.max(-1,Math.min(1,dx*1.35+fx)))
    pixels[i*4+1]=128+Math.round(127*Math.max(-1,Math.min(1,dy*1.35+fy)))
    pixels[i*4+2]=Math.round(w*255)
    pixels[i*4+3]=255
   }
  }
 }

 private actor(id:number,x:number,y:number,yaw:number,travel:number,speed:number,horse:boolean){
  const rx=x-this.x,ry=y-this.y,q=rx*rx+ry*ry
  if(q>32*32)return
  this.count++
  // Physical footprints are larger than one 25 cm cell. If a stampede
  // collapses onto one position, bound raster work to one of each kind
  // there. Keep the actual unrounded coordinates for the winning stamp.
  const cell=(Math.floor(x*scale)&255)|((Math.floor(y*scale)&255)<<8)
  const tag=this.tick*4,kind=horse?2:1,prior=this.occupants[cell]
  if(prior>=tag&&(prior&kind))return
  this.occupants[cell]=(prior>=tag?prior:tag)|kind
  const fx=Math.sin(yaw),fy=Math.cos(yaw)
  const dx=x-this.prevX[id],dy=y-this.prevY[id],d2=dx*dx+dy*dy
  const continuous=this.tick>1&&this.seen[id]===this.tick-1&&d2<16
  this.prevX[id]=x;this.prevY[id]=y;this.seen[id]=this.tick
  const moving=continuous&&d2>.000004,inv=moving?1/Math.sqrt(d2):0
  const speedWeight=Math.min(1,speed*(horse?.21:.46))
  const push=.12+.76*speedWeight
  const vx=push*(moving?dx*inv:fx),vy=push*(moving?dy*inv:fy)
  const power=horse?.86+.14*speedWeight:.59+.21*speedWeight
  // Bridge skipped footfalls during fast playback. Never join two distant
  // locations after a camera jump, a seek or a courier's reassignment.
  if(moving&&d2>.25){
   const steps=Math.min(6,Math.ceil(Math.sqrt(d2)*2))
   for(let j=1;j<steps;j++)this.stamp(x-dx*j/steps,y-dy*j/steps,horse?.58:.42,power*.85,vx,vy)
  }
  if(q>12*12){
   // Distant tufts are spaced farther apart than a pair of boots.
   this.stamp(x,y,horse?.75:.46,power,vx,vy)
   return
  }
  // Alternate the load across the two feet or diagonal pairs of hooves.
  // Distances, unlike wall time, are also available on a paused replay.
  const stride=horse?(speed<2.5?1.6275:speed<5.1?2.275:4.125):speed<2.36?1.4:2.1
  const step=Math.sin(travel*(2*Math.PI/stride))*speedWeight
  if(horse){
   for(let side=-1;side<=1;side+=2)for(let end=-1;end<=1;end+=2){
    const along=end*(.66+step*side*.17),across=.225*side
    this.stamp(x+fx*along+fy*across,y+fy*along-fx*across,.52,power*(.92+.08*step*side*end),vx,vy)
   }
  }else{
   const a=fx*step*.18+fy*.135,b=fy*step*.18-fx*.135
   this.stamp(x+a,y+b,.38,power*(.91+.09*step),vx,vy)
   this.stamp(x-a,y-b,.38,power*(.91-.09*step),vx,vy)
  }
 }

 update(s:State,view:Point){
  const dt=s.time-this.time,ox=Math.floor(view.x*scale)-half,oy=Math.floor(view.y*scale)-half
  const leader=s.chief[0]
  if(dt===0&&ox===this.ox&&oy===this.oy&&leader?.x===this.leaderX&&leader?.y===this.leaderY)return
  if(dt<0||dt>.5||this.tick===0x3fffffff)this.reset()
  this.x=view.x;this.y=view.y;this.ox=ox;this.oy=oy
  this.leaderX=leader?.x;this.leaderY=leader?.y
  const prior=this.used
  if(prior)this.decay(dt)
  this.time=s.time;this.tick++;this.count=0
  const p=s.people
  let base=0
  if(p){
   for(let j=0;j<s.units.length;j++){
    const u=s.units[j],horse=cards[u.type].mounted,end=base+u.max
    for(let i=base;i<end;i++){
     const k=i*12
     if(p[k+7]<=0||Math.abs(p[k]-view.x)>32||Math.abs(p[k+1]-view.y)>32)continue
     const vx=p[k+4],vy=p[k+5]
     this.actor(i,p[k],p[k+1],p[k+2],p[k+3],Math.sqrt(vx*vx+vy*vy),horse)
    }
    base=end
   }
  }
  for(let j=0;j<s.chief.length;j++){
   const b=s.chief[j],id=maxPeople+j*32,party=s.escorts?.[j]
   if(!b.tower&&b.wounds<3)this.actor(id,b.x,b.y,b.heading??b.yaw,b.travel??0,b.step,b.mounted)
   if(b.steed&&!b.mounted)this.actor(id+1,b.steed.x,b.steed.y,b.steed.yaw,0,0,true)
   // Bodyguards have individual tracks in recent recordings. Their escort
   // poses remain available for older recordings and must not be stamped twice.
   const start=base+j*10
   const tracked=!!p&&p.length>=(start+10)*12&&p[start*12]>0
   if(p&&tracked)for(let n=0;n<10;n++){
    const k=(start+n)*12
    if(p[k+7]>0)this.actor(id+2+n,p[k],p[k+1],p[k+2],p[k+3],Math.sqrt(p[k+4]**2+p[k+5]**2),false)
   }
   if(party)for(let n=tracked?10:0;n<STANDARD;n++){
    const a=party[n]
    if(!a||a.down!==undefined||n>=RUNNERS&&s.absent.includes(n-RUNNERS+j*3))continue
    if(n>=RUNNERS){
     let away=false
     for(let k=0;k<s.runners.length;k++)if(s.runners[k].team===j&&s.runners[k].id===n-RUNNERS){away=true;break}
     if(away)continue
    }
    this.actor(id+2+n,a.x,a.y,a.yaw,a.travel,a.speed,n>=RUNNERS)
   }
   const posts=s.posts[j]
   for(let n=0;n<posts.length;n++){
    const a=posts[n],escort=a.attach===-1?party?.[STANDARD]:undefined
    if(escort)this.actor(id+20+n,escort.x,escort.y,escort.yaw,escort.travel,escort.speed,false)
    else this.actor(id+20+n,a.x,a.y,j?Math.PI:0,0,0,false)
   }
  }
  for(let j=0;j<s.runners.length;j++){
   const r=s.runners[j],speed=r.wait>0?0:7
   this.actor(maxPeople+r.team*32+2+RUNNERS+r.id,r.x,r.y,
    Math.atan2(r.destination.x-r.x,r.destination.y-r.y),s.time*speed,speed,true)
  }
  if(prior||this.used)this.texture.needsUpdate=true
 }
}
