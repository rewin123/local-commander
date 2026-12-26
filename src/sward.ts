import * as T from 'three'
import {graphics} from './graphics.ts'
import {sunUniforms} from './sun.ts'
import {groundUniforms} from './ground.ts'
import {meadowNoise,meadowUniforms} from './meadow.ts'
import {grassBlades} from './grassBlades.ts'
import {grassHeads} from './grassHeads.ts'
import {vertex,fragment} from './grassShader.ts'
import {GrassContact} from './grassContact.ts'
import {grassBackend} from './grassBackend.ts'
import {GrassTilesGPU} from './grassTilesGPU.ts'
import {GrassRegion,terrainBound} from './grassRegion.ts'
import {GrassWear} from './grassWear.ts'
import type {Terrain,Point} from './plan.ts'
import type {State} from './sim.ts'
import type {Sample} from './tape.ts'

const pitch=16*.12
type Band={
 inner:number,outer:number,near:number,far:number,radii:T.Vector2,
 mesh:T.Mesh<T.InstancedBufferGeometry>,tiles:T.InstancedBufferAttribute,count:number
}
export class Sward{
 enabled=true
 readonly group=new T.Group()
 readonly contact=new GrassContact()
 readonly wear:GrassWear
 private noise=meadowNoise()
 private tape:Sample[]=[]
 private bands:Band[]=[]
 private canopy={value:1}
 private height={value:0}
 private sphere=new T.Sphere(new T.Vector3(),2.3)
 private frustum=new T.Frustum()
 private pv=new T.Matrix4()
 private lastPV=new T.Matrix4()
 private lastScale=0
 readonly backend=grassBackend
 private unbind:()=>void
 private compute?:GrassTilesGPU
 private ready?:GrassRegion
 private newMask=false
 private vertical=0
 private usedGPU=false
 private queued=0
 gpuLists=0
 cpuLists=0

 constructor(world:T.Scene,land:T.DataTexture,private terrain:Terrain){
  this.group.name='Grass · meadow'
  this.wear=new GrassWear(terrain.size)
  this.unbind=this.backend.bind(()=>{
   this.compute?.dispose();this.compute=undefined
   this.wear.setDevice(null)
   this.lastScale=0;this.ready=undefined;this.newMask=false
  },()=>this.wear.gpuJobs)
  const {device,fail}=this.backend
  if(device)try{
   this.vertical=terrainBound(terrain)
   this.compute=new GrassTilesGPU(device,terrain,fail)
   this.wear.setDevice(device,fail)
  }catch(e){fail(e)}
  meadowUniforms.lcWear.value=this.wear.texture
  meadowUniforms.lcPressureFrom.value=this.wear.previousTexture
  meadowUniforms.lcMeadow.value=this.noise
  meadowUniforms.lcDry.value=Number(terrain.size===1600)
  const add=(inner:number,outer:number,side:number,leaves:number,segments:number,kind='',next=0,thin=false)=>{
   // One fan row per instance. Large attribute divisors can force ANGLE
   // to expand the entire tile stream on every draw, even when cached.
   const batch=kind?1:side
   const geometry=kind?grassHeads(kind==='flower'):grassBlades(leaves,segments,batch)
   // One per-tile attribute still covers up to 256 roots. The CPU
   // never builds, sorts, or retransmits individual blades.
   const span=Math.ceil(outer*1.25/pitch)*2+6
   const tiles=new T.InstancedBufferAttribute(new Float32Array(span*span*2),2,false,side*side/batch)
   geometry.setAttribute('tile',tiles.setUsage(T.DynamicDrawUsage))
   geometry.instanceCount=0
   const radii=new T.Vector2()
   const material=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,side:T.DoubleSide,
    defines:{BATCH:batch,STEP:16/side,SIDE:side,LEAVES:leaves,NEXT:next,SEGMENTS:segments,THIN:thin,SALT:kind==='flower'?59:kind?171:0,HEAD:!!kind,FLOWER:kind==='flower'},
    uniforms:{...groundUniforms(),...sunUniforms(),...meadowUniforms,...this.contact.uniforms,
     swardLand:{value:land},radii:{value:radii},eyeHeight:this.height,canopy:this.canopy,fx:graphics}})
   const mesh=new T.Mesh(geometry,material)
   mesh.frustumCulled=false;mesh.name='Grass · '+(kind||outer+' m');this.group.add(mesh)
   this.bands.push({inner,outer,near:0,far:0,radii,mesh,tiles,count:0})
  }
  // The first switch spends fewer vertices per clump but preserves every
  // root. Further out reduce stem density only after matching the geometry.
  add(0,5.5,16,13,4,'',7)
  add(5.5,14,16,7,2,'',6,true)
  add(14,34,8,6,1,'',5,true)
  add(34,72,4,5,1)
  add(0,18,4,0,0,'seed')
  add(0,12,2,0,0,'flower')
  world.add(this.group)
 }
 reset(tape:Sample[]){
  if(tape!==this.tape)this.wear.reset()
  this.tape=tape;this.contact.reset()
 }
 dispose(){
  this.unbind();this.compute?.dispose();this.compute=undefined
  this.noise.dispose();this.contact.dispose();this.wear.dispose()
 }
 update(cam:T.PerspectiveCamera,view:Point&{h:number},s:State){
  // Accumulation is independent of CPU frustum culling, render quality,
  // playback speed and the lifetime of the near-field contact texture.
  if(this.queued&&performance.now()-this.queued>3000){
   this.queued=0;this.backend.fail(new Error('Grass tile timeout'))
  }
  this.wear.update(this.tape,s.units,s.time)
  meadowUniforms.lcPressureBlend.value=this.wear.pressureBlend
  const on=this.enabled&&!!(graphics.value&1)
  meadowUniforms.lcGrassOn.value=Number(on)
  meadowUniforms.lcBreeze.value=s.time
  this.group.visible=on&&view.h<45
  if(!this.group.visible)return
  this.contact.update(s,view)
  // Wind, contact and permanent wear still evolve in a stationary shot.
  // Only rebuild the visible tile lists when their inputs change.
  const scale=graphics.high?1.18:1
  this.pv.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
  const same=this.lastScale===scale&&this.height.value===view.h&&this.lastPV.equals(this.pv)
  if(same&&!this.newMask)return
  this.newMask=false
  this.frustum.setFromProjectionMatrix(this.pv)
  const region=this.ready?.covers(view,scale,this.pv,this.frustum,this.vertical)?this.ready:undefined
  if(this.compute&&!this.queued&&(!region||!same)){
   const compute=this.compute
   const padding=!same&&this.lastScale===scale?1.5:0
   const next=new GrassRegion(view,scale,this.pv,this.frustum,padding)
   this.queued=performance.now()||1
   const sent=compute.submit(this.frustum.planes,view,scale,tiles=>{
    this.queued=0
    if(this.compute!==compute)return
    this.backend.tileJobs++
    next.tiles=tiles;this.ready=next;this.newMask=true
   },padding)
   if(!sent)this.queued=0
  }
  if(same&&this.usedGPU&&region)return
  this.usedGPU=!!region
  this.lastScale=scale;this.lastPV.copy(this.pv)
  this.height.value=view.h
  this.canopy.value=1-T.MathUtils.smoothstep(view.h,21,45)
  let range=0
  for(const band of this.bands){
   const a=scale*band.inner,b=scale*band.outer
   band.radii.set(a,b);band.count=0
   range=Math.max(range,b)
   band.near=Math.max(0,a-1.37)**2;band.far=(b+1.37)**2
  }
  const x0=Math.max(0,Math.floor((view.x-range)/pitch)),x1=Math.min(this.terrain.size/pitch,(view.x+range)/pitch)
  const y0=Math.max(0,Math.floor((view.y-range)/pitch)),y1=Math.min(1200/pitch,(view.y+range)/pitch)
  // Static masks use the GPU's exact result. Moving masks conservatively
  // include a border. Trim it against the current camera before drawing.
  if(region){
   this.gpuLists++
   for(const word of region.tiles){
    const i=word&1023,j=(word>>>10)&1023,mask=word>>>20
    if(region.padding){
     if(i<x0||i>=x1||j<y0||j>=y1)continue
     this.classify(i,j,view,range,mask)
    }else{
     for(let k=0;k<this.bands.length;k++)if(mask&(1<<k)){
      const b=this.bands[k];b.tiles.setXY(b.count++,i,j)
     }
    }
   }
  }else{
   this.cpuLists++
   for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++)this.classify(i,j,view,range,63)
  }
  for(const {mesh,tiles,count} of this.bands){
   mesh.visible=count>0
   mesh.geometry.instanceCount=count*tiles.meshPerAttribute
   if(count){
    tiles.clearUpdateRanges();tiles.addUpdateRange(0,2*count);tiles.needsUpdate=true
   }
  }
 }
 private classify(i:number,j:number,view:Point&{h:number},range:number,mask:number){
  const x=(i+.5)*pitch,y=(j+.5)*pitch
  const q=(x-view.x)**2+(y-view.y)**2+view.h**2
  if(q>(range+1.37)**2)return
  this.sphere.center.set(x,this.terrain.z(x,y)+.25,-y)
  if(!this.frustum.intersectsSphere(this.sphere))return
  for(let k=0;k<this.bands.length;k++)if(mask&(1<<k)){
   const b=this.bands[k]
   if(q>=b.near&&q<b.far)b.tiles.setXY(b.count++,i,j)
  }
 }
}
