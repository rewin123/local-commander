"""Reproduce the two-unit Pharsalus charge with the normal WebGL worker.

Run with Playwright, Chromium and node_modules. Outputs stay under
tmp/impact by default. The archive can replace march.js on a review copy.
"""
import argparse
import base64
import gzip
import json
import math
import sys
from array import array
from statistics import fmean, median
from pathlib import Path
from record_march import run_worker

GAME = Path(__file__).resolve().parents[1]
RECORD = r"""
function run(grid){
  const plan=setup('FC',{E:1},{L:1})
  plan.free=true
  Object.assign(plan.groups[2],{x:495,y:739,task:'charge'})
  const bytes=Uint8Array.fromBase64?.(grid)??Uint8Array.from(atob(grid),c=>c.charCodeAt(0))
  const battle=new Battle(plan,new Terrain(1600,new Int16Array(bytes.buffer)))
  const gpu=new Soldiers(battle.s,battle.land)
  battle.threat=side=>gpu.threat(battle.s,side)
  gpu.onGuard=side=>battle.note('loss','Пал телохранитель',side,undefined,!side)
  gpu.onContact=u=>battle.note('contact',u.label+' · рукопашная',u.side,u)
  battle.soldiers=s=>gpu.step(s)
  const [horse,foot]=battle.s.units
  if(horse.type!=='E'||horse.max!==120||foot.type!=='L'||foot.max!==240)throw Error('Roster mismatch')
  // Hold pila to isolate the collision from ranged casualties.
  battle.act(foot,'save')
  // Observe positions at the input of each Jacobi iteration. The solver
  // usually separates overlapping bodies before the public post-step state.
  // Read only: no shader, texture or command values are replaced.
  const gl=gpu.gl,draw=gl.drawArrays.bind(gl),pre=new Float32Array(gpu.people.length/3)
  const contacts=[],pressure=[],touched=new Set()
  let phase=0
  gl.drawArrays=(...args)=>{
    draw(...args)
    const iteration=phase
    phase=(phase+1)%5
    if(iteration>=3)return
    gl.readBuffer(gl.COLOR_ATTACHMENT0)
    gl.readPixels(0,0,128,gpu.h,gl.RGBA,gl.FLOAT,pre)
    const stamp=battle.tick
    if(iteration===0){contacts[stamp]=[];pressure[stamp]=[];touched.clear()}
    for(let i=0;i<360;i++){
      if(gpu.people[12*i+7]<=0)continue
      for(let k=0;k<16;k++){
        const j=gpu.grid.ids[16*i+k]
        if(j<0)break
        if(j>=360||(i<120)===(j<120)||gpu.people[12*j+7]<=0)continue
        const a=Math.min(i,j),b=Math.max(i,j),pair=a*360+b
        if(touched.has(pair))continue
        const dx=pre[4*b]-pre[4*a],dy=pre[4*b+1]-pre[4*a+1]
        const d=Math.hypot(dx,dy)
        if(d>2.48)continue
        const dot=(Math.sin(pre[4*a+2])*dx+Math.cos(pre[4*a+2])*dy)/Math.max(d,1e-8)
        const body=Math.sqrt(.812**2+(1.416**2-.812**2)*dot*dot)
        // The soft reach margin is not a physical overlap.
        if(iteration===0&&i===a)pressure[stamp].push([a,b,d])
        if(body+.447-d<.0001)continue
        touched.add(pair)
        const f=body/(body+.447)
        contacts[stamp].push({horse:a,infantry:b,iteration,
          x:pre[4*a]+dx*f,y:pre[4*a+1]+dy*f,
          separation:d,support:body+.447,overlap:body+.447-d})
      }
    }
  }
  const writer=new Tape(),tape=[],raw=[]
  const encode=data=>data.toBase64?.()??btoa(String.fromCharCode(...data))
  for(let tick=0;tick<=190;tick++){
    if(tick)battle.step()
    battle.snap()
    const sample=writer.sample(battle.t,gpu.people,battle.s)
    sample.data=encode(sample.data)
    if(sample.tracks)sample.tracks=Array.from(sample.tracks)
    tape.push(sample)
    raw.push(encode(new Uint8Array(gpu.people.buffer)))
    if(battle.s.result)break
  }
  return JSON.stringify({plan,version:1,tape,events:battle.events,frames:battle.record,raw,contacts,pressure})
}
"""

def measure(capture, raw, contacts, reach):
    """Report unquantized positions by permanent soldier ID, before replay."""
    frames = capture['frames']
    width = capture['tape'][0]['count']
    data = array('f')
    data.frombytes(raw)
    if sys.byteorder != 'little':
        data.byteswap()
    assert data.itemsize == 4 and len(data) == len(frames)*width*12
    assert all(f['time'] == sample['t'] == i/10
               for i, (f, sample) in enumerate(zip(frames, capture['tape'], strict=True)))
    def get(t, person, k):
        return data[(t*width+person)*12+k]
    def living(t, ids):
        return [i for i in ids if get(t, i, 7)>0]
    def speeds(t, ids):
        return [math.hypot(get(t,i,4),get(t,i,5)) for i in living(t,ids)]
    def stats(x):
        return dict(count=len(x), mean=fmean(x), median=median(x), min=min(x), max=max(x)) if x else dict(count=0)
    def first(predicate):
        return next((t for t in range(len(frames)) if predicate(t)), None)
    def seconds(t):
        return None if t is None else t/10
    def timing(ids):
        def at(condition):
            return seconds(first(lambda t:any(condition(t,i) for i in ids)))
        return {
            'targetAcquired': at(lambda t,i:get(t,i,8)>=0),
            'windup': at(lambda t,i:get(t,i,9) in (1,2)),
            'damage': at(lambda t,i:get(t,i,7)<1),
            'death': at(lambda t,i:get(t,i,7)<=0),
        }
    horse, foot = range(120), range(120,360)
    first_h, first_f = horse[:17], foot[:26]
    impact = first(lambda t:bool(contacts[t]))
    if impact is None:
        raise RuntimeError('No physical contact detected')
    guard = first(lambda t:bool(reach[t]))
    # Relative forward motion is +Y for cavalry. Follow the same soldiers
    # after losses rather than measuring replacement ranks as if stationary.
    def row(t, ids):
        alive=living(t,ids)
        return {
            'survivors': len(alive),
            'speedMps': stats(speeds(t,alive)),
            'forwardDeltaYm': stats([get(t,i,1)-get(0,i,1) for i in alive]),
            'pressure': stats([get(t,i,6) for i in alive]),
        }
    def velocity(t):
        return {
            'timeS':t/10,'guideMps':frames[t]['units'][0]['speed'],
            'firstRankMps':stats(speeds(t,first_h)),'squadronMps':stats(speeds(t,horse)),
            'frontMeanVyMps':fmean(get(t,i,5) for i in living(t,first_h)),
        }
    front_y=fmean(get(0,i,1) for i in first_f)
    rear_y=max(get(0,i,1) for i in foot)
    left=min(get(0,i,0) for i in foot)
    right=max(get(0,i,0) for i in foot)
    def penetration(t):
        # Exclude riders going around a flank. This is a geometric measure
        # of penetration into the original footprint, not a rout detector.
        return [get(t,i,1)-front_y for i in living(t,horse) if left<=get(t,i,0)<=right]
    def report(t):
        depth=penetration(t)
        return {
            'timeS':t/10,'fromImpactS':(t-impact)/10,
            'losses':dict(zip(['cavalry','infantry'],[u['loss'] for u in frames[t]['units']])),
            'morale':dict(zip(['cavalry','infantry'],[u['morale'] for u in frames[t]['units']])),
            'bodyPairsThisTick':len(contacts[t] or []),
            'ridersInsideOriginalFront':sum(y>0 for y in depth),
            'ridersPastOriginalRear':sum(y>rear_y-front_y for y in depth),
            'deepestRiderM':max([0.]+depth),
            'cavalryFirstRank':row(t,first_h),
            'infantryFirstRank':row(t,first_f),
            'infantrySecondRank':row(t,foot[26:52]),
        }
    def propagation(ids):
        def onset(predicate):
            t=first(lambda k:k>=guard and any(predicate(k,i) for i in ids if get(k,i,7)>0))
            return seconds(t)
        return {
            'initialIDs':[ids.start,ids.stop-1],
            'pressureAbove0.1S':onset(lambda t,i:get(t,i,6)>.1),
            'pushedBack25cmS':onset(lambda t,i:get(t,i,1)-get(0,i,1)>.25),
            'at1s':row(impact+10,ids),
        }
    timings={'cavalry':timing(horse),'infantry':timing(foot)}
    approach=velocity(guard-1)
    if approach['firstRankMps']['mean']<7 or approach['guideMps']<7.49:
        raise RuntimeError('Charge was not at a full gallop')
    baseline=approach['frontMeanVyMps']
    def slowing(fraction):
        t=first(lambda t:t>=impact and fmean(get(t,i,5) for i in living(t,first_h))<baseline*fraction)
        return seconds(t-impact) if t is not None else None
    peak=max(range(impact,len(frames)),key=lambda t:max([0.]+penetration(t)))
    return {
        'scenario': {
            'map':'Pharsalus FZ.js','dtS':.1,'durationS':frames[-1]['time'],
            'orders':'FC E charge from (495,739) along +Y. FP L hold at (495,800) in line and save pila.',
            'cavalryIDs':[0,119],'infantryIDs':[120,359],
            'originalFrontYM':front_y,'originalRearYM':rear_y,'originalFlanksXM':[left,right],
            'ranks':'Fixed initial soldier IDs, 17 riders or 26 legionaries per full rank. Statistics exclude dead soldiers.',
            'pressure':'Solver contact load on a 0 to 1 scale. It includes neighbours, guard margin and residual load.',
        },
        'raw': {
            'path':'live.bin','dtype':'little-endian float32','shape':[len(frames),width,12],
            'byteOffset':'((tick * paddedCount + soldierID) * 12 + field) * 4',
            'paddedCount':width,'guards':[360,379],'padding':[380,width-1],
            'fields':['x','y','yawRadians','travel','vx','vy','pressure','hp','targetID','action','actionAge','cooldown'],
        },
        'impact': {
            'timeS':impact/10,'tick':impact,'pairs':contacts[impact],
            'definition':'First tick with overlap >= 0.0001 m between a mounted and foot neighbour at the input of any of the three PBD iterations. Mounted support is sqrt(0.812^2+(1.416^2-0.812^2)*dot^2) along the contact normal, plus a 0.447 m infantry radius.',
            'positions':'Pair x and y divide the centre segment in proportion to the two supports before separation. Iteration numbering starts at zero.',
            'contactLog':'contacts.json indexed by tick. body stores each crossing pair once at its first overlap. reach lists [horseID, infantryID, distance] on entering the first solver pass within 2.48 m.',
            'firstGuardRangeS':guard/10,'eventsS':timings,
            'lastFreeApproach':approach,
            'lastTickBeforeOverlap':velocity(impact-1),
            'delayTo50PercentForwardSpeedS':slowing(.5),
            'delayTo10PercentForwardSpeedS':slowing(.1),
            'peakPenetration':{'timeS':peak/10,'insideOriginalWidthM':max(penetration(peak))},
            'passedRearWithinWidth':any(max([0.]+penetration(t))>rear_y-front_y for t in range(len(frames))),
        },
        'sampling': [report(impact+k) for k in (0,10,30,60,90,120) if impact+k<len(frames)],
        'firstSecond': [velocity(t) for t in range(impact-5,impact+11)],
        'pressureArrivalByOriginalInfantryRank': [propagation(foot[i:i+26]) for i in range(0,len(foot),26)],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game', type=Path, default=GAME)
    parser.add_argument('--output', type=Path, default=GAME/'tmp/impact')
    args = parser.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    capture = json.loads(run_worker(args.game, RECORD))
    contacts = capture.pop('contacts')
    pressure = capture.pop('pressure')
    (args.output/'contacts.json').write_text(json.dumps({'body': contacts, 'reach': pressure}))
    raw = b''.join(base64.b64decode(b) for b in capture.pop('raw'))
    (args.output/'live.bin').write_bytes(raw)
    saved = json.dumps(capture, ensure_ascii=False, separators=(',', ':')).encode()
    archive = base64.b64encode(gzip.compress(saved, mtime=0)).decode()
    (args.output/'battle.js').write_text(f"globalThis.loadLC('march','{archive}');\n")
    metrics=measure(capture,raw,contacts,pressure)
    (args.output/'metrics.json').write_text(json.dumps(metrics,indent=2,allow_nan=False)+'\n')
    print('first physical contact',metrics['impact']['timeS'],metrics['impact']['pairs'])
    print('last free approach',metrics['impact']['lastFreeApproach'])
    for item in metrics['sampling']:
        print('time, losses, depth',item['timeS'],item['losses'],round(item['deepestRiderM'],2))

if __name__ == '__main__':
    main()
