"""Drive over the Brooklyn or Manhattan Bridge carriageway to street datum.
The game owns the steering, movement, tiles, altitude and camera throughout.
The test holds the normal high-speed controls and samples the rendered scene.
"""
import argparse
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE


def check(opts):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=browser.new_page(viewport={'width':896,'height':508},locale='en-US',service_workers='block')
            page.set_default_timeout(160000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK)
            page.route("https://tiles.openfreemap.org/**",lambda r:r.fulfill(json={"tiles":[]}))
            manhattan=opts.span=='manhattan'
            city='manhattan-bridge' if manhattan else 'brooklyn'
            page.goto(opts.url+'?city='+city+'&source=atlas&car=r4&wet=1&time=dusk&lang=en',
                      wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.evaluate("""()=>{
              const r=cityProbe.renderer
              for(const name of ['clear','clearColor','clearDepth','clearStencil']){
                const call=r[name].bind(r)
                r[name]=(...args)=>{if(!cityProbe.loading)call(...args)}
              }
              window.eastRiver={
                car:()=>cityProbe.scene.getObjectByName('Coupe · axles').parent,
                city:()=>cityProbe.scene.getObjectByName('Manhattan · surveyed skyline'),
                bridge:()=>cityProbe.scene.getObjectByName('Brooklyn Bridge')
              }
            }""")
            def settle():
                page.wait_for_function("""()=>{
                  runDrive.advance(1)
                  return cityProbe.snap().tiles===9 && !!eastRiver.city() && !!eastRiver.bridge()
                }""",polling=73)
            def snap(label):
                values=page.evaluate("""()=>{
                  runDrive.advance(1,true)
                  const {x,y,z}=eastRiver.car().position,s=cityProbe.snap()
                  return {x,y,z,calls:s.calls,triangles:s.triangles,towers:eastRiver.city().geometry.drawRange.count/3}
                }""")
                print(label,values)
                if opts.output:
                    page.screenshot(path=opts.output/(label+'.jpg'),quality=96,animations='disabled')
            settle()
            assert abs(page.evaluate('eastRiver.bridge().position.y')-36.475)<.01
            if manhattan:
                assert page.evaluate("!!cityProbe.scene.getObjectByName('Manhattan Bridge · 1909')")
            snap('brooklyn')
            page.evaluate("""()=>{
              runDrive.tracking=true
              window.historic=[]
            }""")
            page.keyboard.down('Shift')
            page.keyboard.down('w')
            for count in range(67 if manhattan else 49):
                stats=page.evaluate("""()=>{
                  for(let i=0;i<18;i++){
                    runDrive.advance(1)
                    const {x,y,z}=eastRiver.car().position
                    historic.push([x,y,z])
                  }
                  return runDrive.summary()
                }""")
                if count in (5,18,28):
                    page.keyboard.press('c')
                if count in (6,19,30):
                    snap('crossing-'+str(count))
                if stats['metres']>(1570 if manhattan else 1215):
                    break
            page.keyboard.up('w')
            page.keyboard.up('Shift')
            page.keyboard.down('Space')
            settle()
            snap('manhattan')
            profile=page.evaluate("""()=>{
              const y=historic.map(p=>p[1])
              return {start:y[0],end:y.at(-1),high:Math.max(...y),steps:y.length,
                maxStep:Math.max(...y.slice(1).map((h,i)=>Math.abs(h-y[i])))}
            }""")
            print('Trajectory',profile,stats)
            if manhattan:
                assert 10<profile['start']<32 and 46<profile['high']<46.7,profile
                assert stats['metres']>1540
            else:
                assert 19<profile['start']<27 and 36.8<profile['high']<37.2,profile
            assert profile['end']<1.6,profile
            assert profile['maxStep']<.26 and stats['top']>115 and stats['maxStep']<1.7
            assert stats['metres']>1200 and len(stats['address'])>=2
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
    parser.add_argument('--output',type=Path)
    parser.add_argument('--span',choices=['brooklyn','manhattan'],default='brooklyn')
    opts=parser.parse_args()
    if opts.output:
        opts.output.mkdir(parents=True,exist_ok=True)
    check(opts)
