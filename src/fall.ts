// Persistent action codes in the worker and replay. Remap the animation clock
// only in the renderer. The solver owns the motion of the body on the ground.
export const fallClock=/* glsl */`
vec4 duel(int i){
 vec4 event=texelFetch(duels,ivec2(i%128,i/128),0);
 int k=int(event.y+.5);
 if(k<6||k>8)return event;
 float age=event.z;
 // A28 ground markers: 0.97 s for a soldier, 1.17 s for a mounted
 // pair. Accelerate the collision, then let the weight settle.
 float stamp;
 if(k==7){
  stamp=age*1.63+.13*smoothstep(0.,.16,age);
 }else{
  stamp=min(age*1.81+.13*smoothstep(0.,.115,age),1.27)+.98*smoothstep(.57,1.36,age);
  if(k==6&&age>2.6){
   // Recover slowly via a seated brace. Avoid snapping the shield
   // directly into guard as soon as the soldier regains his feet.
   float rise=clamp((age-2.6)/1.6,0.,1.);
   stamp=2.25-1.25*smoothstep(0.,.41,rise)-smoothstep(.26,1.,rise);
  }
 }
 return vec4(event.x,5.,stamp,-float(k)-age*.1);
}
`
// Apply only the vertical part of the impulse here. One clock drives the
// rider, horse and harness. The actual forward travel survives a seek.
export const fallWeight=/* glsl */`
 if(crowd&&actionId==5&&duelState.w<=-6.){
  float kind=floor(-duelState.w);
  float seconds=(-duelState.w-kind)*10.;
  if(kind==7.){
   // The rider continues past the stopped horse as the seat breaks away.
   float unseat=smoothstep(.11,.76,seconds);
   if(combatMode<2.5){
    local.z+=(.92+.49*seed)*unseat;
    local.y+=.21*sin(3.141593*unseat);
   }
   float floorWeight=smoothstep(.28,.92,seconds);
   if(distance(observer,a.xy)<42.&&floorWeight>0.){
    float slope=ground(a.xy+orient(local.xz*size,a.z))-ground(a.xy);
    local.y+=floorWeight*clamp(slope,-.23,.23)/size;
   }
  }else if(foot){
   float lift=fract(seed*8.371);
   float height=.19+.49*lift;
   float flight=clamp(seconds/(.47+.245*lift),0.,1.);
   float arc=4.*flight*(1.-flight);
   // Deflect the shoulders about the pelvis, with different roll for
   // glancing and square hits. Never rotate a foot through the field.
   float roll=(seed-.5)*1.32*arc*smoothstep(.02,.21,seconds);
   mat2 twist=mat2(cos(roll),sin(roll),-sin(roll),cos(roll));
   float centre=mix(.89,.22,smoothstep(.05,.46,u));
   local.xy=twist*(local.xy-vec2(0.,centre))+vec2(0.,centre+height*arc);
   for(int k=0;k<3;k++)M[k].xy=twist*M[k].xy;
   // A28 carries the pelvis behind the planted foot. The combat simulation
   // already moved the centre. Retain the roll without adding a second throw.
   local.z+=.89*smoothstep(.16,.53,u);
   if(kind==6.&&seconds>2.6){
    float push=smoothstep(2.84,3.54,seconds)*(1.-smoothstep(3.57,4.2,seconds));
    float high=smoothstep(.84,1.44,position.y);
    local.y+=.135*high*push;
    local.z+=.32*high*push;
   }
  }
 }
`
