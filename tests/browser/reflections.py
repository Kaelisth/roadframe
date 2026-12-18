"""Reproducible temporal sampling of the production render, with real WebGL.
The road test follows the unmodified chase camera. Water tests use a fixed
side-looking inspection rig translating at the same rate across builds.
Optional PNG export. The colour measurements never include DOM overlays.
"""
import argparse
import base64
import json
import os
from pathlib import Path
from statistics import mean, pstdev

from playwright.sync_api import sync_playwright

from drive import CLOCK, HERE

# x,y,z, look direction, FOV, translation per frame, sample rect (x0,y0,x1,y1).
VIEWS={
    'gate':[-61,5,-410,-75,-23,-48,48,-.112,-1.09,32,107,244,141],
    'atlantic':[-72,18,-40,-96,-12,27,37,.21,1.038,232,119,458,153],
    'bixby':[-164,109,210,-77,-33,-49,48,.1,-1.197,31,100,353,139],
    'rainbow':[22,47,18,-75,-18,-48,46,.81,-.48,7,115,104,158],
    'monaco':[152,48,-12,62,-22,-32,42,.05,-1.03,265,132,437,186],
    'fuji':[-40,1,-24,-75,-15,-48,43,.45,.85,75,95,360,129],
}

SCENERY={
    'atlantic':'Norwegian Sea · westerly swell',
    'bixby':'Pacific · breaking surf',
    'rainbow':'Tokyo Bay · Kantō Plain',
    'monaco':'Port Hercule and the Maritime Alps',
    'fuji':'Fuji and the Misaka Mountains',
    'gate':'Marin Headlands',
}

SAMPLE=r"""({view,save})=>{
  const q=cityProbe,r=q.renderer,c=q.camera,run=runDrive
  const gl=r.getContext(),canvas=r.domElement
  let frame=0
  const pixels=document.createElement("canvas").getContext("2d",{willReadFrequently:true})
  let roof=[],glass=[]
  if(view){
    const [x,y,z,dx,dy,dz,fov,vx,vz]=view,update=c.updateMatrixWorld.bind(c)
    c.updateMatrixWorld=(...a)=>{
      const px=x+frame*vx,pz=z+frame*vz
      c.position.set(px,y,pz);c.up.set(0,1,0)
      c.lookAt(px+dx,y+dy,pz+dz);c.fov=fov;c.updateProjectionMatrix()
      return update(...a)
    }
    // Fix the water clock, including the phase at which the initial tiles
    // finished. These are the real materials and the real mirror camera.
    const draw=r.renderBufferDirect.bind(r)
    r.renderBufferDirect=(cam,s,g,m,o,a)=>{
      if(m.uniforms?.skyline && m.uniforms.phase)m.uniforms.phase.value=32+frame/30
      if(m.uniforms?.uWaves && m.uniforms.uClock)m.uniforms.uClock.value=32+frame/30
      return draw(cam,s,g,m,o,a)
    }
    const seen=new Set()
    q.scene.traverse(o=>{
      if(o.name!=="surfaces"||seen.has(o.material))return
      const m=o.material,orig=m.onBeforeCompile
      seen.add(m)
      m.onBeforeCompile=function(shader,r){
        orig.call(this,shader,r)
        shader.uniforms.uWaterTime={get value(){return 32+frame/30}}
      }
      m.needsUpdate=true
    })
  }else{
    let body
    q.scene.traverse(o=>{if(o.material?.name==="Pearlescent enamel and smoked glass")body=o})
    const mesh=body.geometry.attributes,tmp=body.position.clone()
    for(let i=0;i<mesh.position.count;i++){
      const p=tmp.fromBufferAttribute(mesh.position,i),section=mesh.surfaceId.getX(i)
      if(Math.abs(p.x)>.485||p.y<.93)continue
      if(section===0 && p.z>-.07 && p.y>1.21 && p.z<.486)roof.push(p.clone())
      if(section===1 && p.z>.721 && p.z<1.49)glass.push(p.clone())
    }
    run.project=p=>body.localToWorld(tmp.copy(p)).project(c)
  }
  const clock=performance.now.bind(performance)
  let rendering=false
  performance.now=()=>rendering?frame*1000/30+5000:clock()
  const weights=Array.from({length:7},(_,i)=>Math.exp(-.5*((i-3)/.63)**2))
  const norm=weights.reduce((a,b)=>a+b,0)**2
  run.measure=warm=>{
    frame+=1
    rendering=true
    try{run.advance(1,true)}finally{rendering=false}
    if(warm){frame=0;return}
    const w=pixels.canvas.width=canvas.width,h=pixels.canvas.height=canvas.height
    pixels.drawImage(canvas,0,0)
    const u=pixels.getImageData(0,0,w,h).data
    function luminance(x,y){
      const k=4*(x+w*y)
      return u[k]*.2126+u[k+1]*.7152+u[k+2]*.0722
    }
    function smooth(x,y){
      let s=0
      for(let a=0;a<7;a++)for(let b=0;b<7;b++)
        s+=luminance(x+a-3,y+b-3)*weights[a]*weights[b]
      return s/norm
    }
    function sample(vertex){
      const p=run.project(vertex),x=(p.x+1)*w*.5-.5,y=(1-p.y)*h*.5-.5
      const a=Math.floor(x),b=Math.floor(y),f=x-a,g=y-b
      return (smooth(a,b)*(1-f)+smooth(a+1,b)*f)*(1-g)+
             (smooth(a,b+1)*(1-f)+smooth(a+1,b+1)*f)*g
    }
    let parts
    if(view){
      const [x0,y0,x1,y1]=view.slice(-4),sea=[]
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)sea.push(luminance(x,y))
      parts={sea}
    }else parts={roof:roof.map(sample),glass:glass.map(sample)}
    return {parts,w,h,error:gl.getError(),png:save?pixels.canvas.toDataURL().split(",")[1]:null}
  }
}"""


def describe(series):
    diff=[abs(a-b) for last,cur in zip(series,series[1:]) for a,b in zip(last,cur)]
    return {'samples':len(series[0]),'frames':len(series),
            'meanY':round(mean(mean(row) for row in series),3),
            'spatialDeviation':round(mean(map(pstdev,series)),3),
            'change':round(mean(diff),3),
            'jump16percent':round(100*mean(delta>16 for delta in diff),3)}


def check(args):
    if args.frames<2:raise ValueError('Two or more frames are required')
    view=VIEWS.get(args.city)
    if view and args.fast:raise ValueError('Use --fast with --city meiji')
    size=(480,302) if view else (576,360)
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
                  '--disable-accelerated-2d-canvas','--disable-gpu-compositing'])
        try:
            page=browser.new_page(viewport=dict(zip(['width','height'],size)),locale='en-US')
            page.set_default_timeout(240000)
            errors=[]
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' else None)
            page.route('https://tiles.openfreemap.org/**',lambda route:route.fulfill(json={'tiles':[]}))
            for name in ['webgl-resources.js','city-visual-probe.js']:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK.replace('now+=50','now+=1000/30'))
            time='dusk' if view else 'night'
            page.goto(args.url+f'?city={args.city}&time={time}&source=atlas&quality=high&car=gt&paint=alpine&wet=0')
            page.wait_for_function('runDrive.ready')
            page.wait_for_function("""()=>{
              runDrive.advance(1)
              return cityProbe.tiles().filter(t=>cityProbe.tileSources.get(t.name)==='archive').length===9
            }""",polling=100)
            page.evaluate('runDrive.advance(15)')
            if view:
                page.wait_for_function("""name=>{runDrive.advance(1)
                    return !!cityProbe.scene.getObjectByName(name)}""",arg=SCENERY[args.city],polling=100)
            page.wait_for_timeout(1050)
            page.evaluate('runDrive.advance(8)')
            for quality in (['fast'] if args.fast else ['fast','high']):
                page.locator(f'[data-quality={quality}]').first.evaluate('e=>e.click()')
            page.evaluate(SAMPLE,{'view':view,'save':bool(args.output)})
            for _ in range(2 if view else 3 if args.fast else 16):page.evaluate('runDrive.measure(true)')
            page.keyboard.down('w')
            results={}
            if args.output:args.output.mkdir(parents=True,exist_ok=True)
            for i in range(args.frames):
                shot=page.evaluate('runDrive.measure(false)')
                assert not errors and not shot['error'],(errors,shot['error'])
                assert size==(shot['w'],shot['h'])
                for name,values in shot['parts'].items():
                    assert values
                    results.setdefault(name,[]).append(values)
                if args.output:
                    (args.output/f'{i:03}.png').write_bytes(base64.b64decode(shot['png']))
            for name,series in results.items():
                stats=describe(series)
                print(args.city,name,json.dumps(stats),flush=True)
                assert 2<stats['meanY']<253 and stats['spatialDeviation']>3
                if name=='sea':
                    assert stats['change']<4 and stats['jump16percent']<3
                elif args.fast and args.frames>=20:
                    if name=='roof':
                        assert stats['change']<12 and stats['jump16percent']<28
                    else:
                        assert stats['change']<4.3 and stats['jump16percent']<4
                elif args.frames>=24:
                    # Same GT silhouette samples at 360p. Reject a return to
                    # the single-sample roof line or a blanked-out reflection.
                    if name=='roof':
                        assert stats['samples']==153 and stats['change']<8.7 and stats['jump16percent']<17
                    else:
                        assert stats['samples']==164 and stats['change']<3 and stats['jump16percent']<2.4
            page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            counts=page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
            assert not any(counts['three'].values()) and not any(counts['gl']['unreleased'].values()),counts
            assert not errors and not any(counts['gl']['alive'].values()),(errors,counts)
            print('Disposed',json.dumps(counts))
        finally:
            browser.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('url',nargs='?',default='http://127.0.0.1:3000/')
    cli.add_argument('--city',choices=['meiji',*VIEWS],default='gate')
    cli.add_argument('--frames',type=int,default=25)
    cli.add_argument('--fast',action='store_true',help='Lightweight coverage test on Meiji-dori')
    cli.add_argument('--output',type=Path)
    check(cli.parse_args())
