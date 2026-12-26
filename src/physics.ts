// Planar, fixed-step PBD. The caller ping-pongs a float texture for Jacobi
// iterations. No pass writes neighbours, so order of rasterisation is irrelevant.
const primitives = /* glsl */`
vec2 pbdFacing(float yaw) { return vec2(sin(yaw),cos(yaw)); }
vec2 pbdLimit(vec2 v,float maxLen) {
  return v*min(1., maxLen*inversesqrt(max(1.e-10,dot(v,v))));
}
vec2 pbdNormal(vec2 v,int id,int other) {
  // A pair with equal positions gets opposite, repeatable normals.
  float a=dot(v,v);
  if(a>1.e-9)return v*inversesqrt(a);
  float q=float((min(id,other)*541+max(id,other)*23)%317)*.0198195;
  return (id<other?-1.:1.)*pbdFacing(q);
}
// An infantryman's footprint is a circle. Use the smooth support of an
// ellipse for the longer body of a horse. Slightly offset neighbours do
// not force apart parallel files whenever an animal changes heading.
float pbdRadius(float mounted,float normalCos) {
  return mounted>.5?sqrt(mix(.812*.812,1.416*1.416,normalCos*normalCos)):.447;
}
float pbdReach(bool a,bool b) {
  return 1.83+(a?.65:0.)+(b?.65:0.);
}
float pbdMass(Group g,float front,float speed) {
  // A braced wall can take a charge from the front but offers much less
  // resistance on the flank or rear. Only forward speed adds momentum.
  float brace=g.wall&&!g.panic?3.7*max(front,0.)*max(front,0.):0.;
  float drive=max(front,0.)*smoothstep(2.4,6.6,speed);
  return g.mount?4.6+2.6*drive:(g.panic?.7:1.+brace+.38*drive);
}
// A solid slab expanded by the moving radius. Clamp the axis entered
// first. In particular a diagonal movement can't skip across a gatepost.
void pbdSlab(inout vec2 p,vec2 prev,vec2 lo,vec2 hi,float r) {
  lo-=r;hi+=r;
  if(p.y<=lo.y||p.y>=hi.y||p.x<=lo.x||p.x>=hi.x)return;
  if(prev.y<=lo.y)p.y=lo.y;
  else if(prev.y>=hi.y)p.y=hi.y;
  else if(prev.x<=lo.x)p.x=lo.x;
  else if(prev.x>=hi.x)p.x=hi.x;
  else p.y=p.y<(lo.y+hi.y)*.5?lo.y:hi.y;
}
vec2 pbdTerrain(vec2 p,vec2 prev,int id,float r) {
  vec2 rel=p-chief.xy;
  if(chief.z>0.&&dot(rel,rel)<(chief.z+r)*(chief.z+r))
    p=chief.xy+pbdNormal(rel,id,-1)*(chief.z+r);
  if(gate>=0.) {
    if(abs(p.y-485.)<2.) {
      pbdSlab(p,prev,vec2(250.,484.57),vec2(393.,485.43),r);
      pbdSlab(p,prev,vec2(417.,484.57),vec2(693.,485.43),r);
      pbdSlab(p,prev,vec2(717.,484.57),vec2(825.,485.43),r);
    }
    if(abs(p.y-901.5)<3.5) {
      pbdSlab(p,prev,vec2(-20.,899.5),vec2(gate<.5?1220.:607.,903.5),r);
      if(gate>.5)pbdSlab(p,prev,vec2(613.,899.5),vec2(1220.,903.5),r);
    }
  }
  return clamp(p,vec2(r),vec2(gate<0.?1600.:1200.,1200.)-r);
}
// A regiment can turn and reopen its files before its rear ranks are
// through. Keep each straggler on the near bank until aligned with a
// passage. The slab solver below still enforces the full collision radius.
vec2 pbdApproach(vec2 p,vec2 goal,float r) {
  float line,halfWidth,lo,hi;
  if(abs(p.y-485.)<8.) {
    line=485.;halfWidth=.43+r;
    if(p.x<321.5){lo=0.;hi=250.;}
    else if(p.x<555.){lo=393.;hi=417.;}
    else if(p.x<771.){lo=693.;hi=717.;}
    else{lo=825.;hi=1200.;}
  } else if(gate>.5&&abs(p.y-901.5)<12.) {
    line=901.5;halfWidth=2.+r;
    lo=607.;hi=613.;
  } else return goal;
  float dir=sign(goal.y-line);
  if(abs(goal.y-line)<=halfWidth||(p.y-line)*dir>=halfWidth)return goal;
  lo+=r;hi-=r;
  if((p.y-line)*dir<=-halfWidth+.01&&(p.x<=lo||p.x>=hi))
    return vec2(clamp(p.x,lo+.85,hi-.85),line-dir*(halfWidth+.16));
  return vec2(clamp(goal.x,lo+.16,hi-.16),line+dir*(halfWidth+1.));
}
`
export const physics = primitives + /* glsl */`
void predict(int id,inout Man m,bool assault) {
  Group g=group(id);
  float r=g.mount?.812:.447;
  vec4 frame=pbdFrame(id);
  // Once inside their own exit strip people peel away independently.
  // Never send the last ranks back to a nominal slot inside the field.
  bool exiting=(m.p.y-600.)*g.exitDir>566.;
  vec2 address=exiting?vec2(m.p.x,600.+615.*g.exitDir):slot(id);
  vec2 goal=gate>=0.?pbdApproach(m.p,address,r):address;
  vec2 dest=goal-m.p;
  float gap=length(dest);
  vec2 heading=forward(g.heading);
  vec2 offset=address-frame.xy;
  bool escort=frame.w<0.;
  float drive=hash(float(id)+.383);
  float pace=hash(float(id)+.681);
  float rhythm=hash(float(id)+.907);
  float vmax=(g.mount?9.5+pace:3.85+.65*pace)*(1.-.002*g.fatigue);

  // Horses entering the open gateway at a gallop have to slow down
  // before reaching the jambs. Leave space when the queue is compressed.
  if(g.mount&&gate>.5&&g.speed>4.){
    vec2 dist=abs(m.p-vec2(610.,901.5));
    float ramp=(1.-smoothstep(26.,39.,dist.x))*(1.-smoothstep(14.,42.,dist.y));
    float limit=mix(5.2,1.6,smoothstep(.04,.44,m.pressure));
    vmax=mix(vmax,limit,ramp*smoothstep(4.,6.,g.speed));
  }
  // A file is a moving reference, never a constraint. Follow its motion
  // loosely and close the remaining error outside a personal comfort zone.
  // Limit the rotational lead even when the guide makes an abrupt about-face.
  vec2 wheel=vec2(offset.y,-offset.x)*frame.z;
  float pulse=sin(now*(.77+.58*rhythm)+drive*27.);
  float cadence=(pace-.5)*.11+.072*pulse;
  vec2 guide=heading*g.speed*(1.+cadence*(g.wall?.48:1.));
  float arc=g.mount&&!g.panic?smoothstep(.03,.16,abs(frame.z)):0.;
  guide+=pbdLimit(wheel,.72*vmax)*mix(.51+.22*rhythm,.15+.13*rhythm,arc);
  // Men in open order follow a file at individual paces and let
  // the guide pull ahead in a turn. A shield wall stays disciplined.
  float loose=0.;
  float turnLoad=0.;
  if(!g.mount&&!g.wall&&!escort&&!g.panic&&!exiting){
    loose=smoothstep(.15,1.1,g.speed+length(wheel));
    turnLoad=smoothstep(.032,.15,abs(frame.z));
    float file=dot(offset,vec2(heading.y,-heading.x));
    float wave=sin(file*.63+dot(offset,heading)*.23);
    float late=(.4*(.5-drive)+.3*wave)*turnLoad;
    guide+=heading*g.speed*(cadence*.65-.96*late);
    guide+=vec2(heading.y,-heading.x)*g.speed*.043*sin(now*.83+pace*33.);
    guide-=pbdLimit(wheel,.72*vmax)*(.07+.8*late);
  }
  bool passing=any(notEqual(address,goal));
  if(exiting||passing)guide=vec2(0.);
  vec2 error=dest-dt*guide;
  float slack=(g.mount?.18+.24*drive:.066+.092*drive)*(g.wall?.5:1.);
  slack+=loose*(.05+.055*turnLoad);
  float recover=max(0.,length(error)-slack);
  float gain=g.mount?.91+.36*rhythm:1.25+.49*rhythm;
  gain=mix(gain,.29+.41*drive,arc);
  gain*=1.-loose*(.29+.41*turnLoad);
  vec2 wish=pbdLimit(guide+pbdLimit(error,recover)*gain,vmax);
  if(escort){
    // Escort AI already integrates its next individual step.
    wish=pbdLimit(dest/dt,4.7);
  }else if(frame.w>0.&&frame.w<.9&&!g.panic&&!exiting){
    // The front files respond first. The delay is personal and stable,
    // including when the same manoeuvre is replayed.
    float rear=clamp(.5-dot(offset,heading)*(g.mount?.041:.083),0.,1.);
    float delay=rear*.26+(1.-drive)*(g.mount?.42:.29);
    wish*=smoothstep(delay,delay+.16,frame.w);
  }

  bool engaged=false;
  vec2 facing=heading;
  vec2 away=-forward(m.yaw);
  if(m.target>=0&&!g.panic&&!exiting) {
    Man enemy=man(m.target);
    vec2 delta=enemy.p-m.p;
    float reach=pbdReach(g.mount,group(m.target).mount);
    float d=length(delta);
    if(enemy.hp>0.&&enemy.act<6&&d<reach+.9&&!(g.mount&&dot(m.v,forward(m.yaw))>4.2)) {
      engaged=true;
      facing=pbdNormal(delta,id,m.target);
      away=-facing;
      // Do not drag a retreating formation back into its opponents.
      if(g.speed<.5||dot(heading,facing)>.25) {
        float speed=dot(wish,facing);
        float adjustment=clamp((d-reach)*4.,-1.6,1.9);
        float anchor=smoothstep(.72,2.4,gap);
        wish+=facing*(adjustment-speed)*(1.-anchor);
        if(m.act>=1&&m.act<=3)wish*=.54;
      }
    }
  }

  // If a rank opens up, a running horse follows through even as the
  // guide brakes. Local avoidance and real bodies below still have priority.
  float carry=dot(m.v,heading);
  if(assault&&carry>4.1&&!g.panic&&!passing&&m.act!=4&&
     (gate<0.||abs(m.p.y-901.5)>42.||abs(m.p.x-610.)>39.))
    wish+=heading*max(0.,min(vmax,carry)-2.15*dt-dot(wish,heading));
  // Predict closing speeds in the same file and slow before a collision.
  // Crossing courses and counter-marching ranks share lateral avoidance.
  if(!engaged&&dot(wish,wish)>.16) {
    vec2 avoid=vec2(0.);
    vec2 axis=normalize(wish);
    vec2 right=vec2(axis.y,-axis.x);
    float limit=length(wish);
    for(int k=0;k<16;k++) {
      int other=neighbour(id,k);if(other<0)break;
      Man n=man(other);if(n.hp<=0.||n.act>=6)continue;
      vec2 sep=n.p-m.p;
      float ahead=dot(sep,axis);
      if(ahead<.05)continue;
      vec2 rel=wish-n.v;
      float time=dot(sep,rel)/max(.01,dot(rel,rel));
      if(time<=0.)continue;
      Group h=group(other);
      if(!g.panic&&g.side!=h.side)continue;
      float safe=r+(h.mount?.812:.447)+.07;
      // Resolve an existing overlap along the physical contact normal,
      // not with a last-second swerve through the next file.
      if(dot(sep,sep)<safe*safe){
        // At a gate post, a sidestepping foot soldier must be allowed
        // to slide round a stationary neighbour instead of both yielding.
        bool queued=passing&&!g.mount?ahead>safe*.81&&dot(axis,forward(n.yaw))>.7:ahead>safe*.6;
        if(queued)limit=min(limit,max(0.,dot(n.v,axis)));
        continue;
      }
      float transverse=abs(dot(sep,right));
      if(dot(axis,forward(n.yaw))>.78&&transverse<safe*.72&&dot(n.v,axis)>=-.1) {
        float spacing=safe+(g.mount?.60:0.)+(h.mount?.60:0.);
        float allowed=dot(n.v,axis)+max(0.,ahead-spacing)*3.1;
        limit=min(limit,max(0.,allowed));
        continue;
      }
      if(time>.6)continue;
      vec2 closest=sep-rel*time;
      float miss=length(closest);
      if(miss>=safe)continue;
      float side=dot(closest,right);
      float turn=abs(side)<.045?1.:-sign(side);
      float threat=(1.-miss/safe)*(1.-time/.62);
      avoid+=(right*turn-axis*.46)*threat*(g.mount?3.5:2.);
    }
    wish=pbdLimit(axis*limit+pbdLimit(avoid,g.mount?2.7:1.55),vmax);
  }

  vec2 old=forward(m.yaw);
  float speed=length(m.v);
  float desired=length(wish);
  if(!engaged||(g.mount&&speed>2.6)){
    float turn=g.mount?smoothstep(.52,1.85,desired):smoothstep(.22,1.08,desired);
    if(!g.mount&&dot(wish,heading)<0.)turn*=smoothstep(.5,1.1,desired);
    facing=mix(heading,wish/max(.001,desired),turn);
    if(dot(facing,facing)<.001)facing=heading;
  }
  float yaw=atan(facing.x,facing.y);
  float diff=atan(sin(yaw-m.yaw),cos(yaw-m.yaw));
  float rate=g.mount?min(1.74+.37*drive,5.55/max(2.5,speed)):(engaged?3.85:2.96+.77*drive);
  m.yaw+=clamp(diff*(g.mount?.28:.49),-rate*dt,rate*dt);
  m.yaw=atan(sin(m.yaw),cos(m.yaw));
  vec2 course=normalize(old+forward(m.yaw));
  vec2 vel;
  float accel=(g.mount?2.85:2.45)+drive*1.6+(g.panic?.9:0.);
  float brake=(g.mount?5.4:4.7)+drive*1.5;
  // A horse already committed at speed keeps its momentum through a
  // breach. Actual bodies, not the group slowing down, check the charge.
  if(g.mount&&m.target>=0&&!g.panic&&!passing&&dot(m.v,heading)>4.1&&m.act!=4)
    brake*=.28;
  if(g.mount){
    // The horse has momentum along its body. At speed it follows an arc,
    // braking into tight turns. A short backstep or sidestep is possible
    // only at walking pace, e.g. dressing ranks after a halt.
    float along=clamp(dot(m.v,old),-.88,vmax);
    float want=dot(wish,course);
    float target=max(want,gap<1.85?-.88:0.);
    along+=clamp(target-along,-brake*dt,accel*dt);
    vec2 lateral=pbdLimit(wish-course*want,.76);
    vel=course*along+lateral*(1.-smoothstep(.72,2.2,abs(along)))*(1.-smoothstep(1.4,2.7,gap));
  }else{
    // Foot soldiers can sidestep or back up, but must turn to sprint.
    float along=dot(wish,course);
    wish=course*max(-1.16,along)+pbdLimit(wish-course*along,1.8);
    vec2 change=wish-m.v;
    vel=m.v+pbdLimit(change*(engaged?.7:.47+.21*drive),dt*(dot(change,m.v)<0.?brake:accel));
    vel=pbdLimit(vel,vmax);
  }
  if(desired<.019&&length(vel)<.03)vel=vec2(0.);
  if(m.act==4&&m.age<.1&&!(g.mount&&dot(m.v,old)>1.))vel=away*(g.mount?1.3:g.wall?1.05:2.55);
  vec2 p=pbdTerrain(m.p+vel*dt,m.p,id,r);
  m.v=(p-m.p)/dt;
  m.p=p;
  m.pressure*=.76;
}

void predict(int id,inout Man m){predict(id,m,false);}

void solve(int id,inout Man m,int iteration) {
  Group g=group(id);
  float mounted=g.mount?1.:0.;
  vec2 face=forward(m.yaw);
  vec2 push=vec2(0.);
  float contacts=0.,load=0.;
  // A falling body goes below shield level. Once it has slid to a halt,
  // ease its footprint back in while still prone to make room to stand.
  float radius=m.act==6?.447*smoothstep(.52,2.38,m.age):0.;
  for(int k=0;k<16;k++) {
    int other=neighbour(id,k);if(other<0)break;
    Man n=man(other);if(n.hp<=0.||(n.act==6&&n.age<=.52))continue;
    vec2 sep=n.p-m.p;
    float dd=dot(sep,sep);
    if(dd>11.)continue;
    Group h=group(other);
    bool hostile=h.side!=g.side;
    if(!g.mount&&!h.mount&&dd>(hostile?3.35:.81))continue;
    vec2 axis=pbdNormal(sep,id,other);
    vec2 face2=forward(n.yaw);
    float front=dot(face,axis),back=-dot(face2,axis);
    float solid=(m.act==6?radius:pbdRadius(mounted,front))+
                (n.act==6?.447*smoothstep(.52,2.38,n.age):pbdRadius(h.mount?1.:0.,back));
    float d=sqrt(dd);
    float depth=max(0.,solid-d);
    // Soft reach constraints only on the active front. Flanking, rout and
    // cavalry breakthrough remain possible below normal duelling distance.
    float buffer=0.;
    if(hostile&&m.act!=6&&n.act!=6&&!g.panic&&!h.panic) {
      float alignment=smoothstep(.15,.83,min(front,back));
      float guard=pbdReach(g.mount,h.mount);
      buffer=max(0.,guard-max(d,solid))*(.2+.67*alignment);
      if(g.mount!=h.mount&&max(dot(m.v,face),dot(n.v,face2))>4.8)buffer*=.17;
    }
    if(depth+buffer<.0001)continue;
    float a=m.act==6?.62:pbdMass(g,front,g.mount&&hostile?dot(m.v,face):g.speed);
    float b=n.act==6?.62:pbdMass(h,back,h.mount&&hostile?dot(n.v,face2):h.speed);
    float share=b/(a+b);
    push-=axis*(depth+buffer)*share;
    contacts+=1.;
    load+=share*(depth*3.1+buffer*.64)+.09*n.pressure;
  }
  // Jacobi relaxation damps multi-body oscillations, simultaneous opposite
  // contacts still register compressive pressure when translations cancel.
  vec2 delta=pbdLimit(push*(.94/max(1.,.61*contacts)),g.mount?.53:.43);
  vec2 p=pbdTerrain(m.p+delta,m.p,id,g.mount?.812:.447);
  m.pressure=clamp(max(m.pressure,load+length(m.p+delta-p)),0.,1.);
  m.v+=(p-m.p)/dt;
  m.p=p;
  if(iteration==2)m.travel+=length(m.v)*dt;
}
`
