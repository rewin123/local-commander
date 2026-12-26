import {clamp,dist,pt,type Point} from './plan.ts'
import type {Body} from './sim.ts'
export type Horse=Point&{yaw:number}
export type Mounting={start:number,approach:number,down:boolean,from:Horse,pitch:number,horse:Horse}
export function approach(me:Body,horse:Horse,time:number):Mounting{
 const foot=pt(horse.x-.714*Math.cos(horse.yaw),horse.y+.714*Math.sin(horse.yaw))
 return {start:time,approach:me.mounted?0:dist(me,foot)/1.9,from:{x:me.x,y:me.y,yaw:me.yaw},pitch:me.pitch,down:me.mounted,horse}
}
// Camera translation sampled from the pelvis track in A17 mount.roman.
// The boot bears weight at 1.05. The pelvis only starts rising after 1.2.
const keys=[[0,.714,-.061],[.61,.692,-.094],[1.05,.672,-.087],[1.18,.642,-.133],[1.42,.531,.161],[1.73,.402,.523],[1.99,.286,.668],[2.17,.153,.678],[2.41,.031,.661],[2.72,0,.626],[3,0,.626]]
const smooth=(x:number)=>{const a=clamp(x,0,1);return a*a*(3-2*a)}
export function mountPose(a:Mounting,time:number,b:Body){
 const {horse,down,from}=a,t=time-a.start-a.approach
 const k=clamp(down?3-t:t,0,3),j=keys.findIndex(x=>x[0]>k),i=j<0?keys.length-1:j
 const p=keys[i-1],q=keys[i],f=(k-p[0])/(q[0]-p[0])
 const side=p[1]+(q[1]-p[1])*f,rise=p[2]+(q[2]-p[2])*f
 const walk=a.approach?smooth((time-a.start)/a.approach):1
 const progress=smooth((time-a.start)/.8)
 b.x=from.x+(horse.x-side*Math.cos(horse.yaw)-from.x)*walk
 b.y=from.y+(horse.y+side*Math.sin(horse.yaw)-from.y)*walk
 b.eye=1.65+walk*(rise+.061)*.975
 b.step=walk<1?1.9:0
 b.yaw=from.yaw+Math.atan2(Math.sin(horse.yaw-from.yaw),Math.cos(horse.yaw-from.yaw))*progress+.91*smooth(k/.64)*(1-smooth((k-1.23)/1.1))
 b.pitch=a.pitch-.48*smooth(k/.84)*(1-smooth((k-1.25)/1.47))
 b.mounted=false
 b.steed=horse
 if(t>=3){
  b.mounted=!down;b.eye=undefined;b.steed=down?horse:undefined
  return true
 }
 return false
}

// WASD requests a bearing relative to the camera. The mount advances on
// its own heading; changing bearing at speed costs both time and ground.
// Use short steps for identical steering at accelerated playback rates.
export function ride(b:Body,seconds:number,forward:number,side:number,top:number){
 const aim=b.yaw+Math.atan2(side,forward)
 const moving=forward!==0||side!==0
 let yaw=b.heading??b.yaw,speed=b.step,x=b.x,y=b.y
 const count=Math.max(1,Math.ceil(seconds/.025)),dt=seconds/count
 for(let j=0;j<count;j++){
  const diff=moving?Math.atan2(Math.sin(aim-yaw),Math.cos(aim-yaw)):0
  const turn=dt*Math.min(2.42,6.6/Math.max(1,speed))
  const da=clamp(diff,-turn,turn)
  const target=moving?top*clamp(1.13-Math.abs(diff)*.71,0,1):0
  const next=speed+clamp(target-speed,-dt*(moving?7.2:10),dt*4.85)
  const stride=dt*(speed+next)*.5
  x+=stride*Math.sin(yaw+da*.5);y+=stride*Math.cos(yaw+da*.5)
  yaw+=da;speed=next
 }
 return {x,y,yaw,speed}
}
