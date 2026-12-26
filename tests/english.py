"""Offline EN journey. Check the actual UI, including replay reports from RU versions."""
from pathlib import Path
import shutil,re
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
dest=base/'tmp/english/screens'
dest.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--disable-vulkan-surface','--use-angle=vulkan','--enable-features=Vulkan','--ignore-gpu-blocklist','--disable-dev-shm-usage'])
 p=br.new_page(viewport=dict(width=1600,height=900),offline=True)
 p.set_default_timeout(37000)
 errors=[]
 p.on('pageerror',lambda e: errors.append(e.stack))
 p.on('console',lambda msg:errors.append(msg.text[:600]) if msg.type=='error' else None)
 def click(k):p.locator(f'[data-do="{k}"]').first.click()
 def shot(k):
  p.wait_for_timeout(175)
  stuff=p.evaluate("""()=>[document.title,document.body.innerText,...Array.from(document.querySelectorAll('option,[title],[aria-label],[alt]'),a=>[a.title,a.getAttribute('aria-label'),a.getAttribute('alt'),a.matches('option')&&a.innerText].join(' '))].join('\\n')""")
  (dest/(k+'.txt')).write_text(stuff)
  p.screenshot(path=dest/(k+'.jpg'),quality=96)
  matches=[l for l in stuff.splitlines() if re.search('[а-яё]',l.replace('Русский',''),re.I)]
  print(k, matches[:5] if matches else 'OK',flush=True)
  if matches:errors.extend(matches)
 p.goto((base/'index.html').as_uri())
 assert p.evaluate('document.documentElement.lang')=='en'
 shot('title')
 click('help');shot('help');click('close')
 p.locator('a.lang').click()
 assert p.evaluate('document.documentElement.lang')=='ru'
 assert p.url.endswith('/ru.html')
 p.locator('a.lang').click()
 assert p.url.endswith('/index.html') and p.evaluate('document.documentElement.lang')=='en'
 p.goto((base/'en.html').as_uri()+'?test')
 assert p.evaluate('document.documentElement.lang')=='en'
 for team in ['GG','FP','GR','FC']:
  click('scenario:'+('FC' if team.startswith('F') else 'GR'))
  click('pick:'+team)
  click('free');click('council');shot(team+'-roster')
  click('home');click('historical');click('council')
  p.wait_for_selector('.rank.foe')
  for i,key in enumerate(['tab:0','tab:1','tab:2','test']):
   click(key);shot(team+'-'+['plan','signals','posts','test'][i])
  if team!='FC':click('home')
 click('tab:1');click('sign:2')
 inp=p.locator('[data-sel=name]')
 inp.fill('Stand fast');inp.press('Tab')
 assert inp.input_value()=='Stand fast'
 click('save');click('home');click('restore');click('tab:1');click('sign:2')
 assert inp.input_value()=='Stand fast'
 click('begin');shot('loading');click('enter')
 p.wait_for_function('trial().state?.time>.2')
 p.keyboard.down('c');shot('choose')
 p.keyboard.press('1');p.keyboard.press('ArrowRight');shot('trumpet')
 p.keyboard.press('1');p.keyboard.up('c')
 p.wait_for_function('trial().events.some(e=>e.kind==="receipt"&&!e.team)')
 shot('first')
 p.keyboard.down('Tab');shot('orders');p.keyboard.up('Tab')
 p.keyboard.down('c');p.keyboard.press('4');p.keyboard.press('1');p.keyboard.press('Space');shot('delivery');p.keyboard.up('c')
 p.keyboard.press('F6');shot('settings');p.keyboard.press('F6')
 p.keyboard.press('p');shot('pause');click('finish');p.wait_for_selector('[data-do=review]');shot('results')
 click('review');p.wait_for_selector('#seek');shot('review')
 click('summary');click('menu');click('demo')
 p.wait_for_selector('#seek');p.keyboard.press('Space');p.keyboard.press('F3')
 p.locator('#view').select_option('sky')
 p.locator('#tracking').select_option('0')
 for key in ['command','contact','morale','officer','all']:
  p.locator('#filter').select_option(key)
  shot('demo-'+key)
 click('summary');shot('end')
 br.close()
 assert not errors,errors[:8]
