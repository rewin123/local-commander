import * as T from 'three'
import {graphics} from './graphics.ts'
import {sunUniforms} from './sun.ts'

// Render the army once into a linear HDR buffer. The original depth-stencil
// attachment both masks projected shadows and supplies the post passes.
const vertex=`
varying vec2 st;
void main(){
 st=position.xy*.5+.5;
 gl_Position=vec4(position.xy,0.,1.);
}`
const common=`
varying vec2 st;
uniform int fx;
uniform highp sampler2D zScene;
uniform vec2 clipping,pixel;
uniform mat4 inverseLens;
uniform mat4 eye;
uniform float height,climate;
float distanceZ(vec2 at){
 float z=texture(zScene,at).x;
 return clipping.x*clipping.y/(clipping.x+(1.-z)*(clipping.y-clipping.x));
}
vec3 ray(vec2 at){return (inverseLens*vec4(at*2.-1.,1.,1.)).xyz;}
vec3 viewPos(vec2 at){return ray(at)*distanceZ(at);}
`

// Two integrals and a local depth estimate share the same half-resolution
// sample. Keep the eye-space depth for the joint bilateral upsample.
const skyCover=`
uniform float clockTime;
uniform highp sampler3D air;
float gap(vec2 p){
 // A projection of slowly advected cloud gaps along the sunlight vector.
 // Smooth the value-noise lattice so no square edges show up in the field.
 vec2 q=mat2(.0031,-.0024,.0024,.0031)*p;
 vec2 uv=(floor(q)+smoothstep(vec2(0.),vec2(1.),fract(q))+.5)/32.;
 float low=texture(air,vec3(uv,.342)).x;
 float high=texture(air,vec3(p*.00037,.782)).x;
 return smoothstep(.264,.633,low*.73+high*.27);
}
`
const transport=common+skyCover+`
uniform float focal;
uniform highp sampler2DShadow lcDepth;
uniform mat4 lcLight;
uniform float lcPower;
float contact(vec2 at,vec3 p,float jitter){
 vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
 vec3 a=viewPos(at+x)-p,b=p-viewPos(at-x);
 vec3 c=viewPos(at+y)-p,d=p-viewPos(at-y);
 // Derive the normal on the nearer *surface*, not across a silhouette.
 vec3 n=cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d);
 n*=inversesqrt(max(dot(n,n),1.e-16));
 float radius=clamp(-p.z*.072,.165,.61);
 float pixels=clamp(radius*focal/-p.z,3.,46.);
 float phi=6.2831853*jitter;
 vec2 v=vec2(cos(phi),sin(phi));
 float sum=0.;
 for(int i=0;i<12;i++){
  vec2 offs=round(v*(1.+pixels*((float(i)+.5)/12.)));
  vec3 rel=viewPos(at+pixel*offs)-p;
  float sq=dot(rel,rel);
  float falloff=max(0.,1.-sq/(radius*radius));
  float horizon=max(0.,(dot(n,rel)-.004)*inversesqrt(sq+.000025)-.065);
  sum+=falloff*horizon;
  v=mat2(-.73737,.67549,-.67549,-.73737)*v;
 }
 return min(sum*.181,.49)*(1.-smoothstep(20.,57.,-p.z));
}
vec2 scatter(vec3 dir,float len,float jitter){
 const vec3 sun=normalize(vec3(-.72,.84,.42));
 float trans=1.,light=0.;
 // Quadratic steps keep the shortest intervals at the eye. Both the
 // low-lying dust and cloud shadows move in world space with simulation time.
 vec3 wind=vec3(.39,0.,-.18)*clockTime;
 float extent=min(len,1750.);
 float observer=1.-.94*smoothstep(18.,280.,height);
 for(int i=0;i<10;i++){
  float u=float(i)*.1;
  float stepLen=(.01+.2*u)*extent;
  vec3 p=eye[3].xyz+dir*(extent*u*u+stepLen*mix(.26,.74,jitter));
  vec3 sampleAt=p-wind;
  float plume=texture(air,sampleAt*vec3(.0017,.008,.0017)).x;
  float fleck=texture(air,sampleAt*vec3(.0051,.017,.0051)).x;
  float density=.00043+.00103*smoothstep(.22,.85,.67*plume+.33*fleck);
  density*=mix(.84,1.,climate);
  density*=exp(-max(0.,p.y)*.009)*observer;
  // Project broad gaps in the cloud layer along the light direction.
  vec2 corridor=sampleAt.xz-p.y*(sun.xz/sun.y);
  float beam=.12+.88*gap(corridor);
  // One hardware-filtered comparison per nearby sample is sufficient:
  // the integral plus the bilateral resolve already softens the penumbra.
  if((fx & 16)!=0&&lcPower>0.&&extent*u*u<70.){
   vec3 q=(lcLight*vec4(p,1.)).xyz*.5+.5;
   float border=max(abs(q.x-.5),abs(q.y-.5));
   if(border<.497&&q.z>0.&&q.z<1.){
    float cover=texture(lcDepth,q-vec3(0.,0.,.00013));
    beam*=mix(1.,cover,(1.-smoothstep(.404,.495,border))*lcPower);
   }
  }
  float absorbed=1.-exp(-density*stepLen);
  light+=trans*absorbed*beam;
  trans*=1.-absorbed;
 }
 return vec2(1.-trans,light);
}
void main(){
 vec2 at=(floor(st/pixel)+.5)*pixel;
 vec3 p=viewPos(at);
 float z=-p.z;
 float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
 float ao=0.;
 vec2 fog=vec2(0.);
 // The first-person arms use a forced depth of .55.
 if(z>.24){
  if((fx & 8)!=0&&z<57.)ao=contact(at,p,jitter);
  if((fx & 512)!=0&&height<850.)fog=scatter(mat3(eye)*normalize(p),length(p),jitter);
 }
 gl_FragColor=vec4(fog,ao,z);
}`

// Do not let a single invalid material sample poison an entire bloom pyramid.
// The full-size resolve borrows the nearest neighbour for that pixel only.
const hdrGuard=`
bool invalidLight(vec3 c){
 return any(isnan(c))||any(isinf(c))||any(greaterThan(abs(c),vec3(65000.)));
}
`
// Threshold in linear, pre-ACES space. Average the surviving radiance rather
// than clamping the HDR source before extracting tiny metallic highlights.
const down=hdrGuard+`
varying vec2 st;
uniform sampler2D source;
uniform bool extract;
uniform vec2 span;
vec3 gatherLight(vec2 at){
 vec3 c=texture(source,at).rgb;
 if(invalidLight(c))return vec3(0.);
 if(!extract)return c;
 float b=max(c.r,max(c.g,c.b));
 // Tiny gaps in ribbons can reveal a single hot background sample.
 // Bloom should not turn that subpixel gap into a flash several metres wide.
 if(b>1.3){
  vec2 texel=1./vec2(textureSize(source,0));
  vec3 rim=textureLod(source,at+vec2(texel.x,0.),0.).rgb+textureLod(source,at-vec2(texel.x,0.),0.).rgb
          +textureLod(source,at+vec2(0.,texel.y),0.).rgb+textureLod(source,at-vec2(0.,texel.y),0.).rgb;
  if(invalidLight(rim))return vec3(0.);
  float cap=1.09+.86*max(rim.r,max(rim.g,rim.b));
  c*=min(1.,cap/b);
  b=min(b,cap);
 }
 float soft=clamp(b-.79,0.,.50);
 return min(c,vec3(16.))*(max(b-1.04,soft*soft)/max(b,.0001));
}
void main(){
 vec2 h=span;
 vec3 sum=gatherLight(st+h)+gatherLight(st-h)+gatherLight(st+vec2(h.x,-h.y))+gatherLight(st+vec2(-h.x,h.y));
 gl_FragColor=vec4(sum*.25,1.);
}`

const resolve=common+skyCover+hdrGuard+`
uniform sampler2D source,medium,small,wide,halo;
uniform vec2 lowSize;
vec3 upsample(float z){
 vec2 t=st*lowSize-.5,base=floor(t),f=fract(t);
 vec4 weighted=vec4(0.);
 for(int j=0;j<4;j++){
  vec2 k=vec2(j&1,j>>1);
  vec4 a=texture(medium,(base+k+.5)/lowSize);
  vec2 s=mix(1.-f,f,k);
  float err=abs(z-a.w)/(.028+.027*z);
  float w=(s.x*s.y+.032)/(1.+err*err);
  weighted+=vec4(a.xyz,1.)*w;
 }
 // Sparse geometry with no matching depth gets a local analytic fallback.
 float amount=(fx & 512)!=0&&height<850.?1.-exp(-.00087*z*(1.-.94*smoothstep(18.,280.,height))):0.;
 return mix(vec3(amount,amount*.58,0.),weighted.xyz/max(weighted.w,1.e-7),smoothstep(.0007,.009,weighted.w));
}
vec3 blurLight(sampler2D sourceTex,vec2 r){
 vec2 a=vec2(r.x,r.y*.36),b=vec2(r.x*.36,-r.y);
 return (texture(sourceTex,st+a).rgb+texture(sourceTex,st-a).rgb+texture(sourceTex,st+b).rgb+texture(sourceTex,st-b).rgb)*.25;
}
// Reduce subpixel shimmer on narrow stems and spear shafts. Smooth along
// an edge when there is one. Isolated highlights are limited in linear
// light before the tone curve. No temporal history to ghost on replay cuts.
vec3 settle(vec3 c){
 vec2 x=vec2(pixel.x,0.),y=vec2(0.,pixel.y);
 vec3 a=texture(source,st-x).rgb,b=texture(source,st+x).rgb;
 vec3 d=texture(source,st-y).rgb,e=texture(source,st+y).rgb;
 if(invalidLight(a+b+d+e))return c;
 const vec3 luma=vec3(.2126,.7152,.0722);
 float v=dot(c,luma);
 vec4 neighbours=vec4(dot(a,luma),dot(b,luma),dot(d,luma),dot(e,luma));
 float peak=max(max(neighbours.x,neighbours.y),max(neighbours.z,neighbours.w));
 float cap=.34+2.6*peak;
 if(v>cap)c*=cap/v;
 vec4 err=abs(neighbours-min(v,cap));
 vec2 axis=vec2(err.x+err.y,err.z+err.w);
 float contrast=(axis.x+axis.y)/(.075+v+peak);
 vec3 along=mix((a+b)*.5,(d+e)*.5,axis.x/(axis.x+axis.y+.00001));
 return mix(c,along,.35*smoothstep(.42,1.53,contrast));
}
void main(){
 vec3 c=texture(source,st).rgb;
 if(invalidLight(c)){
  c=texture(source,st+vec2(pixel.x,0.)).rgb;
  if(invalidLight(c))c=texture(source,st-vec2(pixel.x,0.)).rgb;
  if(invalidLight(c))c=vec3(.11,.076,.044);
 }
 float z=distanceZ(st);
 if((fx & 2048)!=0)c=settle(c);
 if((fx & 520)!=0&&z>.24){
  vec3 m=upsample(z);
  c*=1.-m.z;
  if((fx & 512)!=0){
   vec3 dir=mat3(eye)*normalize(ray(st));
   float mu=max(0.,dot(dir,normalize(vec3(-.72,.84,.42))));
   bool sky=z>clipping.y*.99;
   if(!sky){
    vec3 pos=eye[3].xyz+mat3(eye)*ray(st)*z;
    vec2 corridor=pos.xz-clockTime*vec2(.39,-.18)-pos.y*vec2(-.72,.42)/.84;
    float opening=gap(corridor);
    float mask=(1.-smoothstep(68.,267.,height))*(.48+.52*smoothstep(3.,56.,z));
    vec3 shade=mix(vec3(.48,.57,.72),vec3(1.09,1.065,1.023),opening);
    c*=mix(vec3(1.),shade,mask);
   }
   // Cooler air in shadow, straw-coloured dust in sun. Mountains remain
   // slightly darker than the sky instead of dissolving into uniform grey.
   float glint=.062+.23*pow(mu,4.)+.76*pow(mu,28.);
   float strength=sky?.165*(1.-smoothstep(.018,.24,dir.y)):.862;
   vec3 ambient=mix(vec3(.265,.371,.48),vec3(.355,.382,.43),climate);
   vec3 light=mix(vec3(.87,.914,1.),vec3(1.,.718,.413),climate);
   vec3 inscatter=m.x*ambient+m.y*glint*light;
   c+=strength*(inscatter-c*m.x);
  }
 }
 if((fx & 1024)!=0){
  c+=.18*blurLight(small,pixel*3.1)+.14*blurLight(wide,pixel*7.9)+.16*blurLight(halo,pixel*17.);
 }
 if((fx & 2048)!=0){
  float luma=dot(c,vec3(.2126,.7152,.0722));
  float toe=1.-smoothstep(.0,.37,luma);
  vec3 shadows=mix(vec3(.868,.948,1.),vec3(.93,.938,1.035),climate);
  vec3 lit=mix(vec3(1.012,1.,.99),vec3(1.042,1.007,.968),climate);
  c*=mix(lit,shadows,toe);
  // A soft lens falloff, with the largest change confined to the corners.
  vec2 centred=(st-.5)*vec2(1.49,1.16);
  c*=1.-.093*smoothstep(.12,1.,dot(centred,centred));
 }
 gl_FragColor=vec4(max(c,vec3(0.)),1.);
 if((fx & 2048)!=0){
  #include <tonemapping_fragment>
 }
 #include <colorspace_fragment>
}`

function densityTexture(){
 const bytes=new Uint8Array(32*32*32)
 let seed=0x8d1e
 for(let i=0;i<bytes.length;i++){
  seed=(Math.imul(1664525,seed)+1013904223)|0
  bytes[i]=seed>>>24
 }
 const tex=new T.Data3DTexture(bytes,32,32,32)
 tex.format=T.RedFormat;tex.minFilter=tex.magFilter=T.LinearFilter
 tex.wrapS=tex.wrapT=tex.wrapR=T.RepeatWrapping;tex.needsUpdate=true
 return tex
}

const buffer=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false})
export class Atmosphere{
 private depth=new T.DepthTexture(1,1,T.UnsignedInt248Type)
 private hdr:T.WebGLRenderTarget
 private medium=buffer()
 private bloom=[buffer(),buffer(),buffer()]
 readonly density=densityTexture()
 private res=new T.Vector2()
 private ortho=new T.Camera()
 private scene=new T.Scene()
 private tri:T.Mesh<T.BufferGeometry,T.ShaderMaterial>
 private common={climate:{value:1},pixel:{value:new T.Vector2()},lowSize:{value:new T.Vector2()},inverseLens:{value:new T.Matrix4()},eye:{value:new T.Matrix4()},clipping:{value:new T.Vector2()},height:{value:0},clockTime:{value:0},fx:graphics,zScene:{value:this.depth},air:{value:this.density},focal:{value:1}}
 private volume:T.ShaderMaterial
 private filter:T.ShaderMaterial
 private final:T.ShaderMaterial
 constructor(private r:T.WebGLRenderer,dry:number){
  this.common.climate.value=dry
  this.depth.format=T.DepthStencilFormat
  this.hdr=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthTexture:this.depth,stencilBuffer:true,samples:Math.min(2,r.capabilities.maxSamples)})
  this.medium.texture.magFilter=this.medium.texture.minFilter=T.NearestFilter
  const pass=(fragmentShader:string,uniforms:Record<string,T.IUniform>)=>new T.ShaderMaterial({vertexShader:vertex,fragmentShader,uniforms,depthWrite:false,depthTest:false})
  this.volume=pass(transport,{...this.common,...sunUniforms()})
  this.filter=pass(down,{source:{value:null},span:{value:new T.Vector2()},extract:{value:false}})
  const [a,b,c]=this.bloom
  this.final=pass(resolve,{...this.common,source:{value:this.hdr.texture},medium:{value:this.medium.texture},small:{value:a.texture},wide:{value:b.texture},halo:{value:c.texture}})
  const geom=new T.BufferGeometry()
  geom.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3))
  this.tri=new T.Mesh(geom,this.final);this.tri.frustumCulled=false;this.scene.add(this.tri)
 }
 private pass(material:T.ShaderMaterial,output:T.WebGLRenderTarget|null){
  this.tri.material=material;this.r.setRenderTarget(output);this.r.render(this.scene,this.ortho)
 }
 render(scene:T.Scene,camera:T.PerspectiveCamera,time:number,height:number){
  const r=this.r,u=this.common
  r.getDrawingBufferSize(this.res)
  const {x:w,y:h}=this.res
  if(!w||!h)return
  if(this.hdr.width!==w||this.hdr.height!==h){
   this.hdr.setSize(w,h)
   this.medium.setSize(Math.ceil(w/2),Math.ceil(h/2))
   this.bloom.forEach((v,i)=>v.setSize(Math.ceil(w/(4<<i)),Math.ceil(h/(4<<i))))
   u.pixel.value.set(1/w,1/h);u.lowSize.value.set(this.medium.width,this.medium.height)
  }
  u.clipping.value.set(camera.near,camera.far);u.height.value=height
  u.clockTime.value=time;u.focal.value=camera.projectionMatrix.elements[5]*h*.5
  u.inverseLens.value.copy(camera.projectionMatrixInverse);u.eye.value.copy(camera.matrixWorld)
  const auto=r.info.autoReset
  r.info.autoReset=false;r.info.reset()
  try{
   r.setRenderTarget(this.hdr);r.render(scene,camera)
   if(graphics.value&520)this.pass(this.volume,this.medium)
   if(graphics.value&1024){
    let source=this.hdr
    for(const level of this.bloom){
     const u=this.filter.uniforms
     u.source.value=source.texture;u.span.value.set(.25/level.width,.25/level.height);u.extract.value=source===this.hdr
     this.pass(this.filter,level);source=level
    }
   }
   this.pass(this.final,null)
  }finally{r.info.autoReset=auto}
 }
 dispose(){
  this.hdr.dispose();this.medium.dispose();this.bloom.forEach(t=>t.dispose())
  this.density.dispose();this.tri.geometry.dispose()
  for(const m of [this.volume,this.filter,this.final])m.dispose()
 }
}
