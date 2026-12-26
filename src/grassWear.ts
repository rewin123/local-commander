import * as T from 'three'
import {cards} from './plan.ts'
import type {Unit} from './sim.ts'
import {footTracks,sideTracks,type Sample} from './tape.ts'
import {GrassWearGPU} from './grassWearGPU.ts'

const height=1200,firstInterval=40,maxPatches=512,maxEntries=4*1024*1024
// Gain in byte values per metre spent inside a cell. One cavalry pass
// depresses the sward as much as three infantry passes.
const foot=32,horse=96

export class GrassWear{
 readonly width:number
 readonly pixels:Uint8Array
 readonly texture:T.DataTexture
 // Retain a single visual snapshot during a forward tape transition. The
 // integer metre grid, query API, GPU results and patches remain exact.
 readonly previousTexture:T.DataTexture
 private blendAt=-Infinity
 private lastShown=-Infinity
 get pressureBlend(){
  if(!Number.isFinite(this.blendAt))return 1
  if(this.time<this.blendAt)return 1 // The compute pass is still pending.
  return T.MathUtils.smoothstep(this.lastShown-this.blendAt,0,.135)
 }
 count=0
 time=0
 gpuJobs=0
 get gpuPending(){return !!this.task}
 private gpu?:GrassWearGPU
 private task?:{tape:Sample[],target:number,start:number}
 private backup=new Int32Array(0)
 private first?:Sample
 private index=-1
 private latest=-1
 private previous=new Int32Array(0)
 private gain=new Uint8Array(0)
 private slots=0
 // Each patch contains only the cells changed during one interval, with
 // their final byte values. Replaying a patch twice is therefore harmless.
 private patches:Uint32Array[]=[]
 private entries=0
 private interval=firstInterval
 private marks:Uint8Array
 private touched:Uint32Array
 private pending=0
 private collect=false
 private dirty=false

 constructor(width:number){
  this.width=width
  this.pixels=new Uint8Array(width*height)
  this.marks=new Uint8Array(this.pixels.length)
  this.touched=new Uint32Array(this.pixels.length)
  const texture=this.texture=new T.DataTexture(this.pixels,width,height,T.RedFormat,T.UnsignedByteType)
  texture.name='Grass · wear (1 m)'
  texture.minFilter=texture.magFilter=T.LinearFilter
  texture.needsUpdate=true
  const old=this.previousTexture=new T.DataTexture(new Uint8Array(this.pixels.length),width,height,T.RedFormat)
  old.name='Grass · previous pressure'
  old.minFilter=old.magFilter=T.LinearFilter
  old.needsUpdate=true
 }

 at(x:number,y:number){
  if(!(x>=0&&x<this.width&&y>=0&&y<height))return 0
  return this.pixels[Math.floor(y)*this.width+Math.floor(x)]/255
 }
 setDevice(device:GPUDevice|null,onError?:(error:unknown)=>void){
  const task=this.task
  this.cancel()
  this.gpu?.dispose()
  this.gpu=undefined
  // Publish outstanding movement even when the game is paused.
  if(task&&task.tape[0]===this.first&&task.tape[task.target])this.advance(task.tape,task.target)
  if(device)this.gpu=new GrassWearGPU(device,this.width,error=>{
   this.setDevice(null)
   onError?.(error)
  })
 }
 private cancel(){
  if(this.task)this.previous.set(this.backup)
  this.task=undefined
 }
 reset(){
  this.cancel()
  this.blendAt=this.lastShown=-Infinity
  this.gpuJobs=0
  this.first=undefined;this.index=this.latest=-1
  this.count=this.pending=this.entries=this.time=0
  this.interval=firstInterval;this.patches.length=0
  this.pixels.fill(0);this.marks.fill(0)
  this.texture.needsUpdate=true
 }
 dispose(){
  this.cancel()
  this.gpu?.dispose();this.gpu=undefined
  this.patches.length=0;this.first=undefined
  this.texture.dispose();this.previousTexture.dispose()
 }

 private begin(sample:Sample,units:Unit[]){
  this.first=sample
  let soldiers=0
  for(let i=0;i<units.length;i++)soldiers+=units[i].max
  // Older recordings have neither a count nor trailing command tracks.
  // Their changed-ID bitmap is sized to the padded GPU row width.
  this.slots=sample.count??Math.ceil(soldiers/128)*128
  this.previous=new Int32Array(this.slots+2*sideTracks).fill(-1)
  this.gain=new Uint8Array(this.previous.length).fill(foot)
  let base=0
  for(let i=0;i<units.length;i++){
   const u=units[i]
   if(cards[u.type].mounted)this.gain.fill(horse,base,base+u.max)
   base+=u.max
  }
  for(let side=0;side<2;side++){
   const start=this.slots+side*sideTracks
   this.gain.fill(horse,start+footTracks,start+sideTracks)
  }
 }

 private add(cell:number,amount:number){
  const before=this.pixels[cell]
  if(before===255||amount<=0)return
  if(!before)this.count++
  this.pixels[cell]=Math.min(255,before+amount)
  if(this.collect&&!this.marks[cell]){
   this.marks[cell]=1;this.touched[this.pending++]=cell
  }
  this.dirty=true
 }

 private segment(a:number,b:number,gain:number){
  // Integer tape coordinates avoid flicker at cell boundaries. Invalid
  // wrapped positions, exits and discontinuous jumps leave no false stripe.
  const x=a&65535,y=a>>>16,u=b&65535,v=b>>>16
  const dx=u-x,dy=v-y,q=dx*dx+dy*dy
  const edge=this.width*40,top=height*40
  if(q>320*320||x>edge||u>edge||y>top||v>top||x===edge&&!dx||y===top&&!dy)return
  let col=Math.floor(x/40),row=Math.floor(y/40)
  const total=Math.sqrt(q)*gain/40
  if(col===Math.floor(u/40)&&row===Math.floor(v/40)){
   this.add(row*this.width+col,Math.round(total));return
  }
  // Clip the stroke against every crossed metre boundary. Round cumulative
  // distance, so splitting at a corner neither creates nor loses pressure.
  const sx=dx<0?-1:1,sy=dy<0?-1:1
  let tx=dx?((col+(dx>0?1:0))*40-x)/dx:Infinity
  let ty=dy?((row+(dy>0?1:0))*40-y)/dy:Infinity
  const ix=40/Math.abs(dx),iy=40/Math.abs(dy)
  let paid=0
  for(;;){
   const t=Math.min(1,tx,ty),due=Math.round(t*total)
   this.add(row*this.width+col,due-paid)
   if(t>=1)break
   paid=due
   if(tx===t){col+=sx;tx+=ix}
   if(ty===t){row+=sy;ty+=iy}
  }
 }

 private read(sample:Sample,draw:boolean,gpu?:GrassWearGPU){
  // Read only changed position and HP bytes. Do not materialize all the
  // interpolated animation channels or move the replay player's cursor.
  const p=this.previous,d=sample.data,n=this.slots,stride=sample.stride??12
  const bits=(n+7)>>3
  let offset=bits
  for(let byte=0;byte<bits;byte++){
   let mask=d[byte]
   while(mask){
    const i=byte*8+31-Math.clz32(mask&-mask),a=p[i]
    const b=d[offset+7]>1?d[offset]|d[offset+1]<<8|d[offset+2]<<16|d[offset+3]<<24:-1
    if(draw&&a!==b&&a!==-1&&b!==-1){
     if(gpu)gpu.append(a,b,this.gain[i])
     else this.segment(a,b,this.gain[i])
    }
    p[i]=b
    mask&=mask-1;offset+=stride
   }
  }
  const tracks=sample.tracks
  for(let i=0;i<sideTracks*2;i++){
   const j=n+i,a=p[j],b=tracks?.[i]??-1
   if(draw&&a!==b&&a!==-1&&b!==-1){
    if(gpu)gpu.append(a,b,this.gain[j])
    else this.segment(a,b,this.gain[j])
   }
   p[j]=b
  }
 }

 private savePatch(){
  const patch=new Uint32Array(this.pending)
  for(let i=0;i<this.pending;i++){
   const k=this.touched[i]
   patch[i]=k<<8|this.pixels[k];this.marks[k]=0
  }
  this.entries+=patch.length;this.pending=0;this.patches.push(patch)
  // Coarsen only at an even boundary. One pending interval can temporarily
  // exceed the 16 MiB target by at most one map's worth of entries.
  if(!(this.patches.length&1)&&(this.entries>maxEntries||this.patches.length>=maxPatches)){
   this.entries=0
   for(let j=0;j<this.patches.length;j+=2){
    let n=0
    for(let b=j;b<j+2;b++){
     const src=this.patches[b]
     for(let i=0;i<src.length;i++){
      const k=src[i]>>>8
      if(!this.marks[k])this.touched[n++]=k
      this.marks[k]=src[i]&255
     }
    }
    const merged=new Uint32Array(n)
    for(let i=0;i<n;i++){
     const k=this.touched[i]
     merged[i]=k<<8|this.marks[k];this.marks[k]=0
    }
    this.patches[j>>1]=merged;this.entries+=n
   }
   this.patches.length>>=1;this.interval*=2
  }
 }

 private seek(tape:Sample[],target:number){
  const blocks=Math.min(Math.floor(target/this.interval),this.patches.length)
  if(target<this.index){
   this.pixels.fill(0);this.count=0;this.index=-1;this.dirty=true
   for(let i=0;i<this.pending;i++)this.marks[this.touched[i]]=0
   this.pending=0
  }
  if(target<0)return
  for(let j=Math.max(0,Math.floor(this.index/this.interval));j<blocks;j++){
   const patch=this.patches[j]
   for(let i=0;i<patch.length;i++){
    const k=patch[i]>>>8
    if(!this.pixels[k])this.count++
    this.pixels[k]=patch[i]&255
   }
   if(patch.length)this.dirty=true
  }
  this.index=blocks*this.interval
  // Restore poses only at the boundary. All newer strokes must be replayed
  // from that pose, never from a future keyframe.
  let start=this.index
  while(start>0&&!tape[start].key)start--
  this.previous.fill(-1)
  for(let i=start;i<=this.index;i++)this.read(tape[i],false)
 }

 update(tape:Sample[],units:Unit[],time:number){
  if(this.first&&(this.first!==tape[0]||tape.length<=this.latest))this.reset()
  if(!tape.length)return
  if(!this.first)this.begin(tape[0],units)
  // A decimal slider time such as 1.2 and the corresponding 3 * 0.4 can
  // differ by one ULP. Never pull in a materially later recorded sample.
  const limit=time+Number.EPSILON*Math.max(1,Math.abs(time))
  let lo=0,hi=tape.length
  while(lo<hi){
   const mid=(lo+hi)>>1
   if(tape[mid].t<=limit)lo=mid+1
   else hi=mid
  }
  const target=lo-1
  const dt=time-this.lastShown
  this.lastShown=time
  if(dt<0||dt>.2)this.blendAt=-Infinity
  const busy=this.task
  if(busy){
   if(target===busy.target&&performance.now()-busy.start<250)return
   this.cancel()
  }
  if(target===this.index)return
  if(!busy&&this.index>=0&&target===this.index+1&&dt>0&&dt<=.2){
   this.previousTexture.image.data!.set(this.pixels)
   this.previousTexture.needsUpdate=true
   this.blendAt=tape[target].t
  }else this.blendAt=-Infinity
  this.latest=Math.max(this.latest,target)
  // Commit whole samples. Never straddle the end of a cache interval, and
  // never queue work behind an in-flight batch. A seek or backlog uses CPU.
  const gpu=this.gpu,steps=target-this.index
  if(!busy&&gpu&&this.index>=0&&steps>0&&steps<=3&&
     this.index%this.interval+steps<=this.interval&&gpu.begin(steps*this.previous.length)){
   if(this.backup.length!==this.previous.length)this.backup=new Int32Array(this.previous.length)
   this.backup.set(this.previous)
   for(let i=this.index+1;i<=target;i++)this.read(tape[i],true,gpu)
   if(!gpu.strokes[0]){
    this.commit(tape,target)
    return
   }
   const task=this.task={tape,target,start:performance.now()}
   gpu.submit(changes=>{
    if(this.task!==task)return
    this.task=undefined
    if(this.first!==tape[0]||!tape[target]){this.reset();return}
    this.commit(tape,target,changes,gpu.strokes)
    this.gpuJobs++
   })
   return
  }
  this.advance(tape,target)
 }

 private commit(tape:Sample[],target:number,changes?:Uint32Array,strokes?:Uint32Array){
  this.dirty=false
  this.collect=target>this.patches.length*this.interval
  if(changes&&strokes)for(let i=1;i<=changes[0];i++){
   const entry=changes[i]
   if(entry&0x80000000){
    const k=1+3*(entry&0x7fffffff)
    this.segment(strokes[k],strokes[k+1],strokes[k+2]&0x80000000?horse:foot)
   }else this.add(entry>>>8,entry&255)
  }
  this.index=target
  this.time=tape[target].t
  if(this.collect&&target%this.interval===0)this.savePatch()
  if(this.dirty)this.texture.needsUpdate=true
 }

 private advance(tape:Sample[],target:number){
  this.dirty=false
  if(target<this.index||this.index<0||
     Math.min(Math.floor(target/this.interval),this.patches.length)*this.interval>this.index){
   this.seek(tape,target)
  }
  while(this.index<target){
   this.index++
   this.collect=this.index>this.patches.length*this.interval
   this.read(tape[this.index],true)
   if(this.collect&&this.index%this.interval===0)this.savePatch()
  }
  this.time=target<0?0:tape[target].t
  if(this.dirty)this.texture.needsUpdate=true
 }
}
