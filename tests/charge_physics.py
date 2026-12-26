"""Reproduce the live Pharsalus charge and controls. No injected GPU states.

Run with Playwright, Chromium and node_modules. The ordinary and braced
deployments match tools/record_charge.py. The flank and spent-pilum controls
change only the infantry's opening heading or inventory. A walk-in control
uses a march order from a nearer start so the horsemen reach the same line.
The late order reaches stationary close files 0.6 s before body contact.

Use --stress instead to time 180 simulated seconds with 9,960 troops. This
measures the worker including readback, not rendering or frame rate. Pass
--game to use the same test with another checkout.
"""
import argparse
from pathlib import Path
import sys

GAME = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(GAME / 'tools'))
from record_march import run_worker


CHECK = r"""
function run(grid){
 const bytes=Uint8Array.fromBase64?.(grid)??Uint8Array.from(atob(grid),c=>c.charCodeAt(0))
 function trial(kind){
  const plan=setup('FC',{E:1},{L:1})
  plan.free=true
  Object.assign(plan.groups[2],{x:495,y:kind==='walk'?760:739,task:'charge'})
  const battle=new Battle(plan,new Terrain(1600,new Int16Array(bytes.buffer)))
  const [horse,foot]=battle.s.units
  if(kind==='walk')battle.act(horse,'march',{via:'voice',at:{x:495,y:800}})
  if(kind==='spent')foot.ammo=0
  if(kind==='flank')foot.angle=foot.heading=Math.PI*.5
  // Match a wall's spacing before the late order. Otherwise the footwork
  // needed to close files would hide an instant-readiness regression.
  if(kind==='late')battle.act(foot,'tight')
  battle.act(foot,kind==='line'||kind==='late'?'save':'brace')
  const gpu=new Soldiers(battle.s,battle.land),p=gpu.people
  battle.threat=side=>gpu.threat(battle.s,side)
  battle.soldiers=s=>gpu.step(s)
  const n=horse.max+foot.max,last=new Uint8Array(n)
  const fallen=new Map(),dead=new Map(),recovered=new Set()
  let killed=0,unhorsed=0,early=0,first=null,speed=0,overlap=0,contact=false
  let ordered=null,speedAtOrder=null,ready=null
  for(let tick=1;tick<=155;tick++){
   battle.step()
   // Read the actual armed flag in the group buffer sent to the GPU.
   if(gpu.orders[foot.id*16+3]&8)ready??=tick
   let live=[0,0],front=0
   for(let id=0;id<n;id++){
    const i=id*12,x=p[i],y=p[i+1],act=p[i+9],age=p[i+10],hp=p[i+7]
    const mounted=id<horse.max
    if(!Number.isFinite(x+y+hp+age)||!Number.isInteger(act)||act<0||act>8)
      throw Error('Invalid public state '+[kind,tick,id,act])
    if(hp>0)live[+!mounted]++
    if(id<horse.cols)front+=Math.hypot(p[i+4],p[i+5])/horse.cols
    if(p[i+8]>=0)contact=true
    if(act>=6&&last[id]<6){
     if(age>.001||fallen.has(id)||dead.has(id))throw Error('Repeated impact '+[kind,tick,id])
     first??=tick
     const j=12*p[i+8]
     if(j<0||j>=n*12||mounted===(j<horse.max*12))throw Error('Invalid source')
     if(act===7){
      if(!mounted||hp>0)throw Error('Missing horse casualty')
      unhorsed++
      // A point can stop the horse outside even its longest support
      // radius. A soft melee targeting distance is not a body contact.
      if(Math.hypot(x-p[j],y-p[j+1])>1.416+.447+.03)early++
     }else{
      if(mounted||(act===6)!==(hp>0))throw Error('Invalid foot impact')
      fallen.set(id,{x,y,travel:0})
      if(act===8)killed++
     }
    }
    if(fallen.has(id)&&act>=6&&age<=1.2){
     const f=fallen.get(id)
     f.travel=Math.max(f.travel,Math.hypot(x-f.x,y-f.y))
    }
    if(last[id]===6&&act!==6&&hp>0)recovered.add(id)
    if(act===6&&age>=2.6){
     // Ascending bodies must already have space to stand. Check every
     // live neighbour including mounted ellipses, even outside the grid.
     for(let j=0;j<n;j++){
      const q=12*j
      if(j===id||p[q+7]<=0)continue
      const dx=x-p[q],dy=y-p[q+1],d=Math.max(.001,Math.hypot(dx,dy))
      const face=(dx*Math.sin(p[q+2])+dy*Math.cos(p[q+2]))/d
      const r=j<horse.max?Math.sqrt(.812**2+(1.416**2-.812**2)*face**2):.447
      overlap=Math.max(overlap,.447+r-d)
     }
    }
    if(act===7||act===8){
     if(hp>0||age>4.001)throw Error('Bad death state')
     if(age>=3.99&&!dead.has(id))dead.set(id,[x,y,act])
    }
    if(dead.has(id)){
     const [a,b,code]=dead.get(id)
     if(act!==code||age<3.99||Math.hypot(x-a,y-b)>.001)throw Error('Corpse moved')
    }
    last[id]=act
   }
   if(!contact)speed=Math.max(speed,front)
   if(kind==='late'&&tick===64){
    battle.act(foot,'brace')
    ordered=tick
    speedAtOrder=front
   }
   for(const u of [horse,foot]){
    if(live[u.id]!==u.n||u.loss+u.n!==u.max)throw Error('Strength mismatch')
   }
  }
  if(!contact||gpu.gl.isContextLost()||gpu.gl.getError())throw Error('No contact or GL failure')
  const meanThrow=[...fallen.values()].reduce((s,f)=>s+f.travel,0)/Math.max(1,fallen.size)
  return {kind,first,speed,ordered,speedAtOrder,ready,knocked:fallen.size,killed,unhorsed,early,meanThrow,
    recovered:recovered.size,overlap,settled:dead.size}
 }
 return ['line','wall','spent','flank','walk','late'].map(trial)
}
"""

STRESS = r"""
import {stress} from './src/plan.ts'
function run(grid){
 const plan=stress('FC')
 const bytes=Uint8Array.fromBase64?.(grid)??Uint8Array.from(atob(grid),c=>c.charCodeAt(0))
 const battle=new Battle(plan,new Terrain(1600,new Int16Array(bytes.buffer)))
 const s=battle.s,gpu=new Soldiers(s,battle.land),gl=gpu.gl
 const renderer=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
 battle.threat=side=>gpu.threat(s,side)
 gpu.onGuard=side=>battle.note('loss','guard',side,undefined,!side)
 gpu.onContact=u=>battle.note('contact',u.label,u.side,u)
 let dt=0
 battle.soldiers=s=>{const t=performance.now();gpu.step(s);dt=performance.now()-t}
 const all=s.units.reduce((n,u)=>n+u.max,0),p=gpu.people
 if(all<9000)throw Error('Insufficient men '+all)
 const down=new Set(),riders=new Set(),victims=new Set()
 let maxAct=0
 const audit=()=>{
  if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('GL error')
  let live=0,dead=0,left=0
  for(const u of s.units){
   let count=0,lost=0,off=0
   if(new Set(gpu.ranks[u.id]).size!==u.max)throw Error('ID duplication')
   for(let j=0;j<u.max;j++){
     const id=gpu.offsets[u.id]+j,i=12*id
     const hp=p[i+7],act=p[i+9]
     for(let q=0;q<12;q++)if(!Number.isFinite(p[i+q]))throw Error('State NaN')
     if(hp>0)count++
     else if(hp<-9)off++
     else lost++
     if(act>8||act<0||act!==Math.floor(act))throw Error('Leaked private state')
     if(act===6)down.add(id);if(act===7)riders.add(id);if(act===8)victims.add(id)
     maxAct=Math.max(act,maxAct)
   }
   if(u.n!==count||u.loss!==lost||(u.withdrawn||0)!==off)throw Error('HP mismatch '+[battle.tick,u.id,u.n,count,u.loss,lost,u.withdrawn,off])
   live+=count;dead+=lost;left+=off
  }
  return {live,dead,left,down:down.size,riders:riders.size,victims:victims.size}
 }
 let stats=[],ticks=[],solve=[]
 const q=(a,r)=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length*r)]
 const mean=a=>a.reduce((x,y)=>x+y)/a.length
 const started=performance.now()
 for(let n=1;n<=1800;n++){
   const t0=performance.now();battle.step();const elapsed=performance.now()-t0
   // Exclude five seconds of shader warm-up and initialisation.
   if(n>50){ticks.push(elapsed);solve.push(dt)}
   if(n%10===0){
    const checked=audit()
    if(n%300===0||s.result){
      stats.push({at:n,mean:mean(ticks),p50:q(ticks,.5),p95:q(ticks,.95),solver:mean(solve),...checked})
      ticks=[];solve=[]
    }
   }
   if(s.result)break
 }
 return {renderer,all,maxAct,samples:battle.tick,msWithAudit:performance.now()-started,stats,final:audit()}
}
"""


def check(game):
    rows = run_worker(game, CHECK)
    for result in rows:
        print(result)
    line, wall, spent, flank, walk, late = rows
    assert line['speed'] > 6.5 and 5 <= line['knocked'] <= 2 * 17
    assert 0 < line['killed'] < line['knocked'] and not line['unhorsed']
    assert 1.6 < line['meanThrow'] < 5
    assert line['recovered'] + line['killed'] == line['knocked']
    assert wall['unhorsed'] >= 3 and wall['early'] >= 2
    assert wall['first'] < line['first'] and wall['knocked'] < line['knocked']
    assert not spent['unhorsed'] and spent['knocked'] > wall['knocked']
    assert not flank['unhorsed'] and flank['knocked'] > wall['knocked']
    assert walk['speed'] < 4.2 and not walk['knocked'] and not walk['unhorsed']
    assert late['speedAtOrder'] > 7 and late['first'] - late['ordered'] == 6
    assert late['ready'] - late['ordered'] == 9 and late['first'] < late['ready']
    assert not late['unhorsed'] and late['knocked'] > wall['knocked']
    for result in rows:
        assert result['overlap'] < .32, result
        assert result['settled'] == result['unhorsed'] + result['killed'], result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game', type=Path, default=GAME)
    parser.add_argument('--stress', action='store_true')
    args = parser.parse_args()
    if args.stress:
        result = run_worker(args.game, STRESS)
        print(result)
        assert result['samples'] == 1800 and result['all'] >= 9000
    else:
        check(args.game)
