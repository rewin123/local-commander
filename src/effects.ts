import * as T from 'three'
import {dist,type Point,type Terrain} from './plan.ts'
import type {State} from './sim.ts'

const vertex=/* glsl */`
attribute vec4 trail;
attribute vec4 motion;
uniform float time;
varying vec2 coord,offset;
varying float amount;
float random(float n){return fract(sin(n*51.816+19.853)*23542.741);}
void main(){
 float id=motion.w;
 vec3 pos=trail.xyz;
 float seed=random(id),a=motion.x;
 float age=fract(seed+time*(.39+seed*.17));
 float radius=(.57+age*1.78)*(.76+random(id+21.)*.57);
 // Dust is emitted near the ground, trails the feet and rises downwind.
 pos.xz+=vec2(-sin(a),cos(a))*(.23+motion.z*age*1.8)+vec2(age*1.96,.21*age);
 pos.y+=age*(.91+.49*seed);
 vec4 q=modelViewMatrix*vec4(pos,1.);
 coord=position.xy;offset=vec2(23.*seed+age*.73,age*.51);
 amount=trail.w*sin(age*3.14159)*smoothstep(.85,3.8,-q.z);
 if(motion.y>0.){
  // Local kick of chaff as the body skids, not a looping cloud tied to
  // unit speed. The action clock also makes it reproducible on a seek.
  float t=motion.y;
  vec3 hit=trail.xyz;
  hit.xz+=vec2(cos(a),sin(a))*(.09+.77*t)*motion.z+vec2(.34,.09)*t;
  hit.y+=t*(.55+.45*seed);
  radius=(.12+sqrt(t)*1.46)*(.72+.41*seed);
  q=modelViewMatrix*vec4(hit,1.);
  offset=vec2(9.7*seed+.42*t,seed*25.+t*.84);
  amount=trail.w*smoothstep(.0,.11,t)*(1.-smoothstep(.19,1.,t))*smoothstep(.45,2.,-q.z);
 }
 q.xy+=position.xy*radius*vec2(1.38,.65);
 gl_Position=projectionMatrix*q;
}`
const dust=/* glsl */`
varying vec2 coord,offset;
varying float amount;
float hash(vec2 p){
 vec3 v=fract(p.xyx*vec3(.1031,.1027,.0973));
 v+=dot(v,v.yzx+33.33);
 return fract((v.x+v.y)*v.z);
}
float noise(vec2 p){
 vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(a),hash(a+vec2(1.,0.)),f.x),mix(hash(a+vec2(0.,1.)),hash(a+1.),f.x),f.y);
}
void main(){
 float r=1.-dot(coord,coord);
 if(r<.012)discard;
 vec2 p=coord*2.7+offset;
 float clump=noise(p)*.71+noise(p*2.47)*.29;
 float haze=r*r*amount*smoothstep(.04,.69,clump);
 gl_FragColor=vec4(mix(vec3(.29,.194,.108),vec3(.82,.637,.397),clump+.15*coord.y),haze);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`
// One instanced geometry per projectile family. The local y axis runs
// from tail to tip. Match the orientation and trajectory of each volley.
function missile(profile:[number,number,number][],metalness:number){
 const g=new T.LatheGeometry(profile.map(([y,r])=>new T.Vector2(r,y)),6)
 const colors:number[]=[]
 for(let i=0;i<g.attributes.position.count;i++){
  const color=new T.Color(profile[i%profile.length][2]);colors.push(color.r,color.g,color.b)
 }
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 return new T.InstancedMesh(g,new T.MeshStandardMaterial({vertexColors:true,metalness,roughness:.43}),5500)
}
export class Effects{
 shots=missile([[-.5,0,0x563427],[-.49,.018,0x745038],[.14,.017,0x8c6441],[.16,.024,0x503225],[.21,.021,0x56493a],[.215,.008,0x9ca6af],[.44,.006,0x777e81],[.45,.017,0xc1bcb0],[.5,0,0x929998]],.23)
 arrows=missile([[-.5,0,0x4c392d],[-.46,.014,0xeee1c1],[-.35,.007,0xb7a58b],[-.34,.005,0x714431],[.41,.006,0x87653c],[.42,.015,0x828995],[.5,0,0xbcc0ca]],.16)
 stones=new T.InstancedMesh(new T.IcosahedronGeometry(.043,0),new T.MeshStandardMaterial({color:0x817263}),5500)
 trail=new T.InstancedBufferAttribute(new Float32Array(4096),4)
 motion=new T.InstancedBufferAttribute(new Float32Array(4096),4)
 dust=new T.Mesh(new T.InstancedBufferGeometry(),new T.ShaderMaterial({vertexShader:vertex,fragmentShader:dust,transparent:true,depthWrite:false,uniforms:{time:{value:0}}}))
 obj=new T.Object3D();axis=new T.Vector3(0,1,0);dir=new T.Vector3()
 constructor(public scene:T.Scene,public terrain:Terrain){
  const g=this.dust.geometry,p=new T.PlaneGeometry(2,2)
  g.setIndex(p.index);g.setAttribute('position',p.getAttribute('position'))
  g.setAttribute('trail',this.trail);g.setAttribute('motion',this.motion)
  this.dust.frustumCulled=false
  for(const mesh of [this.shots,this.arrows,this.stones]){
   mesh.frustumCulled=false
   mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
   scene.add(mesh)
  }
  scene.add(this.dust)
 }
 update(s:State,view:Point){
  let clouds=0,first=0
  this.shots.count=this.arrows.count=this.stones.count=0
  for(const a of s.units){
   const q=a.volley,d=dist(a,view)
   const slot=first;first+=a.max
   if(d<280&&a.n&&a.mode!=='gone'&&(a.speed>.7||s.time-a.combat<2)){
    const n=Math.min(a.max,d<68?19:11),p=s.people
    const width=Math.min(a.n,a.cols)*a.spacing
    for(let i=0;i<n&&clouds<1024;i++){
     const id=slot+Math.floor((i+.5)*a.max/n),j=id*12
     if(p&&p[j+7]<=0)continue
     const lateral=((i+.5)/n-.5)*width
     const x=p?p[j]:a.x+lateral*Math.cos(a.angle),y=p?p[j+1]:a.y-lateral*Math.sin(a.angle)
     const speed=p?Math.min(8,Math.hypot(p[j+4],p[j+5])):a.speed
     const lift=(.092+.021*speed)*(d<68?1:1.55)
     this.trail.setXYZW(clouds,x,this.terrain.z(x,y)+.21,-y,lift)
     this.motion.setXYZW(clouds++,p?p[j+2]:a.angle,0,speed,id)
    }
   }
   const fighters=s.people
   if(fighters&&d<105){
    for(let i=slot;i<first&&clouds<1022;i++){
     const j=i*12,act=fighters[j+9]
     if(act<6)continue
     const horse=act===7,age=fighters[j+10]
     const slide=(age-(horse?.42:.27))/(horse?1.26:.96)
     if(slide<=0||slide>=1)continue
     const x=fighters[j],y=fighters[j+1],floor=this.terrain.z(x,y)
     if(floor<-1.52)continue
     const opacity=(horse?.67:.42)*Math.min(1,(floor+1.52)*2)
     for(const side of [-1,1]){
      this.trail.setXYZW(clouds,x,floor+.116,-y,opacity)
      this.motion.setXYZW(clouds++,fighters[j+2],slide,side,i+side*63)
     }
    }
   }
   if(!q||d>390||s.time<q.start||s.time>q.start+q.duration+.22)continue
   const c=Math.cos(q.heading),f=Math.sin(q.heading),len=a.type==='A'?.84:a.type==='S'?1:1.88
   const mesh=a.type==='A'?this.arrows:a.type==='S'?this.stones:this.shots
   const x=q.to.x-q.from.x,y=q.to.y-q.from.y
   const z=this.terrain.z(q.from.x,q.from.y)+1.85,dz=this.terrain.z(q.to.x,q.to.y)+1.13-z
   for(let j=0;j<q.n;j++){
    const u=(s.time-q.start-.21*((j*73)%101)/101)/q.duration
    if(u<0||u>1)continue
    const l=q.width*((j+.5)/q.n-.5),drift=5*(Math.sin(j*95.3251)+Math.cos(j*11.01))-l*.42
    const dx=x+c*drift,dy=y-f*drift,h=4.905*q.duration*q.duration
    this.obj.position.set(q.from.x+c*l+u*dx,z+dz*u+h*u*(1-u),-q.from.y+f*l-u*dy)
    this.obj.scale.set(1,len,1)
    this.obj.quaternion.setFromUnitVectors(this.axis,this.dir.set(dx,dz+h*(1-2*u),-dy).normalize())
    this.obj.updateMatrix()
    mesh.setMatrixAt(mesh.count++,this.obj.matrix)
   }
  }
  for(const mesh of [this.shots,this.arrows,this.stones]){
   mesh.visible=mesh.count>0
   if(mesh.visible)mesh.instanceMatrix.needsUpdate=true
  }
  this.dust.visible=!!clouds;this.dust.geometry.instanceCount=clouds
  if(clouds){this.trail.needsUpdate=true;this.motion.needsUpdate=true;this.dust.material.uniforms.time.value=s.time}
 }
}
