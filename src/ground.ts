import * as T from 'three'
import {graphics} from './graphics.ts'
import {shadowHeader,sunUniforms} from './sun.ts'

// World-space soil shared with the stems. XY here are map coordinates (X, -Z).
const uniforms={
 lcClay:{value:null as T.DataTexture|null},lcTracks:{value:null as T.DataTexture|null},
 lcObserver:{value:new T.Vector2()},lcSoilActive:{value:0}
}
export const groundUniforms=()=>uniforms
export const groundGLSL=/* glsl */`
uniform sampler2D lcClay,lcTracks;
uniform vec2 lcObserver;
uniform float lcSoilActive;
float lcNear(vec2 p){return (1.-smoothstep(7.,12.,length(p-lcObserver)))*lcSoilActive;}
vec2 lcLane(vec2 p){
 vec2 lane=textureLod(lcTracks,(2.*p+.5)/vec2(textureSize(lcTracks,0)),0.).rg;
 // The second channel extends 1.25 m either side of the road edge.
 // Erode both the road surface and its vegetation mask with the same noise.
 float edge=lane.g;
 if(edge>0.&&edge<1.){
  float bank=textureLod(lcClay,p*.038,2.).b-.5;
  float cut=textureLod(lcClay,p*.094,1.).a-.5;
  edge=smoothstep(.30,.73,edge+.59*bank+.37*cut);
 }
 return vec2(6.*lane.r,edge);
}
float lcFurrow(vec2 p,float d){
 // Worn wheel grooves wandering either side of the crown.
 float wander=.068*sin(dot(p,vec2(.63,.49)))+.026*sin(dot(p,vec2(1.43,-1.17)));
 return abs(d-.74-wander);
}
vec3 lcSoil(vec2 p){
 vec2 lane=lcLane(p);
 float a=textureLod(lcClay,p*.125,2.).b-.5;
 float b=textureLod(lcClay,mat2(.194,-.173,.173,.194)*p,2.).b-.5;
 float wheel=lcFurrow(p,lane.x);
 float wear=1.-smoothstep(.046,.18+.165*b,wheel);
 float edge=1.-smoothstep(.01,.095,abs(wheel-.21));
 float h=(a*.079+b*.036)*(1.-lane.y*.36)+lane.y*(.014*edge-.029*wear);
 return vec3(lcNear(p)*clamp(h,-.032,.04),lane.y,lane.x);
}
`
type Route=[number,number[]]
// Centre lines and widths of Cartway.* in models/src/fields/ground.py.
// Rasterised once, including crossings. Only a narrow strip along each path is visited.
function tracks(pharsalus:boolean){
 const routes:Route[]=pharsalus?[
  [5.4,[339,0,376,143,466,304,535,391,700,528,830,620,940,692,1049,797,1150,895,1122,1040,1120,1200]],
  [4.85,[1150,895,1264,830,1400,714,1480,679,1600,642]]
 ]:[
  [4.8,[395,0,450,129,450,160,450,191,436,315,405,485,365,625,493,799,610,900]],
  [4.6,[715,310,705,485,585,655,610,900]],
  [8,[960,310,955,400,1005,655,880,810]],
  [6.8,[1005,655,1084,681,1200,690]],
  [4.7,[985,0,960,310,855,345,715,310]]
 ]
 const w=pharsalus?3201:2401,h=2401,data=new Uint8Array(w*h*2)
 for(let i=0;i<data.length;i+=2)data[i]=255
 for(const [width,path] of routes)for(let i=2;i<path.length;i+=2){
  const x=path[i-2],y=path[i-1],dx=path[i]-x,dy=path[i+1]-y,len=dx*dx+dy*dy
  const swap=Math.abs(dx)<Math.abs(dy),a=swap?y:x,b=swap?x:y,u=swap?dy:dx,v=swap?dx:dy
  for(let j=2*Math.min(a,a+u)-12;j<=2*Math.max(a,a+u)+12;j++){
   const k=Math.round(2*b+(j-2*a)*v/u)
   for(let l=k-18;l<=k+18;l++){
    const X=swap?l:j,Y=swap?j:l
    if(X<0||Y<0||X>=w||Y>=h)continue
    const px=X*.5-x,py=Y*.5-y,t=T.MathUtils.clamp((px*dx+py*dy)/len,0,1)
    const d=Math.sqrt((px-t*dx)**2+(py-t*dy)**2),q=(Y*w+X)*2
    data[q]=Math.min(data[q],Math.round(d*42.5))
    data[q+1]=Math.max(data[q+1],255*T.MathUtils.clamp(.5+(width*.5-d)*.4,0,1))
   }
  }
 }
 const tex=new T.DataTexture(data,w,h,T.RGFormat)
 tex.magFilter=tex.minFilter=T.LinearFilter;tex.needsUpdate=true
 return tex
}

function clay(){
 const n=512,relief=new Float32Array(n*n),data=new Uint8Array(n*n*4)
 let seed=2503
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 for(let count=8;count<=n;count*=2){
  const samples=Float32Array.from({length:count**2},rand)
  const cell=(x:number,y:number)=>samples[(y%count)*count+x%count]
  const amp=.74*(8/count)**.52
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const u=x*count/n,v=y*count/n,i=u|0,j=v|0
   const fx=T.MathUtils.smoothstep(u-i,0,1),fy=T.MathUtils.smoothstep(v-j,0,1)
   const f=(cell(i,j)*(1-fx)+cell(i+1,j)*fx)*(1-fy)+(cell(i,j+1)*(1-fx)+cell(i+1,j+1)*fx)*fy
   relief[y*n+x]+=amp*(f-.5)
   if(count===32)data[(y*n+x)*4+3]=T.MathUtils.clamp(128+relief[y*n+x]*200,0,255)
  }
 }
 const at=(x:number,y:number)=>relief[(y&511)*512+(x&511)]
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const i=(y*n+x)*4
  data[i]=T.MathUtils.clamp(128+(at(x-1,y)-at(x+1,y))*655,0,255)
  data[i+1]=T.MathUtils.clamp(128+(at(x,y-1)-at(x,y+1))*655,0,255)
  data[i+2]=T.MathUtils.clamp(128+at(x,y)*208,0,255)
  data[i+3]=T.MathUtils.clamp(128+(data[i+2]-data[i+3])*2,0,255)
 }
 const tex=new T.DataTexture(data,n,n)
 tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.minFilter=T.LinearMipmapLinearFilter;tex.magFilter=T.LinearFilter
 tex.generateMipmaps=true;tex.needsUpdate=true
 return tex
}

// Hardware instancing replaces an entire source triangle with a barycentric
// lattice. Keep all source UVs, normals, lighting and vertex tints. The regular
// grid is shared by all triangles and never translates relative to the map.
class Patch{
 geometry=new T.InstancedBufferGeometry()
 corners:T.InstancedInterleavedBuffer
 mesh:T.Mesh
 count=0
 constructor(mat:T.MeshStandardMaterial,road:boolean,n:number,capacity:number){
  const vertices:number[]=[],indices:number[]=[],g=this.geometry
  for(let i=0;i<=n;i++)for(let j=0;j<=n-i;j++){
   const k=vertices.length/3,m=k+n-i+1
   vertices.push(i/n,j/n,(n-i-j)/n)
   if(j<n-i)indices.push(k,m,k+1)
   if(j+1<n-i)indices.push(k+1,m,m+1)
  }
  g.setIndex(indices);g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  const buf=this.corners=new T.InstancedInterleavedBuffer(new Float32Array(36*capacity),36)
  buf.setUsage(T.DynamicDrawUsage)
  let inputs=''
  for(let i=0;i<9;i++){
   const name='lc'+['P','N','C'][i%3]+'ABC'[Math.floor(i/3)]
   inputs+='attribute vec4 '+name+';\n'
   g.setAttribute(name,new T.InterleavedBufferAttribute(buf,4,i*4))
  }
  const material=mat.clone()
  material.customProgramCacheKey=()=>mat.customProgramCacheKey()+'-lattice'
  material.onBeforeCompile=(shader,renderer)=>{
   mat.onBeforeCompile(shader,renderer)
   Object.assign(shader.uniforms,uniforms)
   // Interpolate the original, non-linear soil UV warp in the same basis as
   // the coarse mesh, or grain patterns crawl when a tile changes resolution.
   const warp=shader.vertexShader.match(/vec2 p=lcWorld\.xz;\s*lcGround=([^;]+);/)
   let vertex=shader.vertexShader
   if(warp)vertex='vec2 lcWarp(vec2 p){return '+warp[1]+';}\n'+vertex.replace(warp[0],
    'lcGround=B.x*lcWarp(lcPA.xz)+B.y*lcWarp(lcPB.xz)+B.z*lcWarp(lcPC.xz);')
   shader.vertexShader=inputs+groundGLSL+vertex.replace('void main() {',`
    void main() {
     vec3 B=position;
     // A coarse neighbour has only the two edge endpoints. Collapse
     // subdivision vertices on the outside edge to avoid T-junctions.
     if(dot(B,vec3(lcCA.w,lcCB.w,lcCC.w))==0.)B=B.x>=.5?vec3(1,0,0):B.y>=.5?vec3(0,1,0):vec3(0,0,1);
     vec4 P=B.x*lcPA+B.y*lcPB+B.z*lcPC;
     vec4 N=B.x*lcNA+B.y*lcNB+B.z*lcNC;
     vec3 color=B.x*lcCA.rgb+B.y*lcCB.rgb+B.z*lcCC.rgb;
     vec3 position=P.xyz;
     vec3 normal=N.xyz;
     vec2 uv=vec2(P.w,N.w);
     position.y+=lcSoil(vec2(P.x,-P.z)).x;
   `)
   shader.fragmentShader=(shader.fragmentShader.includes('vec2 lcLane(')?'':groundGLSL)+shader.fragmentShader
    .replace('#include <roughnessmap_fragment>',`
     #include <roughnessmap_fragment>
     vec2 field=vec2(lcWorld.x,-lcWorld.z);
     float closeSoil=lcNear(field);
     vec4 rawClay=texture2D(lcClay,field*.125);
     vec4 gravel=texture2D(lcClay,mat2(.31,-.42,.42,.31)*field);
     vec2 lane=lcLane(field);
     float rut=lcFurrow(field,lane.x);
     float packedDirt=lane.y*(1.-smoothstep(.046,.15+.17*(rawClay.b-.5),rut));
     float ridges=lane.y*(1.-smoothstep(.02,.12,abs(rut-.23)));
     float dots=smoothstep(.69,.85,gravel.a);

     float fleck=(rawClay.a-.5)*.81+(gravel.a-.5)*.65;
     float cavity=(rawClay.b-.5)*.66-.1*packedDirt+.18*ridges;
     vec3 crust=vec3(1.+fleck+cavity)+dots*vec3(.18,.22,.28);
     diffuseColor.rgb*=mix(vec3(1.),clamp(crust,.32,1.8),closeSoil);
     roughnessFactor=clamp(roughnessFactor-.13*packedDirt*closeSoil,.32,1.);
    `)
    .replace('#include <lights_physical_fragment>',`
     vec3 plane=normalize(cross(dFdx(lcWorld),dFdy(lcWorld)));
     vec2 gritSlope=(rawClay.rg-.5)*.83+(gravel.rg-.5)*.58;
     vec3 reliefSlope=vec3(gritSlope.x,0.,-gritSlope.y);
     vec3 coarseN=normalize(vNormal*mat3(viewMatrix));
     if((fx & 2)!=0)normal=normalize(normal+mat3(viewMatrix)*closeSoil*(reliefSlope+.77*(plane-coarseN)));
     #include <lights_physical_fragment>
    `)
  }
  this.mesh=new T.Mesh(g,material);this.mesh.visible=false;this.mesh.frustumCulled=false
  this.mesh.name='Local relief'
 }
 write(g:T.BufferGeometry,a:number,b:number,c:number,near:(i:number)=>boolean){
  const buf=this.corners,pos=g.attributes.position
  if(this.count>=buf.count)return false
  let k=this.count++*36
  const {normal,uv,color}=g.attributes,d=buf.array
  for(const i of [a,b,c]){
   d[k++]=pos.getX(i);d[k++]=pos.getY(i);d[k++]=pos.getZ(i);d[k++]=uv.getX(i)
   d[k++]=normal.getX(i);d[k++]=normal.getY(i);d[k++]=normal.getZ(i);d[k++]=uv.getY(i)
   d[k++]=color.getX(i);d[k++]=color.getY(i);d[k++]=color.getZ(i);d[k++]=Number(near(i))
  }
  return true
 }
 flush(){
  this.geometry.instanceCount=this.count
  this.mesh.visible=this.count>0
  if(!this.count)return
  this.corners.clearUpdateRanges()
  this.corners.addUpdateRange(0,this.count*36)
  this.corners.needsUpdate=true
 }
}

// Scatter fragments of limestone and earth at stable barycentric coordinates
// on the source triangles, rather than at an approximate height from a grid.
class Shingle{
 g=new T.InstancedBufferGeometry()
 rock=new T.InstancedBufferAttribute(new Float32Array(4096*4),4).setUsage(T.DynamicDrawUsage)
 count=0
 mesh:T.Mesh
 constructor(){
  const stone=new T.IcosahedronGeometry(1,0)
  this.g.setAttribute('position',stone.attributes.position);this.g.setAttribute('lcRock',this.rock)
  this.mesh=new T.Mesh(this.g,new T.ShaderMaterial({
   uniforms:{...groundUniforms(),...sunUniforms(),fx:graphics},
   vertexShader:groundGLSL+/* glsl */`
   attribute vec4 lcRock;
   varying vec3 rockPosition,rockTint;
   void main(){
    vec2 p=vec2(lcRock.x,-lcRock.z);
    vec3 soil=lcSoil(p);
    float v=abs(lcRock.w);
    vec3 seed=fract(vec3(v*81.3,v*107.1,v*37.7));
    float size=(.016+.042*pow(v,3.)+.022*seed.y)*lcNear(p);
    if(lcRock.w<0.)size*=.78-.45*(1.-smoothstep(.1,.32,lcFurrow(p,soil.z)));
    else size*=1.-smoothstep(.18,.65,soil.y);
    if(size<.005){gl_Position=vec4(2.,2.,2.,1.);return;}
    float a=seed.x*6.28,s=sin(a),c=cos(a);
    vec3 q=position*(1.+.18*sin(dot(position,vec3(3.2,5.1,4.6))+a));
    q.x+=q.y*(seed.z-.5)*.8;
    q.z*=.46+.47*seed.y;
    q.xz=mat2(c,s,-s,c)*q.xz;
    q.y*=.45+.38*seed.z;
    rockPosition=lcRock.xyz+vec3(0.,soil.x-.003,0.)+size*q;
    rockTint=mix(vec3(.12,.081,.039),vec3(.304,.215,.144),seed.z);
    rockTint*=.25+.84*smoothstep(-.12,.42,q.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(rockPosition,1.);
   }`,
   fragmentShader:/* glsl */`
   uniform int fx;
   uniform sampler2D lcClay;
   varying vec3 rockPosition,rockTint;
   ${shadowHeader}
   void main(){
    vec3 n=normalize(cross(dFdx(rockPosition),dFdy(rockPosition)));
    float light=max(0.,dot(n,normalize(vec3(-.72,.84,.42))));
    float grit=texture2D(lcClay,(rockPosition.xz+rockPosition.y)*1.1).b;
    gl_FragColor=vec4(rockTint*(.35+.81*sunShadow(rockPosition,n)*light)*(.49+grit),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
  }))
  this.mesh.name='Road gravel';this.mesh.frustumCulled=false;this.mesh.visible=false
 }
 scatter(g:T.BufferGeometry,a:number,b:number,c:number,road:boolean,X:number,Z:number){
  const p=g.attributes.position
  const x=p.getX(a),z=p.getZ(a),u=p.getX(b)-x,v=p.getZ(b)-z,s=p.getX(c)-x,t=p.getZ(c)-z
  let seed=(Math.imul(Math.round(x*100),18283)^Math.imul(Math.round(z*100),29831)^Math.imul(b,398903))
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const n=Math.floor(Math.abs(u*t-v*s)*(road?3.5:2.2)*random()**1.25*2+random())
  for(let i=0;i<n;i++){
   const k=Math.sqrt(random()),l=random()*k,m=k-l,scale=random()
   const px=x+l*u+m*s,pz=z+l*v+m*t
   if((px-X)**2+(pz-Z)**2>15**2||this.count>=this.rock.count)continue
   this.rock.setXYZW(this.count++,px,p.getY(a)*(1-k)+p.getY(b)*l+p.getY(c)*m,pz,road?-scale:scale)
  }
 }
 flush(){
  this.mesh.visible=this.count>0;this.g.instanceCount=this.count
  this.rock.clearUpdateRanges();this.rock.addUpdateRange(0,this.count*4)
  this.rock.needsUpdate=this.count>0
 }
}

type Source={g:T.BufferGeometry,road:boolean,original:T.TypedArray,dirty:boolean,patch:Patch}
export class Ground{
 enabled=true
 shingle=new Shingle()
 patches=new Map<T.Material,Patch>()
 sources:Source[]=[]
 private last=''
 constructor(private world:T.Scene,pharsalus:boolean){
  this.world.add(this.shingle.mesh)
  uniforms.lcClay.value=clay();uniforms.lcTracks.value=tracks(pharsalus)
 }
 add(mesh:T.Mesh){
  const g=mesh.geometry,mat=mesh.material,road=mesh.name.startsWith('Cartway')
  if(!(mat instanceof T.MeshStandardMaterial)||!(road||mesh.name.includes('Ground'))||!g.index)return
  let patch=this.patches.get(mat)
  if(!patch){
   // Keep the paired wheel marks beyond the high-resolution patch, with
   // sub-pixel fading. They use exactly the same track atlas as displacement.
   if(road){
    const original=mat.onBeforeCompile,key=mat.customProgramCacheKey()
    mat.customProgramCacheKey=()=>key+'-cartway'
    mat.onBeforeCompile=(shader,renderer)=>{
     original.call(mat,shader,renderer)
     Object.assign(shader.uniforms,uniforms)
     shader.fragmentShader=groundGLSL+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 rp=vec2(lcWorld.x,-lcWorld.z);
      vec2 tr=lcLane(rp);
      float groove=lcFurrow(rp,tr.x);
      float band=(1.-smoothstep(.055,.183,groove))*(1.-smoothstep(15.,51.,length(rp-lcObserver)));
      // Eroded margins remain the same on the coarse and subdivided meshes.
      vec2 bank=texture2D(lcClay,rp*.037).ba;
      float rutGrit=texture2D(lcClay,rp*.147).b;
      float falloff=1.-smoothstep(42.,130.,length(rp-lcObserver));
      float eroded=.98*(bank.x-.5)+.49*(bank.y-.5)+.51*(rutGrit-.5);
      float side=tr.y+eroded*(1.-smoothstep(.72,1.,tr.y));
      if(side<falloff*.73*lcSoilActive)discard;
      float ochre=.68+.32*smoothstep(.04,1.,side);
      vec3 dust=vec3(.164,.132,.093)*(.63+.77*bank.x);
      float onRoad=lcSoilActive*falloff;
      diffuseColor.rgb=mix(diffuseColor.rgb,mix(diffuseColor.rgb,dust,.38)*ochre,onRoad);
      float packedTrack=smoothstep(.11,.79,.55*bank.x+.45*rutGrit);
      float straw=1.-smoothstep(.04,.44,tr.x+.24*(bank.y-.5));
      diffuseColor.rgb*=1.-(.11+.33*packedTrack)*lcSoilActive*band*tr.y;
      diffuseColor.rgb*=mix(vec3(1.),vec3(.94,1.,.75),straw*onRoad);
     `)
    }
   }
   patch=new Patch(mat,road,road?6:32,road?2400:512)
   this.world.add(patch.mesh);this.patches.set(mat,patch)
  }
  g.computeBoundingBox()
  this.sources.push({g,road,original:g.index.array.slice(),dirty:false,patch})
 }
 update(cam:T.PerspectiveCamera,h:number){
  const active=this.enabled&&(graphics.value&1)!==0
  const eye=uniforms.lcObserver.value.set(cam.position.x,-cam.position.z)
  const weight=uniforms.lcSoilActive.value=active?1-T.MathUtils.smoothstep(h,7,18):0
  // Only rebuild after leaving a 3 m cell. The 12 m blend has already
  // reached zero on all boundary vertices even after a diagonal step.
  const X=Math.round(eye.x/3)*3,Z=-Math.round(eye.y/3)*3
  const id=weight?X+','+Z:'-'
  if(id===this.last)return
  this.last=id
  for(const patch of this.patches.values())patch.count=0
  this.shingle.count=0
  for(const src of this.sources){
   const {g,original,patch}=src,box=g.boundingBox!,idx=g.index!
   if(src.dirty){idx.array.set(original);idx.needsUpdate=true;src.dirty=false}
   if(!weight||box.min.x>X+16||box.max.x<X-16||box.min.z>Z+16||box.max.z<Z-16)continue
   const p=g.attributes.position
   const near=(i:number)=>(p.getX(i)-X)**2+(p.getZ(i)-Z)**2<16**2
   for(let j=0;j<original.length;j+=3){
    const a=original[j],b=original[j+1],c=original[j+2]
    if(!(near(a)||near(b)||near(c))||!patch.write(g,a,b,c,near))continue
    this.shingle.scatter(g,a,b,c,src.road,X,Z)
    idx.array[j+2]=a;src.dirty=true
   }
   if(src.dirty)idx.needsUpdate=true
  }
  for(const patch of this.patches.values())patch.flush()
  this.shingle.flush()
 }
 dispose(){
  uniforms.lcClay.value?.dispose();uniforms.lcTracks.value?.dispose()
 }
}
