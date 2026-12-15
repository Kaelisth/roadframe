"""Exercise a nested static deployment in a sandboxed, cross-origin preview.

Run after npm run bundle. Starts two loopback-only HTTP servers, one for the
surrounding page and one for a copy of the real site under a subdirectory.
"""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright

DIST = Path(__file__).resolve().parents[2] / 'dist'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve(directory):
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=directory)) as http:
        runner = Thread(target=http.serve_forever, daemon=True)
        runner.start()
        try:
            yield f'http://127.0.0.1:{http.server_port}'
        finally:
            http.shutdown()
            runner.join()


def check():
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        folder = Path(tmp)
        copytree(DIST, folder/'app'/'games'/'roadframe')
        (folder/'frame').mkdir()
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
        try:
            with serve(folder/'frame') as parent, serve(folder/'app') as server:
                base = server + '/games/roadframe/'
                for flat in (True, False):
                    source = base + ('?renderer=map' if flat else '')
                    (folder/'frame'/'index.html').write_text(
                        '<!doctype html><title>Preview</title><iframe width="640" height="410" '
                        f'sandbox="allow-scripts allow-same-origin" src="{source}"></iframe>')
                    page = browser.new_page(locale='zh-CN', viewport={'width': 940, 'height': 562})
                    errors, workers = [], []
                    page.on('worker', lambda w: workers.append(w.url))
                    page.on('pageerror', lambda e: errors.append(str(e)))
                    page.on('response', lambda r: errors.append(r.url) if r.status >= 400 else None)
                    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
                    page.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(json={'tiles': []}))
                    page.set_default_timeout(120000)
                    page.goto(parent, wait_until='domcontentloaded')
                    frame = page.frames[1]
                    frame.wait_for_function("""document.querySelector('#boot[data-ready]') &&
                       document.querySelector('[data-field=loadedTiles]').textContent === '9'""")
                    assert bool(frame.locator('#ui.rf-flat').count()) == flat
                    assert len(workers) == 2 and all(w.startswith(base+'assets/tileWorker-') for w in workers), workers
                    assert not page.context.service_workers
                    assert frame.locator('[data-field=district]').text_content() == '涩谷'
                    assert frame.evaluate("window.top !== window && document.fonts.check('700 12px Inter')")
                    print('Nested game ready', 'map' if flat else 'WebGL', 'with both workers', flush=True)
                    frame.locator('#world').click()
                    page.keyboard.press('/')
                    frame.locator('.rf-dialog[open]').wait_for()
                    assert frame.evaluate("document.activeElement?.dataset.action === 'close'")
                    page.keyboard.press('Escape')
                    # No extra wait. Some browsers deliver this key before
                    # the dialog's native close event or the next paint.
                    page.keyboard.down('w')
                    assert frame.evaluate("""!document.querySelector('dialog[open]') &&
                        document.querySelector('[data-action=resume]').hidden""")
                    print('Help dismissed and immediate throttle accepted.', flush=True)
                    frame.wait_for_function("+document.querySelector('[data-field=speed]').textContent >= 5")
                    page.keyboard.up('w')
                    page.keyboard.press('g')
                    frame.locator('[data-action=pin-site]').click()
                    frame.locator('[data-action=close-map]').click()
                    frame.locator('.rf-pin-meter').wait_for(state='visible')
                    assert frame.locator('[data-action=resume]').is_hidden()
                    # A modal opened during a manual pause must not resume.
                    page.keyboard.press('Escape')
                    page.keyboard.press('/')
                    frame.locator('.rf-dialog[open]').wait_for()
                    page.keyboard.press('Escape')
                    assert frame.locator('[data-action=resume]').is_visible()
                    assert not errors, errors
                    page.close()
                    print('Embedded subpath, two workers, driving and map pin passed in',
                          'map mode' if flat else 'WebGL 2', flush=True)
        finally:
            browser.close()


if __name__ == '__main__':
    check()
