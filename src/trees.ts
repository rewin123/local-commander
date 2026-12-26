import * as T from 'three'
import {meadowUniforms} from './meadow.ts'
import {graphics} from './graphics.ts'
import {shadowHeader,sunUniforms,type Sun} from './sun.ts'

const tau=2*Math.PI
function sequence(seed:number){
 return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}

// Four alpha-cut branch sprays. Draw at startup, then let texture filtering
// aggregate the tiny individual leaves at distance. The margins isolate mips.
function sprays(){
 const canvas=document.createElement('canvas'),random=sequence(7813)
 canvas.width=canvas.height=1024
 const ctx=canvas.getContext('2d')!
 for(let i=0;i<4;i++){
  ctx.setTransform(1,0,0,-1,(i%2)*512+256,(1+(i>>1))*512)
  const branch=(x:number,y:number,u:number,v:number,r:number)=>{
   ctx.lineCap='round';ctx.lineWidth=r;ctx.strokeStyle='#4b4534'
   ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke()
  }
  for(let j=0;j<22;j++){
   const k=Math.sqrt(random()),theta=j*2.39996
   const x=k*Math.cos(theta)*170,y=278+k*Math.sin(theta)*157
   const a=x*.36+(random()-.5)*36,b=y*.51
   branch(0,29,a,b,4)
   branch(a,b,x,y,2.4)
   for(let q=0;q<6;q++){
    const u=x+Math.cos(q*2.39)*54*random(),v=y+Math.sin(q*2.39)*56*random()
    branch(x,y,u,v,1.3)
    const shade=(.6+random()*.34)*(.84+.19*y/400)
    for(let n=0;n<8;n++){
     const px=u+random()*42-21,py=v+random()*46-23
     const angle=random()*Math.PI,size=6+random()*7
     const intensity=Math.min(255,Math.round((.53+random()*.64)*shade*255))
     ctx.fillStyle='rgb('+intensity+','+Math.round(.96*intensity)+','+Math.round(.81*intensity)+')'
     ctx.beginPath();ctx.ellipse(px,py,size,size*(.22+random()*.31),angle,0,tau);ctx.fill()
    }
   }
  }
 }
 const map=new T.CanvasTexture(canvas)
 map.name='Broadleaf sprays';map.anisotropy=2
 return map
}

const leafVertex=/* glsl */`
 varying vec2 uvSpray;
 varying vec3 pos,canopy;
 varying float shade;
 uniform float lcBreeze;
 attribute float energy;
 void main(){
  vec3 p=(instanceMatrix*vec4(position,1.)).xyz;
  vec2 gust=p.xz-vec2(2.28,-.97)*lcBreeze;
  float wave=sin(dot(gust,vec2(.65,-.43)))+.34*sin(gust.y*1.83+gust.x);
  float inset=fract(uv.y*2.);
  p.xz+=vec2(.029,-.014)*wave*inset*min(position.y,1.);
  canopy=normalize(mat3(instanceMatrix)*normal);
  shade=energy*(.95+.13*fract(dot(instanceMatrix[3].xz,vec2(.35,.76))));
  pos=p;uvSpray=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
 }
`
const leafFragment=/* glsl */`
 varying vec2 uvSpray;
 varying vec3 pos,canopy;
 varying float shade;
 uniform sampler2D sprays;
 uniform int fx;
 uniform float dry;
 #ifndef DEPTH_PASS
 ${shadowHeader}
 #endif
 void main(){
  vec4 leaf=texture2D(sprays,uvSpray);
  float footprint=length(fwidth(uvSpray));
  float distant=smoothstep(.005,.058,footprint);
  vec2 cell=abs(fract(uvSpray*2.)*2.-1.);
  // Suppress streaks on grazing clusters. Closed alpha borders isolate the
  // four atlas motifs even on mips where neighbouring pixels have mixed.
  vec3 plane=cross(dFdx(pos),dFdy(pos));
  float facingSheet=abs(dot(plane,normalize(cameraPosition-pos)))*inversesqrt(max(dot(plane,plane),1.e-25));
  float edge=smoothstep(.115,.47,facingSheet);
  leaf.a*=mix(.12,1.,edge)*mix(.68,1.3,leaf.r);
  leaf.a*=1.-smoothstep(.37,.97,dot(cell,cell));
  if(leaf.a<mix(.47,.13,distant))discard;
  #ifdef DEPTH_PASS
   gl_FragColor=vec4(1.);
  #else
   vec3 N=normalize(canopy),L=normalize(vec3(-.72,.84,.42));
   float sun=sunShadow(pos,vec3(0.,1.,0.));
   float facing=max(0.,dot(N,L)*.61+.39);
   vec3 light=mix(vec3(.79,.936,1.06),vec3(1.,.864,.636),dry);
   float rim=max(0.,dot(normalize(pos-cameraPosition),L));
   float transmit=((fx&32)==0?0.:.18+.48*rim*rim);
   vec3 fill=vec3(.239,.288,.335)*(.75+.4*N.y);
   vec3 tint=mix(vec3(.139,.202,.061),vec3(.195,.232,.076),dry);
   vec3 energy=fill+sun*light*(facing+transmit*vec3(1.05,.72,.24));
   gl_FragColor=vec4(tint*leaf.rgb*inversesqrt(max(.18,leaf.a))*shade*energy+vec3(.009,.011,.014),1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
  #endif
 }
`

const V=T.Vector3
function plant(form:number,brush=false){
 const random=sequence(14634+367*form)
 const around=(angle:number,length:number,y:number)=>new V(Math.cos(angle)*length,y,Math.sin(angle)*length)
 const bark:number[]=[],faces:number[]=[],uv:number[]=[]
 const foliage:number[]=[],canopy:number[]=[],indices:number[]=[],tex:number[]=[],energy:number[]=[]
 function wood(a:T.Vector3,b:T.Vector3,r:number,end:number,sides=5){
  const direction=b.clone().sub(a).normalize()
  a=a.clone().addScaledVector(direction,-.42*r)
  b=b.clone().addScaledVector(direction,.36*end)
  const across=new V(.3,0,.95).cross(direction).normalize()
  const front=direction.clone().cross(across),j=bark.length/3
  for(let k=0;k<=sides;k++){
   const d=across.clone().multiplyScalar(Math.cos(tau*k/sides)).addScaledVector(front,Math.sin(tau*k/sides))
   bark.push(...a.clone().addScaledVector(d,r).toArray(),...b.clone().addScaledVector(d,end).toArray())
   uv.push(k/sides,a.y*.46,k/sides,b.y*.46)
   const t=j+2*k
   if(k<sides)faces.push(t,t+2,t+1,t+1,t+2,t+3)
  }
 }
 function tuft(base:T.Vector3,angle:number,r:number,lean:number){
  const axis=around(angle,Math.cos(lean),Math.sin(lean))
  const sideways=around(angle+Math.PI*.5,1,0)
  const tip=axis.clone().cross(sideways)
  const angle2=(random()-.5)*2.
  const across=sideways.multiplyScalar(r*Math.cos(angle2)).addScaledVector(tip,r*Math.sin(angle2))
  const f=foliage.length/3,tone=.7+random()*.62
  const tile=random()*4|0,u=tile%2*.5,v=(tile>>1)*.5
  const arc=random()*.08+.02,twist=random()*.17-.08
  const centre=base.clone().addScaledVector(axis,r)
  for(let j=0;j<=1;j++)for(let i=0;i<=1;i++){
   const x=i*2-1,y=j*2-1
   const p=centre.clone().addScaledVector(across,x).addScaledVector(axis,y*r)
   p.addScaledVector(tip,r*(arc*(x*x+y*y-1)+twist*x*y))
   p.y-=r*(.13+.21*y)
   const norm=p.clone().sub(centre).multiplyScalar(.73)
   norm.x+=base.x*.23;norm.z+=base.z*.23;norm.y+=brush?.32:.12+(base.y-4)*.21
   canopy.push(...norm.normalize().toArray())
   foliage.push(...p.toArray())
   tex.push(u+.25+x*.238,v+.25+y*.238)
   energy.push(tone*(1+.18*y))
  }
  indices.push(f,f+1,f+3,f,f+3,f+2)
 }
 if(brush){
  for(let i=0;i<15;i++)tuft(new V(0,-.095,0),2.39996*i,.32+random()*.32,.4+random()*1.04)
 }else{
  const spread=[.83,1.18,1.07,.94][form],lift=[1.06,1.91,.73,1.62][form]
  const axis=[1.07,.86,.61,1.18][form],sway=random()*tau
  const joints=[new V(0,-.52,0)]
  const levels=[0,.44*lift,lift,lift+.51,lift+1.07,lift+1.53,lift+2.05,lift+2.49]
  const radii=[.46,.372,.315,.269,.23,.197,.16,.122,.075]
  for(let i=0;i<levels.length;i++){
   const shift=around(sway+i*1.14,random()*.16+levels[i]*.047,levels[i])
   const point=shift.add(around(sway,.114*levels[i],0))
   wood(joints[i],point,radii[i],radii[i+1],i<4?9:6)
   joints.push(point)
  }
  for(let i=0;i<10;i++){
   const a=i*2.39996+random()*.86
   const root=joints[3+Math.floor(i*.57)]
   const b=root.clone().add(around(a,.55+random()*.7,.4+random()*.74))
   const rise=(.31+random()*1.04)*axis
   const c=b.clone().add(around(a+random()*.74-.39,(1.82-i*.145)*spread,rise))
   const thick=.148-i*.0072
   wood(root,b,thick,thick*.69)
   const knot=b.clone().lerp(c,.42).add(around(a+.71,.16,random()*.41-.23))
   wood(b,knot,thick*.72,thick*.54)
   wood(knot,c,thick*.6,thick*.32)
   for(let j=-1;j<3;j++){
    const phi=a+j*1.37-.49
    const l=.47+random()*.88
    const d=c.clone().add(around(phi,l*spread,.09+random()*1.21))
    const branch=c.clone().lerp(b,j===2?.73:.09)
    const bend=branch.clone().lerp(d,.53).add(around(phi+.78,.095,.08))
    wood(branch,bend,.042,.024,4)
    wood(bend,d,.026,.004,3)
    for(let k=0;k<12;k++){
     const yaw=phi+k*2.39996
     const at=d.clone().lerp(branch,.055+random()*.73)
     tuft(at,yaw,.465+random()*.39,-.88+random()*2.58)
    }
   }
  }
 }
 const geo=(p:number[],idx:number[],uv:number[])=>{
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx)
  return g
 }
 const twigs=geo(bark,faces,uv),leaves=geo(foliage,indices,tex)
 twigs.computeVertexNormals()
 leaves.setAttribute('normal',new T.Float32BufferAttribute(canopy,3))
 leaves.setAttribute('energy',new T.Float32BufferAttribute(energy,1))
 return {twigs,leaves}
}

export class Woodland{
 private trees:T.Matrix4[]=[]
 private bushes:T.Matrix4[]=[]
 private bark?:T.MeshStandardMaterial
 constructor(private dry:boolean){}
 collect(n:T.Mesh){
  const name=n.geometry.name+' '+n.name+' '+n.parent?.name
  if(/\bBrush/i.test(name)){this.bushes.push(n.matrixWorld.clone());return true}
  if(!/\bOak/i.test(name))return false
  if(n.material instanceof T.MeshStandardMaterial&&/bark/i.test(n.material.name)){
   this.bark=n.material
   this.trees.push(n.matrixWorld.clone())
  }
  return true
 }
 plant(world:T.Scene,light:Sun,blockers:T.Object3D[]){
  if(!this.bark||!this.trees.length)return
  this.bark.vertexColors=false;this.bark.color.multiplyScalar(1.37)
  const texture=sprays()
  const uniforms={...sunUniforms(),fx:graphics,lcBreeze:meadowUniforms.lcBreeze,
    dry:{value:Number(this.dry)},sprays:{value:texture}}
  const shader={vertexShader:leafVertex,fragmentShader:leafFragment,uniforms,side:T.DoubleSide}
  const leaves=new T.ShaderMaterial(shader)
  leaves.addEventListener('dispose',()=>texture.dispose())
  // The cutout shadow proxy uses the exact same wind and leaf alpha as the
  // beauty pass. It must not sample the depth target it currently writes.
  const shadow=new T.ShaderMaterial({...shader,uniforms:{lcBreeze:uniforms.lcBreeze,sprays:uniforms.sprays},
   defines:{DEPTH_PASS:1},colorWrite:false})
  for(let k=0;k<=4;k++){
   const brush=k===4
   const transforms=brush?this.bushes:this.trees.filter((m,j)=>j%4===k)
   const pattern=plant(k,brush)
   const batch=(geo:T.BufferGeometry,material:T.Material,poses=transforms)=>{
    const mesh=new T.InstancedMesh(geo,material,poses.length)
    poses.forEach((v,i)=>mesh.setMatrixAt(i,v))
    mesh.computeBoundingSphere()
    world.add(mesh)
    return mesh
   }
   if(!brush){
    const bark=batch(pattern.twigs,this.bark)
    bark.name='Oak · limb'
    light.terrain(bark);blockers.push(bark)
   }
   const crown=batch(pattern.leaves,leaves)
   crown.name=brush?'Shrubs':'Oak · canopy'
   // The directional light covers only 54 m. Give it small cluster
   // bounds instead of submitting all crowns on the map in its depth pass.
   const cells=new Map<number,T.Matrix4[]>()
   for(const v of transforms){
    const cell=Math.floor(v.elements[12]/116)-Math.floor(v.elements[14]/116)*32
    let list=cells.get(cell)
    if(!list){list=[];cells.set(cell,list)}
    list.push(v)
   }
   for(const list of cells.values()){
    const proxy=batch(pattern.leaves,shadow,list)
    proxy.layers.set(3);proxy.name='Spray shadow'
   }
  }
 }
}
