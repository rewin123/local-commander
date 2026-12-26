import {fieldWidth,rows} from './formation.ts'
import {cards,clamp} from './plan.ts'
import type {State,Unit} from './sim.ts'

export const bracing=(u:Unit)=>u.stance==='wall'&&u.fire==='save'&&'VLNWD'.includes(u.type)
// A soldier may already be stationary when the order reaches his unit.
// The individual footing check on the GPU is independent of this clock.
export function braceLoad(u:Unit,time:number){
 if(!bracing(u))return 0
 if(u.braceAt===undefined)return 1 // Older recordings and pre-set formations.
 const age=time-u.braceAt
 if(age>=.9-1e-6)return 1 // Nine ticks, including e.g. 32.9 - 32.
 return Math.max(0,age/.9)
}

// A formation can see an approaching line well before a particular soldier
// acquires a melee target. Store only this warning, equipment and rank layout.
// Recomputing from the replay state also works when seeking backwards.
export function braceOrder(out:Float32Array,s:State,a:Unit,first:number,act:string){
 out.fill(0)
 if(!a.n||a.mode!=='ready'||act!=='breath'||!'VLNWD'.includes(a.type))return
 const sn=Math.sin(a.angle),cs=Math.cos(a.angle)
 const front=.5*rows(a),wide=.5*fieldWidth(a)
 let ready=0
 for(const b of s.units){
  if(b.side===a.side||!b.n||b.mode!=='ready')continue
  const dx=b.x-a.x,dy=b.y-a.y,along=dx*sn+dy*cs
  if(along<=0||along>95)continue
  const w=.5*fieldWidth(b),d=.5*rows(b)
  const sin=Math.abs(Math.sin(b.angle-a.angle)),cos=Math.abs(Math.cos(b.angle-a.angle))
  const side=Math.max(0,Math.abs(dx*cs-dy*sn)-wide-cos*w-sin*d)
  if(side>=5)continue
  const gap=along-front-cos*d-sin*w
  const range=cards[b.type].mounted?20:11
  ready=Math.max(ready,clamp((range-gap)/(range-5),0,1)*(1-side/5))
 }
 if(ready===0)return
 // The ordinary line sets its hands but has no planted wall. A spent or
 // thrown pilum cannot come back into the hand during a melee.
 const shaft=a.ammo>0&&a.fire==='save'
 const load=a.speed<.4?braceLoad(a,s.time):0
 const bend=load*load*(3-2*load)
 out[0]=ready
 // 1..2 lowers the weapon and leans on the shield. With an empty hand,
 // 0..-1 gives the shield the same motion without drawing a shaft.
 out[1]=shaft?1+bend:bend?-bend:0
 out[2]=first
 out[3]=Math.max(1,a.cols)
}

export const braceState=/* glsl */`
 // Use the physical soldier's file, not the instance index (compacted by LOD).
 float brSet=0.,brWall=0.,brFront=0.;
 bool brShaft=false;
 bool brDrop=foot&&actionId==5&&infantry.y>.5;
 if(brDrop)sword=false;
 if(foot&&infantry.x>0.&&actionId<5){
  float brRank=floor((float(id)-infantry.z)/infantry.w);
  brFront=brRank<1.?1.:0.;
  float brDelay=.19*seed+.07*min(3.,brRank);
  brSet=smoothstep(brDelay,.68+brDelay,infantry.x);
  brWall=max(infantry.y-1.,-infantry.y)*brSet;
  brShaft=infantry.y>.5||!sword;
  if(brShaft){
   sword=false;
   // A transverse sword cut with a two-metre shaft would sweep an ally.
   // Keep the original hit clock and use the forward A06 strike.
   if(actionId==2)actionId=1;
  }
  if(actionId==0){
   float brRaised=brSet*(1.-smoothstep(.48,1.48,pace));
   if(jointIDs.x>=4.&&jointIDs.x<=44.)brRaised=brSet;
   guard=max(guard,brRaised);
  }
 }
`

export const bracePose=/* glsl */`
 if(brSet>0.){
  float brJ=jointIDs.x;
  float brFlex=actionId==0?1.:actionId==1?
    1.-smoothstep(.05,.46,elapsed)+smoothstep(.81,1.27,elapsed):
    actionId==3?1.-smoothstep(0.,.42,elapsed)+smoothstep(.85,1.03,elapsed):0.;
  float brWeight=brSet*brFlex;
  // Sink the hips and split the stance only when planted. Feet stay grounded.
  float brLoad=brWall*brFlex*(1.-smoothstep(.24,1.2,pace));
  bool brArm=brJ>=5.&&brJ<43.;
  float brUpper=brArm?1.:smoothstep(.05,.94,position.y);
  M[3].y-=.129*brUpper*brLoad;
  M[3].z+=brLoad*(brArm?.084:.11*smoothstep(.9,1.56,position.y));
  if(brJ>=45.)M[3].z+=(brJ<49.?.10:-.14)*(1.-brUpper)*brLoad;
  if(brJ>=6.&&brJ<24.){
   // Move the entire rigid shield, its grip and reserve shaft together.
   float arm=brJ>=8.?1.:smoothstep(.17,.48,position.x);
   M[3].xyz+=arm*vec3(-.036*brWeight-.045*brLoad,(.061+.032*seed)*brWeight+.036*brLoad,.022*brWeight);
  }
  if(brJ>=25.&&brJ<43.){
   float arm=brJ>=27.?1.:smoothstep(.17,.48,-position.x);
   M[3].xyz+=arm*vec3(.079*brWeight,.012*brWeight,brFront*(.082*brWeight+.092*brLoad));
   if(brShaft&&brJ>=27.&&actionId!=4){
    // M18's right-hand shaft in bind space. L, P and G use the same grip.
    // Aim around that point, preserving the original butt and tip lengths.
    vec3 axis=vec3(.378051,.450227,.808934);
    vec3 grip=vec3(-.501361,1.019631,.262559);
    // Fingertips are articulated. All knuckles turn around the wrist's
    // shaft, never around each finger's local twist axis.
    mat4 palm=M;
    if(brJ>27.){
     float q=fract(f);
     palm=bone(27,int(f))*(1.-q)+bone(27,int(f)+1)*q;
     palm[3].xyz+=arm*vec3(.079*brWeight,.012*brWeight-.129*brLoad,.084*brLoad+brFront*(.082*brWeight+.092*brLoad));
    }
    vec3 old=mat3(palm)*axis;
    float rise=mix(2.46,mix(.29+.18*seed,.072+.058*seed,brWall),brFront);
    if(actionId==1)rise=mix(.05,rise,brFlex);
    vec3 desired=normalize(vec3(.091*(seed-.5),rise,1.));
    vec3 from=normalize(old),to=normalize(mix(from,desired,brSet));
    // Include the palm and knuckles. Ease out across the wrist seam
    // without shrinking any part of the rigid, metal-tipped weapon.
    if(surface.z<62.)to=normalize(mix(from,to,smoothstep(.19,.254,position.z)));
    vec3 v=cross(from,to);
    mat3 K=mat3(0.,v.z,-v.y,-v.z,0.,v.x,v.y,-v.x,0.);
    mat3 rotation=mat3(1.)+K+K*K/max(.01,1.+dot(from,to));
    mat3 adjusted=rotation*mat3(M);
    if(surface.z>=62.)adjusted+=outerProduct(to*(1.-length(old)),axis);
    vec3 pin=(palm*vec4(grip,1.)).xyz;
    M[3].xyz=pin+rotation*(M[3].xyz-pin);
    if(surface.z>=62.)M[3].xyz-=to*(1.-length(old))*dot(grip,axis);
    M[0].xyz=adjusted[0];M[1].xyz=adjusted[1];M[2].xyz=adjusted[2];
   }
  }
 }
`

// Keep a fallen soldier's actual shafts. A28 was made with a short sword,
// so applying the hand transforms directly drives a pilum through the dirt.
// Release the pair on either side of the body and lay them on the slope.
// Use the replayable fall phase, which reverses only for a survivor rising.
export const braceFall=/* glsl */`
 if(brDrop&&surface.z>=62.&&surface.z<126.){
  bool spare=jointIDs.x==8.;
  vec3 axis=spare?vec3(-.476960,.359418,.802077):vec3(.378051,.450227,.808934);
  vec3 grip=spare?vec3(.539660,1.114868,.200455):vec3(-.501361,1.019631,.262559);
  float load=infantry.y-1.;
  float landed=smoothstep(.01,.53,u);
  vec3 carried=spare?vec3(-.105,.984,.145):normalize(vec3(.091*(seed-.5),mix(.29+.18*seed,.072+.058*seed,load),1.));
  vec3 resting=normalize(vec3((seed-.5)*.51,0.,spare?-1.:1.));
  vec3 dir=normalize(mix(carried,resting,landed));
  vec3 startPin=spare?vec3(.234-.045*load,1.151-.093*load,.338):vec3(-.282,1.127-.129*load,.356+.176*load);
  vec3 endPin=spare?vec3(.64,.035,-.43):vec3(-.612,.035,-.31);
  vec3 pivot=mix(startPin,endPin,landed);
  pivot.y=max(pivot.y,.036+.871*dir.y);
  vec3 n=normalize(vec3(axis.z,0.,-axis.x));
  vec3 r=normalize(vec3(1.,0.,0.)-dir.x*dir);
  mat3 basis=mat3(r,cross(dir,r),dir)*transpose(mat3(n,cross(axis,n),axis));
  local=pivot+basis*(position-grip);
  local.y+=landed*(ground(a.xy+orient(local.xz*size,a.z))-ground(a.xy))/size;
  M=mat4(basis);
 }
`
