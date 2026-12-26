// Fixed 0.1 s. The low nibble of the action texel is public. The signed
// high bits hold readiness ticks, a negative recovery timer, or a one-tick
// impact claim. No new render target and no CPU order-dependent impulses.
export const charge=/* glsl */`
const int poleHit=-400,bodyHit=-100;
void driveStep(int id,inout Man m){
 if(m.act>=6){
  // Use the ordinary cooldown channel as the initial sliding speed.
  // Stop on the same ramparts and at the same gates as standing bodies.
  bool horse=m.act==7;
  float speed=m.cool*max(0.,1.-m.age/(horse?.51:1.04));
  vec2 stepDir=horse?forward(m.yaw):-forward(m.yaw);
  vec2 p=pbdTerrain(m.p+stepDir*dt*speed,m.p,id,horse?.812:.447);
  m.v=(p-m.p)/dt;m.p=p;m.pressure*=.76;
  return;
 }
 Group g=group(id);
 if(m.drive<=bodyHit){
  bool checked=m.drive==poleHit;
  m.v*=checked?.29:.59+.29*smoothstep(2.5,7.5,float(bodyHit-m.drive)*.1);m.drive=checked?-15:-6;
 }else if(m.drive<0)m.drive++;
 bool ready=g.mount?dot(m.v,forward(m.yaw))>4.1:
            (g.speed<.4&&dot(m.v,m.v)<.81&&m.act!=4);
 if(m.drive>=0)m.drive=ready&&!g.panic?min(m.drive+1,20):0;
 predict(id,m,g.assault);
}
// Only the physical ranks immediately supporting the target contribute.
// An empty file, a moving rank or a blow to the rear can't count as depth.
float backing(int id,vec2 p,vec2 face){
 float depth=0.;
 for(int k=0;k<16;k++){
  int j=neighbour(id,k);if(j<0)break;
  if(order(j).z!=order(id).z)continue;
  Man n=man(j);
  if(n.hp<=0.||n.act>=6||n.drive<5)continue;
  vec2 delta=p-n.p;
  float back=dot(delta,face),side=abs(dot(vec2(face.y,-face.x),delta));
  if(back>.54&&back<2.8)depth+=1.-smoothstep(.2,1.1,side);
 }
 return min(1.,.55*depth);
}
// Each horse can spend its momentum just once. Select the first obstacle
// from the predicted state, before Jacobi separation hides the overlap.
void commitHit(int id,inout Man m){
 Group g=group(id);
 vec2 dir=forward(m.yaw);
 float speed=dot(m.v,dir);
 if(speed<4.2)return;
 int target=-1;
 float best=1.e4,closing=0.,alignment=0.,front=0.;
 bool spear=false;
 for(int k=0;k<16;k++){
  int j=neighbour(id,k);if(j<0)break;
  Group h=group(j);
  if(h.mount||h.side==g.side)continue;
  Man n=man(j);
  if(n.hp<=0.||n.act>=6||n.drive<0)continue;
  vec2 delta=n.p-m.p;
  float d=max(.001,length(delta));
  vec2 axis=delta/d,face=forward(h.heading);
  float aim=dot(dir,axis),approach=dot(m.v-n.v,axis);
  if(aim<.54||approach<3.2)continue;
  float facing=-dot(face,axis);
  bool planted=h.pikes&&n.drive>=9&&facing>.85&&-dot(dir,face)>.72&&
    d<3.25&&abs(dot(vec2(face.y,-face.x),delta))<.64;
  if(!planted&&d>pbdRadius(1.,aim)+.447)continue;
  float score=d-.84*aim-(planted?1.32:0.);
  if(score<best){
   best=score;target=j;closing=approach;alignment=aim;front=facing;spear=planted;
  }
 }
 if(target<0)return;
 Group h=group(target);
 Man n=man(target);
 float depth=backing(target,n.p,forward(h.heading));
 float strength=smoothstep(.15,.96,front)*smoothstep(0.,9.,float(n.drive));
 float mass=pbdMass(g,alignment,speed);
 m.target=target;
 if(spear){
  // The head meets a planted point before the horse reaches the shield.
  // The shaft checks a survivor too, preventing repeated damage ticks.
  float energy=mass*closing*closing;
  float damage=(.33+.67*smoothstep(60.,395.,energy))*(.71+.36*depth)*
       (.58+.85*hash(float(id)*37.+float(target)+.24));
  m.hp=max(0.,m.hp-damage);
  m.drive=poleHit;m.age=-dt;
  m.act=m.hp<=0.?7:4;
  m.cool=m.hp<=0.?min(speed*.42,3.8):.85;
  m.pressure=1.;
 }else{
  float resistance=mix(1.,pbdMass(h,front,0.)+1.35*depth,strength);
  float impulse=1.18*mass*closing/(mass+resistance);
  m.drive=bodyHit-int(round(min(12.,impulse)*10.));
 }
}
// A target receives only the strongest committed normal impulse. Multiple
// horses cannot roll damage on one victim, and bodies never launch others.
void receiveHit(int id,inout Man m){
 int source=-1;
 float impulse=0.;
 for(int k=0;k<16;k++){
  int j=neighbour(id,k);if(j<0)break;
  vec2 claim=texelFetch(actTex,uv(j),0).xy;
  if(int(claim.x)!=id)continue;
  int hit=int(claim.y)>>4;
  if(hit>bodyHit)continue;
  if(hit==poleHit){m.drive=-9;continue;}
  float kick=float(bodyHit-hit)*.1;
  if(kick>impulse){source=j;impulse=kick;}
 }
 if(source<0)return;
 m.drive=-9;
 if(impulse<2.95+1.9*hash(float(id)*13.+float(source)+.72))return;
 Man n=man(source);
 // The shoulder glances off a rider to either side. Use the actual
 // signed offset from the line of travel, not a random compass angle.
 vec2 axis=forward(n.yaw),side=vec2(axis.y,-axis.x);
 float offset=dot(m.p-n.p,side);
 float twist=.22*(hash(float(id)+.38)-.5);
 vec2 dir=normalize(axis+side*clamp(offset*1.78+twist,-1.16,1.16));
 m.hp=max(0.,m.hp-(.28+.88*hash(float(id)*43.+float(source)+.09))*impulse/6.1);
 m.act=m.hp<=0.?8:6;m.target=source;m.age=-dt;m.cool=min(impulse*1.03,7.6);
 m.pressure=1.;m.yaw=atan(-dir.x,-dir.y);
}
`
