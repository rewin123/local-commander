// Offline council plates from the actual GLBs. +map Y = -world Z = north.
// Orthographic projection gives an exact inverse for every map marker.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {raw} from '../src/assets.ts'
import {Terrain} from '../src/plan.ts'
import {River} from '../src/water.ts'

const valueNoise=`
float hash(vec2 p){
 vec3 h=fract(p.xyx*vec3(.1031,.1030,.0973));
 h+=dot(h,h.yzx+33.33);
 return fract((h.x+h.y)*h.z);
}
float noise(vec2 p){
 vec2 a=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+1.),f.x),f.y);
}
`
function soil(m:T.MeshStandardMaterial,height:T.DataTexture,F:boolean){
 m.normalMap=null;m.roughness=1
 m.customProgramCacheKey=()=> 'survey'+F
 m.onBeforeCompile=s=>{
  s.uniforms.survey={value:height}
  s.vertexShader='varying vec3 place;\n'+s.vertexShader.replace('#include <project_vertex>',`
   #include <project_vertex>
   place=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
  `)
  s.fragmentShader=`varying vec3 place;uniform sampler2D survey;
   ${valueNoise}
   float h(vec2 d){return texture2D(survey,(place.xz*vec2(1.,-1.)+d+1.)/(2.*vec2(textureSize(survey,0)))).r;}
   vec2 slope(float radius){
    vec2 r=vec2(radius,0.);
    return vec2(h(r)-h(-r),h(r.yx)-h(-r.yx))/(radius*2.);
   }
  `+s.fragmentShader.replace('#include <color_fragment>',`
   #include <color_fragment>
   vec2 grad=.19*slope(9.)+.36*slope(21.)+.25*slope(42.)+.2*slope(66.);
   vec2 p=place.xz;
   ${F?'grad*=.08+.92*smoothstep(.033,.088,length(grad));':
   'grad.y-=.07*smoothstep(230.,330.,-p.y)*(1.-smoothstep(752.,875.,-p.y));grad*=.14+.86*smoothstep(.029,.092,length(grad));'}
   vec2 bend=vec2(noise(p*.015),noise(p*.027))*18.;
   float n=.46*noise((p+bend)*.009)+.28*noise((p-bend)*.027)+.15*noise(p*.077)+.11*noise(p*.4);
   float green=smoothstep(.23,.79,n);
   float rock=smoothstep(.12,.37,length(grad));
   float summit=smoothstep(${F?'2.,18.':'20.,80.'},place.y);
   vec3 tint=${F?
     'mix(vec3(1.25,1.19,.98),vec3(.68,.96,.60),green)':
     'mix(vec3(1.46,1.19,1.1),vec3(.58,.91,.72),green)'};
   tint=mix(tint,tint*vec3(1.74,1.51,1.10),summit);
   diffuseColor.rgb*=tint*(1.11+.42*(noise(p*.27)-.5));
   diffuseColor.rgb=mix(diffuseColor.rgb,${F?'vec3(.39,.29,.15)':'vec3(.25,.275,.14)'},.23);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.26,.205,.135)*(.8+.46*noise(p*.21)),rock*.82);
   ${F?`float sand=1.-smoothstep(-1.85,-.03,place.y);
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.64,.52,.33),sand);`:''}
   float sunward=dot(grad,normalize(vec2(1.,-.91)));
   float exposure=clamp(sunward*5.7,-.59,.57);
   diffuseColor.rgb*=exp2(exposure);
  `).replace('#include <normal_fragment_maps>',`
   vec2 relief=grad*(.95+5.4/(1.+8.*length(grad)));
   normal=normalize(mat3(viewMatrix)*vec3(-relief.x,1.,relief.y));
  `)
 }
}
function pools(world:T.Scene,land:Terrain){
 new River(world,land,new T.Mesh(),new T.CubeTexture())
 const water=world.getObjectByName('M21 · shallow water') as T.Mesh
 water.visible=true
 water.material=new T.ShaderMaterial({
  vertexShader:`attribute vec3 shore;varying vec3 bank;varying vec2 point;
   void main(){bank=shore;point=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 bank;varying vec2 point;
   ${valueNoise}
   void main(){
    float tail=smoothstep(.15,11.,bank.z+.85*sin(5.*bank.y)+.38*cos(6.*point.x));
    float d=min(bank.x,.41*(tail-.052*bank.y*bank.y));
    if(d<=.002) discard;
    vec3 col=mix(vec3(.32,.52,.33),vec3(.041,.185,.182),smoothstep(.0,.32,d));
    gl_FragColor=vec4(col*(.95+.40*noise(point*vec2(1.,4.))),1.);
   }`
 })
}
export async function render(side:string){
 const F=side==='F',w=F?1600:1200,h=1200
 const land=new Terrain(w,new Int16Array(await raw(side+'Z')))
 const world=new T.Scene(),camera=new T.OrthographicCamera(-w/2,w/2,h/2,-h/2,1,2100)
 camera.position.set(w/2,1400,-h/2);camera.up.set(0,0,-1);camera.lookAt(w/2,0,-h/2)
 const renderer=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true})
 renderer.setSize(w*1.5,h*1.5)
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFShadowMap
 const sun=new T.DirectionalLight(0xffe6bc,3.96)
 sun.target.position.set(w/2,0,-h/2)
 sun.position.copy(sun.target.position).add(new T.Vector3(-1640,690,-1550))
 sun.castShadow=true;sun.shadow.mapSize.set(4096,4096)
 Object.assign(sun.shadow.camera,{left:-1050,right:1050,top:570,bottom:-570,near:1000,far:3700})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.bias=-.00015;sun.shadow.normalBias=.42;sun.shadow.radius=2
 world.add(sun,sun.target,new T.HemisphereLight(0xcfe2ff,0xd5a57a,1.56))
 const heights=new T.DataTexture(Float32Array.from(land.data,x=>x*.01),w/2+1,h/2+1,T.RedFormat,T.FloatType)
 if(renderer.extensions.has('OES_texture_float_linear'))heights.minFilter=heights.magFilter=T.LinearFilter
 heights.needsUpdate=true
 const mask=new T.Scene()
 const assets=F?['M21']:['M22','M24','M25','M26','M27','M28']
 const loader=new GLTFLoader()
 for(const key of assets){
  const scene=(await loader.parseAsync(await raw(key),'')).scene
  scene.updateMatrixWorld(true)
  const batches=new Map<string,T.Mesh[]>()
  scene.traverse(o=>{
   if(!(o instanceof T.Mesh)||o.name.startsWith('Beyond'))return
   const id=o.geometry.uuid+o.material.uuid
   if(!batches.has(id))batches.set(id,[])
   batches.get(id)!.push(o)
  })
  for(const set of batches.values()){
   const first=set[0],mat=first.material as T.MeshStandardMaterial
   const ground=first.name.includes('Ground'),road=first.name.includes('Cartway')||first.name.includes('Via')
   if(!mat.userData.plate){
    mat.userData.plate=true
    if(ground)soil(mat,heights,F)
    if(road){mat.color.multiplyScalar(1.69);mat.emissive.setRGB(.08,.046,.017);mat.normalMap=null}
    if(key==='M24'&&/(linen|hide)/i.test(mat.name))mat.emissive.setRGB(.48,.37,.22)
    if(key==='M28'&&!road)mat.color.multiplyScalar(4.5)
    if(key==='M26'||key==='M25')mat.emissive.setRGB(.35,.26,.12)
   }
   const batch=new T.InstancedMesh(first.geometry,mat,set.length)
   set.forEach((v,i)=>batch.setMatrixAt(i,v.matrixWorld))
   batch.castShadow=!road;batch.receiveShadow=true
   world.add(batch)
   // The lintel of the gate covers the two hinged doors in vertical projection.
   let lintel=false
   for(let p:T.Object3D|null=first;p;p=p.parent)if(p.name.includes('Lintel'))lintel=true
   const stamp=road?0xff0000:lintel?0x0000ff:key==='M25'||key==='M26'?0x00ff00:key==='M27'?0x0000ff:0
   if(stamp){
    const silhouette=new T.InstancedMesh(first.geometry,new T.MeshBasicMaterial({color:stamp}),set.length)
    silhouette.instanceMatrix=batch.instanceMatrix
    mask.add(silhouette)
   }
  }
 }
 if(F)pools(world,land)
 const sceneMap=new T.WebGLRenderTarget(w*2,h*2,{type:T.HalfFloatType,samples:4})
 renderer.setRenderTarget(sceneMap)
 renderer.render(world,camera)
 const corners=[[0,0],[0,h],[w,0],[w,h]]
 const errorM=Math.max(...corners.map(([x,y])=>{
  const q=new T.Vector3(x,0,-y).project(camera)
  return Math.hypot((q.x+1)*w/2-x,(q.y+1)*h/2-y)
 }))
 if(errorM>.001)throw new Error('Unregistered survey')
 const stats={errorM,models:assets,width:w*1.5,height:h*1.5,north:'+Y',bounds:[0,0,w,h],...renderer.info.render}
 const marks=new T.WebGLRenderTarget(w*2,h*2,{samples:4})
 renderer.setRenderTarget(marks);renderer.render(mask,camera)
 const mat=new T.ShaderMaterial({vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader:paint,uniforms:{fort:{value:!F},picture:{value:sceneMap.texture},marks:{value:marks.texture},stroke:{value:false}}})
 const plane=new T.Mesh(new T.PlaneGeometry(2,2),mat)
 plane.frustumCulled=false
 const snap=(stroke:boolean)=>{
  mat.uniforms.stroke.value=stroke
  renderer.setRenderTarget(null);renderer.render(plane,camera)
  return renderer.domElement.toDataURL('image/jpeg',.962)
 }
 return {...stats,before:snap(false),after:snap(true)}
}
const paint=`
varying vec2 st;
uniform sampler2D picture,marks;
uniform bool stroke,fort;
${valueNoise}
vec3 read(vec2 p){return texture2D(picture,p).rgb;}
float y(vec2 p){return dot(read(p),vec3(.299,.587,.114));}
void main(){
 vec2 d=1./vec2(textureSize(picture,0));
 vec3 base=read(st),color=base;
 if(stroke){
  // Orient the four overlapping Kuwahara windows along local edges.
  vec2 gx=vec2(2.6*d.x,0.),gy=vec2(0.,2.6*d.y);
  vec2 grad=vec2(y(st+gx)-y(st-gx),y(st+gy)-y(st-gy));
  float a=atan(grad.y,grad.x+1e-8)+.31*(noise(st/d*.044)-.5);
  vec2 u=d*vec2(cos(a),sin(a)),v=d*vec2(-sin(a),cos(a));
  float total=0.;vec3 mean=vec3(0.);
  for(int q=0;q<4;q++){
   vec2 x=(q<2?u:-u)*1.25,t=(q%2==0?v:-v)*1.68;
   vec3 m=vec3(0.),sq=vec3(0.);
   for(int i=0;i<4;i++)for(int j=0;j<5;j++){
    vec3 c=read(st+float(i)*x+float(j)*t*1.28);
    m+=c;sq+=c*c;
   }
   m*=.05;
   float variance=dot(abs(sq*.05-m*m),vec3(1.));
   float weight=1./(1.+pow(variance*1350.,1.92));
   total+=weight;mean+=m*weight;
  }
  color=mix(base,mean/total,.86);
  color*=1.+.065*(noise(st/d*vec2(.52,1.3))-.5);
 }
 color=mix(vec3(dot(color,vec3(.299,.587,.114))),color,1.17);
 if(stroke){
  // Soften the dirt shoulders, letting local soil colour and the textured cart ruts show through.
  vec2 p=st/d;
  vec2 flow=p*.022;
  float bias=noise(flow*.28)-.5;
  vec2 field=mat2(.57,.82,-.82,.57)*p;
  field.y+=noise(flow)*17.+bias*47.;
  float dab=noise(field*vec2(.074,.21))-.5;
  float ridge=noise(field*vec2(.126,.552))-.5;
  color*=1.+.32*dab+.095*ridge;
  vec2 warp=vec2(noise(p*.028),noise(p*.05+11.))-.5;
  float road=0.,wall=0.,gate=0.,shade=0.;
  for(int j=-4;j<=4;j++)for(int i=-4;i<=4;i++){
   vec2 r=vec2(i,j);
   float weight=exp(-dot(r,r)*.11);
   road+=texture2D(marks,st+d*(r*2.+warp*5.)).r*weight;
   vec3 detail=texture2D(marks,st+d*r*1.5).rgb;
   wall+=detail.g*weight;

   shade+=texture2D(marks,st+d*(r*1.36+vec2(-3.,8.))).g*weight;
  }
  // The wooden lintel spans less than four CSS pixels at the council table.
  // Widen its dark contour with a smooth, densely sampled brush.
  if(fort){
   for(int j=-7;j<=7;j++)for(int i=-7;i<=7;i++){
    vec2 r=vec2(i,j);
    gate+=texture2D(marks,st+d*(r*1.72+vec2(0.,2.))).b*exp(-dot(r,r)*.064);
   }
  }
  float grit=noise(p*.123)*.34+noise(p*.032)*.66;
  color=mix(color,vec3(.57,.37,.165)*(.58+grit*.72),.69*smoothstep(.06,.89,road/26.));
  color*=1.-.73*smoothstep(.12,5.4,shade);
  color=mix(color,vec3(.82,.62,.34)*(.68+grit*.65),.9*smoothstep(1.,5.6,wall));
  if(gate>.02)color=mix(color,vec3(.147,.045,.009)*(.74+grit*.65),smoothstep(.68,5.75,gate));
 }
 color=max(color,vec3(.001));
 color=pow(color,vec3(.48))*.99;
 gl_FragColor=vec4(color,1.);
}`

// Inspect the compressed output in browser at a typical council width.
// Each measurement uses map coordinates and reports 8-bit luma.
export async function inspect(jpeg:string,side:string){
 const F=side==='F',image=new Image(),c=document.createElement('canvas')
 image.src=jpeg
 await image.decode()
 c.width=550;c.height=F?413:550
 const ctx=c.getContext('2d')!
 ctx.imageSmoothingQuality='high'
 ctx.drawImage(image,0,0,c.width,c.height)
 const {data}=ctx.getImageData(0,0,c.width,c.height)
 function sample(x:number,y:number,r:number){
  const u=Math.floor(x*c.width/(F?1600:1200)),v=c.height-1-Math.floor(y*c.height/1200)
  let sum=0
  for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
   const k=((v+j)*c.width+u+i)*4
   sum+=.299*data[k]+.587*data[k+1]+.114*data[k+2]
  }
  return Math.round(sum/(2*r+1)**2)
 }
 return F?{ridgeSun:sample(990,440,4),ridgeShadow:sample(990,383,4)}:
 {lintel:sample(610,901,1),wall:sample(576,901,1),crossings:[405,705].map(x=>({
   x,through:sample(x,485,0),wall:sample(x+29,485,0),shade:sample(x+29,481,0)}))}
}
