"""Production checks for the map, blocked APIs, WebGL context restoration and cleanup."""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent


def check(url, fallback):
    with sync_playwright() as p:
        args = ['--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']
        if fallback:
            args.append('--disable-webgl')
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), args=args)
        try:
            page = browser.new_page(viewport={'width': 705, 'height': 488}, locale='zh-CN')
            page.set_default_timeout(120000)
            errors = []
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.route('https://tiles.openfreemap.org/**', lambda route: route.fulfill(json={'tiles': []}))
            if fallback:
                page.add_init_script("""window.Worker = class {
                  constructor(){ throw new DOMException('Workers disabled','SecurityError') }
                }""")
            else:
                page.add_init_script(path=HERE/'city-visual-probe.js')
                page.add_init_script(path=HERE/'webgl-resources.js')
            page.goto(url, wait_until='domcontentloaded')
            page.wait_for_function("""document.querySelector('[data-field=loadedTiles]')?.textContent==='9' &&
                 document.getElementById('boot').hasAttribute('data-ready')""")
            assert page.locator('html').get_attribute('lang') == 'zh-CN'
            assert page.locator('.rf-map-notice').is_visible() == fallback

            def click(action):
                page.locator('[data-action='+action+']').click()

            def pressed(action):
                return page.locator('[data-action='+action+']').get_attribute('aria-pressed') == 'true'

            def frames(n=2):
                if fallback:
                    page.evaluate('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))')
                else:
                    page.wait_for_function('n=>graphicsProbe.frame>=n',arg=page.evaluate('graphicsProbe.frame')+n)

            def colored(canvas):
                return page.locator(canvas).evaluate("""c=>{
                  const {width:w,height:h} = c, g=c.getContext('2d')
                  if(!w||!h||!g)return 0
                  const data=g.getImageData(0,0,w,h).data, colors=new Set()
                  for(let i=0;i<data.length;i+=4*157) colors.add(data[i]*65536+data[i+1]*256+data[i+2])
                  return colors.size
                }""")

            click('map')
            page.wait_for_selector('.rf-atlas[open]')
            assert page.locator('[data-action=resume]').is_visible()
            assert colored('.rf-chart canvas')>10
            click('pin-site')
            page.wait_for_function("document.querySelector('[data-atlas=pin]').textContent==='涩谷 109'")
            click('zoom-in')
            click('map-center')
            click('clear-pin')
            chart = page.locator('.rf-chart canvas')
            chart.click(position={'x':232, 'y':110})
            page.wait_for_function("document.querySelector('[data-atlas=pin]').textContent==='目的地标记'")
            page.keyboard.press('g')
            page.wait_for_function("!document.querySelector('dialog[open]') && document.querySelector('[data-action=resume]').hidden")
            assert page.locator('.rf-pin-meter').is_visible()
            click('pause')
            page.keyboard.press('g')
            page.keyboard.press('Escape')
            frames()
            assert page.locator('[data-action=resume]').is_visible()
            click('pause')
            if fallback:
                assert not page.locator('[data-action=cycle-camera]').is_visible()
                assert colored('#world')>10
                page.keyboard.down('w')
                page.wait_for_function("+document.querySelector('[data-field=speed]').textContent>18")
                page.keyboard.up('w')
                print('WebGL and Worker disabled: mock city, road driving, map markers and keyboard passed.')
            else:
                page.keyboard.press('t')
                click('settings')
                page.locator('[data-finish=garnet]').click()
                click('settings-close')
                page.keyboard.press('b')
                frames()
                before = page.evaluate('cityProbe.snap()')
                # The browser invalidates all current handles here. The ordinary
                # GL tests separately assert explicit deletes before context loss.
                page.evaluate("""()=>{
                  const canvas=document.getElementById('world')
                  window.gpuReset=canvas.getContext('webgl2').getExtension('WEBGL_lose_context')
                  gpuReset.loseContext()
                }""")
                page.wait_for_function("!document.getElementById('boot').hasAttribute('data-ready')")
                assert page.evaluate("graphicsProbe.resources().contextLost")
                page.evaluate("gpuReset.restoreContext()")
                page.wait_for_function("document.getElementById('boot').hasAttribute('data-ready')")
                frames()
                after = page.evaluate('cityProbe.snap()')
                assert after['tiles']==9 and after['calls']>10 and after['triangles']>8000, (before,after)
                assert page.locator('[data-field=finish]').text_content()=='石榴红'
                assert page.locator('[data-preset=dusk]').get_attribute('aria-pressed')=='true'
                assert pressed('boundaries') and pressed('wet')
                assert page.locator('.rf-pin-meter').is_visible()
                assert page.evaluate('!!cityProbe.scene.environment')
                print('WebGL restored with nine tiles, lighting, paint, marker, debugging overlay and wet-road reflections.')
            click('location')
            page.locator('[name=destination]').select_option('paris')
            click('teleport')
            page.wait_for_function("""document.querySelector('[data-field=loadedTiles]').textContent==='9' &&
                document.querySelector('[data-field=district]').textContent==='凯旋门'""")
            assert not page.locator('.rf-pin-meter').is_visible()
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            assert page.locator('#ui *').count()==0
            if fallback:
                assert page.evaluate('document.getElementById("world").width===0')
            else:
                assert not any(page.evaluate('cityProbe.renderer.info.memory').values())
                assert not any(page.evaluate('graphicsProbe.resources().alive').values())
            assert not errors, errors
            print('Map pause state, travel, marker cleanup and teardown passed.')
        finally:
            browser.close()


if __name__=='__main__':
    url=sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3000'
    for fallback in (True,False):
        check(url,fallback)
