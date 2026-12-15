"""Check production navigation and the actual single HTML file across engines.

Install Python Playwright and its Firefox and WebKit engines. No injected test
application state, browser policy changes, external map data, or GPU requirements.
"""
from argparse import ArgumentParser
import os
import re
from pathlib import Path

from playwright.sync_api import sync_playwright

HTML = Path(__file__).resolve().parents[2] / 'portable' / 'Roadframe.html'
READY = """document.getElementById('boot').hasAttribute('data-ready')
    && document.querySelector('[data-field=loadedTiles]')?.textContent==='9'"""


def check(engine, url, offline, pictures):
    name = engine.name
    browser = engine.launch(executable_path=os.getenv(name.upper() + '_PATH'))
    try:
        size = {'width': 393, 'height': 780} if name == 'webkit' else {'width': 900, 'height': 540}
        context = browser.new_context(viewport=size, has_touch=True, locale='zh-CN',
                                      is_mobile=name == 'webkit', offline=offline and name != 'webkit')
        page = context.new_page()
        page.set_default_timeout(150000)
        page.add_init_script(path=Path(__file__).with_name('webgl-resources.js'))
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: errors.append(m.text) if m.type == 'error'
                and not m.text.startswith('Failed to load resource') else None)
        if offline:
            # On WebKit even a local, script-free file fails to navigate with
            # context.offline. Reject all network URLs and allow file/blob/data.
            def block_network(route):
                if route.request.url != 'https://tiles.openfreemap.org/planet':
                    errors.append('Unexpected network asset: ' + route.request.resource_type)
                route.abort('internetdisconnected')
            context.route(re.compile('^https?://'), block_network)
        else:
            page.route('https://tiles.openfreemap.org/**', lambda route: route.fulfill(json={'tiles': []}))

        def action(label):
            return page.locator('[data-action=' + label + ']').first

        def field(key):
            return page.locator('[data-field=' + key + ']').first.text_content()

        source = 'portable' if offline else 'http'
        page.goto(HTML.as_uri() if offline else url, wait_until='domcontentloaded')
        page.wait_for_function(READY)
        page.wait_for_function("getComputedStyle(document.getElementById('boot')).visibility==='hidden'")
        page.evaluate('document.fonts.ready')
        flat = page.locator('#ui.rf-flat').count() > 0
        print(name, browser.version, source, 'Canvas' if flat else 'WebGL 2', field('district'), flush=True)
        assert field('district') in ('涩谷', 'Shibuya')
        if not flat:
            page.wait_for_function("+document.querySelector('[data-field=drawCalls]').textContent>0")
            # Shader/link status and positive draw counts alone cannot detect
            # a black frame caused by a non-finite HDR value before tone mapping.
            page.evaluate("graphicsProbe.capture('street')")
            page.wait_for_function("!!graphicsProbe.images.street")
            lit = page.evaluate("""()=>{
                const pixels = graphicsProbe.images.street
                let visible = 0
                for (let i=0; i<pixels.length; i+=4) {
                    if (pixels[i]+pixels[i+1]+pixels[i+2]>24) visible++
                }
                return visible/(pixels.length/4)
            }""")
            print(name, source, 'lit pixels', round(lit, 4), flush=True)
            assert lit > .3, ('Black output framebuffer', lit)
        if pictures:
            pictures.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(pictures / f'{name}-{source}.png'))
        action('map').tap()
        print(name, source, 'map opened', flush=True)
        action('pin-site').tap()
        page.wait_for_function("!document.querySelector('[data-action=clear-pin]').hidden")
        action('close-map').tap()
        page.wait_for_function("!document.querySelector('.rf-pin-meter').hidden")
        action('settings').tap()
        print(name, source, 'settings opened', flush=True)
        action('language').tap()
        page.locator('[name=destination]').select_option('paris')
        if not flat:
            page.locator('[data-quality=fast]').tap()
            page.locator('[data-weather=rain]').tap()
        action('teleport').tap()
        print(name, source, 'teleport requested', flush=True)
        page.wait_for_function(READY + """ && document.querySelector('[data-field=district]').textContent
           !=='涩谷' && document.querySelector('[data-field=district]').textContent!=='Shibuya'""")
        assert field('district') in ('凯旋门', 'Arc de Triomphe')
        assert page.locator('.rf-pin-meter').is_hidden()
        page.keyboard.down('w')
        page.wait_for_function("+document.querySelector('[data-field=speed]').textContent>=6")
        page.keyboard.up('w')
        if not flat:
            page.keyboard.press('c')
            page.wait_for_function("document.querySelector('.rf-windshield')?.width>0")
        assert not errors, errors
        print(name, source, 'map, waypoint, language, Paris teleport and acceleration passed', flush=True)
    finally:
        browser.close()


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('url', nargs='?', default='http://localhost:3000/index.html')
    parser.add_argument('--engine', choices=['firefox', 'webkit'])
    parser.add_argument('--pictures', type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        for target in [args.engine] if args.engine else ['firefox', 'webkit']:
            for portable in (False, True):
                check(getattr(pw, target), args.url, portable, args.pictures)
