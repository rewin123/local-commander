"""Offline water quality check on a built game. No changes to the game or player profile.

python tests/water_motion.py [--game DIR] [--frames DIR]
Requires Playwright and system Chromium. Cameras and timestamps are supplied to
the field renderer after pausing a real battle. No game state is advanced.
"""
import argparse
import base64
from pathlib import Path
import shutil
import statistics
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--game', type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument('--frames', type=Path)
args = parser.parse_args()
if args.frames:
    args.frames.mkdir(exist_ok=True, parents=True)

setup = """()=>{
 const {field:f,graphics:g,state:s}=trial()
 const gl=f.renderer.getContext(),river=f.river
 const meadow=f.sward.group,draw=f.renderer.render,full=meadow.children.map(m=>m.geometry)
 let last,bands=[],suppress=false
 f.renderer.render=function(scene,cam){
  if(scene!==f.world||cam!==river.camera)return draw.call(this,scene,cam)
  const visible=meadow.visible
  if(suppress)meadow.visible=false
  if(meadow.visible)bands=meadow.children.filter(m=>m.visible).map(m=>m.material.defines.STEP)
  try{return draw.call(this,scene,cam)}
  finally{meadow.visible=visible}
 }
  window.quality=profile=>{
  g.ultra=profile==='ultra'
  g.high=profile!=='standard'
  f.resize()
  last=null
 }
 window.sample=([pose,t,fp,record,holdout])=>{
  bands=[]
  suppress=holdout
  // Force a fresh mirror at the identical timestamp for the control image.
  if(holdout)river.lastTime=-1
  const [x,y,h,pitch,yaw]=pose,passes=river.passes
  f.render({...s,time:t},{x,y,h,pitch,yaw},0,!fp,fp,[1,-12],true)
  const w=gl.drawingBufferWidth,H=gl.drawingBufferHeight
  const pixels=new Uint8Array(4*w*H)
  gl.readPixels(0,0,w,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
  const error=gl.getError();if(error||gl.isContextLost())throw Error('WebGL failure '+error)
  if(meadow.children.some((m,i)=>m.geometry!==full[i]))throw Error('Simplified foliage leaked into main camera')
  let delta=0,large=0,n=0,changed=0
  if(holdout)for(let i=0;i<pixels.length;i+=4){
   const diff=Math.abs(last[i]-pixels[i])+Math.abs(last[i+1]-pixels[i+1])+Math.abs(last[i+2]-pixels[i+2])
   changed+=Number(diff>12)
  }
  // The lower central strip contains only water in the downstream view.
  if(last)for(let y=0;y<H*.44;y++)for(let x=Math.floor(w*.28);x<w*.72;x++){
   const i=(y*w+x)*4
   for(let c=0;c<3;c++){
    const d=Math.abs(last[i+c]-pixels[i+c])
    delta+=d;large+=Number(d>92);n++
   }
  }
  last=pixels
  return {bands,changed,delta:n?delta/n:0,large:n?large/n:0,mirror:river.passes-passes,
   width:river.screen.width,frame:record?f.canvas.toDataURL('image/png').split(',')[1]:null}
 }
}"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
        '--disable-vulkan-surface', '--use-angle=vulkan', '--enable-features=Vulkan',
        '--ignore-gpu-blocklist', '--disable-dev-shm-usage'])
    page = browser.new_page(offline=True, viewport={'width': 1152, 'height': 648})
    errors = []
    page.on('pageerror', lambda e: errors.append(e.stack))
    page.on('console', lambda m: (print(m.text[:1800]),errors.append(m.text[:900])) if m.type == 'error' else None)
    page.set_default_timeout(65000)
    page.goto((args.game.resolve()/'index.html').as_uri()+'?test&grass=cpu')
    for key in ['scenario:FC','pick:FC','historical','council','begin','enter']:
        page.locator('[data-do="'+key+'"]').first.click()
    page.wait_for_function('trial().mode==="playing"')
    page.keyboard.press('p')
    page.wait_for_function('trial().mode==="pause"')
    page.evaluate(setup)
    print('Chromium', browser.version, '1152x648, Pharsalus, same eye position, 1/60 s steps')

    def frame(name, pose, t=3., fp=False, mirror=1, holdout=False):
        save = bool(args.frames and name)
        row = page.evaluate('a=>sample(a)', [pose,t,fp,save,holdout])
        png = row.pop('frame')
        if save:
            (args.frames/(profile+'-'+name+'.png')).write_bytes(base64.b64decode(png))
        assert not errors, errors[:2]
        assert row['mirror'] == mirror and row['width'] == (512 if profile=='standard' else 1024), row
        return row

    for profile in ['standard','high','ultra','standard']:
        page.evaluate('q=>quality(q)',profile)
        eye = [250,590,1.65,-.42,1.43]
        frame('eye',eye)
        static = frame('',eye,mirror=0)
        assert not static['delta'],static
        series = [frame('eye-%02d'%i if i<3 else '',eye,3+i/60) for i in range(1,10)]
        values = [r['delta'] for r in series]
        tail = max(r['large'] for r in series)
        print('%s median %.3f, max %.3f / 255, max channels changing >92 levels %.4f%%' %
              (profile,statistics.median(values),max(values),100*tail),flush=True)
        assert min(values)>.02 and max(values)<8 and tail<.015,series
        for name,pose in [('low',[250,590,.55,-.12,1.43]), ('bank-low',[251,587.8,.77,-.32,1.56])]:
            with_grass = frame(name,pose)
            without = frame(name+'-no-reflected-grass',pose,holdout=True)
            assert set(with_grass['bands']) == {1,2,4} and not without['bands'], (with_grass,without)
            assert without['changed'] > 1200, without
            print(name,'pixels changed by reflected grass:',without['changed'],flush=True)
        frame('pov',[250,590,1.62,-.13,1.45],fp=True)
        frame('wide',[465,599,1.63,-.23,-1.42])
        frame('bank',[251,594,1.65,-.56,2.95])
        frame('glitter',[255,590,1.58,-.65,-2.14])
        frame('aerial',[250,590,20,-1.57,0])
        frame('far',[250,590,100,-1.57,0],mirror=0)
    browser.close()
    print('PASS')
