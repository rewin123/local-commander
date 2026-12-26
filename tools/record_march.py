"""Record a two-regiment drill for #march using the game's own WebGL worker.

Run with Playwright, system Chromium and node_modules. Use --game to
capture another checkout with exactly the same terrain and exercise.
"""
import argparse
import base64
import gzip
import json
from pathlib import Path
import shutil
import subprocess

from playwright.sync_api import sync_playwright


DRILL = r"""
import {setup, Terrain, actions} from './src/plan.ts'
import {Battle} from './src/sim.ts'
import {Soldiers} from './src/soldiers.ts'
import {Tape} from './src/tape.ts'

const start=20, wheel=120, halt=300, end=540, dt=.1, angle=112*Math.PI/180

// An unopposed drill would otherwise end in victory after just one tick.
class Drill extends Battle {
  end(result){
    if(result!=='victory')throw Error('Unexpected outcome: '+result)
  }
}

function exercise(grid,capture){
  const plan=setup('FC',{L:1,E:1},grid?{}:{L:1})
  Object.assign(plan.groups[0],grid?{x:525,y:335}:{x:250,y:180})
  Object.assign(plan.groups[2],grid?{x:590,y:335}:{x:950,y:180})
  // With no grid supplied the test uses independent, flat lanes. Keep the
  // opposing regiment at the far end for that regular Battle.step run.
  const bytes=grid&&(Uint8Array.fromBase64?.(grid)??Uint8Array.from(atob(grid),c=>c.charCodeAt(0)))
  const land=new Terrain(1600,new Int16Array(bytes?bytes.buffer:801*601))
  const battle=grid?new Drill(plan,land):new Battle(plan,land)
  const gpu=new Soldiers(battle.s,battle.land),units=battle.team(0)
  battle.threat=side=>gpu.threat(battle.s,side)
  battle.soldiers=s=>gpu.step(s)
  for(const u of units)battle.act(u,'take')
  const writer=new Tape(),tape=[]
  for(let t=0;t<=end;t++){
    if(t)battle.step()
    if(battle.tick!==t||battle.s.result)throw Error('Unexpected battle end')
    if(t===start||t===wheel||t===halt){
      for(const u of units){
        if(t===halt)battle.act(u,'stop')
        else{
          const a=t===start?0:angle
          const at={x:u.x+180*Math.sin(a),y:u.y+180*Math.cos(a)}
          battle.act(u,'run',{via:'voice',to:[u.id],at})
        }
      }
      battle.note('order',actions[t===halt?'stop':'run']+'!',0,units[0],true,'order')
      battle.snap()
    }
    capture?.(gpu)
    if(t%4===0)tape.push(writer.sample(battle.t,gpu.people,battle.s))
  }
  return {plan,battle,gpu,units,tape}
}
self.onmessage=e=>{
  try{self.postMessage(run(e.data))}catch(err){self.postMessage({error:err.stack||String(err)})}
}
"""

RECORD = r"""
function run(grid){
  const {plan,battle,tape}=exercise(grid)
  for(const sample of tape){
    sample.data=sample.data.toBase64?.()??btoa(String.fromCharCode(...sample.data))
    if(sample.tracks)sample.tracks=Array.from(sample.tracks)
  }
  // The test runs for another 16 s to check the settled formation.
  return JSON.stringify({plan,version:1,tape:tape.filter(r=>r.t<=38),
    events:battle.events.filter(e=>e.time<=38),frames:battle.record.filter(s=>s.time<=38)})
}
"""

LAUNCH = """([source,grid])=>new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
  const worker=new Worker(url)
  worker.onerror=e=>reject(Error(e.message))
  worker.onmessage=({data})=>{
    worker.terminate()
    URL.revokeObjectURL(url)
    if(data.error)reject(Error(data.error))
    else resolve(data)
  }
  worker.postMessage(grid)
})"""


def run_worker(game: Path, task: str, *, flat: bool = False):
    """Bundle the current TS sources and run the drill in a real WebGL worker."""
    grid = None if flat else (game / 'data/FZ.js').read_text().split("'")[3]
    source = subprocess.run(
        ['node_modules/.bin/esbuild', '--bundle', '--format=iife', '--loader=ts',
         '--platform=browser', '--target=es2022'], input=DRILL + task, cwd=game,
        text=True, stdout=subprocess.PIPE, check=True).stdout
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
            '--use-angle=gl', '--use-gl=angle', '--ignore-gpu-blocklist',
            '--disable-vulkan-surface', '--disable-dev-shm-usage'])
        try:
            return browser.new_page().evaluate(LAUNCH, [source, grid])
        finally:
            browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    output = args.output or args.game / 'data/march.js'
    saved = run_worker(args.game, RECORD)
    archive = json.loads(saved)
    for frame in archive['frames']:
        if frame['time'] in (0, 2, 5, 10, 12, 14, 16, 18, 20, 25, 30, 34, 54):
            print(frame['time'], [(u['type'], round(u['x'], 1), round(u['y'], 1),
                                    round(u['angle'], 2)) for u in frame['units']])
    data = base64.b64encode(gzip.compress(saved.encode(), mtime=0)).decode()
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text(f"globalThis.loadLC('march','{data}');\n")
    print(output, output.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
