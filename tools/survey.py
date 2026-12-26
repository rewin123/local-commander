"""Generate both council landscapes from the packaged fields.
After npm ci, run python tools/survey.py with Chromium and Python Playwright.
"""
import base64
from pathlib import Path
import shutil
import subprocess
from playwright.sync_api import sync_playwright

game = Path(__file__).resolve().parents[1]
folder = game / 'tmp/ux-maps'
folder.mkdir(exist_ok=True, parents=True)
bundle = subprocess.check_output([
    'node_modules/.bin/esbuild','tools/survey.ts','--bundle','--format=iife',
    '--global-name=Survey','--target=es2022'
],cwd=game,text=True)
(folder/'field.html').write_text('<!doctype html><meta charset="utf-8"><base href="'+game.as_uri()+'/">')
report = ['Orthographic GLB survey · 2 samples per metre, MSAA 4x, 4096 PCF sun shadow',
          'before = hillshade, after = directional Kuwahara + strokes and accents from GLB silhouettes',
          'Luma @ 550px (0..255) measured from final JPEG. errorM = maximum corner error in metres']
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"),args=[
        '--disable-vulkan-surface','--use-angle=vulkan','--enable-features=Vulkan',
        '--ignore-gpu-blocklist','--disable-dev-shm-usage'])
    for side in ['F','G']:
        errors = []
        p=browser.new_page()
        p.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto((folder/'field.html').as_uri())
        p.add_script_tag(content=bundle)
        result=p.evaluate('s=>Survey.render(s)',side)
        if errors:
            raise RuntimeError(errors[0])
        result['luma550']=p.evaluate('([image,side])=>Survey.inspect(image,side)',[result['after'],side])
        for k in ['before','after']:
            data=base64.b64decode(result.pop(k).split(',')[1])
            (folder/f'{side}-{k}.jpg').write_bytes(data)
            if k=='after':
                (game/f'data/{side}-survey.jpg').write_bytes(data)
        print(side,result,flush=True)
        report.append(f'{side} {result}')
        p.close()
    browser.close()
(folder/'report.txt').write_text('\n'.join(report)+'\n')
