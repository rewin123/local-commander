import {fallClock,fallWeight} from './fall.ts'
import {chargeOrder} from './chargeOrder.ts'
import {braceOrder,braceFall} from './brace.ts'
import {fittings,bakedGear} from './armour.ts'
import {gaitFamily,gaitUniforms,gaitShader,conformHorse} from './gait.ts'
import {graphics} from './graphics.ts'
import {meleeUniforms,meleeVertexHeader,meleeVertex} from './melee.ts'
import * as T from 'three'
import {pack} from './assets.ts'
import {type Terrain,type Point,cards,dist,clamp} from './plan.ts'
import {type State,fieldWidth,rows} from './sim.ts'
import {files,rowPitch} from './formation.ts'
import {formEscort,HORN,RUNNERS,STANDARD} from './escort.ts'
// One texel per soldier. Formation targets, stride phases and close neighbours
// are resolved on the GPU. Only orders and aggregate contacts visit the worker.
const W=128,H=80
const common=`
uniform sampler2D orders;
uniform sampler2D roster,attrs,duels;
uniform float combatMode,blades;
int actual(int i){return combatMode>.5?int(texelFetch(roster,ivec2(i%128,i/128),0).r):i;}
vec4 stats(int i){return texelFetch(attrs,ivec2(i%128,i/128),0);}

uniform sampler2D people;
uniform sampler2D heightTex;
vec4 col(int group,int field){return texelFetch(orders,ivec2(field,group),0);}
vec4 person(int id){return texelFetch(people,ivec2(id%128,id/128),0);}
vec2 orient(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(-c*v.x+s*v.y,s*v.x+c*v.y);}
float hash(float n){return fract(sin(n*51.816+19.853)*23542.741);}
${fallClock}
float ground(vec2 pos){
 return texture(heightTex,(pos*.5+.5)/vec2(textureSize(heightTex,0))).r;
}
`
const move=common+`
uniform float dt,reset,gate;
uniform vec3 chief;
vec2 clearHeadquarters(vec2 p,int id){
 vec2 v=p-chief.xy;
 float d=length(v);
 if(d>=chief.z)return p;
 return chief.xy+(d>.001?v/d:vec2(hash(float(id))>.5?1.:-1.,0.))*chief.z;
}
// Feed long formations through the opening, including rows whose centre is
// still approaching the wall. The two sides of the wall are kept separate.
vec2 constrainSlot(vec2 pos,vec2 origin){
 if(gate<0.)return pos;
 if(gate>.5&&abs(origin.x-610.)<25.){
  if(pos.y>898.8&&pos.y<904.1)pos.x=clamp(pos.x,607.5,612.5);
 }else if(origin.y<900.)pos.y=min(pos.y,898.8);
 else pos.y=max(pos.y,904.1);
 return pos;
}
uniform sampler2D owners;
void main(){
 ivec2 uv=ivec2(gl_FragCoord.xy);int id=uv.y*128+uv.x;
 vec2 data=texelFetch(owners,uv,0).xy;
 int g=int(data.x),j=int(data.y);
 vec4 a=col(g,0),b=col(g,1),c=col(g,2);
 vec4 old=person(id);
 if(float(j)>=a.w){gl_FragColor=vec4(old.xyz,-1.);return;}
 float cols=min(b.x,a.w),lines=ceil(a.w/cols),row=floor(float(j)/cols);
 float side=mod(float(j),cols)-.5*(min(cols,a.w-row*cols)-1.);
 vec2 slot=vec2(side*b.y,((lines-1.)*.5-row)*b.z);
 if(c.w>.5)slot.y-=abs(side)*1.23;
 float f=hash(float(id)),h=hash(float(id+831));
 slot+=vec2(f-.5,h-.5)*(.19+c.y*1.35+c.z*.43);
 vec2 target=constrainSlot(clearHeadquarters(a.xy+orient(slot,a.z),id),a.xy);
 float heading=a.z;
 float phase=f*.274+h*.197+floor(float(j)/cols)*.037;
 vec2 pos=old.xy;
 if(reset>.5||old.w<0.||distance(pos,target)>57.){
  gl_FragColor=vec4(target,heading,phase);return;
 }
 vec2 push=vec2(0.);
 for(int i=0;i<4;i++){
  int k=i==0?-1:i==1?1:i==2?-int(cols):int(cols);
  if(j+k<0||float(j+k)>=a.w)continue;
  vec2 diff=pos-person(id+k).xy;
  float d=length(diff);
  if(d>.001&&d<b.y*.85)push+=diff*(b.y*.85-d)/d;
 }
 vec2 desired=target-pos;float gap=length(desired);
 pos+=desired*min(1.-exp(-dt*8.),dt*(2.9+b.w+min(5.,gap*.45))/max(.001,gap))+push*min(.42,dt*5.);
 float a0=old.z+atan(sin(heading-old.z),cos(heading-old.z))*min(1.,dt*5.);
 gl_FragColor=vec4(constrainSlot(clearHeadquarters(pos,id),a.xy),a0,mod(old.w+dt*(.92+f*.115),50.));
}`
const army=common+meleeVertexHeader+`
attribute vec4 finish;varying vec3 vForm;flat varying float vSeed;varying vec4 vFinish;varying vec3 vNorm,vWorld;
attribute vec3 surface;varying vec3 uvw;attribute vec4 jointIDs;attribute vec4 weights;attribute vec3 dye;
uniform highp sampler2D poses;
uniform vec3 start;
uniform vec4 charge,infantry;
uniform vec3 point;
uniform vec3 tint;
uniform float time,clip,phase,firstPerson,scaleY,equine;
uniform int eyeActor;
varying vec3 lit;varying float range;
mat4 bone(int k,int f){
 int x=3*k;
 return transpose(mat4(texelFetch(poses,ivec2(x,f),0),texelFetch(poses,ivec2(x+1,f),0),texelFetch(poses,ivec2(x+2,f),0),vec4(0.,0.,0.,1.)));
}
mat4 pose(int f){
 mat4 m=mat4(0.);
 for(int j=0;j<4;j++)if(weights[j]>.0001)m+=weights[j]*bone(int(jointIDs[j]+.5),f);
 return m;
}
${gaitShader}
void main(){
 uvw=surface;int id=actual(int(clip)+gl_InstanceID);float seed=hash(float(id));
 vec4 a=clip<0.?vec4(point,0.):person(id);
 float u=phase>=0.?phase:fract((time*(.961+seed*.074)+seed*1.78)/start.z);
 float size=clip<0.?1.:.947+.101*hash(float(id+415));
 ${meleeVertex}
 ${conformHorse}
 // Joint 44 carries the head, eyes, cheeks and helmet. Vary them together
 // in bind space to keep the fastenings and eye sockets registered.
 if(clip>=0.&&jointIDs.x==44.&&position.y>1.47&&equine<.5){
  float jaw=smoothstep(1.47,1.56,position.y);
  vec3 p=position-vec3(0.,1.62,.028);
  // Change proportions, not just scale. The mouth follows the jaw,
  // and both eyes share the same shift as the sockets and brows.
  float lower=1.-smoothstep(1.545,1.615,position.y);
  float bridge=smoothstep(.121,.155,position.z)*(1.-smoothstep(.007,.026,abs(p.x)))
     *(1.-smoothstep(.014,.047,abs(p.y+.011)));
  float sockets=smoothstep(.067,.10,position.z)*(1.-smoothstep(.04,.073,abs(p.x)))
     *(1.-smoothstep(.012,.035,abs(p.y-.027)));
  p.x*=1.+lower*(fract(seed*7.78)-.5)*.37+sockets*(fract(seed*39.62)-.5)*.23;
  p.z+=lower*(fract(seed*22.38)-.5)*.018+bridge*(fract(seed*10.17)-.5)*.021;
  p.y+=lower*(fract(seed*42.04)-.5)*.021+sockets*(fract(seed*14.15)-.5)*.010;
  p.x*=.917+fract(seed*18.6)*.174;
  p.y*=.947+fract(seed*13.9)*.105;
  p.z*=.955+fract(seed*5.7)*.09;
  float look=(fract(seed*31.7)-.5)*.177;
  if(actionId==0)look+=.048*sin(time*(.52+.65*seed)+seed*60.);
  p.xz=mat2(cos(look),-sin(look),sin(look),cos(look))*p.xz;
  local+=mat3(M)*(p+vec3(0.,1.62,.028)-position)*jaw*weights.x;
 }
 // Only breathe in formation. A turn carries the hands, shield, and
 // pilum as a rigid unit. Ease the spine into the fixed hips below.
 if(clip>=0.&&family==1&&actionId==0&&duelState.x<0.&&pace<.69){
  float nearPost=(1.-smoothstep(8.,16.,distance(observer,a.xy)))*(1.-smoothstep(.035,.69,pace));
  if(nearPost>0.){
   float carry=jointIDs.x>=4.&&jointIDs.x<=44.?1.:smoothstep(.72,1.21,position.y);
   float breath=sin(time*(1.73+.83*seed)+seed*52.);
   float shift=sin(time*(.94+.41*seed)+seed*14.);
   float turn=((fract(seed*6.37)-.5)*.136+.042*shift)*nearPost*carry;
   float lean=((fract(seed*42.91)-.35)*.066+.023*breath)*nearPost*carry;
   vec3 p=local-vec3(0.,.94,0.);
   local+=vec3(turn*p.z,-lean*p.z,lean*p.y-turn*p.x);
   local.xy+=vec2(.024*shift,.008*breath)*nearPost*carry;
   for(int k=0;k<3;k++){
    vec3 n=M[k].xyz;
    M[k].xyz+=vec3(turn*n.z,-lean*n.z,lean*n.y-turn*n.x);
   }
  }
 }
 // A28 settles on its back. The authored boots and helmet stop 5 cm
 // above the floor. Lower them gradually while the torso comes to rest.
 bool falling=(foot&&actionId==5)||(clip<0.&&start.x==fightClips[4].x);
 // Baked LODs have no skin mask. Joint 8 carries both the shield
 // and the palm, which has a distinct warm pigment in the LOD palette.
 bool bakedSkin=surface.z<0.&&dye.r>.47&&dye.g<.35&&dye.b>.10;
 bool shield=jointIDs.x==8.&&weights.x>.9999&&(surface.z==12.||(surface.z<0.&&!bakedSkin));
 if(falling){
  float settle=smoothstep(.35,.53,u);
  float heel=1.-smoothstep(.19,.51,position.y);
  float helmet=smoothstep(1.38,1.53,position.y);
  local.y-=settle*(.012+.043*heel+.034*helmet);
  if(jointIDs.x>=6.&&jointIDs.x<24.){
   // Relax the elbow outwards as the torso lands. The shield slides
   // off the grip and flattens against the ground beside the arm.
   float swing=smoothstep(.32,.55,u);
   float slide=smoothstep(.35,.58,u);
   float arm=smoothstep(.25,.39,position.x);
   float angle=shield?.181*slide:1.49*swing*arm;
   mat2 rot=mat2(cos(angle),-sin(angle),sin(angle),cos(angle));
   vec2 pivot=shield?vec2(.34,.404):vec2(.296,.106);
   bool nearSlope=foot&&distance(cameraPosition.xz,vec2(a.x,-a.y))<34.&&u>.32;
   float rise=nearSlope?ground(a.xy+orient(local.xz*size,a.z))-ground(a.xy):0.;
   local.y-=rise/size;
   local.xy=rot*(local.xy-pivot)+pivot;
   if(shield){
    local.x+=.43*swing;
    local.y-=.367*slide;
    local.z+=.17*smoothstep(.06,.23,u);
   }
   local.y+=(nearSlope?ground(a.xy+orient(local.xz*size,a.z))-ground(a.xy):0.)/size;
   for(int k=0;k<3;k++)M[k].xy=rot*M[k].xy;
  }
 }
 ${fallWeight}
 ${braceFall}
 vec2 xz=orient(local.xz*size,a.z)+a.xy;
 // Only mask the selected observer. A nearby rider in a free camera or a
 // passing neighbour must keep their helmet, including during a fall.
 bool ownHead=family==8&&jointIDs.x>=43.&&jointIDs.x<=44.;
 if(clip>=0.&&id==eyeActor&&!(falling&&u>.46)&&(ownHead||distance(cameraPosition.xz,vec2(a.x,-a.y))<.39)){
  gl_Position=vec4(3.,3.,3.,1.);return;
 }
 vec3 w=vec3(xz.x,local.y*size+ground(a.xy)+scaleY,-xz.y);
 vec3 n=normalize(mat3(M)*normal);vec2 nr=orient(n.xz,a.z);n=vec3(nr.x,n.y,-nr.y);
 vWorld=w;vNorm=n;
 vForm=position;vSeed=seed;
 vFinish=vec4((finish.x/255.)*mix(.54,1.,smoothstep(.0,.56,local.y)),finish.yzw);
 vec3 pigment=dye;
 // Tint only the painted face of a baked shield, never skin or bronze.
 bool painted=uvw.z>=0.||(shield&&((dye.r>.4&&dye.b<.05)||dye.b>dye.r*1.5));
 if(tint.r>0. && painted && (dye.r>dye.b*2.7||dye.b>dye.r*1.5))pigment=mix(pigment,dot(dye,vec3(.3,.55,.15))*tint,.50);
 if(equine>.5){
  float coat=hash(float(id+52));
  vec3 tone=coat<.19?vec3(.46,.51,.60):coat<.44?vec3(.81,.52,.39):coat<.80?vec3(1.09,.92,.79):vec3(1.63,1.57,1.12);
  pigment*=tone;
 }
 // Individual complexion and tunic fading stay fixed across animations.
 float salt=hash(float(id+197));
 pigment*=mix(vec3(1.),mix(vec3(.412,.245,.178),vec3(1.18,1.15,1.07),salt),bakedSkin?1.:finish.z);
 bool linen=surface.z<0.&&dye.r>.60&&dye.r<.62&&dye.b<.32;
 pigment*=mix(vec3(1.),mix(vec3(.46,.314,.204),vec3(1.21,1.18,1.16),seed),linen?1.:finish.w);
 // LOD1+ has the same iron in a baked palette. Carry the polish along.
 bool iron=surface.z<0.&&dye.r>.118&&dye.r<.122&&dye.g>.102&&dye.g<.107;
 if(surface.z==11.||iron){
  float polish=fract(seed*16.58);
  pigment*=mix(vec3(.64,.53,.45),vec3(1.27,1.32,1.39),polish);
 }
 lit=pigment*(.83+seed*.29);
 range=distance(cameraPosition,w);
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
 if(firstPerson>.5){
  vec3 v=vec3(-local.x,local.y-1.6+scaleY,-local.z+.168);
  vWorld=cameraPosition+transpose(mat3(viewMatrix))*v;
  vNorm=transpose(mat3(viewMatrix))*(mat3(M)*normal*vec3(-1.,1.,-1.));
  gl_Position=projectionMatrix*vec4(v,1.);
  gl_Position.z=gl_Position.w*.1;
  range=0.;
 }
}`
import {sunUniforms,shadowHeader} from './sun.ts'
const ink=`
uniform highp sampler2DArray textiles,finishes;
uniform float equine;
uniform int fx;
varying vec3 uvw,lit,vWorld,vNorm;
varying vec4 vFinish;
varying float range;
${shadowHeader}
float grain(vec2 p){
 uvec2 v=uvec2(ivec2(p));uint h=(v.x*3127319u)^(v.y*2615071u);
 h=(h^(h>>16))*2246822519u;
 return float(h^(h>>13))*(1./4294967296.);
}
float fleck(vec2 p){
 vec2 a=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(grain(a),grain(a+vec2(1.,0.)),f.x),mix(grain(a+vec2(0.,1.)),grain(a+1.),f.x),f.y)-.5;
}
${fittings}
// Reconstruct the cotangent frame after skinning. The projected triangles
// may have mirrored UVs. No baked tangents or animated tangent buffer needed.
vec3 relief(vec3 n,vec2 slopes,vec2 dx,vec2 dy,vec3 px,vec3 py){
 vec3 a=cross(py,n),b=cross(n,px);
 vec3 t=a*dx.x+b*dy.x,l=a*dx.y+b*dy.y;
 float s=inversesqrt(max(1.e-14,max(dot(t,t),dot(l,l))));
 float z=sqrt(max(.12,1.-dot(slopes,slopes)));
 return normalize(n*z+s*(slopes.x*t+slopes.y*l));
}
void main(){
 vec3 base=lit;
 vec3 n=normalize(vNorm);
 vec3 sun=normalize(vec3(-.72,.84,.42));
 float castLight=sunShadow(vWorld,normalize(vNorm));
 float ao=(fx&8)!=0?vFinish.x:1.;
 float skin=vFinish.z,cloth=vFinish.w;
 float rough=.64,metal=0.;
 int layer=int(floor(uvw.z+.5));
 float detail=1.-smoothstep(6.,10.,range);
 bool fur=layer==29||(equine>.5&&layer==-1&&base.r>.024);
 bool cornea=layer==1||(equine>.5&&layer==-1&&vForm.y>1.585&&vForm.z>1.15);
 if(uvw.z>=0.){
  vec2 uv=layer==11?uvw.xy*1.34:uvw.xy;
  vec4 t=texture(textiles,vec3(uv,uvw.z));
  if(t.a<.32)discard;
  base*=pow(t.rgb,vec3(2.2));
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  vec3 px=dFdx(vWorld),py=dFdy(vWorld);
  vec4 surf=texture(finishes,vec3(uv,vFinish.y));
  metal=surf.a;
  if((fx&4)!=0)rough=clamp(surf.b,.24,.93);
  float nearWeight=1.-smoothstep(5.,23.,range);
  vec2 slopes=surf.rg*(255./128.)-1.;
  float magnify=1.-smoothstep(.006,.025,max(length(dx),length(dy)));
  float weather=0.;
  float aa=4.26*max(length(dx),length(dy));
  if((fx&1)!=0&&nearWeight>0.){
   vec2 q=uvw.xy*64.+vSeed*31.;
   weather=(fleck(q)+.42*fleck(q*3.71)+.5*fleck(q*.15))*magnify*nearWeight;
   base*=1.+weather*mix(.24,.42,metal);
   if((fx&4)!=0)rough=clamp(rough+weather*.12,.24,.94);
  }
  if(layer==12){
   int tile=int(floor(uvw.x*4.))+4*int(floor(uvw.y*4.));
   if(tile==10||tile==11||tile==13){
    vec2 p=(fract(uvw.xy*4.)-.5)*(2./.9375);
    scutum(base,metal,rough,slopes,p,tile,aa,detail,weather);
   }
   if(tile==2||tile==3){
    metal=max(metal,.82);
    if((fx&4)!=0)rough=max(.26,rough*.78);
   }
   if(tile<2){
    // Forged gladius. Retain the bevel, temper the very pale steel.
    base*=vec3(.34,.38,.43);
    metal=max(metal,.77);
    if((fx&4)!=0)rough=clamp(rough,.32,.51);
   }
  }
  if(layer>=6&&layer<=8){
   // Burnished copper alloy, warmer in the deep patina and pale along
   // hammered facets. Scatter polish between otherwise identical helmets.
   float shine=fract(vSeed*13.4);
   base*=mix(vec3(.69,.52,.36),vec3(1.20,1.146,1.13),shine);
   if((fx&4)!=0)rough=clamp(rough*(1.02-.43*shine),.265,.55);
   slopes*=.68;
  }
  if(layer==19&&uvw.y<.25&&uvw.x<.5){
   // Blackened iron ferrule and pilum tang. Avoid a glowing white shaft.
   base*=vec3(.232,.267,.30);
   metal=max(metal,.72);
   rough=max(rough,.435);
  }
  if(layer==11){
   // Hamata: a second, recessed row threads through the holes of
   // the front rings. Reuse the mip gradients of the 15 x 20 weave.
   float chain=t.g;
   if(detail>0.){
    vec3 back=textureGrad(textiles,vec3(uv+vec2(.5/15.,.5/20.),11.),dx,dy).rgb;
    base+=lit*back*back*(1.-smoothstep(.17,.55,chain))*.36*detail;
   }
   base=base*vec3(.94,.88,.84)+vec3(.013,.014,.015);
   slopes*=.62;
   if((fx&4)!=0)rough=max(rough,.63-.21*fract(vSeed*16.58));
  }
  if(layer==1){
   float sclera=smoothstep(.004,.011,abs(abs(vForm.x)-.030));
   base=mix(base+vec3(.026,.015,.008),vec3(.57,.48,.41),.74*sclera);
   ao=mix(ao,1.,.34);
  }
  if(layer==2)base+=vec3(.042,.023,.013);
  if(cloth>.5&&detail>0.&&(fx&1)!=0){
   // Cloth hangs in folds below the belt and bunches across the sleeve.
   vec3 p=vForm.xyz;
   float skirt=1.-smoothstep(.64,1.,p.y);
   float sleeve=smoothstep(.155,.22,abs(p.x))*smoothstep(1.08,1.22,p.y);
   float fold=(p.x+.66*p.z)*81.+vSeed*12.+p.y*(sleeve*103.-13.);
   float ridge=sin(fold+.55*sin(.44*fold+13.*p.y));
   float weight=detail*max(skirt,sleeve);
   base*=1.+weight*ridge*(.224-.12*ridge);
   slopes.x+=weight*.12*sin(fold+1.57);
  }
  if(fur&&(fx&4)!=0)rough=.40+.04*weather;
  if(skin>.5&&vForm.y>1.485&&detail>0.){
   vec3 p=vForm.xyz;
   float face=smoothstep(.04,.115,p.z)*(1.-smoothstep(.067,.098,abs(p.x)));
   // A narrow moustache, short growth or clean cheeks. Keep the lips
   // and the underside of the nose free on every complexion.
   float growth=fract(vSeed*11.74);
   float edge=p.y-.66*abs(p.x)+weather*.009;
   float chin=1.-smoothstep(1.543,1.562+.028*growth,edge);
   float lip=length(vec2(p.x*39.,(p.y-1.566)*106.));
   float moustache=stripe(p.y-1.584+.40*abs(p.x),.005,.004)*(1.-smoothstep(.018,.035,abs(p.x)));
   float beard=chin*smoothstep(.77,1.23,lip)*smoothstep(.15,.83,growth);
   beard=max(beard,moustache*smoothstep(.46,.84,growth))*face*detail;
   vec3 hair=mix(vec3(.022,.012,.008),vec3(.113,.071,.050),fract(vSeed*47.38));
   base=mix(base,hair,beard*clamp(.83+weather*.6,0.,.97));
   base*=mix(vec3(1.),vec3(1.13,.91,.84),face*detail*stripe(p.y-1.607,.017,.024));
  }
  if((fx&2)!=0&&nearWeight>0.)n=relief(n,slopes*nearWeight,dx,dy,px,py);
  // Light dust adheres to boots, greaves, hems and the lower shield
  // edge. Vary in rest space so dirt does not swim during animation.
  if((fx&1)!=0&&vForm.y<.85){
   float dust=1.-smoothstep(.035,.72,vForm.y+weather*.33);
   base=mix(base,vec3(.225,.135,.071),dust*(.24+.19*vSeed)*detail);
  }
 }else if(layer==-2){
  vec3 p=pow(texture(textiles,vec3(uvw.xy,12.)).rgb,vec3(2.2));
  base=mix(p*(.83+vSeed*.29),base,smoothstep(39.,92.,range));
 }else if(layer==-3||layer==-4){
  // A low-poly boss or helmet retains its sky reflection. Broaden
  // the highlight as the projected area drops to a handful of pixels.
  float fade=smoothstep(23.,58.,range);
  metal=.79*(1.-fade);
  if((fx&4)!=0)rough=.44+.22*fade;
  if(layer==-4)base*=mix(vec3(.83,.74,.56),vec3(1.34,1.31,1.28),fract(vSeed*13.4));
 }
 if(fur&&range<19.)base=bay(base,vForm,vSeed,1.-smoothstep(9.,19.,range));
 vec3 l=vec3(1.,.91,.73);
 float nl=dot(n,sun);
 float up=clamp(n.y*.5+.5,0.,1.);
 vec3 sky=mix(vec3(.238,.159,.097),vec3(.495,.633,.848),up);
 sky*=.84+.16*castLight;
 // A tilted hemisphere supplies cool skylight and a warm ground bounce.
 float facing=max(nl,0.)*(1.-skin*.21);
 vec3 radiance=base*(1.-metal*.79)*(sky*ao+1.80*facing*l*castLight*mix(.40,1.,ao));
 if(range<62.){
  vec3 eye=normalize(cameraPosition-vWorld);
  vec3 halfVector=normalize(eye+sun);
  float nv=clamp(abs(dot(n,eye)),0.,1.);
  float nh=max(dot(n,halfVector),0.);
  float falloff=1.-smoothstep(18.,62.,range);
  vec3 f0=mix(vec3(.032),clamp(base*1.41,vec3(.055),vec3(.86)),metal);
  float exponent=clamp(2./pow(rough,4.)-2.,2.,210.);
  float spec=pow(nh,exponent)*(exponent+2.)*(.155+metal*.067);
  vec3 specular=f0*spec*facing*l*castLight;
  vec3 reflected=reflect(-eye,n);
  float horizon=smoothstep(-.018-rough*.25,.018+rough*.25,reflected.y);
  vec3 reflectedSky=mix(vec3(.235,.153,.083),vec3(.163,.341,.64),horizon);
  float strip=exp(-abs(reflected.y-.14)*(9.-rough*5.));
  reflectedSky+=vec3(.94,.804,.591)*strip;
  reflectedSky+=l*pow(max(0.,dot(reflected,sun)),4.)*.88*castLight;
  float sheen=(1.-rough*.61)*(.50+1.41*metal);
  specular+=f0*reflectedSky*sheen*(.64+.36*castLight);
  if((fx&256)!=0){
   float pectoral=fur?(1.-smoothstep(.12,.25,abs(vForm.x)))*smoothstep(.42,.64,vForm.z)*(1.-smoothstep(.83,1.08,vForm.y)):0.;
   float edge=pow(1.-nv,3.)*(1.-.78*pectoral);
   vec3 rim=mix(sky,l*1.86,facing*castLight);
   specular+=(1.-f0)*rim*edge*(.063+.49*metal+.062*cloth)*(1.-rough*.61);
   if(fur){
    // Short, brushed guard hairs pick up the sky even on the shaded
    // flank. The broad sheen follows the moving horse's silhouette.
    float coat=(.14+.86*up)*(.24+.76*smoothstep(-.4,.51,reflected.y));
    specular+=vec3(.042,.051,.068)*coat*(.34+.66*(1.-nv));
    specular+=vec3(.31,.245,.201)*edge*(.32+facing*castLight);
   }
   if(cornea){
    float glint=max(0.,dot(reflected,normalize(vec3(.18,.75,.63))));
    specular+=vec3(.29,.33,.36)*(pow(glint,20.)+.21*horizon)*detail;
   }
  }
  if((fx&32)!=0&&(skin+cloth)>.1){
   float wrap=max(0.,(nl+.36)/1.36)-max(0.,nl);
   float back=max(0.,-nl)*(.28+.72*pow(max(0.,dot(eye,-sun)),4.));
   vec3 scatter=skin*vec3(.98,.35,.17)+cloth*vec3(.34,.21,.115);
   specular+=(wrap+.74*back)*scatter*(base+.11)*castLight;
  }
  radiance+=specular*falloff*ao;
 }
 gl_FragColor=vec4(radiance,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`
// Depth-only crowd copies on the light camera layer. Share skeleton poses
// and actual visible soldier IDs, including the recorded deaths and blocks.
const castVertex=army.slice(0,army.indexOf(' vec3 n=normalize(mat3(M)'))+`
 gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
}`
const castFragment=`void main(){gl_FragColor=vec4(1.);}`
const shadow=common+meleeVertexHeader+`
uniform float clip,scaleY,phase;uniform vec3 point;
varying vec2 coord;
void main(){
 int id=actual(int(clip)+gl_InstanceID);
 vec4 a=clip<0.?vec4(point,0.):person(id);
 coord=position.xy;
 // Match A28's seeded yaw and speed. At frame 21 the torso lands
 // 1.16 m behind the original feet, with the head another 80 cm back.
 float fall=clip<0.?phase:0.;
 float size=1.,landingOffset=1.16;
 if(clip>=0.&&combatMode>.5&&scaleY<.5){
  vec4 d=duel(id);
  if(int(d.y+.5)==5){
   float seed=hash(float(id));
   a.z+=(seed-.5)*1.64*smoothstep(.07,.88,d.z);
   fall=d.z*(.88+.24*seed)/fightClips[4].z;
   if(d.w<=-6.)landingOffset=.27;
   size=.947+.101*hash(float(id+415));
  }
 }
 float landed=smoothstep(.18,.48,fall);
 vec2 radii=mix(vec2(.69,scaleY>.5?1.66:.46),vec2(.72,1.36)*size,landed);
 vec2 p=a.xy+orient(coord*radii-vec2(0.,landingOffset*size*landed),a.z)+vec2(.13,.06)*(1.-landed);
 gl_Position=projectionMatrix*viewMatrix*vec4(p.x,ground(p)+.053,-p.y,1.);
}
`
// Blend in scene-linear values. A display-space brown would brighten
// the contact patch in areas that the directional light cannot reach.
const shade=`varying vec2 coord;void main(){float a=1.-smoothstep(.15,1.,length(coord));gl_FragColor=vec4(.014,.007,.004,a*.67);}`
function texture(a:Float32Array,w:number,h:number,f:T.PixelFormat=T.RGBAFormat){
 const t=new T.DataTexture(a,w,h,f,T.FloatType);t.needsUpdate=true;return t
}
const offscreen=()=>new T.WebGLRenderTarget(W,H,{depthBuffer:false,type:T.FloatType,magFilter:T.NearestFilter,minFilter:T.NearestFilter})
// In the exported horse, vertices either side of the sternum can be
// attached entirely to opposite legs. Anchor the middle of the breast
// to the chest, and the pelvis to the croup. Preserve hooves and joints.
// Reskin once as each LOD loads, with the existing four influences.
function bindHorse(source:Float32Array){
 const v=source.slice()
 for(let i=0;i<v.length;i+=20){
  const front=v[i+2]>0,torso=front?2:29
  const y=v[i+1],x=Math.abs(v[i])
  const h=front?.725:.81
  const support=T.MathUtils.smoothstep(y,h-.172,h+.042)
      *(1-T.MathUtils.smoothstep(x,.023,.288))
  if(support<=0)continue
  let slot=0,amount=0
  for(let k=0;k<4;k++){
   const j=v[i+9+k]
   if(front?j>=3&&j<=14:j>=30&&j<=41){
    const shift=v[i+13+k]*support
    v[i+13+k]-=shift;amount+=shift
   }
   if(j===torso||v[i+9+slot]!==torso&&v[i+13+k]<v[i+13+slot])slot=k
  }
  if(amount>0){v[i+9+slot]=torso;v[i+13+slot]+=amount}
 }
 return v
}
type Draw=T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
type Pos=Point & {yaw:number}
export class GPU{
 geo:Record<string,T.InstancedBufferGeometry>={};variants=new Map<string,T.InstancedBufferGeometry>();draws=new Map<string,Draw>()
 frustum=new T.Frustum();bounds=new T.Sphere();viewProjection=new T.Matrix4()
 before=offscreen();after=offscreen()
 stateData=new Float32Array(16*128);ownerData=new Float32Array(2*W*H)
 inputs=texture(this.stateData,4,128);owners=texture(this.ownerData,W,H,T.RGFormat)
 private charge=new Float32Array(4);private infantry=new Float32Array(4)
 free=false;dynamic=false;blade=false
 roster=texture(new Float32Array(W*H),W,H,T.RedFormat)
 planes=[0,1,2].map(()=>texture(new Float32Array(W*H*4),W,H))
 visible=0;slots:number[]=[];poses!:T.DataTexture;actions!:Record<string,[number,number,number]>
 finishes!:T.DataArrayTexture;gear!:T.DataArrayTexture;height:T.DataTexture;quad:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>;ortho=new T.Camera()
 last=-5;hero=-5;heroClip='hit';reset=true
 constructor(public renderer:T.WebGLRenderer,public world:T.Scene,public ground:Terrain){
  this.height=texture(Float32Array.from(ground.data,x=>x*.01),1+ground.size/2,601,T.RedFormat)
  this.height.magFilter=this.height.minFilter=T.LinearFilter
  this.quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:move,uniforms:{orders:{value:this.inputs},people:{value:null},owners:{value:this.owners},heightTex:{value:this.height},reset:{value:1},dt:{value:0},chief:{value:new T.Vector3()},gate:{value:-1}},depthTest:false,depthWrite:false}))
  this.quad.frustumCulled=false
 }
 async load(){
  const [{meta,buf,start},maps,finish]=await Promise.all([pack('ranks'),pack('gear'),pack('finish')])
  const data=new Blob([finish.buf.slice(finish.start)]).stream().pipeThrough(new DecompressionStream('deflate'))
  const unpacked=new Response(data).arrayBuffer()
  const size=512,canvas=document.createElement('canvas');canvas.width=canvas.height=size
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const pixels=new Uint8Array(size*size*4*maps.meta.length)
  await Promise.all(maps.meta.map(async([off,n]:number[],i:number)=>{
   const bmp=await createImageBitmap(new Blob([maps.buf.slice(maps.start+off,maps.start+off+n)]),{resizeWidth:size,resizeHeight:size,resizeQuality:'high'})
   ctx.clearRect(0,0,size,size);ctx.drawImage(bmp,0,0);bmp.close()
   pixels.set(ctx.getImageData(0,0,size,size).data,i*size*size*4)
  }))
  const t=this.gear=new T.DataArrayTexture(pixels,size,size,maps.meta.length)
  t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.needsUpdate=true
  const finishData=await unpacked
  const {size:side,pages,length,mesh}=finish.meta
  if(finishData.byteLength!==length)throw Error('Повреждены карты снаряжения')
  const f=this.finishes=new T.DataArrayTexture(new Uint8Array(finishData,0,side*side*4*pages),side,side,pages)
  f.wrapS=f.wrapT=T.RepeatWrapping;f.magFilter=T.LinearFilter;f.minFilter=T.LinearMipmapLinearFilter;f.generateMipmaps=true;f.needsUpdate=true
  const floats=([i,n]:number[])=>new Float32Array(buf,start+i,n)
  this.poses=texture(floats(meta.tex),159,meta.rows);this.actions=meta.actions
  for(const name in meta.mesh){
   // pack() caches the source buffer across battles. Prepare only the
   // affected vertex streams on a private copy, once per geometry load.
   const [a,b]=meta.mesh[name],g=new T.InstancedBufferGeometry()
   const vertices=name.startsWith('horse')?bindHorse(floats(a)):bakedGear(name,floats(a))
   const block=new T.InterleavedBuffer(vertices,20)
   for(const [k,n,i] of [['position',3,0],['normal',3,3],['dye',3,6],['jointIDs',4,9],['weights',4,13],['surface',3,17]] as const)g.setAttribute(k,new T.InterleavedBufferAttribute(block,n,i))
   const [offset,bytes]=mesh[name]
   if(bytes!==a[1]/5)throw Error('Несовместимые данные материала '+name)
   g.setAttribute('finish',new T.BufferAttribute(new Uint8Array(finishData,offset,bytes),4))
   g.setIndex(new T.BufferAttribute(new Uint32Array(buf,start+b[0],b[1]),1))
   this.geo[name]=g
  }
  const quad=new T.PlaneGeometry(2,2)
  const g=this.geo.shadow=new T.InstancedBufferGeometry()
  g.setAttribute('position',quad.getAttribute('position'));g.setIndex(quad.getIndex())
 }
 buildRanks(s:State){
  this.slots=[];let n=0
  for(const u of s.units){
   this.slots.push(n)
   for(let j=0;j<u.max;j++,n++){this.ownerData[n*2]=u.id;this.ownerData[n*2+1]=j}
  }
  this.owners.needsUpdate=true;this.reset=true
 }
 simulate(s:State,dt:number){
  if(this.slots.length!==s.units.length)this.buildRanks(s)
  for(const a of s.units){
   const cols=files(a,this.ground)
   this.stateData.set([a.x,a.y,a.angle,a.n,cols,a.spacing,rowPitch(a),a.speed,0,Number(a.mode!=='ready'),Number(s.time-a.combat<1.6),Number(a.stance==='wedge'),0,0,0,0],a.id*16)
  }
  this.dynamic=!!s.people
  if(s.people){
   const src=s.people
   for(let l=0;l<3;l++){
    const tex=this.planes[l],d=tex.image.data as unknown as Float32Array
    for(let i=l*4,j=0;i<src.length;i+=12,j+=4){
     d[j]=src[i];d[j+1]=src[i+1];d[j+2]=src[i+2];d[j+3]=src[i+3]
    }
    tex.needsUpdate=true
   }
   this.roster.needsUpdate=true
   return
  }
  this.inputs.needsUpdate=true
  if(!this.reset&&this.last===s.time&&dt===0)return
  const p=this.quad.material.uniforms
  const b=s.chief[0]
  p.chief.value.set(b.x,b.y,b.tower||b.wounds===3?0:b.mounted?1.51:.73)
  p.gate.value=this.ground.size===1200?Number(s.gate>=1):-1
  p.people.value=this.before.texture;p.dt.value=dt;p.reset.value=Number(this.reset||Math.abs(s.time-this.last)>1.1||s.time<this.last)
  this.reset=false;this.last=s.time
  this.renderer.setRenderTarget(this.after)
  this.renderer.render(this.quad,this.ortho)
  this.renderer.setRenderTarget(null)
  const prev=this.before;this.before=this.after;this.after=prev
 }
 // Cull only drawing. Every soldier still takes part in the simulation behind the camera.
 inView(p:Point,r:number){
  this.bounds.center.set(p.x,this.ground.z(p.x,p.y)+1.55,-p.y)
  this.bounds.radius=r
  return this.frustum.intersectsSphere(this.bounds)
 }
 draw(label:string,name:string,action:string,count:number,id:number,P:Pos,t:number,side:number,phase=-1,offset=0,motion?:{speed:number,travel:number,seed?:number}){
  if(!this.geo[name]||!count)return
  const pov=label==='hero',mask=name==='shadow',project=label.startsWith('cast.')
  if(id<0&&!pov&&(!this.inView(P,3.8)||this.free&&this.eye&&this.eye.h<2.85&&dist(P,this.eye)<.41))return
  let obj=this.draws.get(label)
  if(!obj){
   const mat=new T.ShaderMaterial({side:T.DoubleSide,vertexShader:mask?shadow:project?castVertex:army,fragmentShader:mask?shade:project?castFragment:ink,
    depthWrite:!mask,colorWrite:!project,transparent:mask,forceSinglePass:true,
    uniforms:{
    eyeActor:{value:-1},...gaitUniforms(this.actions),...meleeUniforms(this.actions),roster:{value:this.roster},attrs:{value:this.planes[1]},duels:{value:this.planes[2]},combatMode:{value:0},blades:{value:0},charge:{value:new Float32Array(4)},infantry:{value:new Float32Array(4)},
    ...sunUniforms(),fx:graphics,finishes:{value:this.finishes},textiles:{value:this.gear},poses:{value:this.poses},start:{value:new T.Vector3()},equine:{value:0},clip:{value:0},tint:{value:new T.Vector3()},phase:{value:-1},time:{value:0},
    point:{value:new T.Vector3()},firstPerson:{value:Number(pov)},scaleY:{value:0},orders:{value:this.inputs},people:{value:this.before.texture},heightTex:{value:this.height}
   }})
   const g=new T.InstancedBufferGeometry()
   obj=new T.Mesh(g,mat);obj.frustumCulled=false;obj.renderOrder=pov?900:mask?5:project?4:1
   if(project)obj.layers.set(3)
   this.world.add(obj);this.draws.set(label,obj)
  }
  if(obj.name!==name){
   // The attributes are shared by all groups. Calling dispose on one change
   // of LOD used to free the buffers still referenced by other draws.
   obj.name=name
   const tag=label+'/'+name
   let shape=this.variants.get(tag)
   if(!shape){
    const g=this.geo[name]
    shape=new T.InstancedBufferGeometry()
    for(const k in g.attributes)shape.setAttribute(k,g.getAttribute(k))
    shape.setIndex(g.index)
    this.variants.set(tag,shape)
   }
   obj.geometry=shape
  }
  obj.visible=true;obj.geometry.instanceCount=count
  const m=obj.material.uniforms
  m.eyeActor.value=this.eye?.actor??-1
  m.time.value=t;m.equine.value=Number(name.startsWith('horse'));m.clip.value=id;m.phase.value=phase;m.people.value=this.dynamic?this.planes[0]:this.before.texture
  const gait=m.pacing.value,observer=m.observer.value
  m.gaitPeriod.value=id>=0&&this.dynamic?this.gaitPeriod:2048
  gait[0]=gaitFamily[action]||0;gait[1]=motion?.speed??0;gait[2]=motion?.travel??0;gait[3]=motion?.seed??0
  observer[0]=this.eye?.x??P.x;observer[1]=this.eye?.y??P.y
  m.combatMode.value=id<0||!this.dynamic?0:name.startsWith('horse')||name.startsWith('tack')?3:name.startsWith('K')?2:1
  m.blades.value=Number(id>=0&&this.blade)
  m.charge.value.set(this.charge);m.infantry.value.set(this.infantry)
  m.scaleY.value=offset;m.start.value.fromArray(this.actions[action]||this.actions.breath)
  m.point.value.set(P.x,P.y,P.yaw)
  m.tint.value.fromArray(side<0?[0,0,0]:side?[.49,.72,1.52]:[1.54,.72,.44])
  if(!project&&!mask&&!pov&&this.eye&&this.eye.h<50&&dist(P,this.eye)<(id<0?51:65)&&!name.startsWith('tack')){
   const low=({guard:'L1',watch:'J1',bearer:'J1',carnyx:'J1',tuba:'J1'} as Record<string,string>)[name]||name.replace(/0$/,'1')
   this.draw('cast.'+label,low,action,count,id,P,t,side,phase,offset,motion)
  }
 }
 private gaitPeriod=2048
 eye?:Pos&{h:number,actor?:number}
 update(s:State,view:Pos&{h:number},dt:number,historical:boolean,body:boolean,camera:T.PerspectiveCamera,side:string,blow:[number,number]){
  for(const o of this.draws.values())o.visible=false
  this.free=!body;this.eye=view;this.gaitPeriod=s.gaitPeriod??2048
  const t=s.time
  this.simulate(s,dt);this.visible=0
  this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  const roster=this.roster.image.data as unknown as Float32Array
  // Both the individual tracks and the legacy formation path use the
  // same distance bands. Leave visibility and physical coordinates alone.
  const detail=graphics.high?1.45:1
  const tier=(q:number)=>q<100*detail*detail?0:q<49*49*detail*detail?1:q<130*130*detail*detail?2:3
  let cursor=0
  for(const a of s.units){
   if(!s.people&&(!a.n||a.mode==='gone'))continue
   const d=dist(view,a),c=cards[a.type],p={x:a.x,y:a.y,yaw:a.angle}
   if(!historical&&!s.people&&d>1120||historical&&view.h>385)continue
   // Use actual file counts when a formation funnels through a gate or defile.
   const cols=Math.max(1,Math.min(a.n,this.stateData[16*a.id+4]))
   const depth=Math.ceil(a.n/cols)*(c.mounted?3.5:1.2)+(a.stance==='wedge'?cols*1.23:0)
   const radius=.5*Math.hypot(cols*a.spacing,depth)
   if(!s.people&&!this.inView(a,1.15*radius+14))continue
   const nearest=Math.max(0,view.h-3,d-.5*Math.hypot(fieldWidth(a),rows(a)))
   const lod=tier(nearest*nearest)
   const culture=a.side?(side==='FC'?'FP':side==='GR'?'GG':'FC'):side
   const key=c.mounted?'K':'AHJS'.includes(a.type)?'AS'.includes(a.type)?'A':'J':'WD'.includes(a.type)?'G':culture==='FP'?'P':'L'
   const speed=a.speed,pan=a.mode==='rout'||a.mode==='broken'
   const contact=!pan&&t-a.combat<1.45&&speed<.4
   let act=c.mounted?'rider.halt':pan?'panic':'breath'
   let phase=-1
   if(!c.mounted&&!pan&&t-a.combat>1.4&&t-a.shot<(key==='A'?3.45:2.7)&&t-a.shot>=0){act=key==='A'?'bow':'pilum';phase=(t-a.shot)/this.actions[act][2]}
   const id=this.slots[a.id]
   this.blade=!c.mounted&&act!=='pilum'&&(!a.ammo||contact||t-a.combat<6)
   chargeOrder(this.charge,s,a);braceOrder(this.infantry,s,a,id,act)
   if(c.mounted){this.infantry[2]=id;this.infantry[3]=Math.max(1,a.cols)}
   if(s.people){
    // Compact visible IDs, not the underlying simulation. Bodies stay where
    // they fell even after their parent formation has marched out of view.
    const bins:number[][]=[[],[],[],[]],src=s.people
    for(let i=id;i<id+a.max;i++){
     const j=i*12,x=src[j],y=src[j+1],hp=src[j+7]
     const q=(x-view.x)**2+(y-view.y)**2+(view.h-1)**2
     if(hp<=-9||q>1300000||hp<=0&&q>115*115)continue
     this.bounds.center.set(x,this.ground.z(x,y)+1,-y);this.bounds.radius=c.mounted?3.9:2.55
     if(!this.frustum.intersectsSphere(this.bounds))continue
     bins[tier(q)].push(i)
    }
    for(let l=0;l<4;l++){
     const bin=bins[l],n=bin.length
     if(!n)continue
     roster.set(bin,cursor)
     const tag=a.id+'_'+l
     const near={...p,x:src[bin[0]*12],y:src[bin[0]*12+1]}
     this.draw('men'+tag,key+l,act,n,cursor,near,t,a.side,phase)
     if(c.mounted){
      this.draw('steeds'+tag,'horse'+l,'horse.halt',n,cursor,near,t,-1)
      if(l<2)this.draw('kit'+tag,'tack'+l,'horse.halt',n,cursor,near,t,-1)
     }
     if(l<3)this.draw('ground'+tag,'shadow',act,n,cursor,near,t,a.side,-1,Number(c.mounted))
     this.visible+=n;cursor+=n
    }
    continue
   }
   const path={speed,travel:a.travel??t*speed}
   // Only put detailed geometry on files close to the camera. Split the
   // contiguous instance interval into up to three runs. No double drawing.
   let start=0,end=0
   if(lod===0){
    const y=(view.x-a.x)*Math.sin(a.angle)+(view.y-a.y)*Math.cos(a.angle)
    const centre=(Math.ceil(a.n/cols)-1)*.5-y/rowPitch(a)
    const reach=11*detail/rowPitch(a)
    start=clamp(Math.floor(centre-reach)*cols,0,a.n)
    end=clamp((Math.ceil(centre+reach)+1)*cols,0,a.n)
   }
   const band=(n:number,i:number,l:number,pass:string)=>{
    if(!n)return
    const tag=pass+a.id
    const engaged=contact?clamp(cols-i,0,n):0
    if(engaged)this.draw('front'+tag,key+l,c.mounted?'rider.attack':'gladius.thrust',engaged,id+i,p,t,a.side)
    this.draw('unit'+tag,key+l,act,n-engaged,id+i+engaged,p,t,a.side,phase,0,path)
    if(c.mounted){
     this.draw('mount'+tag,'horse'+l,'horse.halt',n,id+i,p,t,-1,-1,0,path)
     if(l<2)this.draw('tack'+tag,'tack'+l,'horse.halt',n,id+i,p,t,-1,-1,0,path)
    }
   }
   if(lod===0&&end>start){
    band(start,0,1,'near')
    band(end-start,start,0,'')
    band(a.n-end,end,1,'far')
   }else band(a.n,0,Math.max(1,lod),'')
   this.visible+=a.n
   if(lod<3)this.draw('shadow'+a.id,'shadow',act,a.n,id,p,t,a.side,-1,Number(c.mounted))
  }
  this.infantry.fill(0);this.charge.fill(0)
  s.chief.forEach((b,j)=>{
   const party=s.escorts?.[j]??formEscort(b)
   const commander={...b,yaw:b.heading??b.yaw}
   const foot=(label:string,name:string,p:Pos,v:number,travel:number,seed:number,fight=false,down?:number)=>{
    const close=dist(p,view)<40
    const act=down!==undefined?'out.foot':fight?(seed%2?'gladius.thrust':'gladius.slash'):'breath'
    const phase=down!==undefined?clamp((t-down)/2.25,0,1):-1
    if(close)this.draw('shade'+label,'shadow',act,1,-1,p,t,j,down===undefined?-1:phase)
    this.draw(label,close?name:'L2',act,1,-1,p,t+seed*.41,j,phase,0,{speed:v,travel,seed})
   }
   const mount=(label:string,p:Pos,v:number,travel:number,kind:string,seed=0)=>{
    const d=dist(view,p),l=d<15?0:d<70?1:2
    const path={speed:v,travel,seed:seed+j*20}
    this.draw(label+'horse','horse'+l,'horse.halt',1,-1,p,t,-1,-1,0,path)
    if(l<2){
     this.draw(label+'gear','tack'+l,'horse.halt',1,-1,p,t,-1,-1,0,path)
     this.draw(label+'shadow','shadow','horse.halt',1,-1,p,t,-1,-1,1)
    }
    if(kind)this.draw(label+'rider',kind+l,'rider.halt',1,-1,p,t,j,-1,0,path)
   }
   const base=this.slots.at(-1)!+s.units.at(-1)!.max+j*10
   const tracked=!!s.people&&s.people.length>=(base+10)*12&&s.people[base*12]>0
   if(tracked){
    this.blade=true
    for(let i=0;i<10;i++){
     const g=base+i,p=party[i],name=dist(p,view)<40?'guard':'L2'
     roster[cursor]=g
     const tag='bodyguard'+j+'.'+i
     this.draw(tag,name,'breath',1,cursor,p,t,j)
     this.draw('shade'+tag,'shadow','breath',1,cursor,p,t,j)
     cursor++
    }
   }
   for(let i=tracked?10:0;i<12;i++){
    const p=party[i]
    if(!s.escorts&&i<10&&i>=b.men)continue
    foot('guard'+j+'.'+i,i<10?'guard':'watch',p,p.speed,p.travel,i,p.fight,p.down)
   }
   if((j||!body)&&b.wounds<3){
    if(b.mounted)mount('leader'+j,commander,b.step,b.travel??t*b.step,'K')
    else foot('general'+j,'guard',commander,b.step,b.travel??t*b.step,12)
   }
   const instrument=(j?side==='GR':side==='GG')?'carnyx':'tuba'
   const id=j?1:blow[0],action=instrument+'.T'+id,horn=party[HORN]
   const signalTime=t-blow[1]+.8
   const playing=!j&&signalTime>=0&&signalTime<this.actions[action][2]
   const hornAct=playing||horn.speed<.24?action:'breath'
   this.draw('horn'+j,instrument,hornAct,1,-1,horn,t,j,playing?signalTime/this.actions[action][2]:hornAct===action?0:-1,0,horn)
   this.draw('hornShade'+j,'shadow','breath',1,-1,horn,t,j)
   s.posts[j].forEach((post,i)=>{
    const escort=party[STANDARD],u=s.units.find(a=>a.side===j&&a.g===post.attach&&a.head)
    const a=post.signal<4?'wind':'B'+(post.signal-3),duration=this.actions['flag.'+a][2]
    const active=a!=='wind'&&t>=post.active&&t-post.active<duration
    const hq=post.attach===-1
    const loc=hq&&s.escorts?escort:{x:post.x,y:post.y,yaw:u?.angle??(j?Math.PI:0)}
    const carry=(hq?escort.speed:u?.speed||0)>.24
    const travel=hq?escort.travel:u?.travel||0
    const phi=active?(t-post.active)/duration:carry?travel/1.4%1:-1
    for(const k of ['flag','signalman'])this.draw('post'+k+j+i,k==='flag'?'flag':'bearer',k+'.'+(active?a:carry?'carry':'wind'),1,-1,loc,t,j,phi)
    this.draw('postShade'+j+i,'shadow','breath',1,-1,loc,t,j)
   })
   for(let i=0;i<3;i++){
    if(s.absent.includes(i+3*j))continue
    const r=s.runners.find(r=>r.team===j&&r.id===i),idle=party[RUNNERS+i]
    const p=r?{x:r.x,y:r.y,yaw:Math.atan2(r.destination.x-r.x,r.destination.y-r.y)}:idle
    mount('courier'+j+i,p,r?r.wait<=0?7:0:idle.speed,r?t*7:idle.travel,'C',i+1)
   }
   if(!b.mounted&&b.steed&&dist(view,b.steed)<200)mount('spare'+j,b.steed,0,0,'')
   if(b.mounted&&!j&&body)mount('my',commander,b.step,b.travel??t*b.step,'')
   if(b.fall>0&&b.fallen&&(!body||j!==0||dist(b.fallen,view)>1.85)){
    const phase=clamp((t-b.fall)/this.actions['horse.fall'][2],0,1)
    this.draw('fallen'+j,'horse0','horse.fall',1,-1,b.fallen,t,-1,phase)
    this.draw('fallenTack'+j,'tack0','horse.fall',1,-1,b.fallen,t,-1,phase)
   }
  })
  if(body){
   const chosen=this.actions[this.heroClip],u=(t-this.hero)/chosen[2]
   const b=s.chief[0],action=b.guard?'hit':u<1&&u>=0?this.heroClip:'hit'
   const pose=b.guard?.226:u<1&&u>=0?u:0
   this.draw('hero','hands',action,1,-1,view,t,-1,pose,b.guard?-.089:-.14+.006*Math.cos(t*2.85)-(b.eye!==undefined?Math.max(0,-b.pitch)*.62:0))
  }
 }
 dispose(){
  this.before.dispose();this.after.dispose()
  for(const t of [...this.planes,this.roster,this.inputs,this.owners,this.poses,this.height,this.gear,this.finishes])t?.dispose()
  for(const o of this.draws.values())o.material.dispose()
  for(const g of this.variants.values())g.dispose()
  this.quad.material.dispose();this.quad.geometry.dispose()
 }
}
