import {turnStep} from './gait.ts'
// Fixed 0.1 s ticks. Resolve blows at the defender, reading the pre-fight
// texture. No scatter writes, per-draw order dependence or repeated hits.
export const melee=/* glsl */`
const float contactAt=.6;
bool striking(int a){return a==1||a==2;}
float reachOf(bool a,bool b){return 2.10+(a?.65:0.)+(b?.65:0.);}
void expireMan(inout Man m){
 m.age=m.act==5?min(m.age+dt,4.):0.;
 m.act=5;m.target=-1;m.cool=0.;m.v=vec2(0.);
}
void fight(int id,inout Man m) {
 // Impact victims neither duel from the ground nor lose their fall clip
 // to expireMan. An unrelated mortal wound still ends a live recovery.
 if(m.act>=6){
  if(m.hp<=0.&&m.act==6){m.hp=0.;m.act=8;}
  // Vary the rate of the tumble and recovery, preserving a zero pose
  // on the impact frame and the same terminal poses for replay seeking.
  float rate=.84+.32*hash(float(id)+.64);
  m.age=m.age<0.?0.:min(m.age+dt*rate,m.act==6?4.2:4.);
  if(m.act==6&&m.age>=4.19){
   m.act=0;m.target=-1;m.age=0.;m.cool=.4;m.drive=-12;
  }
  return;
 }
 if(m.hp<=0.){expireMan(m);return;}
 Group a=group(id);
 vec2 dir=forward(m.yaw);
 float best=1.e5,warning=0.,harm=0.,stagger=0.;
 int next=-1,incoming=-1,source=-1;
 bool canAttack=false;
 float bias=hash(float(id)+.41);
 // Lock direction during the active part of the swing. A miss cannot
 // redirect the sword into a different neighbour after wind-up.

 for(int k=0;k<16;k++){
  int j=neighbour(id,k);if(j<0)break;
  Group b=group(j);if(b.side==a.side)continue;
  Man n=man(j);if(n.hp<=0.||n.act>=6)continue;
  vec2 rel=n.p-m.p;float d=max(length(rel),.001),reach=reachOf(a.mount,b.mount);
  if(d>reach+.6)continue;
  vec2 towards=rel/d;
  float front=dot(dir,towards),foeFront=-dot(forward(n.yaw),towards);
  bool threatens=n.target==id&&striking(n.act)&&foeFront>.58;
  bool retained=m.target==j;
  // Facing and reaction matter. A man under attack may turn to his
  // flank, but he cannot block or damage an opponent behind his back.
  float cost=d-.63*front-(retained?.44:0.)-(threatens?.19:0.)+(d>reach?.5:0.);
  if(cost<best){
   best=cost;next=j;
   canAttack=front>.72&&d<=reach;
  }
  if(!threatens||b.panic)continue;
  if(n.age<contactAt-.01&&n.age>=.09&&n.age>warning&&front>.49&&d<=reach+.28){
   warning=n.age;incoming=j;
  }
  if(n.age<contactAt-.01&&n.age+dt>=contactAt-.01&&d<=reach){
   bool guarded=a.shield&&!a.panic&&m.act==3&&m.target==j&&m.age>.18&&front>(a.wall?.25:.49);
   if(guarded)continue;
   float flank=front<-.32?1.66:front<.45?1.26:1.;
   float brace=a.wall&&front>.44&&!a.panic?.71:1.;
   float condition=clamp(1.-b.fatigue*.0032,.65,1.);
   float power=clamp((b.atk+2.+.55*b.training)/(a.def+2.+.4*a.training),.48,1.66);
   float thrust=b.mount?1.+.38*smoothstep(2.5,6.5,b.speed):1.;
   float damage=(.51+.23*hash(float(id+j)+now))*condition*power*brace*flank*thrust;
   if(damage>stagger){source=j;stagger=damage;}
   harm+=damage;
  }
 }
 m.cool=max(0.,m.cool-dt);m.age=min(m.age+dt,4.);
 if(harm>0.){
  m.hp=max(0.,m.hp-harm);
  if(m.hp<=0.){expireMan(m);return;}
  m.target=source;m.act=4;m.age=0.;m.cool=.39;return;
 }
 if(a.panic){m.target=-1;m.act=0;return;}
 if(m.act==4&&m.age<.61)return;
 if(striking(m.act)&&m.age<1.38)return;
 if(m.act==3&&m.age<1.06)return;
 m.act=0;m.target=next;
 if(next<0)return;
 float react=clamp(.47+.06*a.training-.002*a.fatigue+(a.wall?.23:0.),.16,.85);
 if(incoming>=0&&a.shield){
  // One decision per attack, not a fresh roll on each tick.
  float roll=hash(float(id)*.73+float(incoming)+floor((now-warning)*10.+.5));
  if(roll<react){
   m.target=incoming;m.act=3;m.age=warning+dt;m.cool=.98;return;
  }
 }
 if(!canAttack||m.cool>.01)return;
 // At most two soldiers may work a target from the same neighbourhood.
 // Simultaneous bids on a free slot favour a unique stable priority.
 int busy=0;
 for(int k=0;k<16;k++){
  int j=neighbour(id,k);if(j<0)break;
  Man n=man(j);
  if(n.target==next&&n.hp>0.&&group(j).side==a.side){
   if(striking(n.act)||(n.act==0&&n.cool<.11&&j<id&&distance(n.p,man(next).p)<=reachOf(group(j).mount,group(next).mount)))busy++;
  }
 }
 if(busy>=2)return;
 // Stagger the start within each file. Stable seed and clock are shared
 // by every pass, including the first time two fresh ranks collide.
 float roll=hash(float(id)+floor(now*10.+.5));
 if(roll>.29+.18*bias)return;
 m.act=hash(float(id)+floor(now))<.61?1:2;
 m.age=0.;m.cool=1.41+.34*bias+.003*a.fatigue;
}
`

// A06 was authored at t=1 s for contact. A16 reaches at t=1.5 s.
// The attack and the defender's shield use the same event clock.
import {braceState,bracePose} from './brace.ts'
const clips=['gladius.thrust','gladius.slash','shield.block','hit.front','out.foot','rider.attack','rider.fall','horse.fall'] as const
export function meleeUniforms(actions:Record<string,[number,number,number]>){
 return {fightClips:{value:new Float32Array(clips.flatMap(k=>actions[k]))}}
}
export const meleeVertexHeader=/* glsl */`
uniform vec3 fightClips[8];
`
const couchLance=/* glsl */`
 if(family==8&&jointIDs.x>=2.&&jointIDs.x<=44.){
  // Lean about the seat. The hips and legs keep following the saddle.
  float upper=jointIDs.x>=5.?1.:smoothstep(.96,1.22,position.y);
  float tilt=(.226*lowered+.091*drive-.182*recoil+.284*carryIn)*upper;
  float c=cos(tilt),s=sin(tilt);
  mat3 lean=mat3(1.,0.,0., 0.,c,s, 0.,-s,c);
  vec3 hips=vec3(0.,1.58,-.074);
  vec3 offset=hips-lean*hips;
  // Keep the butt clear of the horse's ribs when upright. A28 starts
  // with the hand over the mane, so ease it back from the charge grip.
  bool spill=actionId==5;
  if(jointIDs.x>=25.&&jointIDs.x<=42.){
   float arm=jointIDs.x>=27.?1.:smoothstep(.17,.48,-position.x);
   offset+=arm*(spill?vec3(-.43,0.,.086)*(1.-carryIn)*(1.-smoothstep(.15,.55,elapsed))
                     :vec3(-.087,0.,0.)*(1.-smoothstep(.15,.43,lowered)));
  }
  M=mat4(lean)*M;
  M[3].xyz+=offset;
  if(jointIDs.x>=27.&&jointIDs.x<=42.&&(lowered>.31||spill)){
   // M13's palm and the 2.45 m spear share joint 27. The finger bones
   // use their own bind poses, so all of them must turn about this grip.
   mat4 palm=bone(27,int(f))*(1.-fract(f))+bone(27,int(f)+1)*fract(f);
   if(!spill)palm=palmBind*palm;
   else if(carryIn>0.)palm=palm*(1.-carryIn)+carryIn*palmBind*bone(27,int(fightClips[5].x)+26);
   palm=mat4(lean)*palm;
   palm[3].xyz+=offset;
   vec3 grip=(palm*vec4(-.50,1.027,.272,1.)).xyz;
   vec3 axis=normalize(vec3(.579,.685,1.233));
   vec3 shaft=normalize(mat3(palm)*axis);
   vec3 to;float release=0.;
   if(spill){
    // Continue the horizontal thrust into the fall. The shaft travels
    // out with the arm, slips free and settles flat beside the rider.
    float roll=smoothstep(.22,1.,elapsed);
    to=normalize(vec3(-1.6*roll,-.22*(1.-roll),1.));
    bool pole=jointIDs.x==27.&&(uvw.z==12.||(uvw.z<0.&&(position.y<.92||position.y>1.17)));
    if(pole){
     release=smoothstep(.72,1.09,elapsed)*(.059-grip.y);
     // A rigid pole retains its length as the wrist rotates between clips.
     float span=dot(position-vec3(-.50,1.027,.272),axis);
     M[3].xyz+=shaft*span*(1.-length(mat3(palm)*axis));
    }
   }else{
    // Steer only within reach, keeping a clear lane beside the head.
    float aimX=(seed-.5)*.083;
    if(duelState.x>=0.){
     vec2 enemy=person(int(duelState.x+.5)).xy-a.xy;
     float lateral=dot(enemy,vec2(-cos(a.z),sin(a.z)))/size;
     aimX+=clamp((lateral-grip.x)*.59,-.25,.17)*drive*(1.-smoothstep(2.15,3.8,length(enemy)));
    }
    float pitch=-.043-.275*drive+.12*recoil+.021*(seed-.5);
    vec3 aim=normalize(vec3(aimX,pitch,1.));
    to=normalize(mix(shaft,aim,smoothstep(.31,.96,lowered)));
   }
   vec3 v=cross(shaft,to);
   mat3 skew=mat3(0.,v.z,-v.y, -v.z,0.,v.x, v.y,-v.x,0.);
   mat3 turn=mat3(1.)+skew+(skew*skew)/max(.001,1.+dot(shaft,to));
   M=mat4(turn)*M;
   M[3].xyz+=grip-turn*grip;
   M[3].y+=release;
  }
 }
`
export const meleeVertex=/* glsl */`
 vec3 selected=start;
 bool crowd=clip>=0.&&combatMode>.5;
 vec4 duelState=crowd?duel(id):vec4(-1.,0.,0.,0.);
 int actionId=int(duelState.y+.5);
 bool foot=crowd&&combatMode<1.5;
 int family=int(pacing.x);
 vec2 velocity=crowd?stats(id).xy:vec2(0.);
 float pace=crowd?length(velocity):pacing.y;
 float travel=crowd?a.w:pacing.z;
 float phaseSeed=clip<0.?hash(pacing.w):seed;
 bool stridePose=family>0&&actionId!=5&&(!foot||actionId==0);
 bool rideAttack=crowd&&family==8&&(actionId==1||actionId==2);
 float guard=foot&&actionId==0&&duelState.x>=0.?1.-smoothstep(.46,1.34,pace):0.;
 bool fighting=foot&&(actionId!=0||duelState.x>=0.);
 bool sword=blades>.5||fighting;
 ${braceState}
 // Texture page +64 marks a javelin, +128 marks the alternate sword.
 if(uvw.z>=62.){
  bool bladePart=uvw.z>=126.;
  if(bladePart!=sword){gl_Position=vec4(3.,3.,3.,1.);return;}
  uvw.z-=bladePart?128.:64.;
 }
 float elapsed=duelState.z;
 // A28 begins at a halt. Carry the last stride and the couched arm
 // through the first instant of a collision before the saddle gives.
 float carryIn=family>=4&&actionId==5&&duelState.w<=-7.?
   1.-smoothstep(0.,.32,elapsed):0.;
 if(carryIn>0.){
  stridePose=true;pace=7.;guard=1.-carryIn;
 }
 // A16 frames 19..20 are the lowered carry, 30 is full extension.
 // The front rank leads the reach. Other files retain their own small
 // delay and only commit their weight as they arrive at the line.
 float lowered=0.,drive=0.,recoil=0.;
 if(clip>=0.&&family==8&&actionId!=5&&charge.x>0.){
  float rank=charge.z-dot(a.xy,vec2(sin(charge.w),cos(charge.w)));
  float q=charge.x;
  lowered=clamp(q+q*(1.-q)*((seed-.5)*1.13-clamp(rank*.034,-.1,.64)),0.,1.);
  // Check the physical space ahead, even when the file is short or
  // curved. As ranks compress the following rider lifts his point.
  int ahead=id-int(infantry.w+.5);
  if(crowd&&infantry.w>=1.&&ahead>=int(infantry.z+.5)&&charge.y<11.){
   vec2 delta=person(ahead).xy-a.xy;
   vec2 ray=vec2(sin(a.z),cos(a.z));
   float along=dot(delta,ray),across=dot(delta,vec2(ray.y,-ray.x));
   float blocked=smoothstep(.46,1.51,along)*(1.-smoothstep(2.12,3.98,along))
                 *(1.-smoothstep(.32,1.37,abs(across-.43)));
   if(stats(ahead).w<=0.)blocked*=1.-smoothstep(.14,.89,duel(ahead).z);
   lowered*=1.-.68*blocked*(1.-smoothstep(5.,11.,charge.y));
  }
  float gap=charge.y+rank;
  float approach=(1.-smoothstep(2.05,5.18,gap))*smoothstep(1.75,5.3,pace);
  float stab=rideAttack?smoothstep(.035,.57,elapsed)*(1.-smoothstep(.62,1.,elapsed)):0.;
  drive=max(approach,stab)*lowered;
  if(actionId==4)recoil=sin(3.141593*smoothstep(0.,.56,elapsed))*lowered;
 }
 bool lance=rideAttack||lowered>.001||(carryIn>0.&&family==8);
 if(actionId==5){
  selected=fightClips[foot?4:combatMode<2.5?6:7];
  u=elapsed*(.88+.24*seed)/selected.z;
  // Seed the fall around the feet, never displacing the recorded body.
  a.z+=(seed-.5)*(foot?1.64:.68)*smoothstep(.07,.88,elapsed);
 }else if(foot&&actionId>=1&&actionId<=4){
  selected=fightClips[actionId-1];
  u=actionId==4?elapsed/.74:elapsed/1.44;
 }else if(guard>0.){
  selected=fightClips[0];u=.022+.016*sin(3.2*time+seed*9.);
 }else if(lance){
  selected=fightClips[5];
  float carry=lowered*(.328+.014*(seed-.5));
  float thrust=mix(carry,.5,drive);
  float slash=min(.5,elapsed/1.2)+max(0.,elapsed-.6)/1.56;
  u=rideAttack?mix(slash,thrust,smoothstep(.0,.87,lowered)):thrust;
 }
 float f=selected.x+clamp(u,0.,1.)*selected.y;
 vec2 direction=crowd&&pace>.06&&pace<2.8?orient(velocity/pace,a.z):vec2(0.,1.);
 float reverse=(1.-smoothstep(-.88,-.25,direction.y))*(1.-smoothstep(1.8,2.8,pace));
 mat4 M=mat4(0.),palmBind=mat4(0.);
 if(stridePose&&guard<1.){
  // Reverse the clock when backing up. At oblique angles crossfade,
  // so that a side-step turning into a backstep cannot skip a frame.
  for(int j=0;j<2;j++){
   float w=j==0?1.-reverse:reverse;
   if(w<=0.)continue;
   float path=j==0?travel:-travel;
   mat4 current=gaitPose(gaitFrames(family,pace,path,size,phaseSeed));
   if(lance){
    Gait frames=gaitFrames(4,pace,path,size,phaseSeed);
    float aimFrame=carryIn>0.?fightClips[5].x+26.:f;
    mat4 mount=mountedBind(carryIn>0.?26./fightClips[5].y:clamp(u,0.,1.),frames);
    palmBind+=w*mount;
    mat4 lunge=mount*samplePose(aimFrame);
    float strike=rideAttack?smoothstep(.02,.23,elapsed)*(1.-smoothstep(1.02,1.35,elapsed)):0.;
    strike=carryIn>0.?1.:max(strike,smoothstep(.015,.48,lowered));
    current=current*(1.-strike)+lunge*strike;
   }
   M+=w*current;
  }
  if(guard>0.)M=M*(1.-guard)+samplePose(f)*guard;
 }else M=samplePose(f);
 if(foot&&(actionId==3||actionId==4)){
  // A block can follow a slash immediately. Enter from the same
  // guard as the slash's recovery. Full block is reached before impact.
  float settle=actionId==3?1.-smoothstep(0.,.22,elapsed)+smoothstep(.86,1.08,elapsed)
                          :smoothstep(.43,.64,elapsed);
  if(settle>0.)M=M*(1.-settle)+pose(int(fightClips[0].x))*settle;
 }
 ${bracePose}
 ${couchLance}
 vec3 local=(M*vec4(position,1.)).xyz;
 ${turnStep}
 // Reach warp keeps the hand, blade and arm together. Pin feet and
 // pelvis, ramp only near impact and never stretch a miss into a hit.
 if(foot&&(actionId==1||actionId==2)&&duelState.x>=0.&&elapsed>.24&&elapsed<.96){
  vec4 foe=person(int(duelState.x+.5));vec2 delta=foe.xy-a.xy;
  float gap=length(delta);
  if(gap>1.16&&gap<2.12){
   float contact=1.-smoothstep(.025,.36,abs(elapsed-.6));
   float lean=smoothstep(.15,.98,local.y);
   float norm=actionId==1?1.948:1.892;
   local.z+=clamp(gap-norm,-.32,.19)*contact*lean;
   vec2 right=vec2(-cos(a.z),sin(a.z));
   local.x+=clamp(dot(delta,right),-.16,.16)*contact*lean;
  }
 }
 // Match the sole and ankle to the sampled slope near the camera. Leave
 // the hips still. Once on the ground the fallen body follows the terrain.
 if(foot&&distance(observer,a.xy)<34.){
  float weight=actionId==5?smoothstep(.34,1.,elapsed):1.-smoothstep(.12,.61,local.y);
  if(weight>.001){
   float bodyScale=.947+.101*hash(float(id+415));
   float rise=ground(a.xy+orient(local.xz*bodyScale,a.z))-ground(a.xy);
   local.y+=weight*clamp(rise,-.24,.24)/bodyScale;
  }
 }
`
