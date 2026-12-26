import {pickPeople} from './formation.ts'
import {Woodland} from './trees.ts'
import {renderScale} from './graphics.ts'
import {Sward} from './sward.ts'
import {daylight,rangeVertex,rangeFragment,groves} from './sky.ts'
import {Atmosphere} from './atmosphere.ts'
import {Sun} from './sun.ts'
import {Ground} from './ground.ts'
import {River} from './water.ts'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {raw} from './assets.ts'
import {Effects} from './effects.ts'
import {GPU} from './gpu.ts'
import {Terrain,clamp,dist,pt,type Point,type Side} from './plan.ts'
import {type Body,type State,fieldWidth,rows} from './sim.ts'
type CameraPose=Point&{yaw:number,pitch:number,h:number}
export type Hit=Point&{id:number,d:number,z:number}
export const height=(b:Body)=>b.eye??(b.tower?10.65:b.mounted?2.32:1.65)
const v=(p:Point,y:number)=>new T.Vector3(p.x,y,-p.y)
const skyVertex=`varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}`
const skyFragment=`
#define LC_CLOUD_VOLUME
#define LC_CLIMATE
varying vec3 dir;
${daylight}
void main(){
 gl_FragColor=vec4(lcDaylight(dir),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`
export class Field{
 atmosphere:Atmosphere;light=new Sun();river?:River
 world=new T.Scene();camera=new T.PerspectiveCamera(59,1,.065,5500)
 renderer:T.WebGLRenderer;crowd:GPU;sky:T.Mesh
 skyMap=new T.WebGLCubeRenderTarget(1024,{type:T.HalfFloatType,depthBuffer:false})
 cursor=new T.Group();pointers:Record<string,T.Object3D>={};gate:T.Object3D[]=[]
 loader=new GLTFLoader();ray=new T.Raycaster();blockers:T.Object3D[]=[]
 line=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffe6a1,transparent:true,opacity:.91}))
 ribbon=new T.Group();arrows:T.ArrowHelper;ready=false
 sward!:Sward
 effects:Effects
 ground:Ground
 detail:{batch:T.InstancedMesh,source:Float32Array,radius:number,village:boolean}[]=[]
 lastCull=''
 time=0;open=false
 view:CameraPose={x:0,y:0,yaw:0,pitch:0,h:1.65}
 glStats={draws:0,triangles:0,visible:0,ms:0}
 constructor(public canvas:HTMLCanvasElement,public land:Terrain,public side:Side){
  this.renderer=new T.WebGLRenderer({canvas,antialias:false,stencil:true,powerPreference:'high-performance',alpha:false,preserveDrawingBuffer:false})
  const r=this.renderer
  if(!r.extensions.has('EXT_color_buffer_float'))throw Error('Для расчёта строя нужен WebGL 2 с EXT_color_buffer_float')
  r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=.935
  const dry=Number(land.size===1600)
  this.atmosphere=new Atmosphere(r,dry)
  this.crowd=new GPU(r,this.world,land)
  this.ground=new Ground(this.world,side[0]==="F")
  this.effects=new Effects(this.world,land)
  const sun=new T.DirectionalLight(dry?0xffdfa6:0xfff0d7,dry?2.74:2.51);sun.position.set(-72,84,42)
  this.sky=new T.Mesh(new T.SphereGeometry(3400,32,18),new T.ShaderMaterial({vertexShader:skyVertex,fragmentShader:skyFragment,uniforms:{lcDryAir:{value:dry},lcWeather:{value:this.atmosphere.density}},depthWrite:false,side:T.BackSide}))
  // The atmosphere depends on viewing direction alone. Shade the entire sphere once,
  // then reuse the linear HDR sky while walking, looking around and scrubbing a replay.
  const dome=new T.Scene();dome.add(this.sky)
  new T.CubeCamera(.1,5500,this.skyMap).update(r,dome)
  ;(this.sky.material as T.Material).dispose()
  this.sky.material=new T.ShaderMaterial({vertexShader:skyVertex,fragmentShader:`
   #define LC_CLIMATE
   uniform samplerCube clouds;varying vec3 dir;
   ${daylight}
   void main(){
    gl_FragColor=vec4(lcSky(clouds,normalize(dir)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`,uniforms:{clouds:{value:this.skyMap.texture},lcDryAir:{value:dry}},depthWrite:false,side:T.BackSide})
  this.sky.renderOrder=980
  this.world.add(this.sky,sun,new T.HemisphereLight(dry?0xcadfff:0xcee2ff,dry?0xbd9161:0x8e8668,dry?1.31:1.42),this.cursor,this.ribbon)
  this.arrows=new T.ArrowHelper(new T.Vector3(0,0,-1),new T.Vector3(),12,0xffd98b,3,1.5)
  this.ribbon.add(this.arrows,this.line);this.ribbon.visible=this.cursor.visible=false
  this.resize()
 }
 resize(){
  const w=this.canvas.clientWidth||innerWidth,h=this.canvas.clientHeight||innerHeight
  this.renderer.setPixelRatio(renderScale(w,h,window.devicePixelRatio))
  this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix()
 }
 async load(){
  const jobs=['M30',...(this.side[0]==='F'?['M21']:['M22','M24','M25','M26','M27','M28'])]
  await Promise.all([this.crowd.load(),...jobs.map(async k=>{
   const glb=await this.loader.parseAsync(await raw(k),'')
   glb.scene.updateMatrixWorld(true)
   if(k==='M30'){
    const meshes=[...glb.scene.children]
    for(const n of meshes){
     const key=n.name.replace(/^M30[._]?/,'')
     if(!['Enemy','Support','Ground','Focus'].includes(key))continue
     n.position.set(0,0,0);n.visible=false;this.pointers[key]=n;this.cursor.add(n)
    }
    return
   }
   const groups=new Map<string,T.Mesh[]>()
   const woodland=k==='M21'||k==='M22'?new Woodland(k==='M21'):undefined
   glb.scene.traverse(n=>{
    if(!(n instanceof T.Mesh)||woodland?.collect(n))return
    if((k==='M21'||k==='M22')&&/^Grass/.test(n.name))return
    const id=n.geometry.uuid+':'+n.material.uuid
    if(!groups.has(id))groups.set(id,[])
    groups.get(id)!.push(n)
   })
   woodland?.plant(this.world,this.light,this.blockers)
   for(const set of groups.values()){
    const n=set[0]
    if(set.length>2){
     const inst=new T.InstancedMesh(n.geometry,n.material,set.length)
     set.forEach((v,i)=>inst.setMatrixAt(i,v.matrixWorld))
     inst.computeBoundingSphere();this.world.add(inst);this.light.terrain(inst)
     if(k==='M21'||k==='M22'||k==='M28'){
      // Repack decor only when moving to a new cell or turning. Keep source transforms unchanged.
      const id=n.name+' '+n.geometry.name+' '+n.parent?.name
      const radius=/grass/i.test(id)?115:/brush/i.test(id)?209:/ledge/i.test(id)?364:1120
      this.detail.push({batch:inst,source:new Float32Array(inst.instanceMatrix.array),radius,village:k==='M28'})
      inst.instanceMatrix.setUsage(T.DynamicDrawUsage)
     }
     if(!['M21','M22'].includes(k))this.blockers.push(inst)
    }else for(const mesh of set){
     const gate=k==='M27'&&!(mesh.parent?.name+' '+mesh.name).includes('Frame')
     this.world.attach(mesh);this.light.terrain(mesh,!mesh.name.includes('Ground')&&!mesh.name.startsWith('Cartway'))
     if(k==="M21"||k==="M22")this.ground.add(mesh)
     if((mesh.name.includes('Ground')||mesh.name.startsWith('Cartway'))&&mesh.material instanceof T.MeshStandardMaterial){
      const m=mesh.material
      if(m.map)m.map.anisotropy=Math.min(8,this.renderer.capabilities.getMaxAnisotropy())
     }
     if(mesh.name.startsWith('Beyond')){
      const trees=groves(mesh.geometry,this.land)
      if(trees)this.world.add(trees)
      mesh.material=new T.ShaderMaterial({
       vertexShader:rangeVertex,fragmentShader:rangeFragment,side:T.DoubleSide,
       uniforms:{lcDryAir:{value:Number(this.land.size===1600)},lcRidgeShade:{value:trees?.material.userData.footprint}}
      })
     }
     if(gate)this.gate.push(mesh)
     if(!['M21','M22'].includes(k))this.blockers.push(mesh)
    }
   }
  })])
  if(this.land.size===1600)this.river=new River(this.world,this.land,this.sky,this.skyMap.texture)
  this.sward=new Sward(this.world,this.crowd.height,this.land)
  this.ready=true
 }
 trim(view:CameraPose){
  const high=view.h>20,k=[Math.floor(view.x/4),Math.ceil(view.h),this.open,Math.floor(view.y/4),Math.round(view.yaw*14),this.camera.aspect,high].join('/')
  if(k===this.lastCull)return
  this.lastCull=k
  const ca=Math.cos(view.yaw),sa=Math.sin(view.yaw),limit=Math.cos(Math.atan(.58*this.camera.aspect)+.19)
  // Village roofs fit within 6 m above the +80 m plateau. Test a conservative upper
  // bound for the ray at the rim, never discarding a roof visible through the gate.
  const eye=this.land.z(view.x,view.y)+view.h+2
  const crest=this.open?79:83.8
  for(const {batch,source,radius,village} of this.detail){
   const data=batch.instanceMatrix.array
   let j=0
   for(let i=0;i<source.length;i+=16){
    const x=source[i+12]-view.x,y=-source[i+14]-view.y,d=Math.sqrt(x*x+y*y)
    if(d>radius+14||!high&&x*sa+y*ca<d*limit-18)continue
    if(village&&view.y<875&&eye<crest&&y>20&&eye+(86.5-eye)*(905-view.y)/(y-9)<crest)continue
    for(let n=0;n<16;n++)data[j++]=source[i+n]
   }
   batch.count=j/16;batch.visible=j>0
   batch.instanceMatrix.needsUpdate=true
  }
 }
 render(s:State,view:CameraPose,dt:number,replay:boolean,fp:boolean,blow:[number,number],steady:boolean){
  if(!this.ready)return
  const p=performance.now(),b=s.chief[0],cam=this.camera
  this.open=s.gate>=1;for(const m of this.gate)m.visible=!this.open
  this.view=view;this.trim(view)
  const bounce=!replay&&!steady&&b.step>.25?.023*Math.sin(this.time*(b.mounted?8:11)):0
  this.time+=dt
  cam.position.copy(v(view,this.land.z(view.x,view.y)+view.h+bounce))
  cam.rotation.set(view.pitch,-view.yaw,0,'YXZ')
  cam.updateMatrixWorld();this.sky.position.copy(cam.position)
  this.ground.update(cam,view.h)
  this.crowd.update(s,view,dt,replay,fp,cam,this.side,blow)
  this.effects.update(s,view)
  this.sward.update(cam,view,s)
  this.light.update(this.renderer,this.world,cam,view.h)
  this.river?.update(this.renderer,cam,s.time)
  this.atmosphere.render(this.world,cam,s.time,view.h)
  const {calls,triangles}=this.renderer.info.render
  this.glStats={draws:calls,triangles,visible:this.crowd.visible,ms:performance.now()-p}
 }
 intersect(s:State):Hit|null{
  const P=this.camera.position,d=this.camera.getWorldDirection(new T.Vector3())
  let range=1100,id=-1,ground=false
  this.ray.set(P,d);this.ray.far=range
  const occ=this.ray.intersectObjects(this.blockers.filter(m=>m.visible),false)[0]
  if(occ)range=occ.distance
  for(let t=.5;t<range;t+=Math.min(1.7,t*.019+.13)){
   if(this.land.z(P.x+d.x*t,-P.z-d.z*t)>P.y+t*d.y){
    let low=t-1.9,hi=t
    for(let i=0;i<10;i++){
     const a=(low+hi)*.5
     if(this.land.z(P.x+d.x*a,-P.z-d.z*a)>P.y+a*d.y)hi=a
     else low=a
    }
    range=hi;ground=true;break
   }
  }
  if(s.people){
   const hit=pickPeople(this.land,s,P,d,range)
   id=hit.id;range=hit.range
  }else for(const a of s.units){
   if(!a.n||a.mode==='gone')continue
   const x=a.x-P.x,y=-a.y-P.z,t=x*d.x+y*d.z
   if(t<0||t>range+21)continue
   const f=Math.sin(a.angle),c=Math.cos(a.angle)
   const cross=(x-d.x*t)*c-(y-d.z*t)*f,back=(x-d.x*t)*f+(y-d.z*t)*c
   const length=Math.abs(f*d.x-c*d.z)*rows(a)*.5+Math.abs(c*d.x+f*d.z)*fieldWidth(a)*.5
   const near=Math.max(.31,Math.min(range,t-length*.79))
   if(Math.abs(cross)>fieldWidth(a)*.5+.6||Math.abs(back)>rows(a)*.5+1.4)continue
   const h=P.y+d.y*near-this.land.z(P.x+d.x*near,-P.z-d.z*near)
   if(h<-.1||h>2.58||t-length>range+.01||!this.land.clear(this.view,a,this.view.h,1.47,this.open))continue
   id=a.id;range=near
  }
  if(id<0&&!ground&&!occ)return null
  const p=P.clone().addScaledVector(d,range)
  if(p.x<1||p.x>this.land.size-1||p.z>0||p.z< -1200)return null
  return {x:p.x,y:-p.z,z:p.y,d:range,id}
 }
 point(hit:Hit|null,key:string,route:Point[]=[],face?:number,cols=26){
  this.cursor.visible=!!hit;this.ribbon.visible=!!hit&&(face!==undefined||route.length>0)
  if(!hit)return
  const mesh=this.pointers[key]
  for(const o of this.cursor.children)o.visible=o===mesh
  this.cursor.position.set(hit.x,hit.z+.04,-hit.y)
  this.cursor.rotation.y=-this.view.yaw;this.cursor.scale.setScalar(Math.max(.135,hit.d*.105))
  if(!this.ribbon.visible)return
  const pts:T.Vector3[]=[]
  const edge=(a:Point,b:Point)=>{
   const n=Math.max(1,Math.ceil(dist(a,b)/2))
   for(let i=0;i<n;i++)for(const r of [i/n,(i+1)/n]){
    const x=a.x+(b.x-a.x)*r,y=a.y+(b.y-a.y)*r
    pts.push(v({x,y},this.land.z(x,y)+.16))
   }
  }
  route.forEach((a,i)=>edge(a,route[i+1]||hit))
  this.arrows.visible=face!==undefined
  if(face!==undefined){
   const f=Math.sin(face),c=Math.cos(face),w=cols*.55
   edge(pt(hit.x-c*w,hit.y+f*w),pt(hit.x+c*w,hit.y-f*w))
   this.arrows.position.copy(v(hit,hit.z+.24));this.arrows.setDirection(new T.Vector3(f,.005,-c))
  }
  this.line.geometry.dispose();this.line.geometry=new T.BufferGeometry().setFromPoints(pts)
 }
 dispose(){
  this.sward.dispose();this.ground.dispose()
  this.river?.dispose();this.light.dispose();this.atmosphere.dispose()
  this.crowd.dispose();this.world.traverse(o=>{if(o instanceof T.Mesh){
   o.geometry.dispose()
   for(const mat of [o.material].flat()){for(const t of Object.values(mat))if(t instanceof T.Texture)t.dispose();mat.dispose()}
  }})
  this.skyMap.dispose();this.renderer.dispose()
 }
}
