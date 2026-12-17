
"""Drive either of the complete I-80 routes on the public cruise control.
Sample the actual player, camera and the CPU/GPU teardown."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from cityRuns import WATCH


def check(options):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
                  '--disable-accelerated-2d-canvas','--disable-gpu-compositing'])
        try:
            w,h=(414,852) if options.phone else (992,590)
            page=browser.new_page(viewport={'width':w,'height':h},locale='en-US',
                                  is_mobile=options.phone,device_scale_factor=2 if options.phone else 1,
                                  has_touch=options.phone,service_workers='block')
            page.set_default_timeout(175000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK+WATCH)
            page.add_init_script("""(()=>{
              window.contexts=[]
              window.AudioContext=class extends AudioContext{
                constructor(...args){super(...args);contexts.push(this)}
              }
              const param=AudioParam.prototype,apply=param.setTargetAtTime
              window.soundField={echo:false,patter:false,quiet:false}
              param.setTargetAtTime=function(value,time,fade){
                const s=window.crossing?.station
                if(s>2940&&s<3060){
                  if(fade===.136&&Math.abs(value-.302)<.0001)soundField.echo=true
                  if(fade===.3&&Math.abs(value-.0042)<.0001)soundField.quiet=true
                }
                if(s>3900&&fade===.3&&Math.abs(value-.105)<.0001)soundField.patter=true
                return apply.call(this,value,time,fade)
              }
            })()""")
            page.route("https://tiles.openfreemap.org/**",lambda r:r.fulfill(json={"tiles":[]}))
            city='eastbound' if options.east else 'skyway'
            page.goto(options.url+'?city='+city+'&source=atlas&time=dusk&weather=rain&wet=1&car=gt&lang=en&quality='+
                      ('fast' if options.phone else 'high'),wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.evaluate("""()=>{
              const r=cityProbe.renderer
              let previous
              const advance=runDrive.advance
              const history=window.crossing={high:0,delta:0,gallery:0}
              runDrive.advance=(count,show=false)=>{
                if(!runDrive.tracking)return advance(count,show)
                const car=cityProbe.scene.getObjectByName('Coupe · axles').parent
                for(let i=0;i<count;i++){
                  advance(1,show&&i===count-1)
                  const y=car.position.y
                  history.high=Math.max(y,history.high)
                  history.delta=Math.max(Math.abs(y-(previous??y)),history.delta)
                  previous=y
                  const span=cityProbe.scene.getObjectByName('San Francisco–Oakland Bay Bridge')
                  const x=(car.position.x-span.position.x)/span.scale.x-1203
                  const z=(car.position.z-span.position.z)/span.scale.z-256
                  const station=x*.6458-z*.7635
                  history.station=station
                  if(station>3900&&cityProbe.scene.getObjectByName('Local rain')?.visible)history.outside=true
                  if(station>2940&&station<3060){
                    history.gallery++
                    if(cityProbe.scene.getObjectByName('Local rain')?.visible)history.leak=true
                    const gap=cityProbe.camera.position.y-y
                    if(gap<.3||gap>4.99)history.view=gap
                  }
                }
              }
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
            page.wait_for_function("()=>{runDrive.advance(1);return !!cityProbe.scene?.getObjectByName('Bay waters and coastal ranges')}")
            advance(23)
            snap(city)
            tap('drives')
            page.wait_for_function("!!window.offers?.sprint")
            metres,gates=page.evaluate("""()=>{
              const r=offers.sprint.legs[0].route;return [r.length,r.controls?.length]}""")
            print('Road graph',metres,gates)
            assert abs(metres-(6898 if options.east else 7012))<9 and gates==16
            print('Cruise button',page.locator('[data-action=cruise]').first.is_visible())
            page.evaluate('runDrive.tracking=true')
            tap('cruise')
            advance(3)
            if options.phone and page.locator('[data-action=sound]').first.is_visible():
                tap('sound')
            else:
                page.keyboard.press('m')
            page.wait_for_function("contexts.some(ctx=>ctx.state==='running')",timeout=15000)
            print('Departed',page.locator('.rf-run-copy b').text_content())
            shots=set()
            for i in range(209):
                advance(34)
                title=page.locator('.rf-run-copy b').text_content()
                if title=='Cruise complete':
                    break
                assert title not in ('City drives','Route expired'), (title,page.evaluate("runDrive.summary()"))
                if i%20==0:
                    print('travel',i,title,page.evaluate('()=>{const s=runDrive.summary();return [s.metres,s.frames]}'))
                if i%8==0:
                    settle()
                station=page.evaluate('crossing.station')
                for label,number in [('deck',1028),('approach',2810),('bore',2999),
                                     ('eastern-portal',3184),('mast',3919)]:
                    if abs(station-number)<23 and label not in shots:
                        shots.add(label)
                        snap(label)
                if i in (13,43,79,124,144,157):
                    page.keyboard.press('c')
            settle()
            advance(24)
            snap('arrival')
            report=page.evaluate('runDrive.summary()')
            profile=page.evaluate('crossing')
            sound=page.evaluate('soundField')
            print(report,profile,sound)
            # The Web Audio clock is real time and has a 30 Hz control rate.
            # Compare the targets in open air and inside the gallery, not
            # the number of callbacks during the accelerated drive.
            assert profile.get('outside') and all(sound.values()),sound
            assert len(shots)==5 and 'view' not in profile and 'leak' not in profile
            assert abs(profile['high']-(71.36 if options.east else 79.4))<.15 and profile['delta']<.06
            assert profile['gallery']>84 and report['shifts']==3
            assert len(report['address'])>=7 and report['maxStep']<1.7,report
            assert title=='Cruise complete' and abs(report['metres']-metres)<42,report
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            page.wait_for_function("contexts.every(ctx=>ctx.state==='closed')",timeout=15000)
            print('Audio released',page.evaluate('contexts.map(ctx=>ctx.state)'))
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
    parser.add_argument('--east',action='store_true')
    parser.add_argument('--output',type=Path)
    opts=parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True,exist_ok=True)
    check(opts)
