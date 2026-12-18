"""Drive the actual Golden Gate main span, then stress capped optical history.
Use a production build and a fresh browser profile. No injected vehicle poses.
"""
import argparse
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

from drive import CLOCK, HERE

WATCH = """(limit) => {
  const r=cityProbe.renderer,car=cityProbe.scene.getObjectByName('Coupe · axles').parent
  const c=cityProbe.camera
  const basis=car.position.clone(),yaw=-car.rotation.y
  // Skipped draws still run the controller, tile queues, grade and camera.
  // Avoid redundant clears and empty framebuffer copies on software GL.
  for(const key of ['clear','copyFramebufferToTexture']){
    const wrapped=r[key].bind(r)
    r[key]=(...a)=>{if(!cityProbe.loading)return wrapped(...a)}
  }
  // Sample the actual vertex uniforms in the draw. A CPU pose alone
  // could miss a stale wing, e.g. after a material/program change.
  const gl=r.getContext(),direct=r.renderBufferDirect.bind(r)
  let foil,slats
  r.renderBufferDirect=(...args)=>{
    const result=direct(...args), mesh=args[4]
    if(mesh?.parent?.name==='Coupe · sprung body' && !cityProbe.loading){
      const program=gl.getParameter(gl.CURRENT_PROGRAM)
      const location=program&&gl.getUniformLocation(program,'uAirfoil')
      if(location){
        const reading=Array.from(gl.getUniform(program,location))
        if(mesh===mesh.parent.children[0])foil=reading
        else slats=reading
      }
    }
    return result
  }
  let lateral=0,top=0,gear='',start=0,elapsed=0,worst=0
  runDrive.sample=(n,draw)=>{
    for(let i=0;i<n;i++){
      const previous=car.position.clone()
      runDrive.advance(1,draw&&i===n-1)
      const p=car.position
      const speed=+document.querySelector('[data-field=speed]').textContent
      elapsed+=.05
      const cross=Math.abs((p.x-basis.x)*Math.cos(yaw)+(p.z-basis.z)*Math.sin(yaw))
      lateral=Math.max(lateral,cross)
      if(speed>top){top=speed;gear=document.querySelector('[data-field=gear]')?.textContent}
      if(speed===limit&&!start)start=elapsed
      worst=Math.max(worst,Math.hypot(previous.x-p.x,previous.z-p.z))
    }
    return {top,gear,lateral,foil,slats,secondsToLimit:start,maxStep:worst,elapsed,
      position:car.position.toArray(),distance:basis.distanceTo(car.position),
      speed:+document.querySelector('[data-field=speed]').textContent,fov:c.fov,
      city:cityProbe.snap().tiles,gl:r.getContext().getError(),memory:{...r.info.memory}}
  }
}"""


def check(args):
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=browser.new_page(viewport={'width':390,'height':740} if args.phone else {'width':700,'height':400},
                device_scale_factor=1, is_mobile=args.phone, has_touch=args.phone, locale='zh-CN')
            page.set_default_timeout(240000)
            errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            page.route('https://tiles.openfreemap.org/**',lambda route:route.fulfill(json={'tiles':[]}))
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK)
            car,limit=('vx',412) if args.vx else ('f6',332)
            page.goto(args.url+f'?city=gate&time=dusk&source=atlas&quality=fast&car={car}&wet=0&lang=zh')
            page.wait_for_function('runDrive.ready')
            page.wait_for_function("""()=>{
              runDrive.advance(1)
              return cityProbe.tiles().filter(t=>cityProbe.tileSources.get(t.name)==='archive').length===9
            }""",polling=90)
            page.evaluate('runDrive.advance(12);runDrive.advance(1,true)')
            page.evaluate(WATCH, limit)

            def draw(n=1):
                state=page.evaluate('(n)=>runDrive.sample(n,true)',n)
                assert not errors and state['gl']==0,(errors,state)
                return state

            def click(name,value):
                page.locator(f'[data-{name}="{value}"]').first.evaluate('e=>e.click()')

            def shot(name):
                if args.output:
                    args.output.mkdir(parents=True,exist_ok=True)
                    page.screenshot(path=args.output/(name+'.png'))

            page.keyboard.down('w')
            page.evaluate('runDrive.tracking=true')
            for i in range(13 if args.vx else 12):
                state=draw(30)
                assert state['maxStep']<=limit/72+.001 and state['lateral']<1.5,state
                if i in (0,5,9,11,12):print(car,json.dumps(state),flush=True)
            assert state['top']==limit and state['speed']==limit and state['fov']>68,state
            if args.vx:
                assert 17<state['secondsToLimit']<19,state
                assert 1460<state['distance']<1550,state
                assert state['foil']==state['slats'] and .17<state['foil'][0]<.175 and .021<state['foil'][1]<.03,state
            else:
                assert 12<state['secondsToLimit']<15 and 1160<state['distance']<1260,state
            assert len(page.evaluate('Array.from(runDrive.tiles)'))>=2
            shot('speed')
            page.keyboard.up('w')
            page.keyboard.down('s')
            if args.vx:
                deployed=draw(17)
                print('Air brake',json.dumps(deployed),flush=True)
                assert deployed['foil']==deployed['slats'] and deployed['foil'][0]>.21 and deployed['foil'][1]>.78,deployed
                shot('brake')
                stopped=draw(93)
            else:
                stopped=draw(86)
            page.keyboard.up('s')
            delta=stopped['distance']-state['distance']
            assert stopped['speed']<16 and (279<delta<294 if args.vx else 176<delta<205),stopped
            if args.vx:
                rest=draw(50)
                assert rest['foil']==rest['slats']==[0,0],rest
            print('Braking',json.dumps(stopped),flush=True)
            # Exercise the in-game camera and quality buttons with a real
            # resolve, including camera history in two framebuffer sizes.
            click('quality','high')
            for i in range(3):draw()
            shot('bridge')
            page.keyboard.press('c')
            draw()
            page.keyboard.press('c')
            draw()
            page.keyboard.press('c')
            draw()
            page.set_viewport_size({'width':587,'height':353})
            draw()
            draw()
            click('quality','fast')
            draw()
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            result=page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
            assert not errors,errors
            assert not any(result['three'].values()) and not any(result['gl']['alive'].values()),result
            assert not any(result['gl']['unreleased'].values()),result
            print('Disposed',json.dumps(result),flush=True)
        finally:
            browser.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    cli.add_argument('--vx',action='store_true')
    cli.add_argument('--phone',action='store_true')
    cli.add_argument('--output',type=Path)
    check(cli.parse_args())
