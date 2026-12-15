"""Run the production client with a coarse pointer and real Chromium touch input.
Use CHROMIUM_PATH if Playwright's default browser is unavailable.
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent

# Hit-test the actual buttons. Checking that a DOM rectangle exists would
# miss a pedal covered by an instrument or trapped underneath a panel.
HIT = """code=>{
  const el = document.querySelector('[data-drive='+code+']')
  const r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2
  if (!el.contains(document.elementFromPoint(x,y)) || r.width<36 || r.height<36 ||
      r.right>innerWidth || r.left<0 || r.top<0 || r.bottom>innerHeight) return null
  return {x,y}
}"""

LAYOUT = """()=>{
  const visible=selector=>Array.from(document.querySelectorAll(selector))
    .filter(e=>e.offsetHeight && getComputedStyle(e).visibility!=='hidden')
  const collides=(a,b)=>a.left < b.right-.5 && a.right>b.left+.5 && a.top<b.bottom-.5 && a.bottom>b.top+.5
  const issues=[]
  const buttons=visible('.rf-toolbar button, .rf-touch button')
  for(let i=0;i<buttons.length;i++){
    const e=buttons[i], r=e.getBoundingClientRect()
    if(r.left<-.5 || r.right>innerWidth+.5 || r.bottom>innerHeight+.5 || r.top<-.5) issues.push(e.outerHTML.slice(0,65))
    for (const b of buttons.slice(i+1)) if(collides(r,b.getBoundingClientRect())) issues.push([e.outerHTML.slice(0,65),b.outerHTML.slice(0,65)])
  }
  return issues
}"""


def check(url):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
        try:
            page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True,
                                    device_scale_factor=2, locale='en-US')
            page.set_default_timeout(100000)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
            page.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(json={'tiles': []}))
            page.add_init_script(path=HERE/'webgl-resources.js')
            page.add_init_script(path=HERE/'city-visual-probe.js')
            page.goto(url, wait_until='domcontentloaded')
            page.wait_for_function("cityProbe.snap().tiles===9 && graphicsProbe.frame>0")
            page.evaluate('document.fonts.ready')
            assert page.evaluate("matchMedia('(pointer:coarse)').matches")
            cdp = page.context.new_cdp_session(page)

            def touch(kind, codes):
                points = [dict(page.evaluate(HIT, code), id=i+1) for i,code in enumerate(codes)]
                cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})

            def button(name):
                return page.locator(f'[data-action="{name}"]')

            def check_layout(width, height):
                page.set_viewport_size({'width': width, 'height': height})
                page.wait_for_function('([w,h])=>innerWidth===w && innerHeight===h', arg=[width,height])
                page.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
                assert not (issues := page.evaluate(LAYOUT)), (width, height, issues)
                for code in ('KeyA', 'KeyD', 'KeyW', 'KeyS', 'ShiftLeft', 'Space'):
                    assert page.evaluate(HIT, code), (width,height,code)
                print('Controls fit and pass hit testing', width, height, flush=True)

            check_layout(390,844)
            button('settings').tap()
            page.locator('[data-quality=fast]').tap()
            page.locator('[data-finish=riviera]').tap()
            assert page.locator('[data-field=finish]').text_content().lower() == 'riviera'
            page.locator('[data-weather=rain]').tap()
            button('language').tap()
            assert page.locator('html').get_attribute('lang') == 'zh-CN'
            assert page.locator('[data-field=district]').text_content() == '涩谷'
            assert page.locator('[data-field=finish]').text_content() == '湖湾青'
            assert page.locator('[data-weather=rain]').get_attribute('aria-pressed') == 'true'
            button('settings-close').tap()
            touch('touchStart',['KeyW','KeyD','ShiftLeft'])
            page.wait_for_function("document.querySelectorAll('.rf-held').length===3 && +document.querySelector('[data-field=speed]').textContent>=6")
            touch('touchEnd',[])
            page.wait_for_function("!document.querySelector('.rf-held')")
            touch('touchStart',['KeyA','Space'])
            page.wait_for_function("document.querySelectorAll('.rf-held').length===2")
            touch('touchCancel',[])
            page.wait_for_function("!document.querySelector('.rf-held')")
            print('Combined acceleration, steering, boost, handbrake, touch end/cancel passed.', flush=True)
            button('cycle-camera').tap()
            page.wait_for_function("document.querySelector('.rf-windshield')?.width>0")
            assert page.evaluate("document.querySelector('[data-camera=cockpit]').getAttribute('aria-pressed')==='true'")
            for size in [(844,390),(667,375),(568,320),(320,568),(360,740),(768,1024),(1024,768)]:
                check_layout(*size)
            button('cycle-camera').tap()
            page.wait_for_function("document.querySelector('.rf-view-overlay')?.dataset.view==='tiltshift'")
            button('cycle-camera').tap()
            button('settings').tap()
            button('photo').tap()
            page.wait_for_function("document.querySelector('#ui').classList.contains('rf-clean')")
            page.touchscreen.tap(412,361)
            page.wait_for_function("!document.querySelector('#ui').classList.contains('rf-clean')")
            button('location').tap()
            page.locator('[name=destination]').select_option('custom')
            for name, value in [('latitude','51.501'), ('longitude','-0.121')]:
                page.locator('[name='+name+']').fill(value)
            page.locator('[name=driveSide]').select_option('1')
            button('language').tap()
            assert page.locator('html').get_attribute('lang') == 'en'
            assert page.locator('[name=latitude]').input_value() == '51.501'
            assert page.locator('[name=driveSide]').input_value() == '1'
            button('teleport').tap()
            page.wait_for_function("cityProbe.snap().tiles===9 && document.querySelector('[data-field=district]').textContent==='Custom location'")
            assert not errors, errors
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:false}))")
            result=page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
            assert not any(result['three'].values()) and not any(result['gl']['alive'].values()), result
            for kind in ('Buffer','VertexArray','Renderbuffer','Program'):
                assert result['gl']['unreleased'][kind]==0, result
            print('Rotation, photo mode, cockpit, custom travel, teardown passed.', result, flush=True)
        finally:
            browser.close()


if __name__=='__main__':
    check(sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3000')
