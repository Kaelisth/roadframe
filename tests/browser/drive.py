"""Deterministic long drive in the built client. The app receives fixed time
steps, with real WebGL renders at checkpoints. This is not a frame-rate test.
"""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent
CLOCK = """
(() => {
  const raf=requestAnimationFrame.bind(window)
  let tick, now=500, last, car
  const run=window.runDrive={metres:0,jumps:0,maxStep:0,heightStep:0,relativeError:0,tiles:new Set(),speeds:[]}
  window.requestAnimationFrame=cb=>{
    if (cb===tick || cb.toString().includes('.rebaseIfNeeded(')) {
      tick=cb; run.ready=true; return 1000000
    }
    return raf(cb)
  }
  run.advance=(count, display=false)=>{
    cityProbe.loading=!display
    for(let i=0;i<count;i++) {
      tick(now+=50)
      if(!run.tracking)continue
      car ||= cityProbe.scene.getObjectByName('Coupe · axles').parent
      const {x,y,z}=car.position
      const camera=cityProbe.camera.position
      if(last) {
        run.heightStep=Math.max(run.heightStep,Math.abs(y-last.y))
        const step=Math.hypot(x-last.x,z-last.z)
        if(step>1000) {
          run.jumps++
          run.relativeError=Math.max(run.relativeError,Math.hypot(camera.x-x-last.rx,camera.z-z-last.rz))
        } else {
          run.metres+=step
          run.maxStep=Math.max(run.maxStep,step)
        }
      }
      last={x,y,z,rx:camera.x-x,rz:camera.z-z}
      run.tiles.add(document.querySelector('[data-field=tile]').textContent)
      run.speeds.push(+document.querySelector('[data-field=speed]').textContent)
    }
    cityProbe.loading=false
  }
  run.summary=()=>({
    metres:run.metres,maxStep:run.maxStep,heightStep:run.heightStep,shifts:run.jumps,error:run.relativeError,
    top:Math.max(...run.speeds), minCruise:Math.min(...run.speeds.slice(440)),
    address:[...run.tiles],frames:graphicsProbe.frame
  })
})()
"""


def check(url):
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
          args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=browser.new_page(viewport={'width':580,'height':360},locale='en-US')
            page.set_default_timeout(120000)
            errors=[]
            page.on('pageerror',lambda exc:errors.append(str(exc)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            page.route('https://tiles.openfreemap.org/**',lambda route:route.fulfill(json={'tiles':[]}))
            for f in ('webgl-resources.js','city-visual-probe.js'):
                page.add_init_script(path=HERE/f)
            page.add_init_script(CLOCK)
            page.goto(url,wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')

            def select(key, val):
                page.locator(f'[data-{key}={val}]').evaluate("e=>e.click()")

            def render(n=1):
                page.evaluate("n=>runDrive.advance(n,true)",n)
                assert page.evaluate('cityProbe.renderer.getContext().getError()')==0

            def ready():
                page.wait_for_function("()=>{runDrive.advance(1);return cityProbe.snap().tiles===9}",polling=60)

            select('quality','fast')
            select('mode','mock')
            ready()
            render(2)
            parked=page.evaluate("cityProbe.scene.getObjectByName('Coupe · axles').parent.rotation.y")
            page.keyboard.down('a')
            page.evaluate('runDrive.advance(18)')
            assert abs(page.evaluate("cityProbe.scene.getObjectByName('Coupe · axles').parent.rotation.y")-parked)<1e-7
            page.keyboard.up('a')
            page.keyboard.down('Shift')
            page.keyboard.down('w')
            page.evaluate('runDrive.tracking=true')
            for count in range(18):
                page.evaluate('runDrive.advance(99)')
                render()
                if count%5==0:
                    print('Driving',page.evaluate("runDrive.summary()"),flush=True)
                if count in (6,13):
                    page.keyboard.press('t')
                ready()
            page.keyboard.up('w')
            page.keyboard.up('Shift')
            result=page.evaluate('runDrive.tracking=false;runDrive.summary()')
            assert result['top']==268 and result['minCruise']>=267, result
            assert result['metres']>5900 and result['shifts']>=2, result
            assert result['maxStep']<3.723 and result['error']<.01, result
            assert len(result['address'])>=6 and result['frames']>=19, result
            print('Seams and floating origin passed',result,flush=True)

            page.keyboard.down('Space')
            page.evaluate('runDrive.advance(160)')
            page.keyboard.up('Space')
            page.keyboard.press('r')
            page.evaluate('runDrive.advance(32)')
            render()
            baseline=page.evaluate('cityProbe.renderer.info.memory.geometries')
            for i in range(8):
                page.keyboard.press('b')
                render()
                page.keyboard.press('b')
                render()
                assert page.evaluate('cityProbe.renderer.info.memory.geometries')==baseline
            print('Eight debug toggles restored the baseline',baseline,flush=True)
            for key,val in [('mode','auto'),('quality','high'),('preset','dusk'),('weather','rain'),
                            ('camera','cockpit'),('camera','tiltshift'),('camera','chase'),
                            ('weather','clear'),('quality','fast'),('mode','mock')]:
                select(key,val)
                if key=='mode':ready()
                render()
            assert page.evaluate('cityProbe.snap().tiles')==9
            assert page.evaluate("cityProbe.tiles().every(t=>cityProbe.tileSources.get(t.name)==='mock')")
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            res=page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
            assert not any(res['three'].values()) and not any(res['gl']['alive'].values()),res
            assert not any(res['gl']['unreleased'].values()),res
            assert not errors,errors
            print('Driving, recentering, settings changes and shutdown passed',res,flush=True)
        finally:
            browser.close()


if __name__=='__main__':
    check(sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3000')
