"""Cross-check every ordered grass tile list in the English game while moving.

python tests/grass_tiles_motion.py [--game DIRECTORY]
Requires Playwright and a hardware WebGPU device. Uses two sequential launches
per map, first with ?grass=cpu and then with automatic backend selection.
"""
import argparse
import hashlib
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright
from quality import FLAGS

BASE = Path(__file__).resolve().parents[1]
SEED = 4142
RUN = """async ([map,mode])=>{
  const {field:f,graphics,state,playback}=trial(),g=f.sward,gl=f.renderer.getContext()
  const b=g.backend
  await b.pending
  if(b.mode!==mode||b.device?.adapterInfo.isFallbackAdapter)
    throw Error('Expected '+mode+', got '+b.mode+' / '+b.status)
  const frame=()=>new Promise(window.nextFrame)
  const s=map==='FC'?playback(45):state
  f.crowd.reset=true
  const path=map==='FC'?
    [[1188,687,2.32,-1.54,-.37],[250,583.6,.62,.83,-.28],[635,236,8.35,.17,-.41]]:
    [[444,224,1.65,-.15,-.25],[830,450,7.5,-1.1,-.32],[452.34,177,.65,-.12,-.46]]
  const data=[]
  const render=([x,y,h,yaw,pitch],kind)=>{
    const gpu=g.gpuLists,cpu=g.cpuLists
    f.render(s,{x,y,h,yaw,pitch},0,true,false,[1,-12],true)
    if(!g.group.visible||gl.getError()||gl.isContextLost()||b.mode!==mode)
      throw Error('Lost renderer / backend at frame '+data.length+' '+b.status)
    let instances=0
    const list=[]
    // Read exactly the active prefixes consumed by the instanced draws.
    // The full capacity of the attribute can include stale earlier tiles.
    for(const mesh of g.group.children){
      const geometry=mesh.geometry,attr=geometry.attributes.tile
      const n=geometry.instanceCount/attr.meshPerAttribute
      if(mesh.visible!==(n>0)||n>attr.count||!Number.isInteger(n))
        throw Error('Bad instance range '+n)
      if(!mesh.layers.test(f.camera.layers))throw Error('Missing layer')
      instances+=geometry.instanceCount
      list.push(n)
      for(let k=0;k<n;k++)list.push(attr.array[k*2],attr.array[k*2+1])
    }
    if(!instances)throw Error('No visible grass at frame '+data.length)
    const source=g.gpuLists>gpu?'gpu':g.cpuLists>cpu?'cpu':'cached'
    data.push({kind,instances,source,list:new Uint16Array(list)})
  }
  for(const high of [false,true]){
    graphics.high=high
    const [x,y,h,yaw,pitch]=path[0]
    for(let i=0;i<5;i++){await frame();render(path[0],'still')}
    for(let i=1;i<=28;i++){
      await frame()
      render([x+i*.079,y+i*.028,h+i*.004,yaw+i*.00095,pitch-i*.0005],'walk')
    }
    // A cut in the very same task cannot wait for the pending WGSL result.
    render(path[1],'cut')
    for(let i=1;i<=4;i++){await frame();render(path[1],'settle')}
    for(let i=0;i<8;i++){
      await frame()
      render([x,y,h,yaw+i*.76,pitch],'spin')
    }
    render(path[2],'cut')
    for(let i=0;i<8;i++){await frame();render(path[2],'settle')}
  }
  for(const row of data){
    const hash=await crypto.subtle.digest('SHA-256',row.list)
    row.sha=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
    delete row.list
  }
  return {data,jobs:b.tileJobs,vendor:b.device?.adapterInfo.vendor}
}"""


def exercise(browser, folder, scene, mode):
    errors = []
    p = browser.new_page(viewport=dict(width=960, height=540), offline=True)
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('console', lambda m: errors.append(m.text[:500]) if m.type == 'error' else None)
    p.set_default_timeout(60000)
    p.add_init_script(f"""let seed={SEED};
        Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)""")
    entry = (folder/'en.html').as_uri()+'?test'+('&grass=cpu' if mode == 'cpu' else '')
    if scene == 'FC':
        p.goto(entry+'#front')
        p.wait_for_function('trial().mode==="review" && trial().reviewTime>121.5')
        p.keyboard.press('Space')
    else:
        p.goto(entry+'&GR')
        for action in ('scenario:GR', 'pick:GR', 'historical', 'council', 'begin'):
            p.locator(f'[data-do="{action}"]').first.click()
        p.wait_for_function('trial().mode==="ready"')
    p.evaluate("""async ()=>{
      window.nextFrame=requestAnimationFrame.bind(window)
      window.requestAnimationFrame=()=>0
      await new Promise(window.nextFrame)
    }""")
    result = p.evaluate(RUN, [scene, mode])
    p.close()
    if errors:
        raise RuntimeError(errors)
    return result


def compare(scene, cpu, gpu):
    assert not cpu['jobs'] and gpu['jobs'] > 0
    stats = {}
    for i, (a, b) in enumerate(zip(cpu['data'], gpu['data'], strict=True)):
        if a['sha'] != b['sha'] or a['instances'] != b['instances'] or a['kind'] != b['kind']:
            raise AssertionError(f'{scene} frame {i} mismatch: {a} vs {b}')
        assert a['source'] != 'gpu'
        count = stats.setdefault(b['kind'], {'gpu': 0, 'cpu': 0, 'cached': 0})
        count[b['source']] += 1
    print(scene, gpu['vendor'], len(gpu['data']), 'matching frames. Minimum instances',
          min(r['instances'] for r in gpu['data']), flush=True)
    for k, v in stats.items():
        print(f"  {k:8s} WebGPU {v['gpu']:2d}   CPU {v['cpu']:2d}   cached {v['cached']:2d}")
    assert stats['walk']['gpu'] > 0 and stats['cut']['cpu'] > 0 and stats['spin']['cpu'] > 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game', type=Path, default=BASE)
    folder = parser.parse_args().game.resolve()
    digest = lambda: hashlib.sha256((folder/'battle.en.js').read_bytes()).hexdigest()
    before = digest()
    print('battle.en.js', before, flush=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
                                     args=[*FLAGS, '--disable-gpu-compositing'])
        print('Chromium', browser.version, 'offline 960x540, seed', SEED, 'Standard and High.')
        try:
            for scene in ('FC', 'GR'):
                cpu = exercise(browser, folder, scene, 'cpu')
                gpu = exercise(browser, folder, scene, 'webgpu')
                compare(scene, cpu, gpu)
        finally:
            browser.close()
    if digest() != before:
        raise RuntimeError('Bundle changed while testing')
    print('PASS. Ordered tile indices and all six band counts match the forced CPU run.')
    print('No empty grass draws, device fallback, WebGL or page errors.')


if __name__ == '__main__':
    main()
