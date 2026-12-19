"""Real offline reload from Cache Storage and first launch of the single-file export."""
import os
import sys
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse

from playwright.sync_api import Error, sync_playwright

HERE = Path(__file__).parent
READY = """document.querySelector('[data-field=loadedTiles]')?.textContent==='9' &&
        document.getElementById('boot').hasAttribute('data-ready')"""


def active_workers(page, count, retired=()):
    # Playwright receives worker termination and creation on separate
    # channels. Wait for the live set, including shutdown after pagehide.
    end = monotonic() + 10
    while True:
        live = set(page.workers)
        if len(live) == count and live.isdisjoint(retired):
            return live
        if monotonic() >= end:
            raise AssertionError(f'Expected {count} live workers, found {len(live)} '
                                 f'({len(live.intersection(retired))} from the old pool)')
        page.wait_for_timeout(50)


def verify(page, *, check_pool=False):
    # Software rendering may show the first drivable tile long before
    # completing all nine. Report the two timings separately. Only the
    # streaming wait is configurable, not the driving assertions below.
    load_timeout = int(os.environ.get('ROADFRAME_TILES_TIMEOUT_MS', '120000'))
    assert load_timeout > 0
    start = monotonic()
    page.wait_for_function("document.getElementById('boot')?.hasAttribute('data-ready')", timeout=load_timeout)
    print(f'Boot ready after {monotonic()-start:.1f}s of waiting.', flush=True)
    page.wait_for_function(READY, timeout=load_timeout)
    print(f'Nine tiles ready after {monotonic()-start:.1f}s of waiting.', flush=True)
    assert page.locator('[data-field=source]').text_content() == 'OSM Offline'
    # Tokyo uses surveyed relief. Switching to the flat mock city resets
    # the stream and replaces the pool, including both original workers.
    original = active_workers(page, 2) if check_pool else set()
    # Also exercise the last-resort grid on demand without an HTTP request.
    page.locator('[data-mode=mock]').evaluate('b=>b.click()')
    page.wait_for_function("document.querySelector('[data-field=source]').textContent==='Mock Fallback'")
    if check_pool:
        page.wait_for_function(READY, timeout=load_timeout)
        current = active_workers(page, 2, original)
        assert all(w.url.startswith('blob:') for w in original | current)
    page.keyboard.down('w')
    page.wait_for_function("+document.querySelector('[data-field=speed]').textContent>7")
    page.keyboard.up('w')
    assert not page.evaluate('Boolean(window.startupError)')


def check(url):
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=browser.new_page(viewport={'width':620,'height':380},locale='en-US')
            page.set_default_timeout(120000)
            errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' and
                    not msg.text.startswith('Failed to load resource') else None)
            page.route('https://tiles.openfreemap.org/**',lambda r:r.fulfill(json={'tiles':[]}))
            page.goto(url+'?renderer=map',wait_until='domcontentloaded')
            page.wait_for_function(READY)
            page.evaluate('navigator.serviceWorker.ready.then(()=>true)')
            page.wait_for_function('navigator.serviceWorker.controller != null')
            assets=page.evaluate("""async()=>{
              const k=(await caches.keys()).find(n=>n.startsWith('roadframe:'))
              const cache=await caches.open(k)
              return (await cache.keys()).map(r=>r.url)
            }""")
            assert len(assets)>5 and any('tileWorker' in s for s in assets),assets
            assert all(urlparse(s).netloc==urlparse(url).netloc and not urlparse(s).query for s in assets),assets
            assert all(not any(k in s for k in ['google','draco','basis','pbf']) for s in assets),assets
            page.unroute_all()
            page.context.set_offline(True)
            response=page.reload(wait_until='domcontentloaded')
            assert response.from_service_worker
            verify(page)
            print('Offline reload served by the service worker, driving with',len(assets),'local assets.')
            page.close()

            external=[]
            workers=[]
            def offline_page():
                page=browser.new_page(viewport={'width':580,'height':360},locale='en-US',offline=True)
                page.on('pageerror',lambda error:errors.append(str(error)))
                page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' and
                        not msg.text.startswith('Failed to load resource') else None)
                page.set_default_timeout(120000)
                page.add_init_script(path=HERE/'webgl-resources.js')
                page.on('request',lambda r: external.append(r.url[:150]) if r.url.startswith(('http:', 'https:', 'file:')) else None)
                page.on('worker',lambda w: workers.append(w.url[:16]))
                return page
            page=offline_page()
            path=(HERE.parent.parent/'portable'/'Roadframe.html').resolve()
            html=path.as_uri()
            try:
                page.goto(html,wait_until='domcontentloaded')
                mode='file URL'
            except Error as error:
                if 'ERR_BLOCKED_BY_ADMINISTRATOR' not in str(error):
                    raise
                # Managed Chromium may forbid navigating to file URLs. Exercise
                # the exported document offline, leaving that policy intact.
                mode='inline document (file navigation blocked by browser policy)'
                page.close()
                page=offline_page()
                page.evaluate((HERE/'webgl-resources.js').read_text())
                page.set_content(path.read_text(),wait_until='domcontentloaded')
            verify(page, check_pool=True)
            assert not page.locator('.rf-map-notice').is_visible()
            assert external in ([html],[]),external
            assert len(workers)==4 and all(w.startswith('blob:') for w in workers),workers
            assert page.evaluate('graphicsProbe.frame>0')
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            active_workers(page, 0)
            gl=page.evaluate('graphicsProbe.resources()')
            assert gl['contextLost'] and not any(gl['alive'].values()),gl
            assert not any(gl['unreleased'].values()),gl
            assert not errors,errors
            print('Offline via',mode,'— 2 inline workers, 2 new after switching, 0 on shutdown. WebGL drive and disposal passed.')
        finally:
            browser.close()


if __name__=='__main__':
    check(sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3000/index.html')
