import {Soldiers} from './soldiers.ts'
import {Tape,type Sample} from './tape.ts'
let soldiers:Soldiers,tape:Tape,samples:Sample[]=[],lastSample=-1
function sample(){
 lastSample=battle.t
 samples.push(tape.sample(battle.t,soldiers.people,battle.s))
}
import {Battle} from './sim.ts'
import {Terrain,width} from './plan.ts'
let battle:Battle,running=false,scale=1,events=0,wall=0,debt=0
function publish(){
 const state=battle.s
 if(state.result&&lastSample!==battle.t)sample()
 const res={samples,state:{...state,people:soldiers.people},events:battle.events.slice(events),record:state.result?battle.record:undefined}
 events=battle.events.length
 self.postMessage(res);samples=[]
 if(state.result)running=false
}
self.onmessage=({data:m})=>{
 if(m.type==='init'){
  battle=new Battle(m.plan,new Terrain(width(m.plan.side),m.grid));events=0
  soldiers=new Soldiers(battle.s,battle.land)
  battle.threat=side=>soldiers.threat(battle.s,side)
  soldiers.onGuard=side=>battle.note('loss','Пал телохранитель',side,undefined,!side)
  soldiers.onContact=u=>battle.note('contact',u.label+' · рукопашная',u.side,u)
  battle.soldiers=s=>soldiers.step(s)
  tape=new Tape();sample();publish()
 }else if(m.type==='play'){running=true;wall=performance.now();debt=0}
 else if(m.type==='pause'){running=false}
 else if(m.type==='speed'){scale=m.value}
 else if(m.type==='pursuit'){battle.pursuit();running=true;wall=performance.now();publish()}
 else if(m.type==='end'){battle.end(battle.s.pursuing?'victory':'retire');publish()}
 else if(running&&m.type==='command'){battle.issue(m.cmd);battle.snap();publish()}
 else if(running&&m.type==='position'){
  const p=battle.s.chief[0]
  if(battle.t>=battle.s.locked)Object.assign(p,m.value)
 }
}
setInterval(()=>{
 if(!running)return
 const now=performance.now()
 // Bound work between publishes. At 8x a delayed event loop previously
 // simulated up to 2.4 s before accepting input or sending a single pose.
 debt=Math.min(.39,debt+Math.max(0,now-wall)*.001*scale);wall=now
 if(debt<.1)return
 for(;debt>=.1&&!battle.s.result;debt-=.1){battle.step();if(battle.tick%4===0)sample()}
 publish()
},16)
