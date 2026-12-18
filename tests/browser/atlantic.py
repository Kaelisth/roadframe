"""Drive FV64 end to end. Read-only survey telemetry, public Cruise and
standard pad inputs, deterministic clock, WebGL draws at checkpoints only."""
import argparse
import json
import os
from pathlib import Path
import struct
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from roadTrips import PAD


def route(course):
    folder = HERE.parent.parent / "src/data/norway"
    meta = json.loads((folder / "alignment.json").read_text())
    start = meta["starts"][course]["s"]
    data = (folder / "fv64.bin").read_bytes()
    x, z = struct.unpack_from("<ii", data)
    rows = []
    for dx, dz, y, bank in struct.iter_unpack("<hhhh", data[8:]):
        x += dx
        z += dz
        rows.append((x*.001, z*.001, y*.001, bank*.0001))
    order = 1 if course == "vevang" else -1
    return [rows, start, meta["step"], order, 8182 if order > 0 else 38]


PILOT = r"""
([[line,start,step,direction,goal],padDrive])=>{
  const r=cityProbe.renderer
  for(const name of ['clear','clearColor','clearDepth','clearStencil']){
    const original=r[name].bind(r)
    r[name]=(...a)=>{if(!cityProbe.loading)return original(...a)}
  }
  const t=window.trial={station:start,off:0,peak:0,rise:0,deck:0,frames:0}
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
  const get=i=>line[clamp(Math.floor(i),0,line.length-1)]
  const at=i=>{
    const a=get(i),b=get(i+1),f=i-Math.floor(i)
    return a.map((v,k)=>v+f*(b[k]-v))
  }
  const steerAngle=x=>Math.atan2(Math.sin(x),Math.cos(x))
  const aim=i=>{
    const p=at(i-1.24),q=at(i+1.24)
    return Math.atan2(q[0]-p[0],p[1]-q[1])
  }
  const cap=line.map((_,i)=>{
    const k=Math.abs(steerAngle(aim(i+1.12)-aim(i-1.12)))/(2.24*step)
    return Math.min(33.09,Math.sqrt(7.09/Math.max(.0001,k)),.85/Math.max(.0001,k))
  })
  for(let j=line.length-2;j>=0;j--){
    const i=direction>0?j:line.length-1-j
    cap[i]=Math.min(cap[i],Math.sqrt(cap[i+direction]**2+11.24*step))
  }
  const scene=cityProbe.scene,player=scene.getObjectByName('Coupe · axles').parent
  const root=scene.getObjectByName('Atlanterhavsvegen · FV64')
  const advance=runDrive.advance
  let old,high
  runDrive.advance=(n,show=false)=>{
    if(!runDrive.tracking)return advance(n,show)
    for(let j=0;j<n;j++){
      const x=(player.position.x-root.position.x)/root.scale.x,z=(player.position.z-root.position.z)/root.scale.z
      const y=player.position.y
      let distance=Infinity,best=0,side=0
      const k=Math.floor(t.station/step)
      for(let i=Math.max(k-4,0);i<Math.min(k+5,line.length-1);i++){
        const p=get(i),q=get(i+1),dx=q[0]-p[0],dz=q[1]-p[1]
        const f=clamp(((x-p[0])*dx+(z-p[1])*dz)/(dx*dx+dz*dz),0,1)
        const d=Math.hypot(p[0]+dx*f-x,p[1]+dz*f-z)
        if(d<distance){
          best=i+f;distance=d
          side=((z-p[1])*dx-(x-p[0])*dz)/Math.hypot(dx,dz)
        }
      }
      t.station=best*step
      if(padDrive){
        const speed=old?Math.hypot(x-old.x,z-old.z)*20:0
        const target=best+direction*clamp(2.43+.42*speed,2.75,11.64)/step
        const point=at(target),dx=point[0]-x,dz=point[1]-z
        const delta=steerAngle(Math.atan2(dx,-dz)+player.rotation.y)
        const input=clamp(2*Math.sin(delta)*(3.5+speed)*(1+.033*speed)/
          (Math.max(1.9,Math.hypot(dx,dz))*2.34),-1,1)
        const k=(Math.sqrt(.48*.48+4*.52*Math.abs(input))-.48)/1.04
        pad.axes[0]=Math.sign(input)*(.135+.865*k)
        const pedal=clamp((cap[Math.round(best)]-speed)*.4,-.84,.98)
        pad.buttons[7].value=Math.max(0,pedal)
        pad.buttons[6].value=Math.max(0,-pedal)
        pad.buttons[0].pressed=true
      }
      const p=at(best)
      t.peak=Math.max(t.peak,y)
      t.rise=Math.max(t.rise,Math.abs(y-(high??y)))
      t.off=Math.max(t.off,distance)
      t.deck=Math.max(t.deck,Math.abs(y-p[2]-p[3]*side))
      const c=cityProbe.camera
      if(!Number.isFinite(distance+x+y+z+c.position.lengthSq()+c.quaternion.w+c.fov))
        throw Error('invalid camera or car')
      old={x,z}
      high=y
      advance(1,show&&j===n-1)
      t.frames++
    }
  }
}
"""


def check(options):
    road = route(options.course)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage",
        ])
        try:
            w, h = (390, 798) if options.phone else (922, 514)
            page = browser.new_page(viewport={"width": w, "height": h}, locale="en-US",
                                    is_mobile=options.phone, has_touch=options.phone, service_workers="block")
            page.set_default_timeout(160000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            for name in ["webgl-resources.js", "city-visual-probe.js"]:
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK + PAD + """
              window.contexts=[]
              window.AudioContext=class extends AudioContext{
                constructor(...args){super(...args);contexts.push(this)}
              }
            """)
            if options.blocked:
                page.add_init_script("window.Worker=class{constructor(){throw new DOMException('Blocked')}}")
            page.route("https://**", lambda r: r.fulfill(json={"tiles":[]}))
            params = f"?city={options.course}&source=atlas&time={options.time}&weather={options.weather}&car=f6&lang=en"
            page.goto(options.url+params+"&quality="+options.quality, wait_until="domcontentloaded")
            page.wait_for_function("runDrive.ready")

            def step(n):
                page.evaluate("n=>runDrive.advance(n)", n)

            def click(selector):
                node = page.locator(selector).first
                node.tap() if options.phone else node.click()

            def action(name):
                click("[data-action="+name+"]")

            def wait(initial=False):
                page.wait_for_function("""initial=>{
                  runDrive.advance(1)
                  const scene=cityProbe.scene
                  if(cityProbe.snap().tiles!==9||!scene)return false
                  return !initial||['Hustadvika · Sea thrift','FV64 · access lanes and lay-bys',
                      'Norwegian Sea · westerly swell'].every(s=>scene.getObjectByName(s))
                }""", arg=initial, polling=70)
                assert not errors, errors

            def snap(label):
                page.evaluate("runDrive.advance(1,true)")
                info = page.evaluate("""()=>{const q=cityProbe.snap(),r=cityProbe.renderer
                  return [q.tiles,q.calls,q.triangles,r.info.memory.geometries,q.textures]}""")
                print(label, info, flush=True)
                if options.output:
                    page.screenshot(path=options.output/(label+".jpg"), quality=96, animations="disabled")
                assert not errors, errors

            wait(True)
            if options.lifecycle:
                for dst in ["paris", options.course]:
                    action("settings")
                    page.locator("[name=destination]").select_option(dst)
                    action("teleport")
                    step(4)
                    wait(dst==options.course)
                    if dst=="paris":
                        assert page.evaluate("!cityProbe.scene.getObjectByName('Atlanterhavsvegen · FV64')")
                        snap("paris")
            page.evaluate(PILOT, [road,options.cup])
            step(11)
            snap("start")
            action("drives")
            if options.cup:
                click("[data-trip=cup]")
            page.locator('.rf-run-total').wait_for(state='visible')
            if not options.quick:
                snap("menu")
            print("Route",page.locator(".rf-run-total").inner_text(),flush=True)
            action("start-trip" if options.cup else "cruise")
            page.keyboard.press("m")
            page.wait_for_function("contexts.some(c=>c.state==='running')")
            page.evaluate("runDrive.tracking=true")
            if options.cup:
                step(26)
                assert page.evaluate("runDrive.metres")<.1
            captures = set()
            distance = abs(road[-1]-road[1])
            left = distance
            for k in range(round(distance/61)+130):
                step(6 if left<192 else 132)
                title, info = page.evaluate("[document.querySelector('.rf-run-copy b').textContent,trial]")
                left = abs(road[-1]-info["station"])
                if title=="Cruise complete" or title.startswith(("Winner","Race results")):
                    break
                if k%10==0:
                    print("progress",k,title,round(info["station"]),round(info["off"],3),flush=True)
                assert title not in ("City drives","Route expired"),(title,info)
                if k%4==0:
                    wait()
                if not options.quick:
                    for i,d in enumerate([.085,.23,.377,.494,.6,.78,.914]):
                        if left<distance*(1-d) and i not in captures:
                            captures.add(i)
                            if i in [0,1,2,4,5,6]:
                                page.keyboard.press("c")
                            snap(str(i))
            report = page.evaluate("runDrive.summary()")
            print("Finish", title, info, report, flush=True)
            assert title.startswith(("Winner","Race results")) if options.cup else title=="Cruise complete"
            assert left<32 and info["off"]<3.22 and info["peak"]>25
            assert info["rise"]<.19 and info["deck"]<.23
            assert report["maxStep"]<1.706 and report["shifts"]>=(1 if distance<4500 else 3)
            snap("finish")
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            page.wait_for_function("contexts.every(c=>c.state==='closed')")
            webgl = page.evaluate("graphicsProbe.resources().alive")
            memory = page.evaluate("cityProbe.renderer.info.memory")
            assert not any(webgl.values()),webgl
            assert not any(memory.values()),memory
            assert not errors,errors
            print(json.dumps({"viewport":[w,h],"memory":memory,"WebGL":webgl}),flush=True)
        finally:
            browser.close()


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("url",nargs="?",default="http://127.0.0.1:3000/")
    cli.add_argument("--course",choices=["atlantic","vevang","karvag"],default="vevang")
    cli.add_argument("--time",default="dusk")
    cli.add_argument("--weather",default="clear")
    cli.add_argument("--quality",default="high")
    cli.add_argument("--cup",action="store_true")
    cli.add_argument("--phone",action="store_true")
    cli.add_argument("--quick",action="store_true")
    cli.add_argument("--blocked",action="store_true")
    cli.add_argument("--lifecycle",action="store_true")
    cli.add_argument("--output",type=Path)
    options=cli.parse_args()
    if options.output:
        options.output.mkdir(parents=True,exist_ok=True)
    check(options)
