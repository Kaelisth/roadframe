"""Built client. Control the game clock, exercise public controls and
measure real frames, including disposal with the 3D workshop still open.
"""
import argparse
import os
import struct
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE


def verify(options):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            w,h=(390,844) if options.phone else (970,592)
            page=browser.new_page(viewport={'width':w,'height':h},is_mobile=options.phone,has_touch=options.phone,
                service_workers='block',locale='zh-CN' if options.phone else 'en-US')
            page.set_default_timeout(140000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda e:errors.append(e.text[:550]) if e.type=='error' else None)
            for filename in ('webgl-resources.js','city-visual-probe.js'):
                page.add_init_script(path=HERE/filename)
            page.add_init_script(CLOCK)
            page.route('https://tiles.openfreemap.org/**',lambda r:r.fulfill(json={'tiles':[]}))
            page.goto(options.url+'?city=belvedere&source=atlas&car=r4&paint=alpine&quality='+options.quality,wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.wait_for_function("""()=>{
              runDrive.advance(1)
              return cityProbe.snap().tiles===9 && cityProbe.tiles().every(o=>cityProbe.tileSources.get(o.name)==='archive')
            }""",polling=100)
            page.evaluate("runDrive.advance(9)")
            def frame():
                page.evaluate('runDrive.advance(1,true)')
                assert not errors,errors
            def click(q):
                btn=page.locator(q)
                if options.phone:btn.tap()
                else:btn.click()
            def action(name):
                click('[data-bay='+name+']')
            def choose(*names):
                for name in names:click('.rf-showroom [data-option='+name+']')
            def check(selector):
                assert page.locator(selector).get_attribute('aria-pressed')=='true',selector
            def capture(label):
                if options.output:
                    page.screenshot(path=options.output/(label+'.jpg'),quality=94,animations='disabled')
            def enter():
                page.keyboard.press('i')
                page.wait_for_selector('.rf-showroom[open] [data-option=hero][aria-pressed=true]',state='attached')
                frame()
                page.wait_for_selector('.rf-showroom:not(.rf-waiting)')
                assert page.locator('[data-action=resume]').evaluate('b=>!b.hidden')
            def closed():
                page.wait_for_selector('.rf-showroom[open]',state='detached')
                page.wait_for_function("document.querySelector('[data-action=resume]').hidden")
            def measure():
                return page.evaluate("""() => {
                  const r=cityProbe.renderer
                  return [r.info.memory.geometries,r.info.memory.textures,graphicsProbe.resources().unreleased]
                }""")
            enter()
            assert page.locator("[data-read=model]").inner_text()=='R4'
            idle=page.evaluate('graphicsProbe.frame')
            frame()
            assert page.evaluate('graphicsProbe.frame')==idle
            base=measure()
            capture('showroom-r4')
            choose('s72','riviera','spectrum','rig','amber')
            frame()
            capture('showroom-s72')
            page.keyboard.press('Escape')
            closed()
            check('[data-model=r4]')
            check('[data-finish=alpine]')
            print('Cancel kept the R4. No redraw at rest.',base)
            enter()
            choose('apex','ribbons','garnet','rims','mesh','bronze')
            page.locator('.rf-work-range input').press('End')
            assert page.locator('[data-read=steer]').inner_text()=='26°'
            page.evaluate('runDrive.advance(24)')
            frame()
            capture('showroom-wheel')
            action('center')
            choose('rig','carbon')
            action('brakes')
            choose('tail')
            frame()
            if options.phone:
                page.set_viewport_size({'width':844,'height':390})
                page.wait_for_timeout(150)
            page.evaluate('runDrive.advance(24)')
            frame()
            capture('showroom-tail')
            with page.expect_download() as result:action('expose')
            data=Path(result.value.path()).read_bytes()
            expected=(1920,1080) if options.quality=='high' else (1344,756)
            assert struct.unpack('>II',data[16:24])==expected and len(data)>35000
            if options.output:(options.output/'workshop.png').write_bytes(data)
            action('drive')
            closed()
            check('[data-model=apex]')
            check('[data-finish=garnet]')
            page.keyboard.down('w')
            page.evaluate('runDrive.advance(26)')
            page.keyboard.up('w')
            frame()
            speed=int(page.locator('[data-field=speed]').text_content())
            assert speed>0,speed
            print('Photo',expected,len(data),'bytes, drove away at',speed,'km/h.')
            first=measure()
            enter()
            check('[data-option=ribbons]')
            choose('rims')
            check('[data-option=mesh]')
            check('[data-option=bronze]')
            action('leave')
            closed()
            repeat=measure()
            assert first[:2]==repeat[:2],(first,repeat)
            for k in ('Buffer','Program','Renderbuffer','VertexArray'):
                assert repeat[2][k]<=first[2][k]+1,(first,repeat)
            print('Before and after another full entry and exit',first,repeat)
            enter()
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            resources=page.evaluate('graphicsProbe.resources()')
            print('Destroy with gallery open',measure(),resources)
            assert measure()[:2]==[0,0]
            assert not any(resources['alive'].values()),resources
            for kind in ('Buffer','Program','Renderbuffer','VertexArray'):
                assert not resources['unreleased'][kind],resources
            assert not errors,errors
        finally:
            browser.close()


if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    a.add_argument('--phone',action='store_true')
    a.add_argument('--quality',choices=('fast','high'),default='high')
    a.add_argument('--output',type=Path)
    args=a.parse_args()
    if args.output:args.output.mkdir(exist_ok=True,parents=True)
    verify(args)
