import type {State} from './sim.ts'
import {RUNNERS,STANDARD} from './escort.ts'

// Fixed IDs. One independent seek point every four seconds, with a changed-ID
// bitmap for intermediate samples. No physics or AI runs during playback.
export type Sample={stride?:number,count?:number,t:number,key:boolean,data:Uint8Array,tracks?:Int32Array}
// The combat buffer already contains the bodyguards. Preserve the remaining
// people as 2.5 cm positions (88 bytes per sample) for the grass wear map.
// Per side: commander on foot, two scouts, trumpeter, three standard bearers,
// mounted commander, three mounted couriers. Missing positions are -1.
export const footTracks=7,sideTracks=11
const position=(a:{x:number,y:number})=>Math.round(a.x*40)|(Math.round(a.y*40)<<16)
function commandTracks(s:State){
 const result=new Int32Array(2*sideTracks).fill(-1)
 for(let j=0;j<s.chief.length;j++){
  const b=s.chief[j],base=j*sideTracks,party=s.escorts?.[j]
  if(!b.tower&&b.wounds<3)result[base+(b.mounted?footTracks:0)]=position(b)
  if(party)for(let k=10;k<RUNNERS;k++){
   const a=party[k]
   if(a&&a.down===undefined)result[base+1+k-10]=position(a)
  }
  const posts=s.posts[j],bearer=party?.[STANDARD]
  let recordedBearer=false
  for(let k=0;k<posts.length;k++){
   const post=posts[k]
   // Several relay rules can share the one standard bearer in the retinue.
   // Other posts remain distinct even when their routes coincide.
   if(post.attach===-1&&bearer){
    if(recordedBearer)continue
    result[base+4+k]=position(bearer)
    recordedBearer=true
   }else result[base+4+k]=position(post)
  }
  for(let k=0;k<3;k++){
   if(s.absent.includes(j*3+k))continue
   const rider=party?.[RUNNERS+k]
   if(rider)result[base+footTracks+1+k]=position(rider)
  }
 }
 for(const r of s.runners)result[r.team*sideTracks+footTracks+1+r.id]=position(r)
 return result
}
const size=13,cycle=2048
export class Tape{
 prev=new Uint8Array(0);serial=0
 sample(t:number,p:Float32Array,state?:State):Sample{
  const key=this.serial++%10===0,n=p.length/12,bits=Math.ceil(n/8)
  const data=new Uint8Array(bits+n*size),prev=this.prev.length?this.prev:this.prev=new Uint8Array(n*size)
  let end=bits
  for(let i=0;i<n;i++){
   const j=i*12,x=Math.round(p[j]*40),y=Math.round(p[j+1]*40),hp=p[j+7],act=p[j+9]
   data[end]=x;data[end+1]=x>>8;data[end+2]=y;data[end+3]=y>>8
   data[end+4]=Math.round(p[j+2]*128/Math.PI);const travel=Math.round(p[j+3]*32);data[end+5]=travel;data[end+12]=travel>>8
   data[end+6]=Math.min(255,Math.round(p[j+6]*64))
   data[end+7]=hp<=-9?0:hp<=0?1:Math.max(2,Math.min(255,Math.round(hp*253)+2))
   data[end+8]=p[j+8]+1;data[end+9]=(p[j+8]+1)>>8
   data[end+10]=act;data[end+11]=act?Math.min(255,Math.round(p[j+10]*40)):0
   let changed=key
   for(let l=0;l<size;l++)if(prev[i*size+l]!==data[end+l]){changed=true;prev[i*size+l]=data[end+l]}
   if(changed){data[i>>3]|=1<<(i&7);end+=size}
  }
  const row:Sample={t,key,stride:size,count:n,data:data.slice(0,end)}
  if(state)row.tracks=commandTracks(state)
  return row
 }
}
// Hermite tangents in units of displacement per interval. With a shared
// derivative at every recorded knot, a horse doesn't change gait four
// frames early or jerk sideways when playback crosses a tape sample.
const wrap=(d:number,m:number)=>d-Math.round(d/m)*m
function slope(left:number,right:number,h0:number,h1:number){
 if(left*right<=0)return 0
 // Weighted harmonic mean. For a stop or reversal the tangent vanishes.
 return 3*(h0+h1)*left*right/((2*h1+h0)*right*h0+(h1+2*h0)*left*h1)
}
function limit(d:number,v:number){
 return v*d>0?Math.sign(d)*Math.min(2*Math.abs(d),Math.abs(v)):0
}
export function blend(a:Float32Array,b:Float32Array,f:number,duration:number,
 left?:Float32Array,right?:Float32Array,before=0,after=0,period=cycle){
 const p=new Float32Array(a.length)
 const f2=f*f,s=f2*(3-2*f),u=f*(1-f)*(1-f),v=f2*(f-1)
 const ds=6*f*(1-f),du=1-4*f+3*f2,dv=3*f2-2*f
 for(let i=0;i<p.length;i+=12){
  for(let k=0;k<4;k++){
   const j=i+k,m=k===2?2*Math.PI:k===3?period:0
   const d=m?wrap(b[j]-a[j],m):b[j]-a[j]
   if(!d){p[j]=a[j];continue}
   let start=d,end=d
   if(left&&right){
    if(before)start=duration*slope(m?wrap(a[j]-left[j],m):a[j]-left[j],d,before,duration)
    if(after)end=duration*slope(d,m?wrap(right[j]-b[j],m):right[j]-b[j],duration,after)
   }else if(k<2){
    start=limit(d,a[j+4]*duration)
    end=limit(d,b[j+4]*duration)
   }else if(k===3){
    start=limit(d,Math.hypot(a[i+4],a[i+5])*duration)
    end=limit(d,Math.hypot(b[i+4],b[i+5])*duration)
   }
   p[j]=a[j]+d*s+start*u+end*v
   if(k<2)p[j+4]=(d*ds+start*du+end*dv)/duration
  }
  p[i+6]=a[i+6]+(b[i+6]-a[i+6])*f
  // A shield block can inherit a foe's wind-up age. Do not backdate the
  // block (or its target) to the previous recorded state. Falls on legacy
  // sparse tapes, by contrast, may begin between two samples.
  const useNext=f>0&&b[i+9]!==0&&b[i+9]!==3&&b[i+10]>=(1-f)*duration-1e-4
  const src=useNext||f===1?b:a
  p[i+7]=src[i+7];p[i+8]=src[i+8];p[i+9]=src[i+9]
  // Knockdowns and unseating have individual clocks. Their ends can be
  // clamped for many samples, so advancing by wall time would cause a
  // small hitch on each sample in slow motion.
  const falling=a[i+9]>=6&&b[i+9]===a[i+9]
  p[i+10]=falling?a[i+10]+(b[i+10]-a[i+10])*f:Math.max(0,src[i+10]+duration*(src===b?f-1:f))
  p[i+11]=src[i+11]
 }
 return p
}
export class Player{
 at=-1;buf=new Float32Array(0);a=this.buf;b=this.buf;left=this.buf;right=this.buf
 tape:Sample[]
 constructor(tape:Sample[],count:number){
  this.tape=tape
  // Legacy tapes omit the stored length and use GPU row alignment.
  const stored=tape[0].count??Math.ceil(count/128)*128
  this.buf=new Float32Array(stored*12)
 }
 apply({data,stride=12}:Sample){
  const n=this.buf.length/12;let k=Math.ceil(n/8)
  for(let i=0;i<n;i++)if(data[i>>3]&(1<<(i&7))){
   const p=this.buf,j=i*12
   p[j]=(data[k]+256*data[k+1])/40;p[j+1]=(data[k+2]+256*data[k+3])/40
   p[j+2]=data[k+4]*Math.PI/128;p[j+3]=stride===12?data[k+5]/16:(data[k+5]+256*data[k+12])/32;p[j+6]=data[k+6]/64
   p[j+7]=data[k+7]===0?-10:data[k+7]===1?0:Math.max(1,data[k+7]-2)/253
   p[j+8]=data[k+8]+256*data[k+9]-1;p[j+9]=data[k+10];p[j+10]=data[k+11]/40;k+=stride
  }
 }
 read(t:number){
  const rows=this.tape
  let i=0,end=rows.length-1
  while(end-i>1){const m=(i+end)>>1;if(rows[m].t>t)end=m;else i=m}
  const prev=Math.max(0,i-1),next=Math.min(rows.length-1,end+1)
  if(i!==this.at){
   // Keep the four neighbours across sequential reads. Seeking backwards
   // decodes from the key before the left neighbour, even on a key boundary.
   if(this.at>=0&&i===this.at+1){
    this.left=this.a;this.a=this.b;this.b=this.right
   }else{
    let k=prev;while(k>0&&!rows[k].key)k--
    for(;k<=prev;k++)this.apply(rows[k])
    this.left=this.buf.slice()
    if(i!==prev)this.apply(rows[i])
    this.a=i===prev?this.left:this.buf.slice()
    this.apply(rows[end]);this.b=this.buf.slice()
   }
   if(next!==end){this.apply(rows[next]);this.right=this.buf.slice()}
   else this.right=this.b
   this.at=i
  }
  const span=rows[end].t-rows[i].t
  return span?blend(this.a,this.b,Math.min(1,Math.max(0,(t-rows[i].t)/span)),span,
   this.left,this.right,rows[i].t-rows[prev].t,rows[next].t-rows[end].t,
   (rows[i].stride??12)===12?16:cycle):this.a
 }
}
