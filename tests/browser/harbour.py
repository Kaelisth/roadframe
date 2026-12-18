"""Drive the actual circuit in a production build. The cup driver reads
the shipped public racing line and presses only standard pad controls.
The tourist run uses the built-in cruise. GPU checkpoints use real draws.
"""
import argparse
import os
import struct
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK,HERE
from roadTrips import PAD


TRACK=r"""
line=>{
  const t=window.trial={progress:0,high:0,delta:0,bore:0,lateral:0}
  const r=cityProbe.renderer
  for(const name of ['clear','clearColor','clearDepth','clearStencil']){
    const call=r[name].bind(r)
    r[name]=(...a)=>{if(!cityProbe.loading)call(...a)}
  }
  let u=0,prev,old=0,speed=0
  const car=()=>cityProbe.scene.getObjectByName('Coupe · axles').parent
  const get=i=>line[(Math.floor(i)+line.length)%line.length]
  const ds=3308.413/2048
  const sample=i=>{
    const x=get(i),y=get(i+1),f=i-Math.floor(i)
    return [x[0]*(1-f)+y[0]*f,x[1]*(1-f)+y[1]*f]
  }
  const theta=i=>{
    const p=sample(i-2),q=sample(i+2)
    return Math.atan2(q[0]-p[0],p[1]-q[1])
  }
  const clamp=(n,x,y)=>Math.max(x,Math.min(y,n))
  const angle=x=>Math.atan2(Math.sin(x),Math.cos(x))
  const limits=line.map((_,i)=>{
    const curve=Math.abs(angle(theta(i+2.23)-theta(i-2.23)))/(4.46*ds)
    return Math.min(28.8,Math.sqrt(6.4/Math.max(.0001,curve)),.957/Math.max(.0001,curve))
  })
  for(let i=4095;i>=0;i--){
    const j=i%2048
    limits[j]=Math.min(limits[j],Math.sqrt(limits[(j+1)%2048]**2+12*ds))
  }
  const advance=runDrive.advance
  runDrive.advance=(n,show=false)=>{
    if(!runDrive.tracking)return advance(n,show)
    for(let k=0;k<n;k++){
      const player=car(),{x,y,z}=player.position
      const oldU=u
      let error=Infinity,match=oldU
      for(let i=Math.floor(oldU)-3;i<oldU+5;i++){
        const p=get(i),q=get(i+1),dx=q[0]-p[0],dz=q[1]-p[1]
        const f=clamp(((x-p[0])*dx+(z-p[1])*dz)/(dx*dx+dz*dz),0,1)
        const d=Math.hypot(p[0]+f*dx-x,p[1]+f*dz-z)
        if(d<error){error=d;match=i+f}
      }
      u=match
      const i=Math.floor(u)
      if(t.racing){
        const look=clamp(2.34+.407*speed,2.74,11)
        const aim=sample(u+look/ds),dx=aim[0]-x,dz=aim[1]-z
        const e=angle(Math.atan2(dx,-dz)+player.rotation.y)
        const steering=clamp(2*Math.sin(e)*(3.5+speed)*(1+.033*speed)/
          (Math.max(1.9,Math.hypot(dx,dz))*t.yaw),-1,1)
        const linear=(Math.sqrt(.48*.48+4*.52*Math.abs(steering))-.48)/1.04
        pad.axes[0]=Math.sign(steering)*(.135+.865*linear)
        const speedTarget=limits[(i+1+2048)%2048]
        const pedal=clamp((speedTarget-speed)*.363,-.80,.892)
        pad.buttons[7].value=Math.max(0,pedal)
        pad.buttons[6].value=Math.max(0,-pedal)
        pad.buttons[0].pressed=true
      }
      advance(1,show&&k===n-1)
      t.progress=u*ds
      t.high=Math.max(t.high,y)
      t.delta=Math.max(t.delta,Math.abs(y-(prev??y)))
      t.lateral=Math.max(t.lateral,error)
      speed=(runDrive.metres-old)/.05
      prev=y
      old=runDrive.metres
      const s=t.progress%3308.413
      if(s>1545&&s<1830){
        t.bore++
        const gap=cityProbe.camera.position.y-y
        if(gap<.294||gap>5.78)t.badHeight=gap
        if(cityProbe.scene.getObjectByName('Local rain')?.visible)t.leak=true
      }else if(s>1971&&s<2103&&cityProbe.scene.getObjectByName('Local rain')?.visible)t.outside=true
    }
  }
}
"""


def check(options):
    path=HERE.parent.parent/'src/data/atlas/harbour/lap.bin'
    samples=[]
    x=z=0
    for dx,dz,_,_ in struct.iter_unpack('<hhHH',path.read_bytes()):
        x+=dx
        z+=dz
        samples.append([x/1024,z/1024])
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
                  '--disable-accelerated-2d-canvas','--disable-gpu-compositing'])
        try:
            w,h=(393,829) if options.phone else (976,578)
            page=browser.new_page(viewport={'width':w,'height':h},locale='en-US',is_mobile=options.phone,
                                  device_scale_factor=2 if options.phone else 1,has_touch=options.phone,
                                  service_workers='block')
            page.set_default_timeout(152000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.on('console',lambda m:errors.append(m.text) if m.type=='error' else None)
            for name in ['webgl-resources.js','city-visual-probe.js']:page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK+PAD+"""
              window.contexts=[]
              window.AudioContext=class extends AudioContext{
                constructor(...args){super(...args);contexts.push(this)}
              }
            """)
            page.add_init_script("""
              window.construction={created:0,active:0,done:0,parts:0}
              const jobs=window.construction
              const blocked=BLOCK
              window.Worker=class extends Worker{
                constructor(url,...args){
                  if(blocked)throw new DOMException('Worker disallowed by host','SecurityError')
                  super(url,...args)
                  this.addEventListener('message',e=>{if(e.data?.part)jobs.parts++})
                }
                postMessage(data,...args){
                  if(data?.part&&!this.recorded){
                    jobs.created++;jobs.active++
                    this.recorded=true
                  }
                  super.postMessage(data,...args)
                }
                terminate(){
                  if(this.recorded){
                    jobs.done++;jobs.active--
                    this.recorded=false
                  }
                  super.terminate()
                }
              }
            """.replace("BLOCK",str(options.blocked).lower()))
            page.route("https://tiles.openfreemap.org/**",lambda r:r.fulfill(json={"tiles":[]}))
            params='?city=monaco&source=atlas&time='+options.time+'&weather='+options.weather+'&lang=en&car='+options.car+'&quality='
            page.goto(options.url+params+('fast' if options.phone else 'high'),wait_until='domcontentloaded')
            page.wait_for_function('runDrive.ready')
            page.wait_for_function("""()=>{
              runDrive.advance(1)
              return !!cityProbe.scene?.getObjectByName('Coupe · axles')
            }""",polling=65)
            page.evaluate(TRACK,samples)
            def settle():
                # If a host blocks workers the worker message trace is
                # empty by design. Check the actual attached tiles and HUD.
                page.wait_for_function("""blocked=>{
                  runDrive.advance(1)
                  const source=document.querySelector('[data-field=source]')?.textContent
                  return cityProbe.snap().tiles===9 && source==='OSM Offline' &&
                    (blocked||cityProbe.tiles().every(o=>cityProbe.tileSources.get(o.name)==='archive'))
                }""",arg=options.blocked,polling=77)
            def advance(n):
                page.evaluate('n=>runDrive.advance(n)',n)
            def click(selector):
                el=page.locator(selector).first
                if options.phone:el.tap()
                else:el.click()
            def tap(action):
                click('[data-action='+action+']')
            def snap(name):
                page.evaluate('runDrive.advance(1,true)')
                print(name,page.locator('.rf-run-key').inner_text().replace('\n',' '),
                    page.evaluate('()=>{const q=cityProbe.snap();return [q.tiles,q.calls,q.triangles,q.textures]}'),flush=True)
                if options.output:page.screenshot(path=options.output/(name+'.jpg'),quality=95,animations='disabled')
            settle()
            print('Settled',page.evaluate("[construction,cityProbe.snap().tiles]"),flush=True)
            complete="""()=>{runDrive.advance(1);return ['Riviera · surveyed buildings','Port Hercule and the Maritime Alps',
              'Port Hercule · yachts and pontoons','Riviera · surveyed gardens','Harbour · guard rails and gallery',
              'Club terraces · spectators and pit crews'].every(n=>cityProbe.scene.getObjectByName(n))}"""
            page.wait_for_function(complete,polling=72)
            print('Complete',page.evaluate('construction'),flush=True)
            if not options.blocked:
                assert page.evaluate("construction.parts===5 && !construction.active")
            if options.lifecycle:
                def jump(code):
                    tap('settings')
                    page.locator('[name=destination]').select_option(code)
                    tap('teleport')
                    print('Jump',code,flush=True)
                    advance(3)
                def inspect(event):
                    assert not errors,errors
                    tap('settings')
                    assert page.locator('[data-action=real-buildings]').is_disabled() is event
                    tap('settings-close')
                    assert bool(page.evaluate("!!cityProbe.scene.getObjectByName('Monte Carlo · Port Hercule')")) is event
                inspect(True)
                jump('monte-carlo')
                settle()
                advance(8)
                inspect(False)
                snap('street')
                # Interrupt in-flight fabrication before its last asset is
                # decoded. Both transitions must finish on the current city.
                jump('monaco')
                page.wait_for_function("""()=>{
                  runDrive.advance(1)
                  return !!cityProbe.scene.getObjectByName('Monte Carlo · Port Hercule')
                }""",polling=32)
                jump('paris')
                settle()
                advance(7)
                inspect(False)
                snap('paris')
                jump('monaco')
                settle()
                page.wait_for_function(complete)
                advance(6)
                inspect(True)
                assert page.evaluate("construction.active===0 && construction.done===construction.created")
                print('Build lifetime',page.evaluate("construction"))
            advance(14)
            snap('grid')
            tap('drives')
            page.locator('[data-laps="5"]').wait_for()
            click('[data-laps="5"]')
            text=page.locator('.rf-run-total').inner_text()
            print('Endurance',text,flush=True)
            assert '16.5' in text
            click(f'[data-laps="{options.laps}"]')
            if options.cup:click('[data-trip=cup]')
            tap('start-trip' if options.cup else 'cruise')
            advance(1)
            page.keyboard.press('m')
            page.wait_for_function("contexts.some(ctx=>ctx.state==='running')",timeout=10000)
            page.evaluate('rate=>trial.yaw=rate',2.34 if options.car=='f6' else 2.15)
            page.evaluate('runDrive.tracking=true;trial.racing='+str(options.cup).lower())
            if options.cup:
                advance(26)
                snap('lights')
                assert page.evaluate("runDrive.metres")<.04
            if options.car=='f6' and options.cup:
                # Both close and reduced geometry participate in the wet
                # mirror. Half floats propagate an undefined normal through
                # several pixels of reflection, AA and the visor filter.
                page.keyboard.press('c')
                page.wait_for_function("""()=>{
                  runDrive.advance(1)
                  const scene=cityProbe.scene
                  const others=scene.children.filter(o=>o.name.startsWith('Road Cup ·'))
                  return scene.getObjectByName('Driver · F6 cockpit') && others.length===3 &&
                      others.every(o=>o.geometry===others[0].geometry)
                }""",polling=64)
                page.evaluate("""()=>{
                  const r=cityProbe.renderer,draw=r.render
                  window.hdrReport={targets:0,invalid:0,mirrors:0}
                  window.stopRead=()=>{r.render=draw}
                  r.render=(s,c)=>{
                    const result=draw.call(r,s,c)
                    const t=r.getRenderTarget()
                    if(!cityProbe.loading&&t&&!t.texture.isCubeTexture&&t.texture.type===1016&&t.height>=108){
                      const buf=new Uint16Array(t.width*t.height*4)
                      r.readRenderTargetPixels(t,0,0,t.width,t.height,buf)
                      hdrReport.targets++
                      if(c.name==='Street reflection')hdrReport.mirrors++
                      for(let j=0;j<buf.length;j++)if((buf[j]&0x7c00)===0x7c00)hdrReport.invalid++
                    }
                    return result
                  }
                }""")
                # Skipped fixed-step frames update the mirror's cache
                # clock. Let the 74 ms stationary cache expire so the
                # first displayed frame includes both real captures.
                page.wait_for_timeout(104)
                snap('seat')
                page.evaluate('stopRead()')
                counts=page.evaluate('hdrReport')
                print('HDR',counts,flush=True)
                assert not counts['invalid']
                if not options.phone and options.weather=='rain':
                    assert counts['targets']>2 and counts['mirrors']>=1
                # Resume the normal cycling order for tunnel coverage.
                page.keyboard.press('c')
                page.keyboard.press('c')
            title=''
            captures=set()
            s=0
            for i in range(199*options.laps+24):
                # Stop within a few physics ticks of the final line.
                # A full batch at 103 km/h would drive another 37 m
                # after the result and pollute the timing comparison.
                advance(2 if options.cup and s>3308.413*options.laps-49 else 26)
                title=page.locator('.rf-run-copy b').text_content()
                if title in ('Cruise complete','New personal best','Drive complete') or title.startswith(('Winner','Race results')):
                    break
                assert title not in ('Circuit day','City drives','Route expired'),(title,page.evaluate('trial'))
                if i%20==0:
                    print('travel',i,title,page.evaluate('[trial.progress,trial.lateral,trial.high,trial.delta]'),flush=True)
                    settle()
                s=page.evaluate('trial.progress')
                for n,label in [(668,'climb'),(862,'casino'),(1240,'hairpin'),(1667,'covered'),(2451,'stands'),(2853,'marina')]:
                    if abs(s-n)<19 and label not in captures:
                        captures.add(label)
                        if not options.quick:snap(label)
                if i in (8,28,59,72,96,116):page.keyboard.press('c')
            report=page.evaluate('runDrive.summary()')
            info=page.evaluate('trial')
            print('finish',title,report,info,flush=True)
            assert abs(info['progress']-3308.413*options.laps)<16 and info['lateral']<3.11
            assert 42.4<info['high']<43.6 and info['delta']<.247
            assert 'leak' not in info and 'badHeight' not in info and info['bore']>135
            assert report['maxStep']<1.693 and len(report['address'])>=2
            if options.weather=='rain':assert info.get('outside')
            if options.cup:
                assert title.startswith(('Race results','Winner')),title
                tap('drives')
                rows=page.locator('.rf-itinerary').inner_text()
                print(rows[-316:])
                assert 'Best lap' in rows and ('Lap '+str(options.laps)) in rows
                page.keyboard.press('Escape')
            else:assert title=='Cruise complete'
            snap('results')
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            page.wait_for_function("contexts.every(ctx=>ctx.state==='closed')",timeout=15000)
            print('Audio released',page.evaluate('contexts.map(ctx=>ctx.state)'))
            resources=page.evaluate('graphicsProbe.resources()')
            memory=page.evaluate('cityProbe.renderer.info.memory')
            print('Released',memory,resources)
            assert not memory['geometries'] and not memory['textures'],memory
            assert all(n==0 for n in resources['alive'].values()),resources
            for kind in ['Buffer','VertexArray','Renderbuffer','Program']:assert not resources['unreleased'][kind],resources
            assert not errors,errors
        finally:
            browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    parser.add_argument('--phone',action='store_true')
    parser.add_argument('--car',choices=('f6','apex'),default='apex')
    parser.add_argument('--cup',action='store_true')
    parser.add_argument('--laps',type=int,default=1,choices=(1,3,5))
    parser.add_argument('--quick',action='store_true')
    parser.add_argument('--blocked',action='store_true')
    parser.add_argument('--lifecycle',action='store_true')
    parser.add_argument('--time',default='day')
    parser.add_argument('--weather',default='clear')
    parser.add_argument('--output',type=Path)
    opts=parser.parse_args()
    if opts.output:opts.output.mkdir(parents=True,exist_ok=True)
    check(opts)
