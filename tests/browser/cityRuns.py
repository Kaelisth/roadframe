"""Drive the entire default offline course in a production build.
Use --live for the curved Shibuya trial. A synthetic standard controller reads the public route geometry from the worker response. Neither variant
writes to the driver, trip, scene or any simulation state.
"""
import argparse
import os
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from roadTrips import PAD

# Keep a read-only snapshot of the itinerary returned to the real UI.
WATCH = """
window.Worker=class extends window.Worker{
 constructor(...args){
  super(...args)
  this.addEventListener('message',event=>{
    if(event.data?.board?.sprint)window.offers=event.data.board
  })
 }
}
"""
FOLLOW = """
()=>{
  const trip=offers.sprint, path=trip.legs[0].route.path
  const car=cityProbe.scene.getObjectByName('Coupe · axles').parent
  const clamp=(n,a,b)=>Math.min(b,Math.max(a,n))
  const at=s=>{
    const i=path.findIndex(p=>p.s>=s)
    if(i<0)return path.at(-1)
    if(!i)return path[0]
    const p=path[i],a=path[i-1],f=(s-a.s)/(p.s-a.s)
    return {x:a.x+(p.x-a.x)*f,z:a.z+(p.z-a.z)*f}
  }
  let maxDistance=0,meters=0,prev=0
  for(let i=0;i<1700;i++){
    const {x,z}=car.position
    let away=Infinity, nearest=0
    for (let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],ds=b.s-a.s
      const along=clamp(((x-a.x)*(b.x-a.x)+(z-a.z)*(b.z-a.z))/ds,0,ds)
      const p=at(a.s+along),d=Math.hypot(x-p.x,z-p.z)
      if(d<away){nearest=a.s+along;away=d}
    }
    maxDistance=Math.max(maxDistance,away)
    const ahead=at(nearest+38), behind=at(Math.max(0,nearest-3))
    const bend=Math.hypot(ahead.x-behind.x,ahead.z-behind.z)<Math.min(nearest,3)+37 && nearest<trip.length-36
    const target=at(nearest+(bend?11:10))
    const yaw=Math.atan2(target.x-x,z-target.z)+car.rotation.y
    const delta=Math.atan2(Math.sin(yaw),Math.cos(yaw))
    const input=clamp(2.7*delta,-1,1)
    pad.axes[0]=Math.sign(input)*(.137+.863*Math.pow(Math.abs(input),.7))
    const speed=(nearest-prev)/.05
    pad.buttons[7].value=speed<(bend?6:17)?1:0
    pad.buttons[6].value=speed>(bend?7:18)?.74:0
    prev=nearest
    meters=nearest
    runDrive.advance(1)
    if(nearest>trip.length-1 || away>25)break
  }
  pad.axes[0]=pad.buttons[7].value=pad.buttons[6].value=0
  runDrive.advance(2)
  return {meters,maxDistance,total:trip.length}
}
"""

def check(url, live, archive):
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
        try:
            page=b.new_page(viewport={'width':560,'height':376},locale='en-US',service_workers='block')
            page.set_default_timeout(160000)
            errors=[]
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            page.on('pageerror',lambda e:errors.append(str(e)))
            if archive:
                import re
                from pathlib import Path
                def archived(route):
                    tile=re.search(r'/(\d+)/(\d+)/(\d+)\.pbf',route.request.url)
                    if tile:
                        path=Path(archive)/('-'.join(tile.groups())+'.pbf')
                        if path.exists():
                            route.fulfill(path=path,content_type='application/x-protobuf')
                        else:
                            route.fulfill(status=404)
                    else:
                        route.fulfill(json={'maxzoom':14,'tiles':['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf']})
                page.route('https://tiles.openfreemap.org/**',archived)
                live=True
            elif not live:
                page.route('https://tiles.openfreemap.org/**',lambda r:r.fulfill(json={'tiles':[]}))
            for filename in ('webgl-resources.js','city-visual-probe.js'):
                page.add_init_script(path=HERE/filename)
            page.add_init_script(PAD)
            page.add_init_script(WATCH)
            page.add_init_script(CLOCK)
            page.goto(url,wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.evaluate("""()=>{
              // During no-display steps the probe skips all passes. Skip
              // their corresponding target clears too, to avoid enqueueing
              // thousands of empty MSAA/depth clears on a software GPU.
              const r=cityProbe.renderer,clear=r.clear.bind(r)
              r.clear=(...args)=>{if(!cityProbe.loading)clear(...args)}
            }""")
            def act(name):
                page.locator('[data-action='+name+']').first.evaluate('b=>b.click()')
            def settle():
                page.wait_for_function("""live=>{
                  runDrive.advance(1)
                  const q=cityProbe.snap()
                  return q.tiles===9 && (!live || q.live===9)
                }""",arg=live,polling=85)
                page.evaluate('runDrive.advance(32)')
            def book():
                page.keyboard.press('j')
                page.wait_for_function("document.querySelector('.rf-runs[open] [data-action=start-trip]')?.disabled===false")
            settle()
            page.evaluate('runDrive.advance(1,true)')
            book()
            assert page.evaluate('offers.sprint.length>335 && !!offers.delivery && offers.sights.length>0')
            act('start-trip')
            page.wait_for_function("!document.querySelector('.rf-runs[open]')")
            page.evaluate('runDrive.advance(2,true)')
            checkline="!!cityProbe.scene.getObjectByName('City run')"
            assert page.evaluate(checkline)
            page.locator('[data-quality=fast]').evaluate('e=>e.click()')
            page.bring_to_front()
            print('Follow',page.evaluate(FOLLOW),flush=True)
            page.evaluate('runDrive.advance(3)')
            result=page.locator('.rf-run-key').inner_text()
            print('Time trial',result,flush=True)
            assert 'New personal best' in result and not page.evaluate(checkline),result
            assert page.evaluate("JSON.parse(localStorage.getItem('roadframe.runs.v1')).length===1")
            book()
            assert page.locator('.rf-run-list > *').count()>=3
            assert page.evaluate("JSON.parse(localStorage.getItem('roadframe.ghosts.v1'))[0].splits.length>=2")
            assert page.locator('[data-action=retry-trip]').is_visible()
            act('retry-trip')
            page.evaluate('runDrive.advance(2)')
            assert 'Personal best' in page.locator('.rf-run-key').inner_text()
            # Leave the car still after an initial tap. The recorded lap is
            # now out in front of us, with its own depth-tested silhouette.
            page.keyboard.down('w')
            page.evaluate('runDrive.advance(6)')
            page.keyboard.up('w')
            page.evaluate('runDrive.advance(54); runDrive.advance(1,true)')
            assert page.evaluate("!!cityProbe.scene.getObjectByName('Time trial · ghost')?.visible")
            print('Personal best replay',page.locator('.rf-run-key').inner_text(),flush=True)
            book()
            act('other-trip')
            page.evaluate('runDrive.advance(1)')
            assert page.evaluate("!cityProbe.scene.getObjectByName('Time trial · ghost')")
            act('location')
            act('teleport')
            settle()
            book()
            page.locator('[data-trip=rally]').evaluate('b=>b.click()')
            assert 'Target time' in page.locator('.rf-run-info').inner_text()
            assert not page.locator('[data-action=cruise]').is_visible()
            tape=page.evaluate("localStorage.getItem('roadframe.ghosts.v1')")
            act('start-trip')
            page.evaluate('runDrive.advance(3)')
            assert 'Regularity rally' in page.locator('.rf-run-key').inner_text()
            print('Regularity',page.evaluate(FOLLOW),flush=True)
            page.evaluate('runDrive.advance(3)')
            score=page.locator('.rf-run-key').inner_text()
            print(score,flush=True)
            assert '/ 1000' in score and not page.evaluate(checkline),score
            assert page.evaluate("localStorage.getItem('roadframe.ghosts.v1')")==tape
            assert page.evaluate("JSON.parse(localStorage.getItem('roadframe.runs.v1')).length===2")
            act('location')
            act('teleport')
            settle()
            book()
            page.locator('[data-trip=delivery]').evaluate('b=>b.click()')
            act('start-trip')
            page.evaluate('runDrive.advance(3,true)')
            assert 'Collect' in page.locator('.rf-run-key').inner_text()
            assert page.evaluate(checkline)
            page.keyboard.press('g')
            assert page.locator('.rf-atlas').is_visible()
            page.keyboard.press('g')
            act('location')
            act('teleport')
            settle()
            assert not page.evaluate(checkline)
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            resources=page.evaluate('graphicsProbe.resources()')
            assert all(n==0 for n in resources['alive'].values()),resources
            for name in ['Buffer','VertexArray','Renderbuffer','Program']:
                assert not resources['unreleased'][name],resources
            assert not errors,errors
            print('Complete trial, local best, delivery, atlas, teleport cancellation and GL disposal passed.')
        finally:
            b.close()

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('url',nargs='?',default='http://127.0.0.1:3000')
    args.add_argument('--live',action='store_true')
    args.add_argument('--archive',help='Directory of saved OpenFreeMap parent PBFs for a repeatable test')
    options=args.parse_args()
    check(options.url,options.live,options.archive)
