import {pack} from './assets.ts'
import {cards,dist,sig,clamp} from './plan.ts'
import type {State,Entry} from './sim.ts'
type Ear={x:number,y:number,yaw:number,h:number}
type Strike={level:number,pan:number,id:number,horse:boolean}

// Short soil transients, made once. The hoof has a harder attack and
// quicker decay than the broad, low impact of a falling horse or man.
function turf(c:AudioContext,hoof:boolean){
 const b=c.createBuffer(1,Math.ceil(c.sampleRate*(hoof?.14:.29)),c.sampleRate),v=b.getChannelData(0)
 let seed=139,low=0,mid=0
 for(let i=0;i<v.length;i++){
  const t=i/c.sampleRate
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  const noise=seed/2147483648-1
  low+=.032*(noise-low);mid+=.37*(noise-mid)
  const pulse=Math.sin(6.283185*((hoof?103:55)*t+1.12*(1-Math.exp(-65*t))))
  v[i]=Math.tanh((pulse*.46+low*2.7)*Math.exp(-(hoof?43:19)*t)+
                 (mid-low)*(hoof?1.7:1.04)*Math.exp(-(hoof?100:67)*t))*Math.min(1,t*690)
 }
 return b
}
export class Sound{
 ctx?:AudioContext;master?:GainNode;clips:Record<string,AudioBuffer>={}
 loops=new Map<string,{src:AudioBufferSourceNode,gain:GainNode}>()
 enabled=true;request?:Promise<void>
 async unlock(){
  if(!this.enabled)return
  if(!this.ctx){
   this.ctx=new AudioContext()
   this.master=this.ctx.createGain();this.master.gain.value=.75;this.master.connect(this.ctx.destination)
   this.request=pack('ambience').then(async({meta,buf,start})=>{
    await Promise.all(Object.keys(meta).map(async k=>{
     const [a,n]=meta[k]
     this.clips[k]=await this.ctx!.decodeAudioData(buf.slice(start+a,start+a+n))
    }))
   })
  }
  if(this.ctx.state==='suspended')await this.ctx.resume()
  return this.request
 }
 toggle(){
  this.enabled=!this.enabled
  if(this.enabled)this.unlock()
  if(this.master)this.master.gain.value=this.enabled?.75:0
 }
 bed(key:string,level:number){
  const c=this.ctx
  if(!c||!this.clips[key])return
  let pair=this.loops.get(key)
  if(!pair){
   const src=c.createBufferSource(),gain=c.createGain();gain.gain.value=0
   src.buffer=this.clips[key];src.loop=true
   src.connect(gain);gain.connect(this.master!);src.start()
   pair={src,gain};this.loops.set(key,pair)
  }
  pair.gain.gain.setTargetAtTime(level,c.currentTime,.25)
 }
 silence(){for(const key of this.loops.keys())this.bed(key,0);this.stopCharge()}
 private impactBus?:GainNode
 private body?:AudioBuffer;private hoof?:AudioBuffer
 private heard=new Uint8Array(10000)
 private scanned=-1;private scanAt=0;private hitAt=0;private soilAt=0;private hoofAt=0;private beat=0
 private stopCharge(){
  if(this.impactBus){
   this.impactBus.gain.setTargetAtTime(0,this.ctx!.currentTime,.006)
   this.impactBus=undefined
  }
  this.hitAt=this.soilAt=this.hoofAt=this.scanAt=0
 }
 private strike(buffer:AudioBuffer,event:Strike,volume:number,pitch:number,offset=0){
  const c=this.ctx!,start=c.currentTime
  if(!this.impactBus){
   this.impactBus=c.createGain();this.impactBus.gain.value=.78;this.impactBus.connect(this.master!)
  }
  const src=c.createBufferSource(),g=c.createGain(),pan=c.createStereoPanner()
  src.buffer=buffer;src.playbackRate.value=pitch;pan.pan.value=event.pan
  const end=start+Math.min(.33,(buffer.duration-offset)/pitch),peak=volume*event.level
  g.gain.setValueAtTime(0,start);g.gain.linearRampToValueAtTime(peak,start+.003)
  g.gain.setValueAtTime(peak,start+.055);g.gain.linearRampToValueAtTime(0,end)
  src.connect(g).connect(pan).connect(this.impactBus)
  src.start(start,offset);src.stop(end)
 }
 charge(s:State,eye:Ear,rate:number){
  const p=s.people,c=this.ctx,t=s.time
  if(!this.enabled||!c||c.state!=='running'||!p||rate<=0||eye.h>76){
   this.stopCharge()
   if(t!==this.scanned){this.heard.fill(0);this.scanned=t}
   return
  }
  const now=c.currentTime,dt=t-this.scanned
  // Seeking never plays the accumulated contacts from the skipped span.
  if(dt<0||dt>Math.max(.52,.14*rate)){
   this.stopCharge();this.heard.fill(0);this.scanned=t;return
  }
  if(dt<.046||now<this.scanAt)return
  this.scanned=t;this.scanAt=now+.039
  const near:{base:number,end:number,d:number,mounted:boolean}[]=[]
  let base=0
  for(const u of s.units){
   const mounted=cards[u.type].mounted,cols=Math.max(1,u.cols)
   const radius=.5*Math.hypot(u.spacing*cols,Math.ceil(u.max/cols)*(mounted?3.5:1.2))
   const d=dist(u,eye)-radius
   if(d<76)near.push({base,end:base+u.max,d,mounted})
   base+=u.max
  }
  near.sort((a,b)=>a.d-b.d)
  let hit:Strike|undefined,soil:Strike|undefined,run:Strike|undefined,speed=0
  const sn=Math.sin(eye.yaw),cs=Math.cos(eye.yaw),fresh=Math.min(.48,.045+dt*1.3)
  // Four closest formations, at most 960 soldiers per pass. One voice
  // per layer, weighted by proximity, even for an entire line colliding.
  for(let n=0;n<Math.min(4,near.length);n++){
   const u=near[n]
   for(let id=u.base;id<u.end;id++){
    const j=id*12,act=p[j+9],age=p[j+10]
    const down=act===6||act===7||act===8
    if(!down)this.heard[id]=0
    const hoof=!down&&u.mounted&&now>=this.hoofAt&&p[j+7]>0
    if(!hoof&&(!down||this.heard[id]===3||age>1.1))continue
    const x=p[j]-eye.x,y=p[j+1]-eye.y
    const d=Math.hypot(x,y,eye.h-1)
    if(d>=76)continue
    const level=(1-d/76)/(1+.032*d),pan=clamp((x*cs-y*sn)/Math.max(3,d),-.87,.87)
    if(hoof){
     const pace=Math.hypot(p[j+4],p[j+5])
     const weight=level*clamp((pace-3)/4,0,1)
     if(weight>(run?.level??.018)){run={level:weight,pan,id,horse:true};speed=pace}
     continue
    }
    const horse=act===7,landing=horse?.51:.47
    if(!(this.heard[id]&1)){
     this.heard[id]|=1
     if(age<=fresh&&level>(hit?.level??0))hit={level,pan,id,horse}
    }
    if(age>=landing){
     this.heard[id]|=2
     if(age-landing<=fresh&&level>(soil?.level??0))soil={level,pan,id,horse}
    }
   }
  }
  const pitch=clamp(.8+.2*rate,.83,1.14)
  if(hit&&now>=this.hitAt){
   this.hitAt=now+.115
   const clash=this.clips.clash
   if(clash)this.strike(clash,hit,hit.horse?1.55:1.12,pitch,[2.57,4.745,5.19,6.972][hit.id%4])
   this.strike(this.body??=turf(c,false),hit,.14,1.31*pitch)
  }
  if(soil&&now>=this.soilAt){
   this.soilAt=now+.126
   this.strike(this.body??=turf(c,false),soil,soil.horse?.26:.19,(soil.horse?.88:1.07)*pitch)
  }
  if(run){
   const k=this.beat++%4
   this.hoofAt=now+clamp(4.125*[.17,.23,.18,.42][k]/(speed*rate),.084,.64)
   this.strike(this.hoof??=turf(c,true),run,k===0?.077:.053,pitch*(.9+.043*k))
  }
 }
 async council(side:string){
  this.silence();await this.unlock();this.bed(side,.53)
 }
 battle(s:State){
  const b=s.chief[0]
  this.bed('wind',.51)
  let near=0
  for(const a of s.units)if(s.time-a.combat<2)near=Math.max(near,clamp(1-dist(a,b)/170,0,1))
  this.bed('clash',near*.65);this.bed('march',b.step>.22?.44:0)
 }
 async preview(k:number,gallic:boolean){
  if(k<0||k>3||!this.enabled)return
  await this.unlock()
  this.horn(k,0,0,gallic)
 }
 play(e:Entry,s:State,gallic:boolean){
  if(!e.sound||!this.ctx||!e.origin||sig.indexOf(e.sound)<0)return
  const p=s.chief[0],d=dist(e.origin,p),c=this.ctx,key=gallic?'horn':'brass'
  if(d>600||!this.clips[key])return
  const pan=Math.sin(Math.atan2(e.origin.x-p.x,e.origin.y-p.y)-p.yaw)
  this.horn(sig.indexOf(e.sound),d,pan,gallic)
 }
 private horn(k:number,d:number,pan:number,gallic:boolean){
  const c=this.ctx,key=gallic?'horn':'brass'
  if(!c||!this.clips[key])return
  const pattern=[[1.2],[.35,.35],[.35,1.2],[.35,.35,.35]][k]
  let start=c.currentTime+d/340
  for(const len of pattern){
   const v=c.createBufferSource(),g=c.createGain(),lr=c.createStereoPanner()
   v.buffer=this.clips[key];v.connect(g);g.connect(lr);lr.pan.value=pan;lr.connect(this.master!)
   const max=(gallic?.55:.9)/(1+d*.014)
   g.gain.setValueAtTime(0,start);g.gain.linearRampToValueAtTime(max,start+.024)
   g.gain.setValueAtTime(max,start+len-.04);g.gain.linearRampToValueAtTime(0,start+len)
   v.start(start,0,len);start+=len+.25
  }
 }
}
