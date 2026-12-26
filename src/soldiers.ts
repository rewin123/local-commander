import {UniformGrid} from './grid.ts'
import {files,rowPitch} from './formation.ts'
import {cards,type Terrain} from './plan.ts'
import type {State,Unit} from './sim.ts'
import {charge} from './charge.ts'
import {braceLoad} from './brace.ts'
import {physics} from './physics.ts'
import {melee} from './melee.ts'
const w=128
const fragment=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
struct Man {vec2 p; float yaw; float travel; vec2 v; float pressure; float hp; int target; int act; float age; float cool; int drive;};
struct Group {int side; bool mount; bool wall; bool panic; float speed; float heading; float atk; float def; float training; float fatigue; float morale; bool shield; float exitDir; bool pikes; bool assault;};
uniform sampler2D posTex,dynTex,actTex,slotTex,groups,nearTex;
uniform float dt,now,gate;
uniform vec3 chief;
uniform int pass,total;
ivec2 uv(int i){return ivec2(i%128,i/128);}
vec4 order(int i){return texelFetch(slotTex,uv(i),0);}
vec2 slot(int i){return order(i).xy;}
vec4 pbdFrame(int i){return texelFetch(groups,ivec2(3,int(order(i).z)),0);}
vec2 forward(float a){return vec2(sin(a),cos(a));}
float hash(float n){uint x=uint(abs(n)*1049.0+53.);x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;x^=x>>16;return float(x&0x00ffffffu)/16777216.;}
Group group(int id){
 int j=int(order(id).z);
 vec4 a=texelFetch(groups,ivec2(0,j),0),b=texelFetch(groups,ivec2(1,j),0),c=texelFetch(groups,ivec2(2,j),0);
 int flags=int(a.w);
 return Group(int(a.x),a.y>.5,a.z>.5,(flags&1)!=0,b.x,b.y,b.z,b.w,c.x,c.y,c.z,c.w>.5,
   (flags&2)!=0?1.:(flags&4)!=0?-1.:0.,(flags&8)!=0,(flags&16)!=0);
}
int neighbour(int id,int k){return int(texelFetch(nearTex,ivec2((id%128)*4+k/4,id/128),0)[k%4]);}
Man man(int id){
 ivec2 t=uv(id);
 vec4 a=texelFetch(posTex,t,0),b=texelFetch(dynTex,t,0),c=texelFetch(actTex,t,0);
 return Man(a.xy,a.z,a.w,b.xy,b.z,b.w,int(c.x),int(c.y)&15,c.z,c.w,int(c.y)>>4);
}
${physics}
${charge}
${melee}
layout(location=0)out vec4 loc;
layout(location=1)out vec4 dyn;
layout(location=2)out vec4 act;
void main(){
 int id=int(gl_FragCoord.x)+128*int(gl_FragCoord.y);
 Man m=man(id);
 float damage=order(id).w;
 if(id>=total||damage<0.)m.hp=-10.;
 if(m.hp>-9.){
  if(pass==4){
   if(m.hp>0.)m.hp-=damage;
   fight(id,m);
   // A mortal hit on the last step still leaves a casualty. Survivors
   // disappear only when their own final, collision-resolved step exits.
   if(m.hp>0.&&(m.p.y-600.)*group(id).exitDir>=598.)m.hp=-10.;
  }
  else if(m.hp>0.||m.act>=6){
   if(pass==0)driveStep(id,m);
   else {
    if(m.act<6){
     if(pass==1&&m.drive>=4&&group(id).mount)commitHit(id,m);
     if(pass==2&&m.drive>=0&&!group(id).mount)receiveHit(id,m);
    }
    if(m.act<6||(m.act==6&&m.age>.52))solve(id,m,pass-1);
    else if(pass==3)m.travel+=length(m.v)*dt;
   }
  }
 }
 loc=vec4(m.p,m.yaw,m.travel);dyn=vec4(m.v,m.pressure,m.hp);act=vec4(float(m.target),float(m.act+16*m.drive),m.age,m.cool);
}`
const vertex=`#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`

export class Soldiers{
 gl:WebGL2RenderingContext;program:WebGLProgram
 grid:UniformGrid;people:Float32Array;data:Float32Array[];slots:Float32Array;orders=new Float32Array(128*16)
 offsetsInFile:Float32Array
 sets:{tex:WebGLTexture[],fb:WebGLFramebuffer}[]=[]
 input:WebGLTexture[]=[]
 h:number;index=0;guards=0;total=0
 offsets:number[]=[];ranks:Int32Array[]=[]
 constructor(s:State,public land:Terrain){
  let n=0
  for(const u of s.units){this.offsets.push(n);n+=u.max;this.ranks.push(Int32Array.from({length:u.max},(_,i)=>i))}
  this.guards=n;if(s.escorts)n+=20
  this.total=n;this.h=Math.ceil(n/w)
  const size=this.h*w
  // Small permanent differences of stance. A man keeps the same offset
  // within his place even when a casualty opens a file farther forward.
  this.offsetsInFile=new Float32Array(2*this.guards)
  let seed=4142
  for(let i=0;i<this.offsetsInFile.length;i++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0
   this.offsetsInFile[i]=(seed/2147483648)-1
  }
  this.grid=new UniformGrid(size);this.people=new Float32Array(size*12)
  this.data=[0,1,2].map(()=>new Float32Array(size*4));this.slots=new Float32Array(size*4)
  const g=new OffscreenCanvas(w,this.h).getContext('webgl2',{alpha:false,antialias:false,depth:false})
  if(!g||!g.getExtension('EXT_color_buffer_float'))throw Error('Для расчёта боя нужны WebGL 2 и EXT_color_buffer_float')
  this.gl=g
  const p=this.program=g.createProgram()!
  for(const [type,src] of [[g.VERTEX_SHADER,vertex],[g.FRAGMENT_SHADER,fragment]] as const){
   const shader=g.createShader(type)!
   g.shaderSource(shader,src);g.compileShader(shader)
   if(!g.getShaderParameter(shader,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(shader)||'Crowd shader')
   g.attachShader(p,shader)
  }
  g.linkProgram(p)
  if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(g.getProgramInfoLog(p)||'Crowd link')
  g.useProgram(p);g.disable(g.DITHER)
  ;['posTex','dynTex','actTex','slotTex','groups','nearTex'].forEach((key,i)=>g.uniform1i(g.getUniformLocation(p,key),i))
  g.uniform1i(g.getUniformLocation(p,'total'),n);g.uniform1f(g.getUniformLocation(p,'dt'),.1)
  this.prepare(s,true)
  const texture=(x:number,y:number,d?:Float32Array)=>{
   const t=g.createTexture()!
   g.bindTexture(g.TEXTURE_2D,t)
   g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.NEAREST);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.NEAREST)
   g.texImage2D(g.TEXTURE_2D,0,g.RGBA32F,x,y,0,g.RGBA,g.FLOAT,d||null)
   return t
  }
  for(let j=0;j<2;j++){
   const fb=g.createFramebuffer()!;g.bindFramebuffer(g.FRAMEBUFFER,fb)
   const tex=this.data.map((a,i)=>{
    const t=texture(w,this.h,a)
    g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0+i,g.TEXTURE_2D,t,0);return t
   })
   g.drawBuffers([g.COLOR_ATTACHMENT0,g.COLOR_ATTACHMENT1,g.COLOR_ATTACHMENT2])
   if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('Crowd MRT')
   this.sets.push({fb,tex})
  }
  this.input=[texture(w,this.h),texture(4,128),texture(w*4,this.h)]
  this.combine()
 }
 combine(){
  const p=this.people
  for(let i=0;i<this.data.length;i++){
   const d=this.data[i]
   for(let j=0,k=i*4;j<d.length;j+=4,k+=12){p[k]=d[j];p[k+1]=i===2?d[j+1]&15:d[j+1];p[k+2]=d[j+2];p[k+3]=d[j+3]}
  }
 }
 prepare(s:State,init=false){
  const slot=this.slots,[pos,dyn,act]=this.data
  if(s.escorts)for(let side=0;side<2;side++)for(let j=0;j<10;j++){
   const k=side*10+j,i=4*(this.guards+k),q=s.escorts[side][j]
   const group=s.units.length+k
   this.orders.set([side,0,0,0,q.speed,q.yaw,6,6,1,0,100,1,q.x,q.y,0,-1],group*16)
   slot[i]=q.x;slot[i+1]=q.y;slot[i+2]=group;slot[i+3]=0
   if(init){pos[i]=q.x;pos[i+1]=q.y;pos[i+2]=q.yaw;dyn[i+3]=1;act[i]=-1}
  }
  for(const u of s.units){
   const c=cards[u.type],base=this.offsets[u.id],ids=this.ranks[u.id]
   const cols=Math.max(1,Math.min(u.n,files(u,this.land))),pitch=rowPitch(u)
   const sn=Math.sin(u.angle),cs=Math.cos(u.angle)
   // The fourth texel supplies a moving reference frame, not a transform
   // of the men. The angular velocity is signed and continuous across ±π.
   const delta=u.angle-this.orders[16*u.id+5]
   // Small navigation corrections would otherwise whip the outer files
   // left/right every tick. Filter yaw rate, then clear it on a full halt.
   const angularRate=Math.atan2(Math.sin(delta),Math.cos(delta))/.1
   const omega=init||angularRate===0?0:this.orders[16*u.id+14]*.72+angularRate*.28
   const moving=u.speed>.01||Math.abs(omega)>.02
   const age=moving?Math.min(1,this.orders[16*u.id+15]+.1):0
   const spread=Math.min(c.mounted?.19:.106,Math.max(0,u.spacing-(c.mounted?1.64:.90))*.45)
   const depthSpread=c.mounted?.28:u.stance==='wall'?.049:.117
   // Group flags: panic, north/south exit, planted pole weapons, mounted assault.
   // Rallying men may still carry an old escape task. Keep them on field.
   const leaving=u.mode==='rout'||u.mode==='broken'||(u.mode==='ready'&&u.task==='escape')
   const pikes=u.ammo>0&&braceLoad(u,s.time)===1
   const flags=(u.task==='charge'&&c.mounted?16:0)+(pikes?8:0)+(u.mode!=='ready'?1:0)+(leaving?(u.exitDir===1?2:4):0)
   this.orders.set([u.side,+c.mounted,+(u.stance==='wall'),flags,u.speed,u.angle,c.atk,c.def,c.training,u.fatigue,u.morale,+!('AS'.includes(u.type)),u.x,u.y,omega,age],16*u.id)
   // If two men really cross within a file/rank, exchange their goals.
   // The people texture and permanent IDs never move. Requiring a clear
   // lead avoids flip-flopping as neighbours jostle at a choke point.
   if(!init&&u.n>1&&u.mode!=='gone'&&(u.lag||0)>0){
    const p=this.people,tail=u.n%cols
    for(let j=1;j<u.n;j++){
     const a=12*(base+ids[j])
     if(j>=cols){
      // The short last row is centred, including at the tip of a wedge.
      const ahead=j-cols+(j>=u.n-tail?Math.floor((cols-tail)*.5):0)
      const b=12*(base+ids[ahead])
      if((p[a]-p[b])*sn+(p[a+1]-p[b+1])*cs>pitch*.24){
       const id=ids[j];ids[j]=ids[ahead];ids[ahead]=id
       continue
      }
     }
     if(j%cols){
      const b=12*(base+ids[j-1])
      if((p[a]-p[b])*cs-(p[a+1]-p[b+1])*sn>u.spacing*.24){
       const id=ids[j];ids[j]=ids[j-1];ids[j-1]=id
      }
     }
    }
   }
   const depth=(Math.ceil(u.n/cols)-1)*.5
   // Gergovia's open gate narrows the guide to just a handful of
   // files. Keep the original depth of the goals and let body contact
   // lengthen the queue. Otherwise a 17-file wing suddenly asks its
   // last horses to turn round and ride almost 100 m back.
   const funnel=!init&&this.land.size===1200&&s.gate>=1&&
    Math.abs(u.y-900)<22&&Math.abs(u.x-610)<25&&Math.abs(cs)>.5&&cols<Math.min(u.n,u.cols)
   const depthScale=funnel?cols/u.cols:1
   for(let j=0;j<u.max;j++){
    const i=4*(base+ids[j])
    slot[i+3]=u.mode==='gone'&&j<u.n?-1:0
    if(j>=u.n)continue
    const row=Math.floor(j/cols),file=j%cols-.5*(Math.min(cols,u.n-row*cols)-1)
    const side=file*u.spacing+this.offsetsInFile[i/2]*spread
    const front=(depth-row)*pitch*depthScale-(u.stance==='wedge'?Math.abs(file)*1.23:0)+this.offsetsInFile[i/2+1]*depthSpread
    slot[i]=u.x-side*cs+front*sn;slot[i+1]=u.y+side*sn+front*cs;slot[i+2]=u.id
    if(funnel){
     // Converge from the current side of the road instead of asking
     // neighbours to cross paths while entering the gateway.
     const k=i*3,span=(c.mounted?1.45:1.9)+Math.max(0,Math.abs(this.people[k+1]-901.5)-5)*.18
     slot[i]=610+Math.max(-span,Math.min(span,this.people[k]-610))
    }
    if(init){pos[i]=slot[i];pos[i+1]=slot[i+1];pos[i+2]=u.angle;dyn[i+3]=1;act[i]=-1}
   }
   // Convert the ranged volley budget into wounds on actual living soldiers.
   if(u.mode!=='gone'&&u.damage>=1&&u.n){
    const hits=Math.min(u.n,Math.floor(u.damage))
    let start=(u.id*131+Math.round(s.time*10)*97)%u.n
    for(let j=0;j<hits;j++)slot[4*(base+ids[(start+j)%u.n])+3]=1
    u.damage-=hits
   }
  }
 }
 step(s:State){
  this.prepare(s)
  const g=this.gl,p=this.program,near=this.grid.build(this.people)
  ;[this.slots,this.orders,near].forEach((d,i)=>{
   const x=[w,4,w*4][i]
   g.activeTexture(g.TEXTURE3+i);g.bindTexture(g.TEXTURE_2D,this.input[i])
   g.texSubImage2D(g.TEXTURE_2D,0,0,0,x,d.length/(x*4),g.RGBA,g.FLOAT,d)
  })
  g.uniform1f(g.getUniformLocation(p,'now'),s.time)
  g.uniform1f(g.getUniformLocation(p,'gate'),this.land.size===1200?Number(s.gate>=1):-1)
  const b=s.chief[0]
  g.uniform3f(g.getUniformLocation(p,'chief'),b.x,b.y,b.tower||b.wounds===3?0:b.mounted?1.51:.73)
  for(let pass=0;pass<=4;pass++){
   const src=this.sets[this.index];this.index^=1
   g.bindFramebuffer(g.FRAMEBUFFER,this.sets[this.index].fb)
   for(let j=0;j<3;j++){g.activeTexture(g.TEXTURE0+j);g.bindTexture(g.TEXTURE_2D,src.tex[j])}
   g.uniform1i(g.getUniformLocation(p,'pass'),pass)
   g.drawArrays(g.TRIANGLES,0,3)
  }
  for(let i=0;i<3;i++){
   g.readBuffer(g.COLOR_ATTACHMENT0+i)
   g.readPixels(0,0,w,this.h,g.RGBA,g.FLOAT,this.data[i])
  }
  if(g.isContextLost())throw Error('Потерян контекст расчёта боя')
  this.combine()
  if(s.escorts)for(let side=0;side<2;side++)for(let j=0;j<10;j++){
   const i=(this.guards+side*10+j)*12,q=s.escorts[side][j],p=this.people
   q.x=p[i];q.y=p[i+1];q.yaw=p[i+2];q.travel=p[i+3];q.speed=Math.hypot(p[i+4],p[i+5]);q.fight=p[i+8]>=0
   if(p[i+7]<=0&&q.down===undefined){q.down=s.time;s.chief[side].men--;this.onGuard?.(side)}
  }
  for(const u of s.units)if(u.n&&u.mode!=='gone')this.report(u,s)
 }
 report(u:Unit,s:State){
  const p=this.people,ids=this.ranks[u.id],base=this.offsets[u.id]
  let live=u.n,attacks=0,pressure=0,drag=0,lag=0,scattered=0,withdrawn=0
  const horse=cards[u.type].mounted,slack=horse?1.5:.7,far=horse?6:3
  const sn=Math.sin(u.angle),cs=Math.cos(u.angle)
  const cols=Math.max(1,files(u,this.land))
  for(let j=u.n-1;j>=0;j--){
   const k=(ids[j]+base)*12
   if(p[k+7]<=0){
    if(p[k+7]<-9)withdrawn++
    // Fill each hole from behind, preserving permanent IDs and physical positions.
    const dead=ids[j];let i=j
    for(;i+cols<live;i+=cols)ids[i]=ids[i+cols]
    ids[i]=ids[--live];ids[live]=dead
   }else{
    if(p[k+9]===1||p[k+9]===2)attacks++
    pressure+=p[k+6]
    // Measure against this man's assigned slot, including the wedge sweep
    // and partial final row. A displaced edge must not cancel the other.
    const slot=k/3,dx=this.slots[slot]-p[k],dy=this.slots[slot+1]-p[k+1]
    drag+=dx*sn+dy*cs
    const distance=Math.sqrt(dx*dx+dy*dy)
    lag+=Math.max(0,distance-slack)
    if(distance>far)scattered++
   }
  }
  // Only actual deaths go through Battle.casualties and morale loss.
  if(withdrawn){u.n-=withdrawn;u.withdrawn=(u.withdrawn||0)+withdrawn}
  u.damage+=u.n-live
  u.pressure=pressure/Math.max(1,live)
  u.drag=drag/Math.max(1,live)
  u.lag=lag/Math.max(1,live)
  u.scattered=scattered/Math.max(1,live)
  if(attacks>0&&u.mode==='ready'){
   if(s.time-u.combat>5)this.onContact?.(u)
   u.combat=s.time
  }
 }
 onGuard?:(side:number)=>void
 threat(s:State,side:number){
  const b=s.chief[side],p=this.people
  let best=Infinity,enemy:Unit|undefined
  for(const u of s.units){
   if(u.side===side||!u.n||u.mode!=='ready')continue
   const start=this.offsets[u.id]*12
   for(let j=start;j<start+12*u.max;j+=12){
    if(p[j+7]<=0||p[j+9]>=6)continue
    const x=b.x-p[j],y=b.y-p[j+1],d=x*x+y*y
    if(d>12||d>=best)continue
    const reach=(b.mounted?2.45:1.88)+(cards[u.type].mounted?.7:0)
    if(d<reach*reach&&x*Math.sin(p[j+2])+y*Math.cos(p[j+2])>-.15){
     best=d;enemy=u
    }
   }
  }
  return enemy
 }
 onContact?:(u:Unit)=>void
}
