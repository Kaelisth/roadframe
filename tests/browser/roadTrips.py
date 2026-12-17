"""Verify actual departures in the four presets with a simulated standard pad.
By default the network is disabled for tiles. --live uses OpenFreeMap directly.
"""
import argparse
import os
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE

PAD = """
window.pad={connected:true,index:0,mapping:'standard',axes:[0,0,0,0],
  buttons:Array.from({length:17},()=>({pressed:false,value:0}))}
Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]})
"""

DEPART = """
()=>{
  const obj=cityProbe.scene.getObjectByName('Coupe · axles').parent
  let prev=obj.position.clone(),distance=0,maximum=0
  const pose=()=>obj.position.toArray()
  const value=name=>document.querySelector('[data-field='+name+']').textContent
  const start=pose(),heading=value('heading')
  pad.buttons[7].value=.54
  for(let i=0;i<42;i++){
    if(i===16)pad.buttons[7].value=1
    runDrive.advance(1)
    const delta=obj.position.distanceTo(prev)
    distance+=delta
    maximum=Math.max(maximum,delta)
    prev.copy(obj.position)
  }
  return {start,heading,end:pose(),distance,maximum,road:value('roadClass'),source:value('source'),
          speed:+value('speed'),layer:value('layer'),sliding:value('sliding')}
}
"""


def check(url,live):
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
          args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=browser.new_page(viewport={'width':800,'height':470},locale='en-US')
            page.set_default_timeout(140000)
            errors=[]
            page.on('pageerror',lambda exc:errors.append(str(exc)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            if not live:
                page.route('https://tiles.openfreemap.org/**',lambda route:route.fulfill(json={'tiles':[]}))
            for f in ('webgl-resources.js','city-visual-probe.js'):
                page.add_init_script(path=HERE/f)
            page.add_init_script(PAD)
            page.add_init_script(CLOCK)
            # Explicit grid case alongside the live-road and bundled tests.
            page.goto(url if live else url+('&' if '?' in url else '?')+'source=mock',wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.bring_to_front()

            def click(action):
                page.locator('[data-action='+action+']').first.evaluate('e=>e.click()')

            def render():
                page.evaluate('runDrive.advance(1,true)')

            def press(index):
                page.evaluate("""i=>{
                    pad.buttons[i].pressed=true
                    runDrive.advance(4)
                    pad.buttons[i].pressed=false
                    runDrive.advance(2)
                }""",index)

            for city in ('tokyo','san-francisco','new-york','paris'):
                if city!='tokyo':
                    page.evaluate('()=>{ window.oldTiles=cityProbe.tiles() }')
                    click('location')
                    page.locator('[name=destination]').select_option(city)
                    click('teleport')
                    assert page.evaluate('oldTiles.every(t=>!t.parent && !t.children.length)')
                page.wait_for_function("""live=>{
                  runDrive.advance(1)
                  const q=cityProbe.snap()
                  return q.tiles===9 && (!live || q.live===9)
                }""",arg=live,polling=85)
                page.evaluate('runDrive.advance(31)')
                render()
                trip=page.evaluate(DEPART)
                print(city,trip,flush=True)
                assert trip['source']==('OSM Live' if live else 'Mock Fallback')
                assert trip['layer']!='—' and trip['distance']>9 and trip['maximum']<.83 and trip['speed']>=24,trip
                render()
                assert page.evaluate("cityProbe.scene.getObjectByName('Tyre water spray')?.visible")
                pad_speed=trip['speed']
                page.evaluate('pad.connected=false;runDrive.advance(16)')
                assert int(page.locator('[data-field=speed]').text_content()) < pad_speed
                page.evaluate('pad.buttons[7].value=0;pad.connected=true')
                if city=='tokyo':
                    press(3)
                    assert page.locator('#ui').get_attribute('data-view-mode')=='cockpit'
                    press(3)
                    assert page.locator('#ui').get_attribute('data-view-mode')=='tiltshift'
                    press(3)
                    press(9)
                    assert page.locator('[data-action=resume]').is_visible()
                    press(9)
                    assert not page.locator('[data-action=resume]').is_visible()
                press(1)
                page.evaluate('runDrive.advance(18)')
                render()
            assert not errors,errors
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            res=page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
            assert not any(res['three'].values()) and not any(res['gl']['alive'].values()),res
            assert all(res['gl']['unreleased'][key]==0 for key in ('Buffer','VertexArray','Renderbuffer','Program')),res
            print('Gamepad, four departures, release, camera, reset and pause passed.',res,flush=True)
        finally:
            browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    parser.add_argument('--live',action='store_true')
    args=parser.parse_args()
    check(args.url,args.live)
