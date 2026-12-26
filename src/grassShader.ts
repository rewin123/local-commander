import {groundGLSL} from './ground.ts'
import {grassContactGLSL} from './grassContact.ts'
import {meadowGLSL} from './meadow.ts'
import {shadowHeader} from './sun.ts'

export const vertex=/* glsl */`
uniform sampler2D swardLand;
uniform vec2 radii;
uniform float canopy,eyeHeight;
attribute vec2 tile;
#ifdef HEAD
 attribute vec3 botanical;
#else
 attribute vec4 leaf;
 attribute float rootIndex;
#endif
varying vec3 stem,paint;
#if !defined(HEAD) && STEP<=2
 varying vec2 ribbon;
#endif
${groundGLSL}
${meadowGLSL}
${grassContactGLSL}
// Select an independent surviving child at each split. Every coarser
// level is a strict subset of the previous one, including jitter and yaw.
uint mixBits(uvec2 c){
 uint k=c.x*1664525u+c.y*1013904223u;
 k^=k>>16u;k*=0x7feb352du;k^=k>>15u;k*=0x846ca68bu;
 return k^(k>>16u);
}
ivec2 child(ivec2 parent,int childWidth){
 uint k=mixBits(uvec2(parent)+uvec2(childWidth*137));
 return parent+ivec2(k&1u,(k>>1u)&1u)*childWidth;
}
vec3 unpackSeed(uint k){
 return vec3(uvec3(k,k>>10u,k>>20u)&1023u)/1024.;
}
void main(){
 gl_Position=vec4(2.,2.,2.,1.);
 #ifdef HEAD
  int i=gl_InstanceID%(SIDE*SIDE);
 #else
  int i=(gl_InstanceID*BATCH)%(SIDE*SIDE)+int(rootIndex);
 #endif
 ivec2 block=ivec2(tile)*16+ivec2(i%SIDE,i/SIDE)*STEP;
 ivec2 cell=block;
 #if STEP>=8
  cell=child(cell,4);
 #endif
 #if STEP>=4
  cell=child(cell,2);
 #endif
 #if STEP>=2
  cell=child(cell,1);
 #endif
 uint key=mixBits(uvec2(cell)+uvec2(SALT));
 vec3 a=unpackSeed(key);
 vec2 p=(vec2(cell)+.5+.96*(a.xy-.5))*.12;
 float r=length(vec3(p-lcObserver,eyeHeight));
 if(r>=radii.y||r<radii.x||p.x<.1||p.x>float(textureSize(lcWear,0).x)-.1||p.y<.1||p.y>1199.9)return;
 // Stable per-blade transitions. No shrinking of entire tufts into a
 // travelling bare ring. Only the width of surplus leaves goes to zero.
 float rangeT=(r-radii.x)/(radii.y-radii.x);
 #ifdef HEAD
  float keep=1.-smoothstep(.42+.21*a.z,.76+.24*a.z,rangeT);
 #else
  float order=fract(a.z*.84+a.x*.235+position.z*.381966);
  float keep=1.;
  float morph=smoothstep(.22+.28*order,.84+.16*order,rangeT);
  #if NEXT>0
   bool retire=position.z>=float(NEXT);
   #ifdef THIN
    retire=retire||any(notEqual(block,child(block&(~(2*STEP-1)),STEP)));
   #endif
   if(retire)keep=1.-smoothstep(.032+.4*order,.56+.44*order,rangeT);
  #else
   keep=1.-smoothstep(.04+.36*order,.57+.43*order,rangeT);
  #endif
 #endif
 if(keep<.005)return;
 vec3 b=unpackSeed(mixBits(uvec2(key,1781u)));
 vec4 field=pasture(p,0.);
 #ifdef FLOWER
  if(b.y>.71*smoothstep(.57,.89,field.x)*smoothstep(.31,.72,a.z)||field.y>.84)return;
 #elif defined(HEAD)
  if(b.y>.09+.73*field.x)return;
 #else
  if(b.y>.16+.96*field.x)return;
 #endif
 float h=textureLod(swardLand,(p*.5+.5)/vec2(textureSize(swardLand,0)),0.).r;
 // On steep banks bilinear interpolation can suspend tufts several
 // centimetres above the sloping triangle. Match the M21/M22 diagonal.
 if(h<.2){
  ivec2 k=ivec2(p*.5);
  vec2 f=fract(p*.5);
  float lower=texelFetch(swardLand,k,0).r,upper=texelFetch(swardLand,k+1,0).r;
  float mid=texelFetch(swardLand,k+(f.x>f.y?ivec2(1,0):ivec2(0,1)),0).r;
  h=lower*(1.-max(f.x,f.y))+mid*abs(f.x-f.y)+upper*min(f.x,f.y);
 }
 vec3 soil=lcSoil(p);
 // The verge grows into the lane in irregular patches. Some hardy
 // plants survive in the relatively undisturbed strip between wheel ruts.
 float margin=1.;
 if(soil.y>.0){
  vec2 seedbed=textureLod(lcMeadow,p*.052,0.).ga;
  float edge=smoothstep(.19,.81,seedbed.x+.6*seedbed.y-.3);
  margin=1.-smoothstep(.05+.35*edge,.54+edge*.53,soil.y);
  float centre=(1.-smoothstep(.08,.52,soil.z))*smoothstep(.43,.77,seedbed.x+.13*seedbed.y);
  float apron=smoothstep(1.33,2.1,soil.z)*smoothstep(.44,.79,.53*seedbed.x+.47*seedbed.y);
  margin=max(margin,.48*centre*step(b.x,.53)+apron*(.22+.43*edge));
 }
 // Rushes root in colonies on the damp bank, with space for rock
 // outcrops and bare mud. The river surface on this map is at -1.61 m.
 float rush=0.,silt=0.;
 if(lcDry>.5&&h<-.3){
  vec2 reeds=textureLod(lcMeadow,p*.052,0.).ga;
  silt=(1.-smoothstep(-1.21,-.3,h))*smoothstep(-1.73,-1.53,h);
  rush=silt*smoothstep(.27,.69,.27*field.x+.54*reeds.x+.19*reeds.y);
 }
 float growth=canopy*max(smoothstep(-1.55,-1.06,h),max(.4*silt,rush))*margin;
 if(lcDry<.5)growth*=smoothstep(3.,10.,abs(p.y-901.));
 #ifdef HEAD
  growth*=keep;
 #endif
 if(growth<.01)return;
 float worn=grassWear(p);
 float crush=smoothstep(.0,.99,worn);
 vec3 touch=lcGrassContact(p);
 float flatten=1.-(1.-(.76+.17*b.z)*crush)*(1.-.91*touch.z);
 float dry=clamp(field.y+.58*(b.x-.5)+.19*crush,0.,1.);
 float height=mix(.113,.39,field.x)*mix(.60,1.34,a.z)*(1.-.10*lcDry);
 height=mix(height,.18+.57*a.z,rush);
 dry=mix(dry,.13+.37*b.x,rush);
 float angle=6.283185*b.z;
 // Broadleaf rosettes at the foot of the taller plants. Lower stems
 // lodge in the bare areas where only the tips would otherwise survive.
 float broad=step(a.y,.055+.24*silt+.11*(1.-field.x));
 float litter=step(.77+.21*field.x-.16*silt,b.x);
 if(broad>.5){height*=.45;dry*=.58;}
 mat2 rotate=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
 vec2 eye=(lcObserver-p)/max(.001,length(lcObserver-p));
 vec2 wind=vec2(.921,.39);
 float gust=field.z;
 float pulse=sin(lcBreeze*(3.48+1.1*b.y)+angle);
 float flutter=(field.w-.5)*.37+(.013+.033*gust)*pulse;
 vec2 lean=wind*(.036+.52*gust*gust+flutter)+vec2(-.39,.921)*(.87*flutter);
 // Local contact has a direction. After contact a ribbon of stalks
 // stays laid down with small, stable differences in the direction of fall.
 vec2 laid=mix(rotate[0],vec2(.19,.91),.65);
 lean=lean*(1.-flatten)+.9*touch.xy+.93*crush*(1.-touch.z)*laid;
 float t,rise;
 vec2 offset;
 vec3 green=mix(vec3(.052,.085,.027),vec3(.166,.153,.056),smoothstep(.06,.68,dry));
 green=mix(green,vec3(.329,.204,.076),smoothstep(.42,.99,dry));
 float rim=max(0.,dot(eye,vec2(.864,.504)));
 float light=(.72+.49*a.x)*(.84+.29*gust);
 #ifdef HEAD
  height=(height+.125)*(.78+.46*a.y);
  t=position.y;
  offset=rotate*position.xz*height;
  paint=green;
  #ifdef FLOWER
   height*=.92;
   float incline=position.x*(a.x-.45)*.83;
   t+=incline;
   vec3 petal=b.x>.74?vec3(.49,.047,.013):(b.x>.51?vec3(.285,.207,.54):vec3(.81,.66,.42));
   if(botanical.x>.5)paint=botanical.x>2.5?petal:vec3(.56,.26,.018);
  #else
   bool openHead=b.x<.42+.24*(field.x-.5);
   if(botanical.x>.5&&openHead!=(botanical.x>3.5))return;
   if(openHead)height*=1.08;
   offset*=mix(.67,1.,b.y);
   if(botanical.x>.5)paint=mix(vec3(.176,.173,.047),vec3(.54,.332,.116),dry*.7+.3*a.y);
   if(botanical.x==2.||botanical.x==5.)paint*=1.16;
  #endif
  paint*=botanical.y*(.38+.85*t)*(1.+rim*.34);
  lean+=rotate[0]*(.025+.21*b.x)*(1.-flatten);
  rise=t*(1.-.28*dot(lean,lean)*t*t);
 #else
  t=position.x;
  #if SEGMENTS>1
   // Collapse each odd pair of strip vertices onto its predecessor.
   // At the cut both meshes therefore have the exact same triangles.
   t-=morph*mod(round(t*float(SEGMENTS)),2.)/float(SEGMENTS);
  #endif
  vec2 dir=rotate*leaf.xy;
  float seed=fract(b.z*5.31+position.z*.618+dot(dir,a.xy));
  height*=leaf.z*(.81+.38*seed);
  float spread=leaf.w*(.64+.62*seed)*(1.-.21*rush);
  spread=mix(spread,.68+.48*leaf.w,broad);
  float litterLeaf=litter*step(.24,seed);
  spread+=.38*litterLeaf;
  height*=1.-.42*litterLeaf;
  dry=mix(dry,.96,litterLeaf);
  green=mix(green,vec3(.245,.144,.059),litterLeaf);
  flatten=max(flatten,.75*litterLeaf);
  vec2 side=vec2(-dir.y,dir.x);
  float farRoot=smoothstep(3.,21.,r);
  // A continuous twist, including at the angle where a billboard flips.
  float twist=(2.*seed-1.)*t+flutter*t;
  vec2 edge=side+twist*dir;
  vec2 right=vec2(-eye.y,eye.x);
  edge+=right*dot(right,edge)*(.26+.31*farRoot);
  float thick=(.00345+min(.055,r*.00082))*(.7+.66*b.x);
  // A one-sided tip triangle covers less area than a curved ribbon.
  // Widen at the same rate that the intermediate samples are removed.
  thick*=keep*(1.+.45*smoothstep(7.,16.,r)+.32*smoothstep(18.,39.,r));
  float foot=.028+(.039+.096*silt)*seed;
  float fan=spread*(foot+farRoot*min(.52,.018*r)+height*(.16*t+.67*t*t)*(1.+farRoot));
  float width=mix(.82+.18*t,.35+3.46*sin(2.82*t),broad);
  thick*=mix(width,1.,farRoot);
  float bend=(.06+.12*seed)*sin(t*3.14159)*t;
  offset=dir*fan+side*(bend*height*(2.*b.x-1.))+edge*thick*position.y*(1.-.72*t*t);
  // Curvature spends length: a stalk loses vertical reach as the tip
  // bows. Tips lag the wind and individual blades respond to their stiffness.
  lean=lean*(.79+.41*seed)+side*(.061*gust*pulse*t)*(1.-flatten);
  float reach=dot(lean,lean)+spread*(.92*spread+.58*dot(lean,dir));
  rise=t*(1.-min(.46,.29*reach)*t*t);
  rise*=1.-.24*broad*t;
  float turn=dot(edge,vec2(-.864,-.504));
  float lit=.7+.31*abs(turn)+.14*dot(dir,vec2(-.86,-.51));
  float facet=mix(lit,1.,farRoot*.64);
  float tip=t*t;
  paint=green*(.26+1.42*t+farRoot*(.78-.72*t))*facet*(.83+.28*seed);
  paint+=vec3(.029,.024,.014)*farRoot;
  float glint=pow(max(0.,1.-abs(turn)*.91),4.)*(.23+.77*gust);
  paint+=vec3(.171,.134,.065)*tip*(.15+.85*rim*rim)*(.26+.77*gust+glint);
  #if STEP<=2
    ribbon=vec2(position.y,t);
  #endif
 #endif
 float arch=mix(t*t,t*(1.22-.22*t),flatten);
 offset=(offset+lean*height*arch)*growth;
 paint*=light*mix(vec3(1.),vec3(.72,.61,.53),crush);
 paint*=mix(vec3(1.),vec3(.62,.85,.66),rush);
 // Tuck the root into the surface, allowing for the relief under its fan.
 float burial=.029+silt*.068;
 stem=vec3(p.x+offset.x,h+soil.x-burial*(1.-t)+height*(1.-flatten)*growth*rise,-p.y-offset.y);
 gl_Position=projectionMatrix*viewMatrix*vec4(stem,1.);
}`
export const fragment=/* glsl */`
uniform int fx;
varying vec3 stem,paint;
#if !defined(HEAD) && STEP<=2
 varying vec2 ribbon;
#endif
${shadowHeader}
void main(){
 float shade=sunShadow(stem,vec3(0.,1.,0.));
 vec3 base=paint;
 #if !defined(HEAD) && STEP<=2
  // Subtle keel and differently lit sides on close grass. Fade out
  // fine veins before they become narrower than a pixel.
  float dx=fwidth(ribbon.x);
  float detail=(1.-smoothstep(.12,1.1,dx))*(1.-smoothstep(6.,13.,distance(stem,cameraPosition)));
  float rib=abs(ribbon.x);
  float ridge=1.-smoothstep(.03,.13+min(.3,dx),rib);
  float fold=smoothstep(-.1,.1,ribbon.x)-.5;
  float veins=sin(24.*rib)*.053*(1.-smoothstep(.03,.14,dx));
  base*=1.+detail*(.27*fold+.3*ridge+veins+.13*smoothstep(.7,1.,rib));
 #endif
 gl_FragColor=vec4(base*mix(vec3(.31,.36,.49),vec3(1.),shade),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`
