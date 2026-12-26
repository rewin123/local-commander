"""Switch the live charge replay at contact, step, seek and inspect both deployments."""
from pathlib import Path
import argparse, shutil
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
def check(page,lang,width,out):
    log=[]
    page.on('console',lambda m:log.append(m.text[:400]) if m.type=='error' else None)
    page.on('pageerror',lambda e:log.append(str(e)[:400]))
    path=(args.game.resolve()/('ru.html' if lang=='ru' else 'index.html')).as_uri()
    page.goto(path+'?test&grass=cpu')
    page.wait_for_selector('[data-do="chargeDrill"]')
    def snap(key):
        if out:page.screenshot(path=str(out/f'{lang}-{width}-{key}.jpg'),quality=92)
    snap('menu')
    def act(key):page.locator(f'[data-do="{key}"]').first.click()
    act('chargeDrill')
    page.wait_for_function('trial().mode==="review"&&trial().reviewTime>3')
    page.keyboard.press('Space')
    seek=page.locator('#seek')
    def goto(t):
        seek.evaluate('(el,q)=>{el.value=q;el.dispatchEvent(new Event("input",{bubbles:true}))}',t)
        page.wait_for_timeout(225)
        assert abs(page.evaluate('trial().reviewTime')-t)<.001
    def state():
        return page.evaluate('''()=>{let {state:s,reviewTime:t,field:f}=trial()
        let hits=[0,0,0];for(let i=9;i<s.people.length;i+=12)if(s.people[i]>=6)hits[s.people[i]-6]++
        const strip=document.querySelector('.strip')
        return [s.units[1].stance,hits,strip.scrollWidth-strip.clientWidth,f.glStats.visible,t]}''')
    goto(7.5); snap('line'); a=state();print(lang,width,'line',a,flush=True)
    assert a[0]=='line' and a[1][0]>0 and a[2]<=1 and a[3]>0
    act('compare')
    page.wait_for_function("trial().mode==='review'&&trial().state.units[1].stance==='wall'")
    page.wait_for_timeout(350)
    b=state(); snap('wall');print(lang,width,'wall',b,flush=True)
    assert b[0]=='wall' and b[1][1]>0 and b[2]<=1 and b[3]>0 and b[4]==a[4]
    for lens in ['rank','fallen','edge','rider','soldier','sky']:
        page.locator('#lens').select_option(lens)
        goto(7.5 if lens in ('sky','rank','fallen') else 6.6)
        snap(lens)
        if lens=='rider':
            # 0.5 s after the rider's death, the camera must already be
            # clear of the rolling mount, but still above ground.
            goto(8.7)
            eye=page.evaluate('''()=>{let {state:s,field:f}=trial()
              let p=s.people,i=4*12,yaw=p[i+2]
              return [(f.view.x-p[i])*Math.cos(yaw)-(f.view.y-p[i+1])*Math.sin(yaw),f.view.h]}''')
            assert eye[0]<-.66 and .46<eye[1]<2,eye
            snap('unseated')
    page.keyboard.press('F3');page.keyboard.press('Digit2');page.wait_for_timeout(140)
    snap('debug');page.keyboard.press('F3')
    act('strike');page.wait_for_function('trial().reviewTime>6.36&&trial().reviewTime<7.5')
    page.keyboard.press('Space')
    act('compare');page.wait_for_function("trial().mode==='review'&&trial().state.units[1].stance==='line'")
    goto(7.5); assert state()[1]==a[1]
    act('summary');page.wait_for_selector('[data-do="chargeDrill"]')
    assert not log,log
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--game',type=Path,default=ROOT)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--angle',default='vulkan')
    args=parser.parse_args()
    if args.out:args.out.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        flags=['--disable-vulkan-surface','--use-angle='+args.angle,'--enable-features=Vulkan','--ignore-gpu-blocklist','--disable-dev-shm-usage']
        b=pw.chromium.launch(executable_path=shutil.which('chromium'),args=flags)
        for lang,w in [('ru',1440),('en',1024)]:
            p=b.new_page(viewport=dict(width=w,height=w*9//16),offline=True)
            p.set_default_timeout(60000)
            check(p,lang,w,args.out)
            p.close()
        b.close()
