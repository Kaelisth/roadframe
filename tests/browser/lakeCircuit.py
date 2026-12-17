
"""Drive a complete circuit with the public cruise control. Exercise
loading, camera modes and clean teardown without editing game state."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from cityRuns import WATCH


def check(options):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            w,h=(414,852) if options.phone else (992,590)
            page=browser.new_page(viewport={'width':w,'height':h},locale='en-US',
                                  is_mobile=options.phone,has_touch=options.phone,service_workers='block')
            page.set_default_timeout(175000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK+WATCH)
            page.route("https://tiles.openfreemap.org/**",lambda r:r.fulfill(json={"tiles":[]}))
            page.goto(options.url+'?city=tenjo&source=atlas&time=day&weather=clear&wet=0&car=r4&lang=en&quality='+
                      ('fast' if options.phone else 'high'),wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.evaluate("""()=>{
              const r=cityProbe.renderer
              for (const name of ['clear','clearColor','clearDepth','clearStencil']) {
                const call=r[name].bind(r)
                r[name]=(...a)=>{if(!cityProbe.loading)call(...a)}
              }
            }""")
            def settle():
                page.wait_for_function("""()=>{
                  runDrive.advance(1)
                  return cityProbe.snap().tiles===9 && cityProbe.tiles().every(o=>cityProbe.tileSources.get(o.name)==='archive')
                }""",polling=75)
            def advance(frames):
                page.evaluate('n=>runDrive.advance(n)',frames)
            def tap(action):
                element=page.locator('[data-action='+action+']').first
                if options.phone:element.tap()
                else:element.click()
            def snap(name):
                page.evaluate('runDrive.advance(1,true)')
                print(name,page.locator('.rf-run-key').inner_text().replace('\n',' '),
                      page.evaluate('()=>{const q=cityProbe.snap();return [q.tiles,q.calls,q.triangles,q.textures]}'))
                if options.output:
                    page.screenshot(path=options.output/(name+'.jpg'),quality=96,animations='disabled')
            settle()
            page.wait_for_function("()=>{runDrive.advance(1);return !!cityProbe.scene?.getObjectByName('河口湖 · Fuji Five Lakes')}")
            advance(23)
            snap('landing')
            tap('drives')
            page.wait_for_function("!!window.offers?.sprint")
            metres,gates=page.evaluate("""()=>{
              const r=offers.sprint.legs[0].route;return [r.length,r.controls?.length]}""")
            print('Road graph',metres,gates)
            assert abs(metres-4624)<5 and gates==11
            page.evaluate('runDrive.tracking=true')
            tap('cruise')
            for i in range(68):
                advance(135)
                title=page.locator('.rf-run-copy b').text_content()
                if title=='Cruise complete':
                    break
                assert title not in ('City drives','Route expired'), (title,page.evaluate("runDrive.summary()"))
                if i%3==0:
                    settle()
                if i in (5,13,20):
                    page.keyboard.press('c')
                if i in (1,8,16,25,37):
                    snap('lake-'+str(i))
            settle()
            advance(24)
            snap('arrival')
            report=page.evaluate('runDrive.summary()')
            print(report)
            assert len(report['address'])>=4 and report['maxStep']<1.7,report
            assert title=='Cruise complete' and abs(report['metres']-metres)<42,report
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            resources=page.evaluate('graphicsProbe.resources()')
            memory=page.evaluate('cityProbe.renderer.info.memory')
            print('Released',memory,resources)
            assert not memory['geometries'] and not memory['textures'],memory
            assert all(n==0 for n in resources['alive'].values()),resources
            for kind in ['Buffer','VertexArray','Renderbuffer','Program']:
                assert not resources['unreleased'][kind],resources
            assert not errors,errors
        finally:
            browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    parser.add_argument('--phone',action='store_true')
    parser.add_argument('--output',type=Path)
    opts=parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True,exist_ok=True)
    check(opts)
