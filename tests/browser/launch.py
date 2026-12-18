"""Instrumented production kilometre on the Golden Gate Bridge.
The timer reads the normal pedals. No position, heading or speed is injected.
"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE


LAYOUT="""()=>{
  const card=document.querySelector('.rf-launch'),box=card.getBoundingClientRect()
  const errors=[]
  if(box.left<0||box.right>innerWidth||box.top<0||box.bottom>innerHeight||!box.width)errors.push('screen')
  for(const e of document.querySelectorAll('.rf-touch button,.rf-tools,.rf-speed,.rf-map,.rf-run-key,.rf-toolbar')){
    const r=e.getBoundingClientRect()
    if(!r.width||!r.height||getComputedStyle(e).visibility==='hidden')continue
    if(r.left<box.right&&r.right>box.left&&r.top<box.bottom&&r.bottom>box.top)
      errors.push(e.getAttribute('data-drive')||e.className)
  }
  for(const node of card.querySelectorAll('[data-chrono]')){
    if(node.scrollWidth>node.clientWidth+2&&node.clientWidth)errors.push(node.dataset.chrono)
  }
  return {errors,phase:card.dataset.phase,seconds:+card.querySelector('[data-chrono=seconds]').textContent,
    speed:+document.querySelector('[data-field=speed]').textContent}
}"""


# Watch the actual position where the kilometre-long subdeck once
# overwrote the traffic lane. Read from the linear scene, before post.
WATCH_DECK="""()=>{
  const q=cityProbe,r=q.renderer,c=q.camera,gl=r.getContext()
  const draw=r.renderBufferDirect
  const sample=()=>{
    const type=gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE)
    const v=new (type===gl.FLOAT?Float32Array:type===gl.UNSIGNED_BYTE?Uint8Array:Uint16Array)(4)
    gl.readPixels(Math.floor(r.domElement.width*.65),Math.floor(r.domElement.height*.25),1,1,gl.RGBA,type,v)
    return Array.from(v)
  }
  q.bridgeCheck=null
  r.renderBufferDirect=function(cam,scene,g,m,o,a){
    if(cam!==c||scene!==q.scene||o.name!=='Girders and masonry')
      return draw.call(this,cam,scene,g,m,o,a)
    const before=sample()
    const result=draw.call(this,cam,scene,g,m,o,a)
    q.bridgeCheck={before,after:sample(),error:gl.getError()}
    r.renderBufferDirect=draw
    return result
  }
}"""


def check(args):
    with sync_playwright() as driver:
        browser=driver.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            viewport={'width':390,'height':844} if args.phone else {'width':1240,'height':732}
            if args.compact:viewport={'width':320,'height':568}
            page=browser.new_page(viewport=viewport,device_scale_factor=1,locale='zh-CN' if args.zh else 'en-US',
                                  is_mobile=args.phone,has_touch=args.phone,service_workers='block')
            page.set_default_timeout(180000)
            errors=[]
            page.on('pageerror',lambda err:errors.append(str(err)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            interval=args.ms
            page.add_init_script(CLOCK.replace('now+=50',f'now+={interval}'))
            lang='zh' if args.zh else 'en'
            car='vx' if args.vx else 'f6'
            page.goto(args.url+f'?city=gate&time=dusk&source=atlas&quality=fast&car={car}&wet=0&lang={lang}&timer={int(args.link)}')
            page.wait_for_function('runDrive.ready')
            page.wait_for_function("""()=>{
              runDrive.advance(1)
              return cityProbe.tiles().filter(t=>cityProbe.tileSources.get(t.name)==='archive').length===9
            }""",polling=100)
            page.evaluate("""()=>{
              const q=cityProbe,r=q.renderer
              for(const key of ['clear','copyFramebufferToTexture']){
                const orig=r[key].bind(r)
                r[key]=(...a)=>{if(!q.loading)return orig(...a)}
              }
              runDrive.advance(23)
            }""")
            cdp=page.context.new_cdp_session(page)

            def press(key):
                if not args.phone:
                    page.keyboard.down(key.lower())
                    return
                button=page.locator(f'[data-drive=Key{key}]')
                box=button.bounding_box()
                assert box and box['height']>40 and box['width']>40
                touch={'x':box['x']+box['width']*.5,'y':box['y']+box['height']*.5,'id':4}
                cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[touch]})
                assert button.evaluate("b=>b.classList.contains('rf-held')")

            def release(key):
                if args.phone:cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
                else:page.keyboard.up(key.lower())

            def shot(name):
                if args.output:
                    args.output.mkdir(parents=True,exist_ok=True)
                    page.screenshot(path=args.output/(name+'.png'))

            def frame(count,name):
                # The host may drop frames. At most 100 ms of simulation per
                # draw, split internally into at most two 50 ms physics ticks.
                if interval>=100:count=(count+1)//2
                page.evaluate("([n,draw])=>{runDrive.advance(n-1);runDrive.advance(1,draw)}",[count,not args.ui])
                data=page.evaluate(LAYOUT)
                print(name,json.dumps(data),flush=True)
                shot(name)
                assert not errors and not data['errors'],(data,errors)
                return data

            if args.link:
                assert page.locator('.rf-launch').is_visible()
            elif args.phone:
                assert not page.locator('.rf-launch').is_visible()
                for action in ('settings','collapse','launch'):
                    page.locator(f'[data-action={action}]').tap()
            else:
                assert not page.locator('.rf-launch').is_visible()
                page.keyboard.press('u')
            assert frame(2,'ready')['phase']=='armed'
            press('W')
            state=frame(134,'two-hundred')
            assert state['phase']=='timing' and 200<state['speed']<300
            assert abs(state['seconds']-6.70)<.015,state
            page.keyboard.press('Escape')
            page.evaluate('runDrive.advance(35)')
            assert page.evaluate(LAYOUT)['seconds']==state['seconds']
            page.keyboard.press('Escape')
            # Pausing releases the held control. A new touch must be recognised.
            release('W')
            press('W')
            inspect=not args.vx and not args.ui and not args.phone and not args.compact and interval==50
            if inspect:page.evaluate(WATCH_DECK)
            assert frame(121,'three-hundred')['speed']>=300
            if inspect:
                deck=page.evaluate('cityProbe.bridgeCheck')
                print('Deck',deck,flush=True)
                assert deck and not deck['error'] and deck['before']==deck['after'],deck
            if args.vx:
                crossing=frame(52,'line')
                assert crossing['phase']=='runout' and crossing['speed']<400,crossing
                end=frame(60,'finish')
                assert end['phase']=='runout' and end['speed']==412 and 18<end['seconds']<18.6,end
                assert page.locator('.rf-launch').get_attribute('data-challenge')=='brake'
            else:
                end=frame(87,'finish')
                assert end['phase']=='runout' and abs(end['seconds']-15.75)<.04,end
            release('W');press('S')
            if args.vx:
                frame(24,'foil')
                assert page.locator('.rf-launch').get_attribute('data-challenge')=='stop'
            brake=frame(86 if args.vx else 91,'braking')
            release('S')
            assert brake['phase']=='done' and brake['speed']==0,brake
            record=page.evaluate("car=>JSON.parse(localStorage.getItem('roadframe.accel.v1.'+car))",car)
            print('Results',json.dumps(record),flush=True)
            assert 18<record['brake']<20 and record['peak']==(412 if args.vx else 332)
            if args.vx:
                targets=[('to100',2.26),('to200',4.85),('to300',9.2),('to400',16.775),('kilometre',14.967),('quarter',8.63)]
                assert 23.46<record['sprint']<23.82 and abs(brake['seconds']-record['sprint'])<.008
            else:
                targets=[('to100',2.19),('to200',5.18),('to300',10.94),('quarter',8.85)]
            for key,target in targets:
                assert abs(record[key]-target)<.04,record
            if args.phone:
                page.set_viewport_size({'width':760,'height':365})
                frame(2,'landscape')
                page.set_viewport_size(viewport)
                frame(2,'return')
            page.locator('[data-clock-action=detail]').click()
            page.locator('.rf-launch-log').wait_for(state='visible')
            assert ('14.96' if args.vx else '15.75') in page.locator('.rf-launch-log [data-reading=kilometre]').inner_text()
            shot('log')
            page.locator('[data-clock-action=return]').click()
            page.wait_for_function("""()=>{
              runDrive.advance(1)
              return document.querySelector('.rf-launch')?.dataset.phase==='armed'
            }""",polling=95)
            restarted=frame(4,'restart')
            assert restarted['speed']==restarted['seconds']==0
            start=page.evaluate("cityProbe.scene.getObjectByName('Coupe · axles').parent.position.toArray()")
            assert start[0]**2+start[2]**2<3,start
            page.keyboard.press('h')
            assert not page.locator('[data-clock-action=return]').is_visible()
            page.locator('[data-action=launch]').click()
            assert not page.locator('.rf-launch').is_visible()
            page.keyboard.press('u')
            page.keyboard.press('h')
            assert ('412' if args.vx else '332') in page.locator('.rf-launch-log [data-reading=peak]').inner_text()
            if args.vx:
                saved=page.locator('.rf-launch-log [data-reading=sprint] span').last.inner_text()
                assert f"{record['sprint']:.3f}" in saved,saved
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            result=page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
            assert not errors,errors
            assert not any(result['three'].values()) and not any(result['gl']['unreleased'].values()),result
            print('Disposed',json.dumps(result),flush=True)
        finally:
            browser.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    cli.add_argument('--ms',type=int,choices=[50,100,400],default=50,help='Milliseconds between draws')
    cli.add_argument('--link',action='store_true')
    cli.add_argument('--vx',action='store_true')
    cli.add_argument('--phone',action='store_true')
    cli.add_argument('--compact',action='store_true')
    cli.add_argument('--zh',action='store_true')
    cli.add_argument('--ui',action='store_true',help='Advance the simulation with the world render skipped.')
    cli.add_argument('--output',type=Path)
    check(cli.parse_args())
