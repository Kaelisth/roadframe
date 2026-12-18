"""Exercise the public photo challenges and local album in a built client.
No transforms or game data are injected. Only the clock and user inputs
are controlled. Real WebGL frames are rendered at shutter time.
"""
import argparse
import hashlib
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE

# Include the two directions, both forms of zoom and the pano challenge.
TASKS = {
    "tokyo":"car", "san-francisco":30, "new-york":72, "paris":"car",
    "gate":68, "brooklyn":"car", "eiffel":"scene", "tokyo-tower":71,
    "monaco":73, "fuji":26, "bixby":"scene", "iroha":"car", "furka":"car", "monument":"scene","atlantic":29
}
DIAL = """([name,n])=>{
  document.querySelector('[data-dial='+name+']').click()
  const adjust=document.querySelector('.rf-studio input')
  adjust.value=n
  adjust.dispatchEvent(new Event('input',{bubbles:true}))
}"""
READ = """()=>{
 const get=s=>document.querySelector(s)
 return [get('[data-lens=guide] b').textContent,get('[data-aim]').textContent,
   get('[data-style]').classList.contains('earned'),get('[data-subject]').classList.contains('earned'),
   get('.rf-shot-pin').style.cssText]
}"""
# Search the visible lens dials and use the normal HUD as feedback. No
# dependence on challenge coordinates, internal lens state or code symbols.
ALIGN = """style=>{
 const dial="""+DIAL+"""
 const read="""+READ+"""
 const btn=k=>document.querySelector('[data-lens='+k+']')
 if(!btn('bearing').hidden)btn('bearing').click()
 if(style==='scene')btn('car').click()
 else if(typeof style==='number')dial(['fov',style])
 runDrive.advance(6)
 if(read()[0]==='★★★')return read()
 for(const fov of (style==='car'?[68,85]:[0])) {
  if(fov)dial(['fov',fov])
  for(const rise of [8,12,16,19,23,28,33,38,4,0,-5,-9,-14,-20]) {
    dial(['rise',rise])
    runDrive.advance(6)
    const found=read()
    if(found[0]==='★★★')return found
  }
 }
 return read()
}"""

def exercise(options):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            size=(390,844) if options.phone else (970,592)
            page=browser.new_page(viewport=dict(zip(('width','height'),size)),
                locale='zh-CN' if options.phone else 'en-US',is_mobile=options.phone,
                has_touch=options.phone,service_workers='block')
            page.set_default_timeout(145000)
            errors=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
            for filename in ('webgl-resources.js','city-visual-probe.js'):
                page.add_init_script(path=HERE/filename)
            page.add_init_script(CLOCK)
            if options.session:
                page.add_init_script("Object.defineProperty(window,'indexedDB',{get(){throw new Error('Blocked')}})")
            url=options.url+'?city=monument&source=atlas&weather=clear&wet=0&car=s72&quality='+options.quality
            page.route("https://tiles.openfreemap.org/**",lambda route:route.fulfill(json={"tiles":[]}))
            def snap(label,frame=False):
                if not options.output:
                    return
                if frame:
                    page.evaluate('runDrive.advance(1,true)')
                page.evaluate('document.fonts.ready')
                page.screenshot(path=options.output/(label+'.jpg'),quality=94,animations='disabled')
            def ready():
                page.wait_for_function('runDrive.ready')
                page.evaluate("""()=>{
                  const r=cityProbe.renderer,clear=r.clear.bind(r)
                  r.clear=(...a)=>{ if(!cityProbe.loading)clear(...a) }
                }""")
                settle()
            def settle():
                page.wait_for_function("""()=>{
                  runDrive.advance(1)
                  return cityProbe.snap().tiles===9 && cityProbe.tiles().every(o=>cityProbe.tileSources.get(o.name)==='archive')
                }""",polling=95)
                page.evaluate('runDrive.advance(18)')
            def tap(s):
                el=page.locator(s).first
                el.wait_for(state='visible',timeout=17000)
                if options.phone:el.tap()
                else:el.click()
            def downloaded(selector):
                with page.expect_download() as dl:tap(selector)
                data=dl.value.path().read_bytes()
                assert data.startswith(b'\x89PNG') and len(data)>150000
                return hashlib.sha256(data).hexdigest()
            def book(key):
                page.keyboard.press('l')
                tap('[data-page='+key+']')
            page.goto(url,wait_until='domcontentloaded')
            ready()
            photos={}
            failed=[]
            for i,(code,style) in enumerate(TASKS.items()):
                book('shots')
                if not i:
                    assert page.locator('[data-page=shots]').get_attribute('aria-pressed')=='true'
                    snap('assignments')
                tap('[data-shot='+code+']')
                settle()
                page.keyboard.press('k')
                assert page.locator('#rf-challenge').is_visible(),code
                rating=page.evaluate(ALIGN,style)
                print(code,rating,flush=True)
                snap('aim-'+code,True)
                if rating[0]!='★★★':failed.append(code)
                if not options.survey and (options.all or code in ['tokyo','gate','iroha','monument']):
                    tap('[data-lens=shutter]')
                    page.wait_for_function("document.querySelector('.rf-print img').naturalWidth>0")
                    assert '★★★' in page.locator('[data-rating]').inner_text()
                    if not photos or code=='monument':
                        tap('[data-lens=keep]')
                        page.wait_for_function("document.querySelector('[data-kept]').textContent.length>0")
                        assert page.locator('[data-lens=keep]').is_disabled()
                        photos[code]=downloaded('.rf-print a')
                    snap('print-'+code)
                page.keyboard.press('k')
                page.evaluate('runDrive.advance(2)')
                assert not errors,errors
            assert not failed,failed
            if not options.survey:
                if not options.session:
                    page.reload(wait_until='domcontentloaded')
                    ready()
                assert page.locator('[data-finish=flare]').is_enabled()
                book('album')
                page.wait_for_function("document.querySelectorAll('[data-collection] button').length===2")
                page.wait_for_function("Array.from(document.querySelectorAll('[data-collection] img')).every(img=>img.naturalWidth>0)")
                snap('album')
                tap('[data-collection] button')
                page.wait_for_function("document.querySelector('.rf-lightbox img').naturalWidth>0")
                assert downloaded('.rf-lightbox a')==photos['monument']
                snap('view')
                tap('[data-remove]')
                tap('[data-cancel-delete]')
                tap('[data-remove]')
                tap('[data-confirm-delete]')
                page.wait_for_function("document.querySelectorAll('[data-collection] button').length===1")
                tap('[data-collection] button')
                assert downloaded('.rf-lightbox a')==photos['tokyo']
                tap('[data-revisit]')
                settle()
                assert page.locator('[data-lens=guide]').count()==1
                assert page.locator('.rf-journal').is_hidden()
                assert page.locator('[data-field=tile]').text_content().replace(' ','').startswith('15/29099/')
                print('Saved PNGs match after reopen. Album deletion and revisit passed.')
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            resources=page.evaluate('graphicsProbe.resources()')
            assert all(n==0 for n in resources['alive'].values()),resources
            for name in ['Buffer','VertexArray','Renderbuffer','Program']:
                assert not resources['unreleased'][name],resources
            assert not errors,errors
            print(f'{len(TASKS)} viewfinders and disposal passed.')
        finally:
            browser.close()

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    args.add_argument('--phone',action='store_true')
    args.add_argument('--session',action='store_true',help='Deny IndexedDB and use an in-memory album')
    args.add_argument('--survey',action='store_true',help='Test projections only, without a shutter')
    args.add_argument('--all',action='store_true',help='Expose every print instead of a sample of four')
    args.add_argument('--quality',choices=('fast','high'),default='fast')
    args.add_argument('--output',type=Path,help='Optional folder for screenshots')
    options=args.parse_args()
    if options.output:options.output.mkdir(exist_ok=True,parents=True)
    exercise(options)
