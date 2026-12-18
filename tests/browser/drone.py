"""Real control paths for flight in a production browser. No camera injection.
Preroll the clock between WebGL exposures to keep software rendering cheap.
"""
import argparse
import json
import math
import os
from time import monotonic
from pathlib import Path

from playwright.sync_api import sync_playwright

from drive import CLOCK, HERE

TOOLS = """() => {
  const q=cityProbe,r=q.renderer
  const orig=r.clear.bind(r)
  r.clear=(...a)=>{if(!q.loading)orig(...a)}
  window.eye=()=>[...q.camera.position.toArray(),...q.camera.quaternion.toArray(),q.camera.fov]
  window.hit=()=>{
    const seen={}
    for(const sel of ['.rf-stick','.rf-lift button','[data-lens=fly]','[data-lens=circle]',
        '[data-lens=lock]','[data-lens=angle]','[data-lens=shutter]','[data-lens=exit]',
        '[data-lens=sky]','#rf-adjust','.rf-flight-readout']){
      const el=document.querySelector(sel)
      const {x,y,width:w,height:h}=el.getBoundingClientRect()
      const under=document.elementFromPoint(x+w*.5,y+h*.5)
      if(!w||!h||x<0||y<0||x+w>innerWidth+.5||y+h>innerHeight+.5||
        (!el.contains(under)&&sel!=='.rf-flight-readout')) seen[sel]=[x,y,w,h,under?.outerHTML?.slice(0,58)]
    }
    return seen
  }
}"""


def run(args):
    with sync_playwright() as driver:
        browser=driver.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=[
          '--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
          '--disable-accelerated-2d-canvas','--disable-gpu-compositing'])
        try:
            phone=args.phone
            w,h=(387,805) if phone else (850,510)
            page=browser.new_page(viewport=dict(width=w,height=h),is_mobile=phone,has_touch=phone,
                                  service_workers='block',locale='zh-CN' if phone else 'en-US')
            errors=[]
            # Full 4 MP prints can take several minutes on a shared software GL
            # renderer. Navigation and normal UI checks keep a much shorter bound.
            page.set_default_timeout(180000)
            page.on('pageerror',lambda message: errors.append(str(message)))
            page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK)
            page.route('https://tiles.openfreemap.org/**',lambda r:r.fulfill(json={'tiles':[]}))
            settings='fast&lang=zh' if phone else 'high&lang=en'
            page.goto(args.url+'?city=tokyo&source=atlas&time=dusk&weather=clear&wet=0&quality='+settings)
            page.wait_for_function('runDrive.ready')
            page.wait_for_function('()=>{runDrive.advance(1);return !!cityProbe.camera}',polling=150)
            page.evaluate(TOOLS)
            page.wait_for_function("""()=>{
              runDrive.advance(2)
              return cityProbe.tiles().length===9&&cityProbe.scene.getObjectByName('Shibuya · surveyed skyline')&&
                cityProbe.tiles().every(t=>cityProbe.tileSources.get(t.name)==='archive')
            }""",polling=120)

            def tick(n):
                return page.evaluate('n=>{runDrive.advance(n);return eye()}',n)

            def click(key):
                el=page.locator('[data-lens='+key+']')
                timeout=480000 if key=='shutter' else 60000
                el.tap(timeout=timeout) if phone else el.click(timeout=timeout)

            def frame(name):
                data=page.evaluate("""()=>{
                  graphicsProbe.capture('frame')
                  runDrive.advance(1,true)
                  const s=cityProbe.snap(),pixels=graphicsProbe.images.frame
                  let k=0
                  for(let i=0;i<pixels.length;i+=4)if((pixels[i]+pixels[i+1]+pixels[i+2])<12)k++
                  return {eye:eye(),calls:s.calls,triangles:s.triangles,black:k*4/pixels.length}
                }""")
                print(name,json.dumps(data),flush=True)
                if args.output:
                    page.screenshot(path=args.output/(name+'.jpg'),quality=95)
                assert data['black']<.02 and data['triangles']>65000,data
                assert not errors,errors
                return data['eye']

            tick(14)
            if phone:
                page.locator('[data-action=studio]').first.evaluate('b=>b.click()')
            else:
                page.keyboard.press('k')
            page.locator('.rf-studio[open]').wait_for()
            start=tick(6)
            click('fly') if phone else page.keyboard.press('n')
            tick(8)
            assert page.locator('[data-lens=fly]').get_attribute('aria-pressed')=='true'
            if phone:
                for x,y in [(320,568),(710,320),(568,320),(844,390),(w,h)]:
                    page.set_viewport_size(dict(width=x,height=y))
                    tick(5)
                    hit=page.evaluate('hit()')
                    assert not hit,(x,y,hit)
            assert not page.evaluate('hit()')
            a=frame('launch')
            assert abs(a[0]+42)<.5 and abs(a[2]-180)<.5 and 141<a[1]<146
            click('angle') if phone else page.keyboard.press('x')
            park=tick(8)
            assert math.dist(a[:3],park[:3])>90
            click('circle') if phone else page.keyboard.press('o')
            moving=tick(45)
            assert math.dist(park[:3],moving[:3])>19
            assert page.locator('[data-lens=circle]').get_attribute('aria-pressed')=='true'
            click('lock') if phone else page.keyboard.press('f')
            tick(30)
            if phone:
                touch=page.context.new_cdp_session(page)

                def point(sel,y,pointer):
                    b=page.locator(sel).bounding_box()
                    return dict(id=pointer,x=b['x']+b['width']*.5,y=b['y']+b['height']*y)

                old=tick(1)
                thumb=point('.rf-stick',.19,1)
                up=point('[data-lens=ascend]',.5,2)
                for points in [[thumb],[thumb,up]]:
                    touch.send('Input.dispatchTouchEvent',dict(type='touchStart',touchPoints=points))
                changed=tick(21)
                touch.send('Input.dispatchTouchEvent',dict(type='touchCancel',touchPoints=[]))
                rested=tick(62)
                assert math.dist(old[:3],changed[:3])>12 and changed[1]>old[1]+4,(old,changed)
                assert math.dist(rested[:3],tick(30)[:3])<.1
                assert not page.locator('.rf-stick b').evaluate('el=>el.style.transform')
            else:
                page.keyboard.down('Shift')
                page.keyboard.down('w')
                page.keyboard.down('q')
                old=tick(1)
                active=tick(14)
                page.evaluate("window.dispatchEvent(new Event('blur'))")
                stopped=tick(60)
                for key in ['Shift','w','q']:
                    page.keyboard.up(key)
                assert math.dist(old[:3],active[:3])>18 and active[1]<old[1]-3
                assert math.dist(stopped[:3],tick(25)[:3])<.1

            page.keyboard.press('h')
            page.keyboard.press('x')
            tick(5)
            assert not page.locator('[data-lens=fly]').is_visible()
            ready=frame('crossing')
            page.keyboard.press('h')
            start_print=monotonic()
            click('shutter')
            page.locator('.rf-print img').wait_for(state='visible')
            shot=page.locator('.rf-print img').evaluate("""async el=>{
              await el.decode()
              return [el.naturalWidth,el.naturalHeight,(await (await fetch(el.src)).blob()).size]
            }""")
            print('PNG',shot,'seconds',round(monotonic()-start_print,2),flush=True)
            assert shot[0]>=w and shot[1]>=h and shot[2]>20000
            if args.output:
                with page.expect_download() as download:
                    page.locator('.rf-print a[download]').click()
                download.value.save_as(args.output/'crossing.png')
            assert math.dist(ready,tick(80))<.00001
            click('back')
            click('fly') if phone else page.keyboard.press('n')
            end=tick(8)
            print('land',start,end,flush=True)
            assert math.dist(end,start)<.00001
            assert not page.locator('.rf-hovercraft').is_visible()
            click('fly')
            tick(4)
            click('exit')
            assert not page.locator('.rf-studio').is_visible()
            tick(3)
            page.keyboard.press('k')
            tick(4)
            assert page.locator('[data-lens=fly]').get_attribute('aria-pressed')=='false'
            click('fly')
            tick(8)
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            mem=page.evaluate('cityProbe.renderer.info.memory')
            gl=page.evaluate('graphicsProbe.resources()')
            print('disposed',mem,gl['unreleased'],gl['alive'],flush=True)
            assert not errors,errors
            assert mem['geometries']==mem['textures']==0
            assert not any(gl['alive'].values())
            assert all(gl['unreleased'][k]==0 for k in ('Buffer','VertexArray','Renderbuffer','Program'))
            assert gl['unreleased']['Texture']<=4 and gl['unreleased']['Framebuffer']<=3
        finally:
            browser.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    cli.add_argument('--phone',action='store_true')
    cli.add_argument('--output',type=Path)
    options=cli.parse_args()
    if options.output:
        options.output.mkdir(parents=True,exist_ok=True)
    run(options)
