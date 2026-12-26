// Distances between two contacts of the same hoof/foot in the baked
// A15, A30 and A02 cycles. Horse, harness and rider share one clock.
const gaits=[
 ['breath',0],['march',1.4],['heavy.run',2.1],['panic',2.1],
 ['horse.halt',0],['horse.walk',1.6275],['horse.trot',2.275],['horse.gallop',4.125],
 ['rider.halt',0],['rider.walk',1.6275],['rider.trot',2.275],['rider.gallop',4.125]
] as const
export const gaitFamily:Record<string,number>={breath:1,panic:2,'horse.halt':4,'rider.halt':8}
export function gaitUniforms(actions:Record<string,[number,number,number]>){
 return {gaits:{value:new Float32Array(gaits.flatMap(([k,length])=>[...actions[k],length]))},
         pacing:{value:new Float32Array(4)},gaitPeriod:{value:2048},observer:{value:new Float32Array(2)}}
}
// No history kept in the renderer. Seeking, changing LOD or looking away
// and back must evaluate exactly the same poses, including the shadow pass.
export const gaitShader=/* glsl */`
uniform vec4 gaits[12];
uniform vec4 pacing; // family and fallback speed, distance, phase seed
uniform vec2 observer;
uniform float gaitPeriod;
mat4 samplePose(float f){
 mat4 a=pose(int(f));
 float t=fract(f);
 if(t>0.)a=a*(1.-t)+pose(int(f)+1)*t;
 return a;
}
float gaitFrame(int i,float travel,float size,float seed){
 vec4 k=gaits[i];
 // A whole number of strides per distance rollover. In current replays
 // this is 2048 m (at most 0.11% cadence error), older tapes used 16 m.
 float u=k.w==0.?fract((time*(.961+seed*.074)+seed*1.78)/k.z)
                 :fract(mod(travel,gaitPeriod)*(floor(gaitPeriod/(size*k.w)+.5)/gaitPeriod)+seed);
 return k.x+u*k.y;
}
// Blend neighbouring gaits only inside the transition bands. Each
// one keeps its own distance clock even while the soldier accelerates.
struct Gait {vec3 frames;float fullFrame;float fullWeight;};
Gait gaitFrames(int family,float speed,float travel,float size,float seed){
 float v=speed/size*(.94+.12*fract(17.7*seed));
 int lo=0,hi=1;
 float w;
 if(v<.94){
  // When dressing a file, take three short steps over the distance of
  // a full stride. Triple cadence and one-third reach keep stance feet
  // close to their patch of ground even at a slow shuffle.
  lo=family>=4?family:0;hi=lo+1;
  float idle=gaitFrame(lo,travel,size,seed);
  float small=smoothstep(.04,.22,v)/3.;
  float shortStep=small>0.?gaitFrame(hi,3.*travel,size,seed):idle;
  float full=smoothstep(.39,.94,v);
  return Gait(vec3(idle,shortStep,small),full>0.?gaitFrame(hi,travel,size,seed):idle,full);
 }
 if(family>=4){
  lo=family;
  if(v<1.78)w=1.;
  else if(v<4.1){lo++;w=smoothstep(1.78,3.15,v);}
  else{lo+=2;w=smoothstep(4.1,6.21,v);}
  hi=lo+1;
 }else if(v<1.68)w=1.;
 else{lo=1;hi=family==2?3:2;w=smoothstep(1.68,2.77,v);}
 if(w>=1.){lo=hi;w=0.;}
 float a=gaitFrame(lo,travel,size,seed);
 return Gait(vec3(a,w>0.?gaitFrame(hi,travel,size,seed):a,w),0.,0.);
}
mat4 gaitPose(Gait g){
 vec3 frames=g.frames;
 mat4 m=samplePose(frames.x);
 if(frames.z>0.)m=m*(1.-frames.z)+samplePose(frames.y)*frames.z;
 if(g.fullWeight>0.)m=m*(1.-g.fullWeight)+samplePose(g.fullFrame)*g.fullWeight;
 return m;
}
mat4 saddle(float f){
 return bone(47,int(f))*(1.-fract(f))+bone(47,int(f)+1)*fract(f);
}
mat4 mountedBind(float u,Gait g){
 vec3 frames=g.frames;
 // A16 was rebased onto the stationary horse when packed. Remove its
 // idle saddle transform before applying the current horse's motion.
 mat4 rest=saddle(gaits[4].x+u*gaits[4].y);
 mat4 seat=saddle(frames.x);
 if(frames.z>0.)seat=seat*(1.-frames.z)+saddle(frames.y)*frames.z;
 if(g.fullWeight>0.)seat=seat*(1.-g.fullWeight)+saddle(g.fullFrame)*g.fullWeight;
 mat3 rotate=mat3(seat)*transpose(mat3(rest));
 mat4 bind=mat4(rotate);
 bind[3].xyz=seat[3].xyz-rotate*rest[3].xyz;
 return bind;
}
`
export const turnStep=/* glsl */`
 // Bias the lower leg towards the lateral component of a short sidestep.
 // Backsteps play in reverse, never mirror the lower half of a limb.
 bool walkingLeg=foot?jointIDs.x>=45.:equine>.5&&
     ((jointIDs.x>=3.&&jointIDs.x<=14.)||(jointIDs.x>=30.&&jointIDs.x<=41.));
 if(stridePose&&walkingLeg&&abs(direction.x)>.04&&position.y<.89&&guard<1.){
  float load=(1.-smoothstep(.15,.89,position.y))*smoothstep(.06,.56,pace)
             *(1.-smoothstep(1.8,2.8,pace))*(1.-guard);
  float sweep=local.z-position.z;
  if(!foot){
   float bias=position.z>0.?(position.x>0.?-.095:.022):(position.x>0.?.08:-.09);
   sweep-=bias;
  }
  float reach=foot?.085:.066;
  local.xz+=load*vec2(clamp(sweep,-reach,reach)*direction.x*(1.-2.*reverse),
                     sweep*(abs(direction.y)-1.)*.52);
 }
`
export const conformHorse=/* glsl */`
 // Lean the whole mount, tack and rider together on slopes. Correct the
 // last few centimetres separately at each hoof, preserving swing height.
 if(family>=4&&actionId!=5){
  float weight=1.-smoothstep(32.,50.,distance(observer,a.xy));
  if(weight>0.){
   vec2 axis=vec2(sin(a.z),cos(a.z))*.60*size;
   float slope=(ground(a.xy+axis)-ground(a.xy-axis))/(1.20*size);
   float pitch=clamp(slope,-.23,.23)*weight;
   float c=inversesqrt(1.+pitch*pitch),s=pitch*c;
   mat2 rot=mat2(c,-s,s,c);
   float lift=local.y;
   local.yz=rot*local.yz;
   for(int k=0;k<3;k++)M[k].yz=rot*M[k].yz;
   if(equine>.5&&lift<.72){
    float rise=ground(a.xy+orient(local.xz*size,a.z))-ground(a.xy);
    local.y+=(1.-smoothstep(.15,.72,lift))*(weight*clamp(rise/size,-.27,.27)+lift-local.y);
   }
  }
 }
`
