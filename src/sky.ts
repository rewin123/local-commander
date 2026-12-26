import type {Terrain} from './plan.ts'
import * as T from 'three'

// Atmosphere in linear light. The cloud volume is integrated only once into
// the scene's HDR environment map. Both the water and sky use the same cube.
// If a driver returns an empty face, retain the analytic sky and sun.
export const daylight=/* glsl */`
#ifdef LC_CLOUD_VOLUME
 uniform highp sampler3D lcWeather;
#endif
#ifdef LC_CLIMATE
 uniform float lcDryAir;
#else
 const float lcDryAir=1.;
#endif

float h(vec2 p){uvec2 u=uvec2(ivec2(p));uint k=u.x*3127319u+u.y*2615071u;k^=k>>16;k*=2246822519u;k^=k>>13;return float(k)/4294967296.;}
float n(vec2 p){vec2 q=floor(p),u=fract(p);u=u*u*(3.-2.*u);return mix(mix(h(q),h(q+vec2(1.,0.)),u.x),mix(h(q+vec2(0.,1.)),h(q+1.),u.x),u.y);}

#ifdef LC_CLOUD_VOLUME
float vapour(vec3 p){
 float a=texture(lcWeather,p).r;
 p.xy=mat2(.707,.707,-.707,.707)*p.xy;
 float b=texture(lcWeather,p*2.29+vec3(.13,.74,.5)).r;
 p.yz=mat2(.6,.8,-.8,.6)*p.yz;
 float c=texture(lcWeather,p*5.81-.6).r;
 float e=texture(lcWeather,p*12.23+.72).r;
 return .47*a+.295*b+.156*c+.079*e;
}
vec3 cumulus(vec3 sky,vec3 d,vec3 sun,float g){
 // The sample positions follow a perspective ray through a 420 m layer,
 // with a shallow curved horizon. The density tap towards the sun gives
 // self-shadow and a bright silver lining along the light-facing edges.
 if(d.y<.012)return sky;
 float elevation=sqrt(d.y*d.y+.0027);
 vec3 stepRay=vec3(d.x,.82*elevation,d.z)*(.0142/elevation);
 vec3 p=vec3(d.x/elevation,.83,d.z/elevation)*1.02+vec3(3.12,.15,5.63)*lcDryAir;
 vec3 q=p*mix(.068,.073,lcDryAir);
 // Bend the cloud domain before eroding the edges. This breaks up the
 // regular texture lattice in long views down the layer.
 q.xz+=.005*vec2(texture(lcWeather,q*1.53+.47).x,texture(lcWeather,q*1.24-.83).x);
 q.xz=mat2(.817,.577,-.577,.817)*q.xz;
 stepRay.xz=mat2(.817,.577,-.577,.817)*stepRay.xz;
 sun.xz=mat2(.817,.577,-.577,.817)*sun.xz;
 float trans=1.;
 vec3 lit=vec3(0.);
 float silver=.36*pow(g,5.)+1.25*pow(g,36.);
 float space=1.-smoothstep(.85,.998,g);
 float cover=texture(lcWeather,q*.44).r;
 float coverage=mix(.523,.589,lcDryAir)+.039*(1.-space)+.306*(cover-.5);
 float jitter=h(floor(vec2(d.x+d.z,d.y)*3300.));
 for(int i=0;i<22;i++){
  float t=float(i)+.29+.42*fract(jitter+.6180339*float(i));
  float y=t/22.;
  vec3 at=q+stepRay*t*.071;
  float cloud=vapour(at);
  float limit=coverage+.21*(1.-smoothstep(.03,.24,y))+.16*smoothstep(.43,1.,y);
  if(cloud<limit-.055)continue;
  float erosion=texture(lcWeather,at*23.51+.16).r-.5;
  float density=smoothstep(limit-.038,limit+.185,cloud+.113*erosion);
  float absorb=1.-exp(-density*.53/sqrt(elevation));
  float ahead=vapour(at+sun*.013);
  float sunlit=clamp(.53+(cloud-ahead)*2.65,0.,1.);
  float energy=.06+.75*smoothstep(.03,.83,y)*sunlit;
  float rim=exp(-5.*max(0.,ahead-limit+.055));
  energy+=sunlit*rim*(.78+silver);
  vec3 base=mix(vec3(.103,.144,.197),vec3(.154,.161,.175),lcDryAir);
  vec3 light=mix(vec3(.93,.948,1.),vec3(1.,.823,.615),lcDryAir);
  lit+=trans*absorb*(base+light*energy);
  trans*=1.-absorb;
  if(trans<.011)break;
 }
 return mix(sky,lit+trans*sky,smoothstep(.034,.252,d.y)*.955);
}
#endif
vec3 lcDaylight(vec3 dir){
 vec3 d=normalize(dir);float y=max(d.y,0.);
 vec3 sun=normalize(vec3(-.72,.84,.42));
 float g=max(0.,dot(d,sun));
 vec3 haze=mix(vec3(.695,.776,.863),vec3(.907,.754,.549),lcDryAir);
 vec3 zenith=mix(vec3(.039,.112,.235),vec3(.064,.161,.308),lcDryAir);
 // Stronger extinction at grazing angles. Keep enough blue between the
 // lower cloud bases for the rolling skyline to remain legible.
 float column=exp(-5.3*pow(y,.82));
 vec3 sky=mix(zenith,haze,column);
 sky+=vec3(.028,.069,.085)*exp(-6.*abs(y-.205));
 vec2 uv=2.25*d.xz/(y+.103);
 uv.y+=n(uv*.74)*.58+.33*n(uv*1.32);
 uv*=vec2(2.07,5.2);
 float veil=.58*n(uv)+.26*n(uv*2.17)+.16*n(uv*5.1);
 sky+=vec3(.137,.142,.144)*smoothstep(.48,.88,veil)*smoothstep(.045,.35,y);
 sky+=haze*(.31*pow(g,5.)+.35*pow(g,24.));
 #ifdef LC_CLOUD_VOLUME
  sky=cumulus(sky,d,sun,g);
 #else
  vec2 p=uv*vec2(1.24,.31);
  float soft=.55*n(p)+.28*n(p*2.4)+.17*n(p*5.2);
  sky=mix(sky,mix(vec3(.30,.34,.414),vec3(.85,.824,.745),soft),
          smoothstep(.47,.73,soft)*smoothstep(.022,.31,y));
 #endif
 vec3 solar=mix(vec3(1.,.93,.817),vec3(1.,.848,.572),lcDryAir);
 float arc=length(d-sun);
 sky+=solar*(.84*pow(g,112.)+2.6*pow(g,2400.)+18.*(1.-smoothstep(.006,.009,arc)));
 return sky;
}
vec3 lcSky(samplerCube source,vec3 ray){
 vec3 color=textureCube(source,ray).rgb;
 if(!(color.b>.01))color=lcDaylight(ray);
 return color;
}
`

// A separate material keeps the backdrop's diffuse light and distance cues
// independent of the playable terrain. Surface detail follows world contours.
export const rangeVertex=/* glsl */`
varying vec3 ridge;
varying vec3 slope;
void main(){
 ridge=position;
 slope=normal;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
export const rangeFragment=/* glsl */`
#define LC_CLIMATE
${daylight}
varying vec3 ridge;
varying vec3 slope;
uniform sampler2D lcRidgeShade;
void main(){
 vec3 N=normalize(slope);
 if(N.y<0.)N=-N;
 vec2 p=ridge.xz*.011;
 vec2 q=vec2(dot(p,vec2(.8,.68)),ridge.y*.006+dot(p,vec2(-.65,.71)));
 float base=n(q*.79);
 float a=abs(n(q*2.08+base)-.47)*2.;
 float b=abs(n(q*5.19+base)-.52)*2.;
 float vein=.55*a+.31*b+.14*n(q*12.);
 float l=clamp(dot(N,normalize(vec3(-.72,.84,.42))),0.,1.);
 float crest=smoothstep(65.,234.,ridge.y+44.*(base+vein-.8));
 vec3 rock=mix(vec3(.21,.225,.21),vec3(.305,.213,.13),lcDryAir);
 vec3 grass=mix(vec3(.039,.079,.049),vec3(.125,.093,.047),lcDryAir);
 vec3 soil=mix(grass,rock,smoothstep(.13,.83,.62*crest+.73*vein+.72*(1.-N.y)));
 // The first few hundred metres blend back into the open battlefield.
 float width=mix(1200.,1600.,lcDryAir);
 float edge=max(max(-ridge.x,ridge.x-width),max(ridge.z,-ridge.z-1200.));
 vec2 plots=mat2(.91,.42,-.42,.91)*ridge.xz*vec2(.0076,.019);
 plots.y+=.74*n(p*.36)+.81*sin(plots.x*.45)+.39*n(p*.93);
 plots.x+=.38*n(p*.71+.8);
 vec2 id=floor(plots);
 float crop=h(id);
 float margin=1.-smoothstep(.014,.081,abs(fract(plots.y)-.49-.462));
 float workable=(1.-smoothstep(42.,139.,ridge.y))*(1.-smoothstep(.013,.072,1.-N.y));
 vec3 summer=mix(vec3(.104,.129,.054),vec3(.35,.225,.087),crop);
 vec3 spring=mix(vec3(.04,.087,.033),vec3(.209,.217,.078),crop);
 float field=smoothstep(70.,310.,edge)*workable;
 vec3 grassland=mix(vec3(.102,.132,.047),vec3(.193,.137,.061),lcDryAir);
 soil=mix(grassland,soil,smoothstep(94.,387.,edge));
 soil=mix(soil,mix(spring,summer,lcDryAir)*(.986-.23*margin),field*.72);
 float grove=.58*n(ridge.xz*.011)+.29*n(ridge.xz*.029)+.13*n(ridge.xz*.075);
 float forest=smoothstep(.57,.74,grove+.026*lcDryAir)*(1.-smoothstep(128.,211.,ridge.y));
 soil=mix(soil,grass*.49,forest*smoothstep(12.,87.,edge));
 float detail=texture2D(lcRidgeShade,(ridge.xz-vec2(width*.5,-600.))/4608.+.5).r;
 float grain=n(q*6.28+.47)+.52*n(q*12.);
 float fleck=n(ridge.xz*.267)-.5+.57*(n(ridge.xz*.713+.76)-.5);
 fleck+=.48*(n(ridge.xz*1.94)-.5)*(1.-smoothstep(.2,.82,fwidth(ridge.x)));
 float near=1.-smoothstep(36.,220.,edge);
 soil*=1.+(.59*fleck-.075)*near;
 vec3 lit=soil*(.37+l*l*1.03)*(.51+.57*base+.3*vein+.26*grain)+vec3(.006,.011,.021);
 lit=mix(lit,soil*(.68+.21*base+.25*grain),near*.86);
 gl_FragColor=vec4(lit*(1.-detail*vec3(.69,.65,.49)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`

// A single crossed cutout pair per distant tree. Depth, parallax and water
// reflection use the same anchored geometry, including from the replay drone.
function silhouettes(){
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!
 canvas.width=canvas.height=512
 let seed=412
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 ctx.fillStyle='#322a20'
 ctx.fillRect(234,296,38,216)
 for(let j=0;j<92;j++){
  const t=2.39996*j,r=Math.sqrt(rand())
  const x=251+Math.cos(t)*r*181,y=211+Math.sin(t)*r*138
  const rr=14+rand()*54,v=.46+(1-y/383)*.69+rand()*.41
  ctx.fillStyle='rgb('+Math.floor(70*v)+','+Math.floor(81*v)+','+Math.floor(49*v)+')'
  for(let k=0;k<92;k++){
   const angle=k*2.39996,radius=rr*Math.sqrt(rand())
   ctx.beginPath();ctx.arc(x+radius*Math.cos(angle),y+radius*Math.sin(angle),4+rand()*12,0,Math.PI*2);ctx.fill()
  }
 }
 const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace
 return texture
}

export function groves(g:T.BufferGeometry,land:Terrain){
 const p=g.attributes.position,idx=g.index,width=land.size,dry=width===1600
 if(!idx)return null
 const smooth=T.MathUtils.smoothstep
 // The modelling skirt starts 20 m inside the map and far under it. Ease it
 // up to the local terrain level just beyond the playable area, and break up
 // the old concentric rings of peaks with asymmetric continental landforms.
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i),h=p.getY(i)
  const edge=Math.max(-x,x-width,z,-z-1200)
  const coast=land.z(x,-z)
  const near=smooth(edge,0,520)
  const roll=3.1*Math.sin(x*.022+z*.015)+2.4*Math.cos(x*.039-z*.013)
  const rise=Math.sin(.0011*x-.00071*z)+.64*Math.cos(x*.00172+z*.0014)
  const mesa=dry?0:237*Math.exp(-((x+1430)**2+(z+740)**2)/163000)
  const hill=h+smooth(edge,510,1830)*(rise*83+21)+mesa
  const apron=coast-.42-4*(1-smooth(edge,-17,1))+smooth(edge,7,160)*roll
  p.setY(i,apron+(hill-apron)*near)
 }
 g.computeVertexNormals();g.computeBoundingSphere()
 const shape=new T.BufferGeometry()
 shape.setAttribute('position',new T.Float32BufferAttribute([
  -.5,0,0,.5,0,0,-.5,1,0,.5,1,0,0,0,-.5,0,0,.5,0,1,-.5,0,1,.5],3))
 shape.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,0,1,1,1,0,0,1,0,0,1,1,1],2))
 shape.setIndex([0,1,2,2,1,3,4,5,6,6,5,7])
 const material=new T.MeshBasicMaterial({map:silhouettes(),side:T.DoubleSide,alphaTest:.395})
 // Colour mips at an alpha-tested edge are mixed with transparent black.
 // Recover leaf luminance instead of drawing a dark outline around every crown.
 material.onBeforeCompile=shader=>{
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
   #include <map_fragment>
   diffuseColor.rgb/=max(.39,diffuseColor.a);
  `)
 }
 // Static light footprints on the actual hills. Store one R8 channel at
 // 2.25 m per sample, uploaded once for both the main and reflection pass.
 const n=2048,shade=new Uint8Array(n*n)
 const shadow=new T.DataTexture(shade,n,n,T.RedFormat)
 shadow.magFilter=T.LinearFilter;shadow.minFilter=T.LinearMipmapLinearFilter;shadow.generateMipmaps=true
 material.userData.footprint=shadow
 material.addEventListener('dispose',()=>shadow.dispose())
 const trees=new T.InstancedMesh(shape,material,26000)
 const transform=new T.Matrix4(),tint=new T.Color(),scale=new T.Vector3()
 let seed=71471,count=0
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 for(let i=0;i<idx.count&&count<trees.instanceMatrix.count;i+=3){
  const a=idx.getX(i),b=idx.getX(i+1),c=idx.getX(i+2)
  const X=p.getX(a),Y=p.getY(a),Z=p.getZ(a)
  const edge=Math.max(-X,X-width,Z,-Z-1200)
  if(edge<22||edge>1275||Y>172)continue
  const density=Math.sin(X*.026+Math.sin(Z*.038))+Math.cos(Z*.037-X*.017)+.63*Math.cos(.059*X+.09*Z)
  if(rand()>(density>1.17?(dry?.39:.47):.024))continue
  const group=2+Math.floor((density>1.17?6:3)*rand()),thin=dry&&rand()>.72
  for(let j=0;j<group&&count<trees.instanceMatrix.count;j++){
   const k=Math.sqrt(rand()),l=rand()*k,m=k-l
   const x=X*(1-k)+p.getX(b)*l+p.getX(c)*m
   const z=Z*(1-k)+p.getZ(b)*l+p.getZ(c)*m
   if(Math.max(-x,x-width,z,-z-1200)<19)continue
   const y=Y*(1-k)+p.getY(b)*l+p.getY(c)*m
   const height=(.56+rand()*.72)*(thin?14:10),r=height*(thin?.31:.81+rand()*.32)
   const cx=(x-width*.5+height*.45)/2.25+1023.5,cz=(z+600-height*.26)/2.25+1023.5
   const reach=.36*height+1
   for(let v=Math.floor(cz-reach);v<=cz+reach;v++)for(let u=Math.floor(cx-reach);u<=cx+reach;u++){
    if(v<0||u<0||v>=n||u>=n)continue
    const a=u-cx,b=v-cz
    const rho=((.866*a-.5*b)/reach)**2+((.5*a+.866*b)/(.26*r+1))**2
    if(rho<1)shade[v*n+u]=Math.max(shade[v*n+u],245*(1-smooth(rho,.13,1)))
   }
   transform.makeRotationY(rand()*6.28).scale(scale.set(r,height,r)).setPosition(x,y-.68,z)
   trees.setMatrixAt(count,transform)
   trees.setColorAt(count++,tint.setRGB(dry?1.26:1.,.91,.93).multiplyScalar(.49+rand()*.65))
  }
 }
 shadow.needsUpdate=true
 trees.name='Foothill groves';trees.count=count;trees.computeBoundingSphere()
 return trees
}
