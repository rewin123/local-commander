"""Compare the F6 presets in the same paused #front frame.

Run with Python, Playwright and system Chromium after building the game.
An isolated build can be passed via --game DIR. Its report goes to DIR/checks.
"""
import argparse
import hashlib
import math
from pathlib import Path
import shutil
import statistics
from playwright.sync_api import sync_playwright

PRESETS = {'full': 'Все', 'fast': 'Быстрее', 'off': 'Без эффектов'}
FLAGS = ['--disable-vulkan-surface', '--use-angle=vulkan', '--enable-features=Vulkan',
         '--ignore-gpu-blocklist', '--disable-dev-shm-usage']
# Keep the timer queries out of the cadence samples. Issue queries around the
# game's own Field.render and poll asynchronously in later browser frames.
GPU_SAMPLE = """async n => {
    const {field} = trial(), gl = field.renderer.getContext()
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    if (!ext) return null
    const render = field.render, pending = [], times = []
    gl.getParameter(ext.GPU_DISJOINT_EXT)
    field.render = function(...args) {
        if (times.length+pending.length >= n) return render.apply(this,args)
        const q = gl.createQuery()
        gl.beginQuery(ext.TIME_ELAPSED_EXT,q)
        try { return render.apply(this,args) }
        finally { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(q) }
    }
    try {
        for(let i=0; i<n+120 && times.length<n; i++) {
            await new Promise(requestAnimationFrame)
            while(pending.length && gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)) {
                const q = pending.shift()
                times.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6)
                gl.deleteQuery(q)
            }
            if(gl.getParameter(ext.GPU_DISJOINT_EXT)) throw Error('Disjoint GPU clock')
        }
        if(times.length!==n || times.some(t=>!(t>0))) throw Error('Invalid GPU timing')
        return times
    } finally {
        field.render = render
        for(const q of pending) gl.deleteQuery(q)
    }
}"""
CADENCE = """async n => {
    for(let i=0;i<24;i++) await new Promise(requestAnimationFrame)
    const stamps = []
    for(let i=0;i<=n;i++) stamps.push(await new Promise(requestAnimationFrame))
    return stamps.slice(1).map((t,i)=>t-stamps[i])
}"""
STATE = """() => {
    const {field,graphics,reviewTime,state,mode,debug} = trial()
    const gl = field.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
    const {x,y,h,pitch,yaw}=field.view
    const {visible,triangles,draws}=field.glStats
    return {
        preset: graphics.value, triangles, draws,
        gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        size: [gl.drawingBufferWidth,gl.drawingBufferHeight], glError: gl.getError(),
        scene: [mode,debug.fly,reviewTime,state.time,x,y,h,pitch,yaw,visible],
    }
}"""


def quantiles(times):
    if not times:
        return 'unavailable'
    p95 = sorted(times)[math.ceil(len(times)*.95)-1]
    return f'{statistics.median(times):.3f} / {p95:.3f}'


def benchmark(folder, frames):
    bundle = (folder/'battle.js').read_bytes()
    errors = []
    report = []
    intervals = {k: [] for k in PRESETS}
    gpu_times = {k: [] for k in PRESETS}
    stats = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=FLAGS)
        p = browser.new_page(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.on('console', lambda m: errors.append(m.text[:600]) if m.type == 'error' else None)
        p.goto((folder/'ru.html').as_uri()+'?test#front')
        p.wait_for_selector('#seek', timeout=60000)
        p.keyboard.press('Space')
        p.locator('#seek').evaluate("""s=>{
            s.value='126.0'
            s.dispatchEvent(new Event('input',{bubbles:true}))
        }""")
        p.keyboard.press('h')
        p.wait_for_function('trial().field.view && trial().reviewTime===126')
        p.evaluate(CADENCE, 24)
        ref = p.evaluate(STATE)
        assert ref['scene'][:3] == ['review', True, 126] and ref['scene'][-1] > 0, ref
        assert ref['size'] == [1920, 1080] and not ref['glError'], ref
        report.extend([
            f'Chromium {browser.version} headless, {ref["gpu"]}',
            f'battle.js SHA256 {hashlib.sha256(bundle).hexdigest()}',
            'Paused #front, 1920x1080 DPR 1, hidden timeline, F6 preset buttons.',
            f'Mode, detached, seek, time, x, y, h, pitch, yaw, visible: {ref["scene"]}',
            'Forward then reverse order, 24 warm-up frames per switch.',
            'FPS = 1000 / mean requestAnimationFrame interval (display paced).',
            'GPU = separate EXT_disjoint_timer_query_webgl2 around Field.render, excludes browser compositing.',
            'Times in ms, median / p95. Paused rendering only, not a live simulation benchmark.',
        ])
        for key in [*PRESETS, *reversed(PRESETS)]:
            p.keyboard.press('F6')
            p.locator(f'[data-image="{key}"]').click()
            mask = p.locator('#image-settings [role=switch]').evaluate_all(
                """els=>els.reduce((m,e,i)=>m+(e.getAttribute('aria-checked')==='true'?(1<<i):0),0)""")
            p.locator('[data-image="close"]').click()
            assert (mask == 4095 if key == 'full' else mask == 0 if key == 'off' else 0 < mask < 4095)
            intervals[key].extend(p.evaluate(CADENCE, frames))
            gpu_times[key].extend(p.evaluate(GPU_SAMPLE, frames//2) or [])
            snap = p.evaluate(STATE)
            assert not errors, errors
            assert snap['scene'] == ref['scene'] and snap['size'] == ref['size'], snap
            assert snap['preset'] == mask and not snap['glError'], snap
            assert stats.setdefault(key, snap) == snap, snap
        browser.close()
    assert bundle == (folder/'battle.js').read_bytes(), 'Bundle changed during test'
    for k, label in PRESETS.items():
        s, dt, gpu = stats[k], intervals[k], gpu_times[k]
        report.append(f'{label} [{s["preset"]}]  {1000/statistics.mean(dt):.2f} FPS  '
                      f'rAF(n={len(dt)}) {quantiles(dt)}  GPU(n={len(gpu)}) {quantiles(gpu)}')
    if all(gpu_times.values()):
        ratio = statistics.median(gpu_times['fast']) / statistics.median(gpu_times['full'])
        report.append(f'Быстрее vs Все, median GPU time change {(ratio-1)*100:+.1f}%')
    report.append('No console, page or WebGL errors.')
    return '\n'.join(report)+'\n'


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--frames', type=int, default=120)
    args = parser.parse_args()
    if args.frames < 4:
        parser.error('need at least 4 frames')
    folder = args.game.resolve()
    result = benchmark(folder, args.frames)
    (folder/'checks').mkdir(exist_ok=True)
    (folder/'checks'/'quality.txt').write_text(result, encoding='utf-8')
    print(result, end='')
