"""Exercise a real production race with ordinary controls and a fixed clock.
No state writes to the app or geometry. The only simulated inputs are a
standard controller (on the Tokyo course), the keyboard and the frame clock.
"""
import argparse
from math import dist
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from cityRuns import WATCH, FOLLOW
from roadTrips import PAD

SOUND = """
window.mix={voices:0,contexts:0}
window.AudioContext=class extends AudioContext{
 constructor(...args){super(...args);mix.contexts++}
 close(){mix.contexts--;return super.close()}
 createOscillator(){
   const osc=super.createOscillator(),stop=osc.stop.bind(osc)
   mix.voices++
   osc.stop=(...a)=>{mix.voices--;return stop(...a)}
   return osc
 }
}
"""

def check(opts):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=browser.new_page(viewport={'width':876,'height':552},locale='en-US',service_workers='block')
            page.set_default_timeout(170000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            for code in (PAD,WATCH,CLOCK,SOUND):
                page.add_init_script(code)
            page.route("https://tiles.openfreemap.org/**",lambda r:r.fulfill(json={"tiles":[]}))
            city='tokyo' if opts.tokyo else 'manhattan-bridge'
            page.goto(opts.url+'?city='+city+'&source=atlas&car=gt&paint=alpine&wet=1&time=dusk&lang=en',
                      wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.evaluate("""()=>{
              const r=cityProbe.renderer
              for(const name of ['clear','clearColor','clearDepth','clearStencil']){
                const call=r[name].bind(r)
                r[name]=(...args)=>{if(!cityProbe.loading)call(...args)}
              }
              window.player=()=>cityProbe.scene.getObjectByName('Coupe · axles').parent.position.toArray()
              window.grid=()=>cityProbe.scene.children.filter(o=>o.name.startsWith('Road Cup ·'))
            }""")
            def move(n,render=False):
                page.evaluate('([n,r])=>runDrive.advance(n,r)',[n,render])
            def action(key):
                page.locator('[data-action='+key+']').first.evaluate('b=>b.click()')
            def book():
                page.keyboard.press('j')
                page.wait_for_function("()=>{runDrive.advance(1);return document.querySelector('.rf-runs[open] [data-action=start-trip]')?.disabled===false}",polling=95)
            def shoot(label):
                move(1,True)
                out=page.evaluate("""()=>{
                    const {calls,triangles}=cityProbe.snap()
                    return {cars:grid().length,mix,calls,triangles,place:document.querySelector('.rf-run-time').innerText}
                }""")
                print(label,out,flush=True)
                if opts.output:
                    page.screenshot(path=opts.output/(label+'.jpg'),quality=96,animations='disabled')
                return out
            def lineup():
                page.wait_for_function("()=>{runDrive.advance(1);return grid().length===3}",polling=120)
                assert page.evaluate("grid().every(c=>c.geometry.userData.full<=99000 && c.geometry.index.count-c.geometry.userData.full<17000)")
                assert page.evaluate("mix.voices===6")
                assert page.locator('.rf-start-lights').is_visible()
            page.wait_for_function("()=>{runDrive.advance(1);return cityProbe.snap().tiles===9}",polling=100)
            move(15)
            page.bring_to_front()
            page.keyboard.press('m')
            page.wait_for_function("mix.voices===2")
            book()
            page.locator('[data-trip=cup]').evaluate('b=>b.click()')
            if not opts.tokyo:
                action('pro')
            assert not page.locator('[data-action=cruise]').is_visible()
            assert page.locator('.rf-grid-row').count()==4
            action('start-trip')
            page.wait_for_function("!document.querySelector('.rf-runs[open]')")
            lineup()
            initial=page.evaluate('player()')
            page.keyboard.down('Shift')
            page.keyboard.down('w')
            move(8)
            delta=dist(initial,page.evaluate('player()'))
            print('Grid lock displacement in metres',delta)
            assert delta<1e-7
            assert shoot('starting-grid')['cars']==3
            book()
            lights=page.locator('.rf-start-lights').inner_text()
            move(72)
            assert page.locator('.rf-start-lights').inner_text()==lights
            action('retry-trip')
            lineup()
            page.keyboard.up('w')
            page.keyboard.up('Shift')
            page.keyboard.press('c')
            move(17)
            shoot('starting-cabin')
            page.keyboard.press('c')
            page.keyboard.press('c')
            # Exercise a live switch too. Keep High for all three
            # checkpoint renders with --high on hardware that supports it.
            if not opts.high:
                page.locator('[data-quality=fast]').evaluate('b=>b.click()')
            page.evaluate('runDrive.tracking=true')
            if opts.tokyo:
                print('Follow',page.evaluate(FOLLOW),flush=True)
            else:
                page.keyboard.down('Shift')
                page.keyboard.down('w')
                move(95)
                shoot('overtake')
                for i in range(55):
                    move(20)
                    if not page.evaluate('grid().length'):
                        break
                page.keyboard.up('w')
                page.keyboard.up('Shift')
            move(4)
            stats=page.evaluate('runDrive.summary()')
            position=page.locator('.rf-run-key').inner_text()
            print('Result',stats,position,flush=True)
            assert page.evaluate("localStorage.getItem('roadframe.runs.v1')===null")
            assert page.evaluate("localStorage.getItem('roadframe.ghosts.v1')===null")
            standings=page.evaluate("JSON.parse(localStorage.getItem('roadframe.cup.v1'))")
            assert standings and len(standings)==1,standings
            if not opts.tokyo:
                assert standings['brooklyn']=={'place':1,'division':'pro'},standings
            assert not page.evaluate('grid().length') and page.evaluate('mix.voices===2')
            book()
            assert page.locator('.rf-grid-row').count()==4
            print(page.locator('.rf-points').inner_text(),flush=True)
            if opts.output:
                page.screenshot(path=opts.output/'points.jpg',quality=96,animations='disabled')
            action('other-trip')
            move(3)
            # Cancel a second event while the packed bodywork can still be in flight.
            book()
            page.locator('[data-trip=cup]').evaluate('b=>b.click()')
            action('start-trip')
            move(2)
            book()
            action('other-trip')
            move(2)
            assert not page.evaluate('grid().length') and page.evaluate('mix.voices===2')
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            resources=page.evaluate('graphicsProbe.resources()')
            assert all(n==0 for n in resources['alive'].values()),resources
            for name in ['Buffer','VertexArray','Renderbuffer','Program']:
                assert not resources['unreleased'][name],resources
            assert page.evaluate('mix.voices===0 && mix.contexts===0')
            assert not errors,errors
            print('Start, freeze, retry, race, points, cancellation, Web Audio and WebGL disposal passed.')
        finally:
            browser.close()

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    args.add_argument('--tokyo',action='store_true')
    args.add_argument('--high',action='store_true')
    args.add_argument('--output',type=Path)
    check(args.parse_args())
