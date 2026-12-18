"""Play the three binocular stops through the public controls. All
intermediate ticks run the production simulation. Render actual WebGL
frames at each observation, then check resource retirement. Not an FPS test.
"""
import argparse
import json
import math
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE


def check(opt):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-accelerated-2d-canvas", "--disable-gpu-compositing", "--disable-dev-shm-usage",
        ])
        try:
            w,h = (368,727) if opt.phone else (850,496)
            page = browser.new_page(viewport={"width":w,"height":h}, service_workers="block",
                                    locale="zh-CN" if opt.phone else "en-US",
                                    is_mobile=opt.phone, has_touch=opt.phone)
            page.set_default_timeout(120000)
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.on("console",lambda e:errors.append(e.text) if e.type=="error" else None)
            for script in ("webgl-resources.js","city-visual-probe.js"):
                page.add_init_script(path=HERE/script)
            page.add_init_script(CLOCK+"""
              window.contexts=[]
              window.AudioContext=class extends AudioContext {
                constructor(...args){super(...args);contexts.push(this)}
                createBufferSource(){
                  const sound=super.createBufferSource()
                  const start=sound.start.bind(sound)
                  sound.start=(...args)=>{
                    if(!sound.loop)this.steps=(this.steps||0)+1
                    return start(...args)
                  }
                  return sound
                }
              }
            """)
            page.route("https://**", lambda route:route.fulfill(json={"tiles":[]}))
            page.goto(opt.url+"?city=atlantic&source=atlas&time="+opt.time+"&quality="+opt.quality+"&car=gt&paint=alpine&wet=0")
            page.wait_for_function("runDrive.ready")
            page.wait_for_function("""()=>{
                runDrive.advance(1)
                return cityProbe.snap().tiles===9 && !document.querySelector('[data-action=walk]').hidden &&
                    cityProbe.scene.getObjectByName("Hustadvika · Sea thrift") &&
                    cityProbe.scene.getObjectByName("FV64 · access lanes and lay-bys")
            }""", polling=120)
            page.evaluate("""()=>{
              const r=cityProbe.renderer, clear=r.clear.bind(r)
              r.clear=(...a)=>{if(!cityProbe.loading)clear(...a)}
              window.peek=()=>{
                const scene=cityProbe.scene,c=cityProbe.camera,p=c.position
                const ship=scene.getObjectByName('Hustadvika · Atlantic seiner')
                const car=scene.getObjectByName('Coupe · axles').parent
                const u=scene.getObjectByName('Atmospheric dome').material.uniforms
                return {eye:p.toArray(),yaw:-c.rotation.y,pitch:c.rotation.x,fov:c.fov,
                  boat:ship?.position.toArray(),car:car.position.toArray(),arctic:u.boreal.value,
                  aurora:u.night.value,draws:r.info.render.calls,faces:r.info.render.triangles}
              }
            }""")
            def advance(ticks):
                page.evaluate("n=>runDrive.advance(n)",ticks)
            def draw(label):
                page.evaluate("runDrive.advance(1,true)")
                if opt.output:
                    page.screenshot(path=opt.output/(label+".jpg"),quality=94,animations="disabled")
                assert not errors,errors
                info=page.evaluate("peek()")
                assert info["draws"] and info["faces"]
                print(label, json.dumps(info,ensure_ascii=False),flush=True)
                return info
            def press(key,action):
                if opt.phone:
                    name="[data-action=walk]" if action=="walk" else "[data-trail="+action+"]"
                    page.locator(name).tap()
                else:
                    page.keyboard.press(key)
                advance(16)
            touch=page.context.new_cdp_session(page) if opt.phone else None
            def drag(x,y):
                # Aim by dragging the glass, as opposed to writing camera
                # angles. Keep each move in the middle of the touch area.
                n=max(1,math.ceil(max(abs(x)/(w*.76),abs(y)/(h*.471))))
                dx,dy=x/n,y/n
                for _ in range(n):
                    a,b=w/2-dx/2,h/2-dy/2
                    if opt.phone:
                        for phase,u,v in (("touchStart",a,b),("touchMove",a+dx,b+dy),("touchEnd",a+dx,b+dy)):
                            touch.send("Input.dispatchTouchEvent",{"type":phase,"touchPoints":
                                [] if phase=="touchEnd" else [{"id":1,"x":u,"y":v}]})
                    else:
                        page.mouse.move(a,b)
                        page.mouse.down()
                        page.mouse.move(a+dx,b+dy,steps=5)
                        page.mouse.up()
            advance(17)
            start=draw("bridge")
            assert start["arctic"]
            press("f","walk")
            assert page.locator(".rf-walk").is_visible()
            press("m","audio")
            page.wait_for_function("contexts.some(c=>c.state==='running')")
            advance(11)
            assert page.locator("[data-trail=audio]").get_attribute("aria-pressed")=="true"
            foot=draw("trailhead")
            assert 151<foot["eye"][0]<154 and 195<foot["car"][0]<197
            for i,station in enumerate((91,318,602)):
                press("e","auto")
                place=page.locator("[data-walk=metres]")
                for _ in range(44):
                    if int(place.text_content().split(" ")[0])==station:
                        break
                    advance(58)
                advance(34)
                assert place.text_content().startswith(str(station)+" "),place.text_content()
                assert page.locator("[data-trail=auto]").get_attribute("aria-pressed")=="false"
                press("Space","scope")
                advance(11)
                for _ in range(4):
                    cur=page.evaluate("peek()")
                    x,y,z=cur["eye"]
                    tx,ty,tz=[[-298.32,28.65,121.01],cur["boat"],cur["car"]][i]
                    ty=[ty,4.3,ty+.96][i]
                    yaw=math.atan2(tx-x,z-tz)-cur["yaw"]
                    yaw=math.atan2(math.sin(yaw),math.cos(yaw))
                    pitch=math.atan2(ty-y,math.hypot(tx-x,tz-z))-cur["pitch"]
                    if math.hypot(yaw,pitch)<.006:
                        break
                    drag(-yaw*min(867,w)/.548,pitch*min(867,w)/.548)
                    advance(9)
                advance(28)
                current=draw("target"+str(i+1))
                assert current["fov"]<22 and abs(current["eye"][1]-foot["eye"][1])<6
                assert page.locator("[data-walk=count]").text_content()==str(i+1)+" / 3"
                press("Space","scope")
                if i==1:
                    previous=page.evaluate("peek()")
                    press("k","shoot")
                    assert page.locator(".rf-studio").is_visible()
                    pose=draw("photo")
                    assert math.dist(previous["eye"],pose["eye"])<.012
                    if opt.phone:
                        page.locator("[data-lens=exit]").tap()
                    else:
                        page.keyboard.press("k")
                    advance(13)
                    assert page.locator(".rf-walk").is_visible()
            assert page.evaluate("contexts.length===1&&contexts[0].steps>1")
            assert page.evaluate("localStorage.getItem('roadframe.coastwatch.v1')")=="7"
            press("f","leave")
            assert page.locator(".rf-walk").is_hidden()
            last=draw("return")
            assert math.dist(start["car"],last["car"])<.061
            assert math.dist(start["eye"],last["eye"])<.133
            assert not page.locator("[data-finish=aurora]").is_disabled()
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            page.wait_for_function("contexts.every(c=>c.state==='closed')")
            resources=page.evaluate("graphicsProbe.resources().alive")
            memory=page.evaluate("cityProbe.renderer.info.memory")
            assert memory["geometries"]==memory["textures"]==0,memory
            assert not any(resources.values()),resources
            assert not errors,errors
            print(json.dumps({"viewport":[w,h],"watch":3,"memory":memory,"WebGL":resources}))
        finally:
            browser.close()


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("url",nargs="?",default="http://127.0.0.1:3000/")
    cli.add_argument("--phone",action="store_true")
    cli.add_argument("--time",default="dusk")
    cli.add_argument("--quality",default="high")
    cli.add_argument("--output",type=Path)
    options=cli.parse_args()
    if options.output:
        options.output.mkdir(parents=True,exist_ok=True)
    check(options)
