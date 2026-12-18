"""Two production circuits. Inspect the actual car in survey coordinates,
including origin shifts. A cup driver uses only navigator.getGamepads().
Deterministic fixed steps, real draws only at checkpoints. Not an FPS test.
"""

import argparse
import bisect
import math
import os
from pathlib import Path
import struct
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from roadTrips import PAD


def sample(name):
    data = (HERE.parent.parent / "src/data/atlas/daiba/routes.bin").read_bytes()
    offset = 0 if name == "rainbow" else 20 + 10 * struct.unpack_from("<H", data)[0]
    size, index, x, z = struct.unpack_from("<HHii", data, offset)
    points = []
    for i in range(size):
        dx, dz, h, _, _, mask = struct.unpack_from("<hhhHBB", data, offset + 20 + i * 10)
        x += dx
        z += dz
        points.append((x / 1024, z / 1024, h / 512, mask))
    points = points[index:] + points[: index + 1]
    s = [0.0]
    for a, b in zip(points[:-1], points[1:]):
        s.append(s[-1] + math.dist(a[:2], b[:2]))
    n = math.ceil(s[-1] / 1.49)
    result = []
    for j in range(n):
        d = j * s[-1] / n
        k = bisect.bisect_right(s, d) - 1
        f = (d - s[k]) / (s[k + 1] - s[k])
        a, b = points[k], points[k + 1]
        result.append([*(round(a[l] * (1 - f) + b[l] * f, 5) for l in range(3)), a[3]])
    return s[-1], result


PILOT = r"""
([total,line,code,racing,passing])=>{
  const r=cityProbe.renderer
  for(const name of ['clear','clearColor','clearDepth','clearStencil']){
    const original=r[name].bind(r)
    r[name]=(...a)=>{if(!cityProbe.loading)return original(...a)}
  }
  const length=line.length, step=total/length
  const t=window.trial={s:0,off:0,peak:0,rise:0,covered:0,deck:0,outside:0,matched:true,
    lights:0,finite:true,roof:0,frames:0}
  const get=i=>line[(Math.floor(i)%length+length)%length]
  const at=i=>{
    const a=get(i),b=get(i+1),f=i-Math.floor(i)
    return [a[0]+f*(b[0]-a[0]),a[1]+f*(b[1]-a[1]),a[2]+f*(b[2]-a[2])]
  }
  const angle=x=>Math.atan2(Math.sin(x),Math.cos(x))
  const aim=i=>{
    const p=at(i-2),q=at(i+2)
    return Math.atan2(q[0]-p[0],p[1]-q[1])
  }
  const cap=line.map((_,i)=>{
    const k=Math.abs(angle(aim(i+1.81)-aim(i-1.81)))/(3.62*step)
    return Math.min(32.81,Math.sqrt(6.13/Math.max(.0001,k)),.84/Math.max(.0001,k))
  })
  for(let i=2*length-1;i>=0;i--){
    const j=i%length
    cap[j]=Math.min(cap[j],Math.sqrt(cap[(j+1)%length]**2+11.79*step))
  }
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
  const scene=cityProbe.scene,player=scene.getObjectByName('Coupe · axles').parent
  const root=scene.getObjectByName('Tokyo Bay · Route 11')
  const rain=scene.getObjectByName('Local rain')
  let u=0,old=0,speed=0,high
  const advance=runDrive.advance
  runDrive.advance=(n,show=false)=>{
    if(!runDrive.tracking)return advance(n,show)
    for(let j=0;j<n;j++){
      const x=(player.position.x-root.position.x)/root.scale.x,z=(player.position.z-root.position.z)/root.scale.z
      const y=player.position.y
      let distance=Infinity,best=u
      for(let i=Math.floor(u)-3;i<=u+5;i++){
        const p=get(i),q=get(i+1),dx=q[0]-p[0],dz=q[1]-p[1]
        const f=clamp(((x-p[0])*dx+(z-p[1])*dz)/(dx*dx+dz*dz),0,1)
        const d=Math.hypot(p[0]+dx*f-x,p[1]+dz*f-z)
        if(d<distance){best=i+f;distance=d}
      }
      u=best
      t.s=u*step
      const i=Math.floor(u)
      if(racing||passing){
        const target=u+clamp(2.37+.427*speed,2.72,11.42)/step
        const point=at(target)
        if(passing){
          const side=Math.cos(t.frames*.016)>0?1.316:-1.316
          point[0]+=Math.cos(aim(target))*side
          point[1]+=Math.sin(aim(target))*side
        }
        const dx=point[0]-x,dz=point[1]-z
        const delta=angle(Math.atan2(dx,-dz)+player.rotation.y)
        const amount=clamp(2*Math.sin(delta)*(3.5+speed)*(1+.033*speed)/
          (Math.max(1.9,Math.hypot(dx,dz))*2.34),-1,1)
        const k=(Math.sqrt(.48*.48+4*.52*Math.abs(amount))-.48)/1.04
        pad.axes[0]=Math.sign(amount)*(.135+.865*k)
        const pedal=clamp((cap[(i+1+length)%length]-speed)*.34,-.81,.92)
        pad.buttons[7].value=Math.max(0,pedal)
        pad.buttons[6].value=Math.max(0,-pedal)
        pad.buttons[0].pressed=true
      }
      t.peak=Math.max(t.peak,y)
      t.rise=Math.max(t.rise,Math.abs(y-(high??y)))
      t.off=Math.max(t.off,distance)
      t.deck=Math.max(t.deck,Math.abs(y-at(u)[2]))
      if([i-5,i-2,i,i+2,i+5].every(j=>(get(j)[3]&1)===1)){
        t.covered++
        if(rain?.visible)t.roof++
      }else if(rain?.visible)t.outside++
      const c=cityProbe.camera
      if(!Number.isFinite(x+y+z+c.position.lengthSq()+c.quaternion.w+c.fov))t.finite=false
      high=y
      advance(1,show&&j===n-1)
      speed=(runDrive.metres-old)/.05
      old=runDrive.metres
      t.frames++
    }
  }
}
"""


def check(options):
    length, line = sample(options.course)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=[
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--disable-dev-shm-usage",
                "--disable-accelerated-2d-canvas",
                "--disable-gpu-compositing",
            ],
        )
        try:
            w, h = (390, 844) if options.phone else (913, 511)
            page = browser.new_page(
                viewport={"width": w, "height": h},
                locale="en-US",
                is_mobile=options.phone,
                device_scale_factor=1.5 if options.phone else 1,
                has_touch=options.phone,
                service_workers="block",
            )
            page.set_default_timeout(150000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            for name in ["webgl-resources.js", "city-visual-probe.js"]:
                page.add_init_script(path=HERE / name)
            page.add_init_script(
                CLOCK
                + PAD
                + """
              window.contexts=[]
              window.AudioContext=class extends AudioContext{
                constructor(...args){super(...args);contexts.push(this)}
              }
            """
            )
            page.add_init_script(
                """
              window.builds={total:0,active:0,done:0,parts:0}
              window.Worker=class extends Worker{
                constructor(...args){
                  if(BLOCK)throw new DOMException('No worker','SecurityError')
                  super(...args)
                  this.addEventListener('message',e=>{if(e.data?.part)builds.parts++})
                }
                postMessage(data,...args){
                  if(data?.part&&!this.recorded){builds.total++;builds.active++;this.recorded=true}
                  super.postMessage(data,...args)
                }
                terminate(){
                  if(this.recorded){builds.done++;builds.active--;this.recorded=false}
                  super.terminate()
                }
              }
            """.replace("BLOCK", str(options.blocked).lower())
            )
            page.route("https://tiles.openfreemap.org/**", lambda r: r.fulfill(json={"tiles": []}))
            params = f"?city={options.course}&source=atlas&time={options.time}&weather={options.weather}&car=f6&lang=en"
            page.goto(options.url + params + "&quality=" + options.quality, wait_until="domcontentloaded")
            page.wait_for_function("runDrive.ready")

            def step(n):
                page.evaluate("n=>runDrive.advance(n)", n)

            def click(selector):
                node = page.locator(selector).first
                if options.phone:
                    node.tap()
                else:
                    node.click()

            def tap(action):
                click("[data-action=" + action + "]")

            def wait(all_parts=False):
                page.wait_for_function(
                    """([all,blocked])=>{
                  runDrive.advance(1)
                  const q=cityProbe.snap(),sc=cityProbe.scene
                  if(q.tiles!==9||!sc)return false
                  if(!blocked&&!cityProbe.tiles().every(o=>cityProbe.tileSources.get(o.name)==='archive'))return false
                  return !all||['Shuto · piers and cantilevers','Tokyo Bay · Kantō Plain',
                    'Bay parks · street trees and windbreaks','Yurikamome · 6-car sets',
                    'Shiodome · PLATEAU streets','Kantō · PLATEAU skyline'].every(s=>sc.getObjectByName(s))
                }""",
                    arg=[all_parts, options.blocked],
                    polling=92,
                )
                assert not errors, errors

            def snap(label):
                page.evaluate("runDrive.advance(1,true)")
                info = page.evaluate("""()=>{const q=cityProbe.snap(),r=cityProbe.renderer,c=cityProbe.camera
                  return [q.tiles,q.calls,q.triangles,r.info.memory.geometries,q.textures,c.position.length()]}""")
                assert info[-1] is not None and all(math.isfinite(x) for x in info)
                print(label, info, flush=True)
                if options.output:
                    page.screenshot(
                        path=options.output / (label + ".jpg"), quality=96, animations="disabled"
                    )
                assert not errors, errors

            wait(True)
            print("Geo", page.evaluate("builds"), flush=True)
            if not options.blocked:
                assert page.evaluate("builds.parts===4 && !builds.active")
            if options.lifecycle:
                for dst in [
                    "shibaura" if options.course == "rainbow" else "rainbow",
                    "paris",
                    options.course,
                ]:
                    tap("settings")
                    page.locator("[name=destination]").select_option(dst)
                    tap("teleport")
                    step(3)
                    if dst == options.course:
                        wait(True)
                    elif dst == "paris":
                        wait()
                        assert page.evaluate("!cityProbe.scene.getObjectByName('Tokyo Bay · Route 11')")
                        snap("paris")
                    else:
                        page.wait_for_function("""()=>{runDrive.advance(1)
                          return !!cityProbe.scene.getObjectByName('Tokyo Bay · Route 11')}""")
                assert page.evaluate("builds.active===0 && builds.total===builds.done")
            page.evaluate(PILOT, [length, line, options.course, options.cup, options.passes])
            step(11)
            snap("start")
            if not options.quick:
                for name in ["cockpit", "tiltshift", "chase"]:
                    page.keyboard.press("c")
                    step(2)
                    snap(name)
            tap("drives")
            click('[data-laps="5"]')
            print("Five laps", page.locator(".rf-run-total").inner_text(), flush=True)
            click(f'[data-laps="{options.laps}"]')
            if options.cup:
                click("[data-trip=cup]")
            if options.passes:
                click("[data-trip=passes]")
                snap("passes")
            tap("start-trip" if options.cup or options.passes else "cruise")
            page.keyboard.press("m")
            page.wait_for_function("contexts.some(c=>c.state==='running')")
            page.evaluate("runDrive.tracking=true")
            if options.cup:
                step(26)
                snap("lights")
                assert page.evaluate("runDrive.metres") < 0.1
            captures = set()
            done = 0
            for k in range(round(length * options.laps / 84) + 61):
                step(8 if done > length * options.laps - 211 else 146)
                title, info = page.evaluate("[document.querySelector('.rf-run-copy b').textContent,trial]")
                assert info["finite"], info
                done = info["s"]
                if title in ("Cruise complete", "New personal best", "Drive complete") or title.startswith(
                    ("Winner", "Race results")
                ):
                    break
                if k % 14 == 0:
                    print("progress", k, title, round(done), round(info["off"], 3), flush=True)
                assert title not in ("Circuit day", "City drives", "Route expired"), (title, info)
                if k % 4 == 0:
                    wait()
                if options.passes and k in [0, 3, 7]:
                    snap(str(k))
                if not options.quick and not options.passes:
                    for j, t in enumerate([0.07, 0.224, 0.367, 0.513, 0.71, 0.865]):
                        if done > t * length and j not in captures:
                            captures.add(j)
                            if j in [1, 2, 3]:
                                page.keyboard.press("c")
                            snap(str(j))
            report = page.evaluate("runDrive.summary()")
            print("Finish", title, info, report, flush=True)
            if options.passes:
                assert title in ("New personal best", "Drive complete")
                score = int(page.locator(".rf-run-time").inner_text())
                print("Overtake", score, flush=True)
                assert score > 0 and done > 1170
                snap("score")
                tap("drives")
                assert "Clean passes" in page.locator(".rf-run-list").inner_text()
                snap("debrief")
                tap("retry-trip")
                page.evaluate("runDrive.tracking=false")
                step(9)
                assert page.locator(".rf-run-time").inner_text() == "1:30"
                tap("drives")
                tap("other-trip")
            else:
                assert abs(done - length * options.laps) < 35 and info["off"] < 3.36
                assert info["peak"] > (57 if options.course == "rainbow" else 48)
            assert info["rise"] < 0.221 and info["deck"] < 0.69
            assert report["maxStep"] < 1.714 and (options.passes or report["shifts"] >= options.laps * 2)
            if options.weather == "rain":
                assert info["outside"] and not info["roof"]
            if options.cup:
                assert title.startswith(("Race results", "Winner")), title
            elif not options.passes:
                assert title == "Cruise complete", title
            snap("finish")
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            page.wait_for_function("contexts.every(c=>c.state==='closed')", timeout=15000)
            resources = page.evaluate("graphicsProbe.resources()")
            memory = page.evaluate("cityProbe.renderer.info.memory")
            print("Released", memory, resources, page.evaluate("contexts.map(c=>c.state)"), flush=True)
            assert not memory["geometries"] and not memory["textures"], memory
            assert all(n == 0 for n in resources["alive"].values()), resources
            for kind in ["Buffer", "VertexArray", "Renderbuffer", "Program"]:
                assert not resources["unreleased"][kind], resources
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("url", nargs="?", default="http://127.0.0.1:3000/")
    parser.add_argument("--phone", action="store_true")
    parser.add_argument("--quality", choices=("fast", "high"), default="fast")
    parser.add_argument("--course", choices=("rainbow", "shibaura"), default="shibaura")
    parser.add_argument("--laps", type=int, default=1, choices=(1, 3, 5))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--cup", action="store_true")
    mode.add_argument("--passes", action="store_true")
    parser.add_argument("--quick", action="store_true")
    parser.add_argument("--blocked", action="store_true")
    parser.add_argument("--lifecycle", action="store_true")
    parser.add_argument("--time", default="day")
    parser.add_argument("--weather", default="clear")
    parser.add_argument("--output", type=Path)
    options = parser.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    check(options)
