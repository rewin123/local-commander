"""Issue orders in one normal offline Chromium tab, using only physical controls.

Run from the project with Python, Playwright and system Chromium.
Pass an optional game directory for an isolated build.
"""
import hashlib
from pathlib import Path
import shutil
import sys
from playwright.sync_api import sync_playwright, expect

project = Path(__file__).resolve().parents[1]
game = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else project
folder = project/'tmp/ux-orders/after'
folder.mkdir(exist_ok=True, parents=True)
log = []


def note(line):
    print(line, flush=True)
    log.append(line)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'), args=[
        '--disable-vulkan-surface', '--use-angle=vulkan', '--enable-features=Vulkan',
        '--ignore-gpu-blocklist', '--disable-dev-shm-usage'])
    page = browser.new_page(viewport={'width': 960, 'height': 600}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text[:400]) if m.type == 'error' else None)
    page.set_default_timeout(60000)
    note(f'Chromium {browser.version} 960x600, one offline tab, ordinary ru.html.')
    note('battle.js SHA256 '+hashlib.sha256((game/'battle.js').read_bytes()).hexdigest())
    note('Keyboard and mouse only. Assertions use the visible HUD, dispatches and replies.')
    page.goto((game/'ru.html').as_uri())
    key, down, up = page.keyboard.press, page.keyboard.down, page.keyboard.up
    mouse = page.mouse

    def button(name):
        page.locator(f'[data-do="{name}"]').first.click()

    def snap(name):
        page.screenshot(path=str(folder/(name+'.jpg')), quality=94)

    def shown(selector, text, timeout=6000):
        expect(page.locator(selector)).to_contain_text(text, timeout=timeout)

    def action(text):
        shown('#order .direct strong', text)

    def toast(text, timeout=8000):
        shown('#toast.show', text, timeout)

    def click(button='left'):
        mouse.down(button=button)
        mouse.up(button=button)

    def issue(*sequence):
        down('c')
        for k in sequence:
            key(k)

    def close(modifier='c'):
        up(modifier)
        expect(page.locator('#order')).to_be_empty()

    for name in ['scenario:FC','pick:FC','historical','council','lead:5','place:group']:
        button(name)
    # Deploy the veteran reserve next to HQ on the actual council map, within earshot.
    box = page.locator('#parchment').bounding_box()
    mouse.click(box['x']+box['width']*698/1600, box['y']+box['height']*(1200-239)/1200)
    snap('01-council')
    button('begin')
    page.wait_for_selector('[data-do="enter"]')
    button('enter')
    page.wait_for_selector('#order', state='attached')
    snap('02-line')
    note('Pharsalus, Caesar, historical roster. Moved group VI next to HQ at council.')

    issue('1','1')
    close()
    toast('Вперёд')
    snap('03-horn')
    note('T1 sent via C + 1 + 1.')
    down('Control')
    page.wait_for_selector('.rose.channel')
    # Pointer lock: a rightward mouse gesture selects the flag sector.
    mouse.move(860,310,steps=6)
    shown('.channel .petal.selected', 'Знамя')
    snap('04-rose')
    click()
    page.wait_for_selector('.rose.signal')
    key('ArrowLeft')
    shown('.signal .petal.selected', 'Удерживать')
    shown('.menu-tip', 'По плану')
    snap('05-flag')
    click()
    close('Control')
    toast('Удерживать')
    note('Ctrl + mouse sector, Left, LMB sent B3. Plan preview visible before issue.')

    issue('3','Enter')
    # The horizon falls above the veterans' helmets. Lower the reticle
    # onto a visible torso, clear of the distant skirmishers behind VI.
    mouse.move(860,326,steps=3)
    action('VI / V1')
    snap('06-gaze')
    click()
    action('За мной')
    key('Space')
    shown('.orders-list','Принять командование')
    for _ in range(3):
        key('BracketLeft')
    action('Принять командование')
    snap('07-take')
    key('Enter')
    close()
    toast('Принять командование')
    toast('Понял')
    snap('08-reply')
    note('Gaze selected VI / V1, defaults to follow. Took personal command by voice, heard reply.')

    issue('4','ArrowLeft')
    shown('.address .petal.selected','Лис')
    mouse.wheel(0,100)
    shown('.address .petal.selected','V1')
    shown('.menu-tip','Ветераны')
    snap('09-subunit')
    click()
    shown('.direct .who','Гонец')
    key('v')
    shown('.direct .who','Голос')
    for _ in range(2):
        key('BracketLeft')
    action('Вернуть командование')
    click('right')
    close()
    toast('Вернуть командование')
    toast('Понял')
    note('Officer sector + mouse wheel selected V1. V switched courier to voice. Handed back command.')

    issue('3','3','3')
    action('Стой')
    key('Enter')
    close()
    toast('Слишком далеко')
    snap('10-too-far')
    note('A distant officer could not hear. The player received a warning.')

    issue('4','Enter','Enter')
    shown('.direct .who','VI / V1')
    for _ in range(3):
        key('BracketLeft')
    action('Доложить')
    snap('11-report')
    click('right')
    close()
    toast('Гонец')
    for _ in range(3):
        key('=')
    shown('#condition','8×')
    down('c')
    shown('#condition','1×')
    snap('12-pace')
    close()
    shown('#condition','8×')
    note('8x -> 1x while the order wheel is open -> 8x after cancelling.')
    toast('с назад', 30000)
    for _ in range(3):
        key('-')
    down('Tab')
    shown('#notes','с назад')
    snap('13-dispatches')
    up('Tab')
    note('Gaze-addressed courier returned a dated report, also visible on Tab.')

    issue('4','1')
    action('Прикрыть')
    key('3')
    action('Стой')
    down('ArrowDown')
    page.wait_for_timeout(175)
    up('ArrowDown')
    key('Space')
    shown('.orders-list','Удерживать рубеж')
    action('Стой')
    snap('14-persistent')
    key('4')
    action('Удерживать рубеж')
    key('Space')
    click()
    shown('.direct','путь (1)')
    key('Backspace')
    shown('.direct','путь (0)')
    click()
    mouse.move(805,300,steps=4)
    mouse.down(button='right')
    mouse.move(885,300,steps=4)
    mouse.wheel(0,-100)
    action('28 мест')
    snap('15-front')
    mouse.up(button='right')
    close()
    toast('Гонец')
    snap('16-outbound')
    note('Stop stayed selected while aiming at terrain. Hold at point, undo, route and 28-file facing sent.')

    issue('4','2','BracketLeft')
    action('Покинуть поле')
    key('Enter')
    action('Уход с поля')
    snap('17-confirm')
    key('Backspace')
    action('Покинуть поле')
    key('Backspace')
    page.wait_for_selector('.rose.address')
    click('right')
    page.wait_for_selector('.rose.channel')
    close()
    note('Withdrawal requires confirmation. Backspace and RMB undo and return through the draft.')
    key('p')
    page.wait_for_selector('[data-do="resume"]')
    snap('18-pause')
    # Secondary checks in the same tab. No synthetic events or game hooks.
    def no_overlap(first, second):
        a,b = [page.locator(s).bounding_box() for s in (first,second)]
        assert a and b and min(a['x'], b['x'], a['y'], b['y'])>=0, (a,b)
        assert any(
            x[axis] + x[extent] <= y[axis]
            for x,y in [(a,b),(b,a)] for axis,extent in [('x','width'), ('y','height')]
        ), (a,b)

    def verify_actions():
        key('Space')
        page.wait_for_selector('.orders-list:not(.roster)')
        no_overlap('.orders-list','.direct')
        names = page.locator('.orders-list div').all_inner_texts()
        for row in names:
            shown('.orders-list .chosen', row.strip())
            action(row.lstrip('0123456789').strip())
            key('BracketRight')
        key('Space')
        return len(names)

    page.goto((game/'ru.html').as_uri())
    for name in ['scenario:GR','pick:GR','historical','council','begin','enter']:
        button(name)
    down('Control')
    page.wait_for_selector('.rose.channel')
    snap('19-ctrl-960')
    key('ArrowLeft')
    click()
    key('ArrowRight')
    shown('.roster .chosen','Вся группа')
    mouse.wheel(0,100)
    shown('.roster .chosen','L1')
    no_overlap('.roster','.rose')
    no_overlap('.rose','.menu-tip')
    snap('20-roster-960')
    click()
    key('v')
    shown('.direct .who','Голос')
    down('ArrowDown')
    page.wait_for_timeout(270)
    up('ArrowDown')
    n=verify_actions()
    assert n==21,n
    key('Space')
    key('BracketLeft')
    action('Управлять воротами')
    snap('21-gate-960')
    key('BracketLeft')
    action('Проломить ворота')
    key('Space')
    key('p')
    up('Control')
    page.wait_for_selector('[data-do="resume"]')
    expect(page.locator('#order')).to_be_empty()
    snap('22-paused-960')
    button('guide')
    shown('.guide','Backspace')
    snap('23-help-960')
    button('resume')
    issue('4','1')
    action('К рубежу')
    mouse.down(button='right')
    action('Фронт')
    key('F6')
    mouse.up(button='right')
    up('c')
    page.wait_for_selector('#image-settings:visible')
    expect(page.locator('#order')).to_be_empty()
    snap('24-focus-960')
    key('F6')
    down('Tab')
    shown('#notes','Удерживай C')
    up('Tab')
    key('p')
    page.wait_for_selector('[data-do="resume"]')
    note('Gergovia. Ctrl + wheel selected L1. All 21 voice actions on terrain reachable, including two gate orders.')
    note('P interrupted a draft. F6 cancelled a held RMB before release. Tab showed no orders sent.')

    page.set_viewport_size({'width':1280,'height':720})
    page.goto((game/'ru.html').as_uri())
    for name in ['scenario:FC','pick:FC','historical','council']:
        button(name)
    # Clear the line of sight toward the enemy archers, using two placements on the map.
    for i,x,y in [(3,210,368),(4,1090,250)]:
        button('lead:'+str(i))
        button('place:group')
        box=page.locator('#parchment').bounding_box()
        mouse.click(box['x']+box['width']*x/1600,box['y']+box['height']*(1200-y)/1200)
    button('begin')
    enter=page.locator('[data-do="enter"]')
    enter.wait_for()
    box=enter.bounding_box()
    x,y=round(box['x']+box['width']/2),round(box['y']+box['height']/2)
    enter.click()
    down('Control')
    page.wait_for_selector('.rose.channel')
    snap('25-ctrl-720')
    key('ArrowLeft')
    key('Enter')
    key('ArrowRight')
    key('BracketRight')
    shown('.roster .chosen','L1')
    no_overlap('.roster','.rose')
    snap('26-roster-720')
    key('Enter')
    shown('.direct .who','I / L1')
    close('Control')

    issue('4','1')
    mouse.move(x+116,y-10,steps=6)
    # Sweep the crosshair over the distant formation until the sword appears.
    found=False
    for spread in [0,-15,25,-40,40]:
        for step in range(15,-3,-1):
            mouse.move(x+116+spread,y-step)
            page.wait_for_timeout(65)
            if 'В атаку' in page.locator('.direct strong').inner_text():
                found=True
                break
        if found: break
    assert found,'No direct line of sight to the archers'
    key('Space')
    shown('.orders-list .chosen','В атаку')
    snap('27-enemy-720')
    key('2')
    action('Обстрел')
    key('3')
    action('Залп')
    snap('28-volley-720')
    mouse.move(x+116+spread,y+50,steps=4)
    action('Цель потеряна')
    click('right')
    toast('Сначала укажи')
    snap('29-lost-720')
    action('Цель потеряна')
    key('1')
    action('К рубежу')
    key('Space')
    click()
    mouse.down(button='right')
    action('Фронт')
    key('Backspace')
    mouse.up(button='right')
    action('К рубежу')
    shown('.direct','путь (1)')
    close()
    down('Tab')
    shown('#notes','Удерживай C')
    up('Tab')
    key('p')
    page.wait_for_selector('[data-do="resume"]')
    snap('30-paused-720')
    note('1280x720. Ctrl wheel and roster fit. Enemy sight switched to attack, fire and volley.')
    note('No volley after losing the target. Cancelling a rotation preserved the path. Neither sent on RMB release.')
    assert not errors, errors
    note('PASS. No page or console errors. Screenshots in tmp/ux-orders/after/.')
    browser.close()

(game/'checks').mkdir(exist_ok=True)
(game/'checks'/'commands.txt').write_text('\n'.join(log)+'\n', encoding='utf-8')
