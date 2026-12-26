"""Council, audio previews and live order wheel, driven by public controls.

Run python tests/calls.py after building battle.js. Needs Playwright and
system Chromium. Screenshots go to tmp/ux-maps/calls or tmp/english/calls
with --en. Each side uses a new non-persistent browser context. No changes to the game or saved plans.
"""
import argparse
import hashlib
from pathlib import Path
import shutil

from playwright.sync_api import sync_playwright

GAME = Path(__file__).resolve().parents[1]
OUT = GAME / 'tmp/ux-maps/calls'
SIZES = [(1920, 1080), (960, 600)]
PATTERNS = ['Длинный', 'Два коротких', 'Короткий и длинный', 'Три коротких',
            'Поднять', 'Два наклона', 'Два взмаха']
DURATIONS = [[1.2], [.35, .35], [.35, 1.2], [.35, .35, .35]]
CUSTOM = {1: 'Атака справа', 5: 'На дальний гребень'}
MEDIA = ['Труба','Знамя']
FLAGS = ['Обход','Смена линий','Удерживать']
EN = False
ISSUES = []
AUDIT = r'''()=>{
  // The return link identifies the other language by its native name.
  const link=document.querySelector('a.lang[hreflang="ru"][href="ru.html"]')
  const visible=document.body.innerText
  const text=[document.title,link?visible.replace(link.innerText,''):visible]
  const labels='[title],[placeholder],[aria-label],[data-rank],input,option'
  for(const el of document.querySelectorAll(labels)){
    for(const key of ['title','placeholder','aria-label','data-rank'])text.push(el.getAttribute(key))
    if(el.tagName==='INPUT')text.push(el.value)
    if(el.tagName==='OPTION')text.push(el.textContent)
  }
  return [...new Set(text.filter(Boolean).flatMap(s=>s.split('\n')).filter(s=>/[а-яё]/i.test(s)))]
}'''

# Observe the actual scheduled sources and tap a parallel, unsounded analyser.
# Do not count the looping council ambience as a successful horn preview.
AUDIO = """(() => {
  const start = AudioBufferSourceNode.prototype.start
  window.taps = []
  AudioBufferSourceNode.prototype.start = function(...args) {
    start.apply(this,args)
    if(this.loop) return
    const a=this.context.createAnalyser(), samples=new Float32Array(512)
    this.connect(a)
    const rec={state:this.context.state,when:args[0],length:args[2],peak:0,done:false}
    window.taps.push(rec)
    const timer=setInterval(()=>{
      a.getFloatTimeDomainData(samples)
      rec.peak=Math.max(rec.peak,...samples)
    },25)
    this.addEventListener('ended',()=>{
      clearInterval(timer)
      this.disconnect(a)
      rec.done=true
    },{once:true})
  }
})()"""

# The council side pane intentionally scrolls vertically. Only check fixed
# controls for viewport clipping, and actual text boxes for overflow.
LAYOUT = """battle => {
  const all=s=>Array.from(document.querySelectorAll(s))
  const rect=e=>e.getBoundingClientRect()
  const bad=[]
  if(document.documentElement.scrollWidth>innerWidth+1) bad.push('page scroll')
  const fixed=battle?'#order .petal,#order .disk,#order .prompt':
    '.board,.landmark,.plan nav,.bottom button'
  for(const el of all(fixed)){
    const r=rect(el)
    if(!r.width||!r.height||r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)
      bad.push('outside: '+el.className)
  }
  for(const el of all('#pane,.call-bank button,#order .petal,#order .prompt')){
    if(el.scrollWidth>el.offsetWidth+1) bad.push('horizontal overflow: '+el.innerText)
    if(el.id!=='pane'&&el.scrollHeight>el.offsetHeight+1) bad.push('vertical overflow: '+el.innerText)
  }
  if(battle){
    const tip=rect(document.querySelector('#order .prompt'))
    if(all('#order .petal').some(el=>rect(el).bottom>tip.top)) bad.push('tip overlap')
  }else{
    if(all('.pin').length) bad.push('unexpected post pins')
    if(!all('.rank.own').length||!all('.rank.foe').length) bad.push('missing armies')
    if(all('.hq').length!==2) bad.push('missing headquarters')
    const route=document.querySelector('svg.route > g > path')
    for(const label of all('.landmark')){
      const r=rect(label)
      for(const token of all('.coin,.hq')){
        const t=rect(token)
        if(Math.min(t.right,r.right)-Math.max(t.left,r.left)>1 &&
           Math.min(t.bottom,r.bottom)-Math.max(t.top,r.top)>1)
          bad.push('marker over '+label.textContent)
      }
      if(!route) continue
      const length=route.getTotalLength(),matrix=route.getScreenCTM()
      for(let i=0;i<=length;i+=2){
        const p=route.getPointAtLength(i).matrixTransform(matrix)
        if(p.x>r.left&&p.x<r.right&&p.y>r.top&&p.y<r.bottom){
          bad.push('route over '+label.textContent)
          break
        }
      }
    }
  }
  return bad
}"""


def click(page, key):
    page.locator(f'[data-do="{key}"]').first.click()


def audit(page,name):
    if EN:
        for msg in page.evaluate(AUDIT):
            issue=(name,'Cyrillic',msg)
            if issue not in ISSUES:
                print('ISSUE', issue)
                ISSUES.append(issue)


def capture(page, name, battle=False):
    if not battle:
        page.mouse.move(2, 2)
        page.wait_for_selector('.rank.foe')
        page.locator('#parchment img').evaluate('el=>el.decode()')
    page.evaluate('document.fonts.ready.then(()=>true)')
    page.evaluate('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))')
    width = page.viewport_size['width']
    page.screenshot(path=OUT / f'{name}-{width}.jpg', quality=95)
    problems = page.evaluate(LAYOUT, battle)
    audit(page,name)
    if problems:
        print('ISSUE',name,width,problems)
        ISSUES.append((name,width,problems))


def previews(page, side):
    for i, expected in enumerate(DURATIONS):
        click(page, f'sign:{i}')
        page.evaluate('window.taps.length=0')
        click(page, 'hear')
        page.wait_for_function('n=>taps.length>=n&&taps.every(t=>t.done)',
                               arg=len(expected), timeout=10000)
        taps = page.evaluate('window.taps')
        assert [t['length'] for t in taps] == expected, taps
        for t in taps:
            assert t['state']=='running' and t['peak']>.001, taps
        for a,b in zip(taps,taps[1:]):
            assert abs(b['when']-a['when']-a['length']-.25)<.001, taps
        print(side, PATTERNS[i], expected, 'peaks', [round(t['peak'],3) for t in taps])


def rehearsal(page, side):
    names = page.locator('.call-bank button span').all_inner_texts()
    assert len(names)==7 and all(names), names
    print(side, 'council', names)
    click(page, 'test')
    opts = page.locator('[data-sel=try] option').all_inner_texts()
    expected = [MEDIA[int(i>=4)]+' · '+name+' · '+PATTERNS[i]
                for i,name in enumerate(names)]
    audit(page,side+'-rehearsal')
    assert opts==expected, opts
    click(page, 'tab:1')
    return names


def wheel(page, side, names):
    click(page, 'begin')
    page.wait_for_selector('[data-do=enter]', timeout=65000)
    audit(page,side+'-briefing')
    click(page, 'enter')
    page.wait_for_function('trial().mode==="playing"&&trial().state.time>0')
    for w,h in reversed(SIZES):
        page.set_viewport_size(dict(width=w,height=h))
        for key,label in [('1','trumpet'),('2','flag'),('4','rider')]:
            page.keyboard.down('c')
            try:
                if key=='1':
                    page.wait_for_selector('#order .channel')
                    capture(page, side+'-C', True)
                page.keyboard.press(key)
                if key!='4':
                    page.wait_for_selector('#order .signal')
                    which = slice(0,4) if key=='1' else slice(4,7)
                    assert page.locator('#order .petal span').all_inner_texts()==names[which]
                    assert page.locator('#order .petal em').all_inner_texts()==PATTERNS[which]
                else:
                    page.wait_for_selector('#order .address')
                capture(page, side+'-'+label, True)
            finally:
                page.keyboard.up('c')
            page.wait_for_selector('#order .rose', state='detached')
        if EN and w==960:
            page.keyboard.down('Tab')
            try:
                page.wait_for_selector('#notes')
                audit(page,side+'-dispatches')
                page.screenshot(path=OUT/(side+'-dispatches.jpg'),quality=92)
            finally:
                page.keyboard.up('Tab')
        print(side,w,h,'C, trumpet, flag, rider OK')


def isolated_posts(page):
    # All banners go with the cavalry. This failure message originates in
    # the simulation, unlike the council's static copy.
    click(page,'tab:2')
    page.wait_for_selector('.rank.foe')
    for post in range(3):
        page.locator(f'#pane [data-do="post:{post}"]').click()
        page.locator('[data-sel=post]').select_option('2')
    audit(page,'FC-posts')
    for key in ['tab:1','sign:4','test']:
        click(page,key)
    message=page.locator('#pane p').last.inner_text()
    print('FC disconnected posts',message)
    page.mouse.move(2,2)
    page.locator('[data-do=begin]').evaluate('el=>Promise.all(el.getAnimations().map(anim=>anim.finished)).then(()=>true)')
    page.screenshot(path=OUT/'FC-no-posts.jpg',quality=95)
    audit(page,'FC-disconnected')
    assert '..' not in message and 'retinue' in message
    click(page,'home')


def check(page, side):
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script(AUDIO)
    page.goto((GAME/('en.html' if EN else 'ru.html')).as_uri()+'?test')
    audit(page,side+'-title')
    scenario='FC' if side.startswith('F') else 'GR'
    for k in ['scenario:'+scenario,'pick:'+side,'historical','council']:
        click(page,k)
    if EN and side=='FC':
        isolated_posts(page)
        for k in ['scenario:FC','pick:FC','historical','council']:
            click(page,k)
    for w,h in SIZES:
        page.set_viewport_size(dict(width=w,height=h))
        for code,tab in enumerate(['plan','signals']):
            click(page,f'tab:{code}')
            capture(page,side+'-'+tab)
        print(side,w,h,'council OK')
    names=rehearsal(page,side)
    if side in ['FP','GG']:
        assert names[4:]==FLAGS, names
        previews(page,side)
        for i,title in CUSTOM.items():
            click(page,f'sign:{i}')
            page.locator('[data-sel=all]').select_option('hold')
            field=page.locator('[data-sel=name]')
            field.fill(title)
            field.press('Tab')
        names=rehearsal(page,side)
        assert all(names[i]==title for i,title in CUSTOM.items())
        capture(page,side+'-custom')
    wheel(page,side,names)
    assert not errors,errors


def main():
    global EN, OUT, MEDIA, FLAGS, PATTERNS, CUSTOM
    parser=argparse.ArgumentParser(description=__doc__)
    sides=['FC','GR','FP','GG']
    parser.add_argument('--side',choices=sides,help='only run one side')
    parser.add_argument('--en',action='store_true',help='check English build and detect untranslated labels')
    args=parser.parse_args()
    EN=args.en
    if EN:
        OUT=GAME/'tmp/english/calls'
        MEDIA=['Trumpet','Banner']
        FLAGS=['Flank','Relieve the line','Hold']
        PATTERNS=['Long','Two short','Short then long','Three short','Raise','Tilt twice','Wave twice']
        CUSTOM={1:'Attack the right',5:'To the far ridge'}
    OUT.mkdir(parents=True,exist_ok=True)
    bundle=GAME/('battle.en.js' if EN else 'battle.js')
    print(bundle.name,hashlib.sha256(bundle.read_bytes()).hexdigest())
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'),args=[
            '--disable-vulkan-surface','--use-angle=vulkan','--enable-features=Vulkan',
            '--ignore-gpu-blocklist','--disable-dev-shm-usage'])
        print('Chromium',browser.version)
        for side in ([args.side] if args.side else sides):
            ctx=browser.new_context(viewport=dict(width=1920,height=1080))
            try:
                check(ctx.new_page(),side)
            finally:
                ctx.close()
        browser.close()
    assert not ISSUES, ISSUES
    print('PASS')


if __name__=='__main__':
    main()
