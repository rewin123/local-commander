import {grassBlades} from './grassBlades.ts'
import {groundUniforms,groundGLSL} from './ground.ts'
import {daylight} from './sky.ts'
import * as T from 'three'
import {graphics} from './graphics.ts'
import {sunUniforms,shadowHeader} from './sun.ts'
import type {Terrain} from './plan.ts'

// M21 is an incised dry bed. Keep the 830 m ford and the high ground dry.
// The depressions retain at most 39 cm, so they don't change traversability.
const level=-1.61
const reaches=[[143,329],[398,594],[687,773],[893,962]]
const channel=[[0,628],[102,621],[250,590],[375,605],[470,599],[620,633],[730,622],[830,620],[960,585],[1060,573]]
function centre(x:number){
 const i=channel.findIndex(p=>p[0]>=x)
 const [a,u]=channel[i-1],[b,v]=channel[i]
 return u+(v-u)*(x-a)/(b-a)+3.4*Math.sin(Math.PI*(x-250)/58)*Math.cos(.089*x)
}

// A small, mip-filtered patch of river gravel. Rasterize ellipses once,
// including contact shade and sun-facing facets. No asset fetch or new pass.
function shingle(){
 const size=512,rgba=new Uint8Array(size*size*4)
 let seed=858
 const random=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296
 for(let i=0;i<rgba.length;i+=4){
  const v=68+random()*84
  rgba[i]=v*1.04;rgba[i+1]=v;rgba[i+2]=v*.94;rgba[i+3]=255
 }
 for(let j=0;j<17500;j++){
  const cx=random()*size,cy=random()*size
  const a=.8+(j<14200?2.45:9.1)*random()**2,b=a*(.42+.55*random())
  const theta=random()*Math.PI,c=Math.cos(theta),s=Math.sin(theta)
  const v=56+random()**2*124,hue=random()-.5
  const r=v*(1.02+.47*hue),g=v*(.97+.16*hue),blue=v*(.83-.34*hue)
  for(let y=Math.floor(cy-a*1.35);y<=cy+a*1.35;y++)
   for(let x=Math.floor(cx-a*1.35);x<=cx+a*1.35;x++){
    const dx=x-cx,dy=y-cy,u=(c*dx+s*dy)/a,w=(c*dy-s*dx)/b
    const radius=u*u+w*w
    if(radius>1.8)continue
    const i=4*((y&511)*size+(x&511))
    if(radius>1){
     const shade=.55+.25*radius
     rgba[i]*=shade;rgba[i+1]*=shade;rgba[i+2]*=shade
    }else{
     const light=.56+.57*Math.sqrt(1-radius)+(.42*dy-.72*dx)*.49/a+.11*random()
     rgba[i]=Math.min(255,r*light);rgba[i+1]=Math.min(255,g*light);rgba[i+2]=Math.min(255,blue*light)
    }
   }
 }
 const tex=new T.DataTexture(rgba,size,size)
 tex.name='M21 · shingle'
 tex.wrapS=tex.wrapT=T.RepeatWrapping
 tex.generateMipmaps=true;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter
 tex.needsUpdate=true
 return tex
}

const vertex=/* glsl */`
attribute vec3 shore;
varying vec3 bank;
varying vec3 worldPos;
varying vec4 proj;
uniform mat4 reflected;
void main(){
 worldPos=position;
 bank=shore;
 proj=reflected*vec4(position,1.);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}
`
const fragment=/* glsl */`
uniform int fx;
${shadowHeader}
${daylight}
uniform sampler2D planar,bed;
uniform mat4 reflected;
uniform samplerCube skyTex;
uniform float time,mirrorWeight;
varying vec3 bank;
varying vec3 worldPos;
varying vec4 proj;

// Height gradients give normals, second derivatives give the area of a
// refracted patch on the bed. The two calculations share time and phase.
void waves(vec2 p,float t,out vec2 slope,out vec3 curvature){
 vec4 k=vec4(7.,15.2,22.3,36.7);
 vec4 dx=vec4(.886,-.498,.276,.963),dz=vec4(.464,.867,-.961,-.270);
 vec2 bend=sin(p.yx*vec2(4.85,3.31)+p*vec2(1.7,-2.05)-t*.76);
 p+=.042*bend+.029*sin(bend.yx*1.5+p*vec2(2.14,-4.09)+t*.85);
 vec4 phase=(p.x*dx+p.y*dz)*k-t*vec4(2.23,3.8,4.87,6.42);
 vec4 a=vec4(.023,.026,.031,.019);
 vec4 grad=cos(phase)*a,deriv=-sin(phase)*k*a;
 slope=vec2(dot(grad,dx),dot(grad,dz));
 curvature=vec3(dot(deriv,dx*dx),dot(deriv,dz*dz),dot(deriv,dx*dz));
}
void main(){
 vec3 toEye=cameraPosition-worldPos;
 float range=length(toEye);
 vec3 eye=toEye/range;
 float fade=1.-smoothstep(20.,100.,range);
 vec2 p=worldPos.xz;
 float footprint=max(length(dFdx(p)),length(dFdy(p)));
 float fine=1.-smoothstep(.009,.058,footprint);
 float tail=smoothstep(.15,11.,bank.z+.85*sin(5.*bank.y)+.38*cos(6.*p.x));
 float mask=tail-.052*bank.y*bank.y;
 float depth=min(bank.x,.41*mask);
 if(depth<=.002) discard;
 float shallows=smoothstep(.002,.047,depth);
 float column=smoothstep(.008,.39,depth);
 float margin=smoothstep(.013,.146,depth);

 // A broad current in the middle, calmer eddies at the margin. Fade
 // capillary waves by pixel footprint, especially at grazing angles.
 float bars=n(p*vec2(.26,.64));
 float riffle=n(p*vec2(.83,1.21)-vec2(time*.23,0.));
 vec2 slope;vec3 unused;
 waves(p,time,slope,unused);
 vec2 ripple=vec2(sin(dot(p,vec2(57.,21.))-5.5*time+slope.y*72.),
                  cos(dot(p,vec2(12.,89.))+4.*time+slope.x*54.));
 slope=(slope+.017*ripple*fine)*(.46+.54*column)*(.72+riffle*.95)
      *(.20+.80*fade)*(1.-.84*smoothstep(.045,.44,footprint));
 vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
 vec3 r=reflect(-eye,normal);
 float fresnel=(.022+.95*pow(clamp(1.-dot(eye,normal),0.,1.),5.))*(.70+.30*margin);
 vec3 sky=lcSky(skyTex,vec3(r.x,abs(r.y),r.z));
 vec3 reflection=sky;
 if(mirrorWeight>.001){
  // Project a perturbed reflection ray in world space. Keep the distortion
  // attached to the waves as the observer turns or rolls the camera.
  vec3 bend=vec3(r.x,abs(r.y),r.z)-vec3(-eye.x,eye.y,-eye.z);
  vec4 delta=reflected*vec4(bend,0.);
  vec2 uv=.5+.5*proj.xy/proj.w;
  vec2 warp=(delta.xy-(proj.xy/proj.w)*delta.w)*(.118*range/proj.w);
  // Taper perturbation across the last pixels of wet sand and
  // near the horizon, where a single pixel covers many ripples.
  warp*=margin*(.18+.82*smoothstep(.015,.095,eye.y));
  uv+=clamp(warp,vec2(-.058),vec2(.058));
  // Filter sharp bank silhouettes where a grazing ray crosses
  // several mirror texels per output pixel. Keep fine reed tips nearby.
  vec3 mirror=texture2D(planar,uv,-.45).rgb;
  reflection=mix(sky,mirror,mirrorWeight);
 }
 vec3 sun=normalize(vec3(-.72,.84,.42));
 float highlight=max(0.,dot(r,sun));
 float glints=pow(highlight,420.)*1.72+pow(highlight,3500.)*4.2;
 float sunlit=sunShadow(worldPos,vec3(0.,1.,0.));
 glints*=sunlit*margin;

 // Refract the view down to the bed. Grain and pebbles stay anchored in
 // the ground while angle, wind and water depth change their apparent shape.
 vec3 through=refract(-eye,normal,1./1.333);
 vec2 bottom=p+through.xz*depth/max(.56,-through.y);
 vec3 gravel=texture2D(bed,bottom*.21).rgb;
 gravel=mix(gravel,texture2D(bed,mat2(.31,-.17,.17,.31)*bottom).rgb,.27);
 float clarity=1.-smoothstep(14.,55.,range);
 vec3 silt=mix(vec3(.172,.114,.057),vec3(.078,.082,.046),bars);
 vec3 water=mix(silt,vec3(.025,.069,.059),column*(.52+.34*bars));
 water*=mix(vec3(1.),gravel*2.35,clarity*(.95-.23*column));
 water*=.47+.53*margin;
 if((fx & 128)!=0 && fade>.001){
  vec3 curvature;vec2 discardSlope;
  waves(bottom+sun.xz*depth*.7,time,discardSlope,curvature);
  vec3 secondary;
  waves(bottom.yx+sun.zx*depth*.7,-time*.72,discardSlope,secondary);
  vec3 c=(curvature+.67*secondary.yxz)*min(1.08,depth*3.25);
  float area=abs((1.+c.x)*(1.+c.y)-c.z*c.z);
  float width=clamp(.19+.92*fwidth(area),.21,.95);
  float focus=.24*(1.-smoothstep(.04,.77,area))+.76*(1.-smoothstep(.0,width,area));
  float glimmer=.38+.2*sin(bottom.x*6.28+time)+.15*cos(bottom.y*4.29-time*.41)+.29*riffle;
  water+=vec3(.135,.119,.076)*focus*fade*shallows*glimmer*sunlit*(.085+.915*fine)/(1.+3.*(width-.21));
 }
 water*=.43+.57*sunlit;
 float haze=1.-exp(-range*range*.00000185-range*.00033);
 float opacity=.42+.41*column;
 float alpha=mix(opacity,1.,fresnel);
 vec3 result=(water*opacity*(1.-fresnel)+reflection*fresnel+vec3(1.,.876,.69)*glints)/alpha;
 gl_FragColor=vec4(mix(result,vec3(.68,.62,.506),haze),alpha*shallows);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}
`

// Populate small bars of water-worn cobbles on the actual bank triangles.
// Keep the originals in world coordinates and draw only the nearest stretch.
class CobbleBars{
 private rocks:Float32Array
 private visible:T.InstancedBufferAttribute
 private x=Infinity
 private z=Infinity
 readonly mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
 constructor(world:T.Scene,bed:T.DataTexture){
  const stones:number[]=[]
  let seed=93
  const rand=()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296
  for(const node of world.children){
   if(!(node instanceof T.Mesh)||!node.name.includes('Ground'))continue
   const g=node.geometry,p=g.attributes.position,index=g.index
   if(!index)continue
   const box=g.boundingBox
   if(box&&(box.min.y>level+.21||box.max.y<level-.25))continue
   for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
    const h=p.getY(a),k=p.getY(b),l=p.getY(c)
    if(Math.min(h,k,l)>level+.21||Math.max(h,k,l)<level-.25)continue
    const x=p.getX(a),z=p.getZ(a)
    if(!reaches.some(([s,e])=>x>s+3&&x<e-3))continue
    const u=p.getX(b)-x,v=p.getZ(b)-z,s=p.getX(c)-x,t=p.getZ(c)-z
    const density=Math.round(Math.abs(u*t-v*s)*30.)
    for(let j=0;j<density;j++){
     const a=Math.sqrt(rand()),b=a*rand(),c=a-b
     const X=x+u*b+s*c,Y=h+(k-h)*b+(l-h)*c,Z=z+v*b+t*c
     if(Y<level-.25||Y>level+.21)continue
     const bar=Math.sin(X*.78+Z*1.12)+.73*Math.cos(X*2.7-Z*1.91)+.5*Math.cos(X*.19)
     if(bar+rand()*1.4<.92+Math.abs(Y-level)*3.6)continue
     const size=.032+.171*rand()**3
     stones.push(X,Y-size*.20,Z,size)
    }
   }
  }
  this.rocks=new Float32Array(stones)
  this.visible=new T.InstancedBufferAttribute(new Float32Array(stones.length),4).setUsage(T.DynamicDrawUsage)
  const base=new T.SphereGeometry(1,8,5)
  const g=new T.InstancedBufferGeometry()
  g.setAttribute('position',base.attributes.position)
  g.setIndex(base.index)
  g.setAttribute('cobble',this.visible)
  base.dispose()
  const mat=new T.ShaderMaterial({
   uniforms:{...groundUniforms(),...sunUniforms(),fx:graphics,bed:{value:bed}},
   vertexShader:groundGLSL+/* glsl */`
   attribute vec4 cobble;
   varying vec3 stone,axis,pigment;
   void main(){
    vec3 seed=fract(cobble.w*vec3(127.7,317.9,512.2));
    float angle=6.28*seed.x;
    float c=cos(angle),s=sin(angle);
    mat2 rotate=mat2(c,s,-s,c);
    vec3 scale=vec3(1.,.31+.38*seed.z,.57+.42*seed.y);
    vec3 offset=scale*position*(1.+.18*sin(dot(position,vec3(3.35,1.8,2.4))+angle));
    offset.xz=rotate*offset.xz;
    axis=position/scale;
    axis.xz=rotate*axis.xz;
    float fade=1.-smoothstep(14.,24.,length(cameraPosition-cobble.xyz));
    stone=cobble.xyz+offset*cobble.w*fade;
    vec2 xy=vec2(cobble.x,-cobble.z);
    if(lcNear(xy)>0.)stone.y+=lcSoil(xy).x;
    pigment=mix(vec3(.121,.112,.103),vec3(.243,.15,.077),seed.x)*(.55+.97*seed.y);
    pigment*=.32+.68*smoothstep(-.2,.65,position.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(stone,1.);
   }`,
   fragmentShader:/* glsl */`
   uniform int fx;
   uniform sampler2D bed;
   varying vec3 stone,axis,pigment;
   ${shadowHeader}
   void main(){
    vec3 normal=normalize(axis);
    vec3 sun=normalize(vec3(-.72,.84,.42));
    vec3 halfVector=normalize(sun+normalize(cameraPosition-stone));
    float direct=sunShadow(stone,normal);
    float wet=1.-smoothstep(-1.586,-1.494,stone.y);
    float grit=texture2D(bed,stone.xz+stone.y).r;
    float light=max(0.,dot(normal,sun));
    vec3 shaded=pigment*(.39+direct*light)*(.49+1.22*grit)*(1.-.52*wet);
    float spec=pow(max(0.,dot(normal,halfVector)),43.);
    shaded+=vec3(.16,.15,.13)*direct*spec*wet;
    gl_FragColor=vec4(shaded,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
  })
  this.mesh=new T.Mesh(g,mat)
  this.mesh.name='M21 · cobbles'
  this.mesh.frustumCulled=false;this.mesh.visible=false
  world.add(this.mesh)
 }
 update(cam:T.PerspectiveCamera,near:number){
  const pos=cam.position,m=this.mesh
  if(near>=25){m.visible=false;return}
  if((this.x-pos.x)**2+(this.z-pos.z)**2>16){
   this.x=pos.x;this.z=pos.z
   const num=this.rocks
   let count=0
   for(let i=0;i<num.length;i+=4){
    if((num[i]-pos.x)**2+(num[i+2]-pos.z)**2<28**2)this.visible.setXYZW(count++,num[i],num[i+1],num[i+2],num[i+3])
   }
   m.geometry.instanceCount=count
   this.visible.clearUpdateRanges();this.visible.addUpdateRange(0,count*4)
   this.visible.needsUpdate=count>0
  }
  m.visible=m.geometry.instanceCount>0
 }
 dispose(){
  this.mesh.removeFromParent()
  this.mesh.geometry.dispose()
  this.mesh.material.dispose()
 }
}

export class River{
 private bars:CobbleBars
 private bed=shingle()
 private screen=new T.WebGLRenderTarget(512,288,{type:T.HalfFloatType,
  generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
 private camera=new T.PerspectiveCamera()
 private reflected=new T.Matrix4()
 private check=new T.Frustum()
 private segments:T.Box3[]=[]
 private surface:T.Mesh<T.BufferGeometry,T.ShaderMaterial>
 private skyAt=new T.Vector3()
 private hidden:T.Object3D[]=[]
 private reflectedGrass=new Map<T.Mesh,{full:T.InstancedBufferGeometry,mirror:T.InstancedBufferGeometry}>()
 private lastTime=-10
 private lastFx=-1
 private lastCamera=new T.Matrix4()
 private lastProjection=new T.Matrix4()
 passes=0
 constructor(private world:T.Scene,land:Terrain,private sky:T.Mesh,skyMap:T.CubeTexture){
  const pos:number[]=[],shore:number[]=[],indices:number[]=[]
  // The actual M21 height samples shape the shore. A separate horizontal
  // mesh on the bed leaves the bank, navigation height and road unchanged.
  for(const [a,b] of reaches){
   let box=new T.Box3()
   for(let x=a;x<=b;x+=.5){
    const y=centre(x)
    for(let i=0;i<=16;i++){
     const off=(i-8)*.5,h=land.z(x,y+off),j=pos.length/3
     pos.push(x,level,-y-off)
     shore.push(level-h,off,Math.min(x-a,b-x))
     if(x>a&&i>0)indices.push(j-18,j-1,j,j-18,j,j-17)
    }
    box.expandByPoint(new T.Vector3(x,level,-y-4))
    box.expandByPoint(new T.Vector3(x,level,-y+4))
    if(x===b||(x>a&&(x-a)%10===0)){
     this.segments.push(box)
     box=new T.Box3(new T.Vector3(x,level,-y-4),new T.Vector3(x,level,-y+4))
    }
   }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('shore',new T.Float32BufferAttribute(shore,3))
  geo.setIndex(indices)
  const mat=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,
   uniforms:{...sunUniforms(),fx:graphics,bed:{value:this.bed},planar:{value:this.screen.texture},skyTex:{value:skyMap},
    reflected:{value:this.reflected},time:{value:0},mirrorWeight:{value:0}},
   transparent:true,depthWrite:true})
  const m=this.surface=new T.Mesh(geo,mat)
  m.name='M21 · shallow water';m.visible=false;m.renderOrder=7
  world.add(m)
  this.bars=new CobbleBars(world,this.bed)
 }

 // The normal grass pass has already populated the visible tile buffers.
 // Reuse the same roots, wind and sunlight with fewer vertices per fan.
 private reflectGrass(group:T.Group){
  for(const band of group.children){
   if(!band.visible||!(band instanceof T.Mesh))continue
   const defs=band.material.defines
   if(!defs||defs.HEAD||!(defs.STEP<=4)){
    band.visible=false;this.hidden.push(band);continue
   }
   let pair=this.reflectedGrass.get(band)
   if(!pair){
    const full=band.geometry as T.InstancedBufferGeometry
    const mirror=grassBlades(Math.min(10,defs.LEAVES),Math.min(2,defs.SEGMENTS),defs.BATCH)
    mirror.setAttribute('tile',full.attributes.tile)
    pair={full,mirror}
    this.reflectedGrass.set(band,pair)
   }
   pair.mirror.instanceCount=pair.full.instanceCount
   band.geometry=pair.mirror
  }
 }

 // Cull the reflection separately from the main camera. Whole army draw
 // batches beyond the reach of the pools can be omitted from this pass.
 private omit(o:T.Object3D,camera:T.PerspectiveCamera){
  if(o===this.sky)return false
  if(o instanceof T.Group&&o.name==='Grass · meadow'){
   this.reflectGrass(o)
   return false
  }
  if(o===this.surface||o instanceof T.Group||o.renderOrder===900)return true
  if(!(o instanceof T.Mesh))return false
  if(o.material.transparent)return true
  if(o.geometry instanceof T.InstancedBufferGeometry){
   const point=o.material.uniforms?.point?.value
   if(point&&(point.x-camera.position.x)**2+(point.y+camera.position.z)**2>100**2)return true
  }
  return false
 }

 update(renderer:T.WebGLRenderer,source:T.PerspectiveCamera,time:number){
  const u=this.surface.material.uniforms
  u.time.value=time
  this.check.setFromProjectionMatrix(this.reflectedTemp.multiplyMatrices(source.projectionMatrix,source.matrixWorldInverse))
  // A wide, flat AABB around a low camera can pass all six frustum
  // plane tests even with only sky in view. Test the lowest corner ray
  // (including camera roll and view offsets) against the water first.
  const view=source.matrixWorld.elements,p=source.projectionMatrix.elements
  const right=view[1]/p[0],up=view[5]/p[5]
  const lowest=right*p[8]+up*p[9]-view[9]-Math.abs(right)-Math.abs(up)
  let near=Infinity
  if(source.position.y>level&&source.position.y+lowest*source.far<level)for(const box of this.segments){
   if(this.check.intersectsBox(box))near=Math.min(near,box.distanceToPoint(source.position))
  }
  this.surface.visible=near<880
  this.bars.update(source,near)
  const factor=graphics.value&64?1-T.MathUtils.smoothstep(near,42,82):0
  u.mirrorWeight.value=factor
  const width=graphics.high?1024:512
  // Release the larger reflection buffer even after leaving the river.
  if(width!==this.screen.width){this.screen.setSize(width,width*9/16);this.lastFx=-1}
  if(factor<=.001)return // Below the shader's planar texture sampling threshold.
  if(graphics.value===this.lastFx&&time===this.lastTime&&source.matrixWorld.equals(this.lastCamera)&&source.projectionMatrix.equals(this.lastProjection))return
  const mirror=this.camera
  source.getWorldDirection(this.look)
  mirror.position.copy(source.position)
  mirror.position.y=2*level-source.position.y
  this.look.y*=-1
  mirror.up.set(0,1,0).applyQuaternion(source.quaternion)
  mirror.up.y*=-1
  mirror.lookAt(this.look.add(mirror.position))
  mirror.updateMatrixWorld()
  mirror.far=source.far;mirror.near=source.near
  const projection=mirror.projectionMatrix.copy(source.projectionMatrix)
  const a=projection.elements
  // Overscan the mirror so perturbed samples near the screen edge
  // still see the bank. The padded border covers +/-5.8% UV distortion.
  a[0]*=.87;a[5]*=.87;a[8]*=-.87;a[9]*=.87;a[12]*=-.87;a[13]*=.87
  this.reflected.multiplyMatrices(projection,mirror.matrixWorldInverse)
  // Oblique near plane in the reflected camera, including replay view
  // offsets. Use the far corner mapped back into mirror view space.
  const plane=this.clip.setComponents(0,1,0,-level-.008).applyMatrix4(mirror.matrixWorldInverse)
  const n=plane.normal
  const corner=this.corner.set(Math.sign(n.x),Math.sign(n.y),1,1).applyMatrix4(mirror.projectionMatrixInverse.copy(projection).invert())
  const k=2/(n.x*corner.x+n.y*corner.y+n.z*corner.z+plane.constant*corner.w)
  a[2]=k*n.x;a[6]=k*n.y;a[10]=k*n.z+1;a[14]=k*plane.constant
  mirror.projectionMatrixInverse.copy(projection).invert()
  const previous=renderer.getRenderTarget(),shadows=renderer.shadowMap.autoUpdate
  this.skyAt.copy(this.sky.position);this.sky.position.copy(mirror.position)
  try{
   for(const node of this.world.children)if(node.visible&&this.omit(node,source)){
    node.visible=false;this.hidden.push(node)
   }
   renderer.shadowMap.autoUpdate=false
   renderer.setRenderTarget(this.screen)
   if(!renderer.autoClear)renderer.clear()
   renderer.render(this.world,mirror)
   this.lastCamera.copy(source.matrixWorld);this.lastProjection.copy(source.projectionMatrix)
   this.lastFx=graphics.value;this.lastTime=time;this.passes++
  }finally{
   renderer.setRenderTarget(previous)
   renderer.shadowMap.autoUpdate=shadows
   this.sky.position.copy(this.skyAt)
   for(const [mesh,pair] of this.reflectedGrass)mesh.geometry=pair.full
   for(const node of this.hidden)node.visible=true
   this.hidden.length=0
  }
 }
 private reflectedTemp=new T.Matrix4()
 private look=new T.Vector3()
 private clip=new T.Plane()
 private corner=new T.Vector4()
 dispose(){
  for(const {mirror} of this.reflectedGrass.values()){
   mirror.deleteAttribute('tile')
   mirror.dispose()
  }
  this.reflectedGrass.clear()
  this.bars.dispose()
  this.surface.removeFromParent()
  this.surface.geometry.dispose();this.surface.material.dispose();this.screen.dispose();this.bed.dispose()
 }
}
