"""Check council saves across both entry pages. Run with Python Playwright
and Chromium after building the game. Uses a fresh, disposable context.
"""
import base64
import json
from pathlib import Path
import shutil
import zlib

from playwright.sync_api import sync_playwright

GAME = Path(__file__).resolve().parents[1]
LABELS = {
    'ru': ['Вперёд', 'Натиск', 'Отбой', 'Сбор', 'Обход', 'Смена линий', 'Удерживать'],
    'en': ['Advance', 'Charge', 'Recall', 'Rally', 'Flank', 'Relieve the line', 'Hold'],
}
KEY = 'lc-FC0'


def old_plan():
    # The plan is the first object in the original Russian recording.
    # Read just the header, without expanding the soldier tape.
    with (GAME/'data/demo.js').open(encoding='ascii') as f:
        encoded = f.read(16384).split("'")[3]
    prefix = zlib.decompressobj(31).decompress(base64.b64decode(encoded[:8192]))
    plan, _ = json.JSONDecoder().raw_decode(prefix.decode('utf-8').split('"plan":', 1)[1])
    assert plan['side'] == 'FC' and plan['calls'][4:] == ['Клещи', 'Смена', 'Стой']
    return plan


def button(page, key):
    page.locator(f'[data-do="{key}"]').first.click()


def stored(page):
    return page.evaluate('key => JSON.parse(localStorage.getItem(key))', KEY)


def restore(page, language, plan, custom):
    if page.locator('html').get_attribute('lang') != language:
        page.locator(f'a.lang[hreflang="{language}"]').click()
        page.wait_for_selector(f'html[lang="{language}"]', state='attached')
    assert stored(page) == plan
    button(page, 'restore')
    button(page, 'tab:1')
    page.wait_for_selector('.rank.foe')
    expected = [custom.get(i, name) for i, name in enumerate(LABELS[language])]
    assert page.locator('.call-bank button span').all_inner_texts() == expected
    for i, name in custom.items():
        button(page, f'sign:{i}')
        assert page.locator('[data-sel=name]').input_value() == name
    button(page, 'test')
    choices = page.locator('[data-sel=try] option').all_inner_texts()
    assert [s.split(' · ')[1] for s in choices] == expected
    button(page, 'save')
    # Compare every field, including untranslated action IDs, relay indices,
    # roster codes, per-unit overrides and the original default calls.
    assert stored(page) == plan
    print(language, 'OK', expected)


def check(page):
    page.goto((GAME/'index.html').as_uri())
    original = old_plan()
    page.evaluate('([k,p]) => localStorage.setItem(k, JSON.stringify(p))', [KEY, original])
    page.reload()
    restore(page, 'ru', original, {})
    button(page, 'home')
    restore(page, 'en', original, {})
    button(page, 'home')
    restore(page, 'ru', original, {})

    names = {}
    for language, edits in [('en', {0:'Лис', 4:'Штаб', 5:'Fox at dawn'}),
                            ('ru', {1:'Лис & Штаб', 3:'Shield <West>'})]:
        button(page, 'tab:1')
        for index, name in edits.items():
            button(page, f'sign:{index}')
            field = page.locator('[data-sel=name]')
            field.fill(name)
            field.press('Tab')
            names[index] = name
        page.locator('[data-sel="part:0"]').select_option('wall')
        button(page, 'save')
        plan = stored(page)
        assert plan['unitSigns']['0.0'][index] == 'wall'
        assert plan['calls'] == [names.get(i, v) for i,v in enumerate(original['calls'])]
        button(page, 'home')
        restore(page, language, plan, names)
    print('PASS Russian archive, RU → EN and EN → RU, including technical keys')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
        context = browser.new_context(offline=True, viewport={'width':1280,'height':800})
        try:
            check(context.new_page())
        finally:
            context.close()
            browser.close()
