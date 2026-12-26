"""Exercise the grass compute selector on the real WebGL2 replay.

python tests/grass_backend.py [--require-native] [--default-flags]
Uses temporary browser contexts, the local HTML files and a loopback-only server.
On machines without a hardware WebGPU adapter the automatic CPU fallback is valid.
The device-loss check requires a real device and is explicitly skipped otherwise.
"""
import argparse
import csv
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import threading

from playwright.sync_api import sync_playwright

GAME = Path(__file__).resolve().parents[1]
FLAGS = ['--disable-vulkan-surface', '--use-angle=vulkan', '--enable-features=Vulkan',
         '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--disable-gpu-compositing']
FALLBACKS = {'cpu': 'forced', 'missing': 'unavailable', 'null': 'no-adapter',
             'reject': 'error', 'software': 'software', 'timeout': 'timeout'}
CASES = ('auto', 'http', *FALLBACKS)
# Use the shipped recording and a known fixed eye position for all paths.
POSE = [1183.2, 510, 3.4, -.12, -.68]

INIT = """(kind=>{
 let seed=4142
 Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 window.grassQA={calls:0,lostGL:0}
 document.addEventListener('webglcontextlost',()=>grassQA.lostGL++,true)
 if(kind==='auto'||kind==='http')return
 // Only replace the optional API at the browser boundary. Do not stub the
 // selector, its reported status, the WebGL renderer or the replay.
 const gpu=kind==='missing'?undefined:{requestAdapter:async()=>{
   grassQA.calls++
   if(kind==='null')return null
   if(kind==='timeout')return new Promise(()=>{})
   if(kind==='software')return {info:{isFallbackAdapter:true}}
   throw Error('Simulated adapter failure')
 }}
 Object.defineProperty(navigator,'gpu',{configurable:true,value:gpu})
})"""

SNAPSHOT = """async()=>{
 const {field:f,reviewTime,state}=trial(),g=f.sward,w=g.wear,b=g.backend
 const gl=f.renderer.getContext(),e=gl.getExtension('WEBGL_debug_renderer_info')
 const adapter=b.device?.adapterInfo
 const label=document.getElementById('grass-processor')
 let instances=0
 g.group.traverseVisible(mesh=>{if(mesh.geometry)instances+=mesh.geometry.instanceCount})
 const result={mode:b.mode,status:b.status,device:!!b.device,
   tileJobs:b.tileJobs,wearJobs:b.wearJobs,gpuLists:g.gpuLists,cpuLists:g.cpuLists,
   vendor:adapter?.vendor,architecture:adapter?.architecture,fallback:adapter?.isFallbackAdapter,
   label:label?.textContent?.trim(),reason:label?.dataset.status,
   time:state.time,reviewTime,wearTime:w.time,count:w.count,instances,
   secure:isSecureContext,api:!!navigator.gpu,webgl2:gl instanceof WebGL2RenderingContext,
   renderer:e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
   error:gl.getError(),lost:gl.isContextLost(),...grassQA}
 const hash=await crypto.subtle.digest('SHA-256',w.pixels)
 result.sha=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
 return result
}"""


class LocalFiles(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == '/favicon.ico':
            self.send_response(204)
            self.end_headers()
        else:
            super().do_GET()


def exercise(page, kind, url, references, args):
    errors = []
    page.set_default_timeout(90000)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:500]) if m.type == 'error' else None)
    page.add_init_script(INIT + '(' + json.dumps(kind) + ')')
    page.goto(url + '?test' + ('&grass=cpu' if kind == 'cpu' else '') + '#front')
    page.wait_for_function('trial().mode==="review" && trial().reviewTime>121.5')
    key = page.keyboard.press
    key('Space')
    key('h')
    initial = page.evaluate("""async ([x,y,h,yaw,pitch])=>{
      const {field,debug}=trial()
      await field.sward.backend.pending
      Object.assign(debug.cam,{x,y,h,yaw,pitch})
      return field.sward.gpuLists
    }""", POSE)
    if kind in ('auto', 'http'):
        print('Applied GPU lists before camera move', initial, flush=True)

    def seek(t):
        page.locator('#seek').evaluate("""(el,t)=>{
          el.value=String(t)
          el.dispatchEvent(new Event('input',{bubbles:true}))
        }""", t)
        page.wait_for_function("""t=>{
          const {field,state,tape}=trial()
          return state.time===t && field.sward.wear.time===tape.findLast(a=>a.t<=t+1e-8)?.t
        }""", arg=t)
        page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))')

    def check(label, t):
        a = page.evaluate(SNAPSHOT)
        print(label, json.dumps(a, ensure_ascii=False), flush=True)
        assert not errors and a['webgl2'] and not (a['lost'] or a['lostGL'] or a['error']), errors
        assert a['secure'] and a['instances'] > 0 and a['time'] == a['reviewTime'] == t
        assert a['sha'] == references[t], (label, a['sha'], references[t])
        assert a['mode'] in ('cpu', 'webgpu') and a['device'] == (a['mode'] == 'webgpu')
        assert a['label'].lower() == a['mode'] and a['reason'] == a['status']
        if kind in FALLBACKS:
            assert a['mode'] == 'cpu' and a['status'] == FALLBACKS[kind]
            assert a['calls'] == (0 if kind in ('cpu', 'missing') else 1)
            assert a['gpuLists'] == a['tileJobs'] == a['wearJobs'] == 0 and a['cpuLists'] > 0
        return a

    def shot(name):
        key('F6')
        page.locator('#grass-processor').wait_for(state='visible')
        # A transient control hint can otherwise fade between the two
        # captures even though the simulation is paused at the same instant.
        page.wait_for_function("getComputedStyle(document.getElementById('toast')).opacity==='0'")
        page.screenshot(path=args.out / (name + '.png'))
        key('F6')

    seek(6)
    if kind in ('auto', 'http'):
        # Real playback advances several 400 ms samples. Large seeks alone
        # can intentionally be served by the CPU checkpoint cache.
        page.locator('#rate').evaluate("e=>{e.value='2';e.dispatchEvent(new Event('change',{bubbles:true}))}")
        key('Space')
        page.wait_for_function('trial().reviewTime>=12.8')
        key('Space')
    seek(13)
    current = check(kind, 13)
    shot(kind)
    if kind in ('auto', 'http'):
        if current['mode'] == 'webgpu':
            assert current['status'] == 'ready' and not current.get('fallback')
            assert current['tileJobs'] > 0 and current['wearJobs'] > 0
            assert current['gpuLists'] > initial, (initial, current)
            reason = page.evaluate("""async()=>{
              const device=trial().field.sward.backend.device,lost=device.lost
              device.destroy()
              return (await lost).reason
            }""")
            page.wait_for_function("trial().field.sward.backend.mode==='cpu'", timeout=10000)
            # Keep the original pose, clock and live foot pressure for paired
            # screenshots. The replacement CPU tile list must be used first.
            page.wait_for_function('n=>trial().field.sward.cpuLists>n',
                                   arg=current['cpuLists'], timeout=10000)
            recovered = check(kind + '-lost-' + reason, 13)
            assert recovered['status'] == 'lost' and not recovered['device']
            assert recovered['cpuLists'] > current['cpuLists']
            assert recovered['instances'] == current['instances']
            shot(kind + '-lost')
            seek(30)
            assert check(kind + '-forward', 30)['mode'] == 'cpu'
            seek(13)
            assert check(kind + '-rewind', 13)['mode'] == 'cpu'
        else:
            assert current['status'] in {'no-adapter', 'unavailable', 'software', 'timeout', 'error'}
            print('SKIP explicit device loss · no native adapter selected')
            assert not args.require_native, current
    assert not errors, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game', type=Path, default=GAME)
    parser.add_argument('--out', type=Path, default=GAME / 'tmp/grassBackend/screens')
    parser.add_argument('--entry', choices=['en.html', 'index.html', 'ru.html'])
    parser.add_argument('--cases', nargs='+', choices=CASES, default=CASES)
    parser.add_argument('--require-native', action='store_true')
    parser.add_argument('--default-flags', action='store_true')
    args = parser.parse_args()
    args.game = args.game.resolve()
    args.out.mkdir(exist_ok=True, parents=True)
    with (GAME / 'tests/meadow-wear.csv').open() as source:
        references = {int(row['time']): row['sha256'] for row in csv.DictReader(source)
                      if row['name'] == 'horses'}
    flags = [] if args.default_flags else FLAGS
    print('Chromium flags', *flags, flush=True)
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(LocalFiles, directory=str(args.game))) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=flags)
                try:
                    print('Chromium', browser.version, flush=True)
                    for kind in args.cases:
                        entry = args.entry or ('index.html' if kind == 'http' else 'en.html')
                        bundle = args.game / ('battle.js' if entry == 'ru.html' else 'battle.en.js')
                        sha = hashlib.sha256(bundle.read_bytes()).hexdigest()
                        base = (f'http://127.0.0.1:{server.server_port}/{entry}' if kind == 'http'
                                else (args.game / entry).as_uri())
                        print(kind, base.split(':')[0], entry, sha, flush=True)
                        page = browser.new_page(viewport=dict(width=1280, height=720), offline=kind != 'http')
                        try:
                            exercise(page, kind, base, references, args)
                        finally:
                            page.close()
                        assert sha == hashlib.sha256(bundle.read_bytes()).hexdigest()
                finally:
                    browser.close()
        finally:
            server.shutdown()
    print('PASS', ', '.join(args.cases), flush=True)


if __name__ == '__main__':
    main()
