import {meadowUniforms,meadowGLSL,meadowFloor} from './meadow.ts'
import * as T from 'three'
import {graphics} from './graphics.ts'

// Local orthographic shadow clip around the observer. Hardware depth comparison
// supplies the bilinear filter at each tap. The last 10% fades into ambient shade.
const resolution=1536
const uniforms={lcDepth:{value:null as T.DepthTexture|null},lcLight:{value:new T.Matrix4()},lcPower:{value:0}}
export const sunUniforms=()=>uniforms
export const shadowHeader=/* glsl */`
uniform highp sampler2DShadow lcDepth;
uniform mat4 lcLight;
uniform float lcPower;
float sunShadow(vec3 w,vec3 normal){
 if((fx & 16)==0||lcPower<=0.)return 1.;
 vec3 q=(lcLight*vec4(w+normal*.019,1.)).xyz*.5+.5;
 float edge=max(abs(q.x-.5),abs(q.y-.5));
 if(edge>.497||q.z<0.||q.z>1.)return 1.;
 q.z-=.000117;
 vec2 r=vec2(1.12,0.51)/float(textureSize(lcDepth,0).x);
 float f=texture(lcDepth,q)*.24;
 f+=.19*(texture(lcDepth,q+vec3(r,0.))+texture(lcDepth,q-vec3(r,0.)));
 r=vec2(-r.y,r.x);
 f+=.19*(texture(lcDepth,q+vec3(r,0.))+texture(lcDepth,q-vec3(r,0.)));
 return mix(1.,f,(1.-smoothstep(.404,.495,edge))*lcPower);
}
`
// A seamless, band-limited tile. Four channels share one sampler. RG hold
// derivatives in XZ, B holds grain, A is a broader roughness/colour variation.
function detailTile(){
 const n=256,d=new Uint8Array(n*n*4),h=new Float32Array(n*n)
 let seed=18309
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 for(let k=4;k<=256;k*=2){
  const grid=Float32Array.from({length:k*k},random)
  const at=(x:number,y:number)=>grid[(x%k)+k*(y%k)]
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const u=x*k/n,v=y*k/n,i=u|0,j=v|0,a=u-i,b=v-j
   const f=((1-a)*at(i,j)+a*at(i+1,j))*(1-b)+((1-a)*at(i,j+1)+a*at(i+1,j+1))*b
   h[y*n+x]+=(f-.5)*Math.pow(4/k,.34)
   if(k===16)d[(y*n+x)*4+3]=Math.min(255,Math.max(0,128+h[y*n+x]*130))
  }
 }
 const at=(x:number,y:number)=>h[(x&255)+256*(y&255)]
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const i=(x+n*y)*4
  d[i]=T.MathUtils.clamp(128+(at(x-1,y)-at(x+1,y))*280,0,255)
  d[i+1]=T.MathUtils.clamp(128+(at(x,y-1)-at(x,y+1))*280,0,255)
  d[i+2]=T.MathUtils.clamp(128+at(x,y)*110,0,255)
 }
 const t=new T.DataTexture(d,n,n)
 t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter
 t.generateMipmaps=true;t.anisotropy=4;t.needsUpdate=true
 return t
}
export class Sun{
 cam=new T.OrthographicCamera(-27,27,27,-27,.5,180)
 map=new T.WebGLRenderTarget(resolution,resolution,{depthTexture:new T.DepthTexture(resolution,resolution,T.UnsignedIntType)})
 opaque=new T.MeshDepthMaterial({side:T.DoubleSide,colorWrite:false})
 staticMeshes:T.Mesh[]=[];textures=detailTile()
 dir=new T.Vector3(-.72,.84,.42).normalize()
 ready=false
 constructor(){
  const depth=this.map.depthTexture!
  depth.compareFunction=T.LessEqualCompare;depth.magFilter=depth.minFilter=T.LinearFilter
  uniforms.lcDepth.value=depth;uniforms.lcPower.value=0
  this.cam.layers.set(3)
 }
 terrain(mesh:T.Mesh,casts=true){
  const m=mesh.material
  if(!(m instanceof T.MeshStandardMaterial)||mesh.name.startsWith('Beyond'))return
  if(casts){mesh.layers.enable(3);this.staticMeshes.push(mesh)}
  if(m.userData.lcSun)return
  m.userData.lcSun=true
  const leaf=/leaf|reed|linen/i.test(m.name)
  const soil=/field|soil|scree/i.test(m.name)
  const meadow=/^field[FG]/i.test(m.name)||mesh.name.includes('Ground')
  m.customProgramCacheKey=()=> 'lc-soil-'+Number(soil)+Number(leaf)+Number(meadow)
  m.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,uniforms,meadow?meadowUniforms:{},{fx:graphics,lcTile:{value:this.textures}})
   // Warp both soil frequencies in world space at the vertices. Shared
   // tile edges keep identical phase, with no extra texture reads or camera drift.
   const ground=soil?'varying vec2 lcGround;\n':''
   shader.vertexShader=ground+'varying vec3 lcWorld;\n'+shader.vertexShader.replace('#include <project_vertex>',`
    #include <project_vertex>
    vec4 lcLocal=vec4(transformed,1.);
    #ifdef USE_INSTANCING
     lcLocal=instanceMatrix*lcLocal;
    #endif
    lcWorld=(modelMatrix*lcLocal).xyz;
    ${soil?`vec2 p=lcWorld.xz;
    lcGround=p+.91*sin(mat2(.233,.117,-.092,.296)*p)
              +.62*sin(mat2(.138,-.164,.186,.121)*p+5.)
              +4.32*sin(mat2(.0184,.0231,-.0161,.0213)*p);`:''}
   `)
   shader.fragmentShader=(meadow?meadowGLSL:'')+ground+'varying vec3 lcWorld; uniform int fx; uniform sampler2D lcTile;\n'+shadowHeader+shader.fragmentShader
    .replace('#include <color_fragment>',`
     #include <color_fragment>
     vec2 surfaceCoord=${soil?'lcGround':'lcWorld.xz'};
     vec4 grit=texture2D(lcTile,surfaceCoord*.287);
     vec4 coarse=texture2D(lcTile,surfaceCoord*.0183);
     ${soil?`// A carries low frequencies of B. As each pixel covers more
     // ground, replace the recurring tint with grain from the coarser tile.
     float farGrain=smoothstep(.04,.21,fwidth(lcWorld.x)+fwidth(lcWorld.z));
     grit.b+=farGrain*((coarse.b-coarse.a)*.55-(grit.a-.5)*.6);`:''}
     if((fx & 1)!=0){
      float g=grit.b-.5;
      diffuseColor.rgb*=max(vec3(.44),vec3(1.)+${soil?'vec3(.86,.95,1.08)*g+vec3(.47,.54,.32)*(coarse.a-.5)':'vec3(.25)*g'});
     }
     ${meadow?meadowFloor:''}
    `)
    .replace('#include <roughnessmap_fragment>',`
     #include <roughnessmap_fragment>
     if((fx & 4)!=0)roughnessFactor=clamp(roughnessFactor+(.51-grit.a)*.36+(grit.b-.5)*.24,.12,1.);
    `)
    .replace('#include <normal_fragment_maps>',`
     if((fx & 2)!=0){
      #include <normal_fragment_maps>
      ${soil?'normal=normalize(normal+mat3(viewMatrix)*vec3(grit.x-.5,0.,grit.y-.5)*.42);':''}
     }
    `)
    .replace('#include <lights_fragment_end>',`
     #include <lights_fragment_end>
     vec3 wNormal=normalize(normal*mat3(viewMatrix));
     float shade=sunShadow(lcWorld,wNormal);
     reflectedLight.directDiffuse*=shade;
     reflectedLight.directSpecular*=shade;
     ${leaf?'if((fx & 32)!=0)reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.62,.54,.28)*shade*max(0.,dot(-wNormal,normalize(vec3(-.72,.84,.42))));':''}
    `)
  }
 }
 update(r:T.WebGLRenderer,world:T.Scene,eye:T.PerspectiveCamera,h:number){
  const enabled=(graphics.value&16)!==0&&h<55
  uniforms.lcPower.value=enabled?1-T.MathUtils.smoothstep(h,31,55):0
  const size=graphics.high?resolution*2:resolution
  if(size!==this.map.width){this.map.setSize(size,size);this.ready=false}
  if(!enabled){
   // setSize releases the comparison texture. WebGL checks the sampler
   // even when the fragment shader skips shadows, so bind a valid depth
   // attachment without drawing the army into it.
   if(!this.ready){r.initRenderTarget(this.map);this.ready=true}
   return
  }
  const c=this.cam,centre=eye.getWorldDirection(new T.Vector3()).multiplyScalar(Math.min(22,h+12)).add(eye.position)
  c.position.copy(centre).addScaledVector(this.dir,85);c.lookAt(centre);c.updateMatrixWorld()
  c.projectionMatrix.elements[12]=c.projectionMatrix.elements[13]=0
  const origin=new T.Vector3().project(c)
  const m=size*.5
  c.projectionMatrix.elements[12]=(Math.round(origin.x*m)-origin.x*m)/m
  c.projectionMatrix.elements[13]=(Math.round(origin.y*m)-origin.y*m)/m
  c.updateMatrixWorld();uniforms.lcLight.value.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse)
  // The animated depth-only LODs are already on layer 3. Static meshes
  // temporarily use a depth shader so that they never sample their own map.
  const prev=r.getRenderTarget(),mats=this.staticMeshes.map(n=>n.material)
  for(const n of this.staticMeshes)n.material=this.opaque
  try{
   r.setRenderTarget(this.map);r.render(world,c);this.ready=true
  }finally{
   r.setRenderTarget(prev);this.staticMeshes.forEach((v,i)=>{v.material=mats[i]})
  }
 }
 dispose(){this.map.dispose();this.opaque.dispose();this.textures.dispose()}
}
