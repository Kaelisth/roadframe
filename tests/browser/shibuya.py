"""Exercise the published Tokyo district with no map service. Capture the
actual final output, including Fast, a return trip and complete disposal.
Install the inspection camera only in the test tab, never in production.
"""
from pathlib import Path
import argparse
import json
import os

from playwright.sync_api import sync_playwright

from drive import CLOCK, HERE


INSPECT = """() => {
  const q=cityProbe,c=q.camera,r=q.renderer
  const update=c.updateMatrixWorld.bind(c)
  const originalClear=r.clear.bind(r)
  r.clear=(...args)=>{if(!q.loading)originalClear(...args)}
  c.updateMatrixWorld=(...args)=>{
    if(q.shot?.eye){
      c.position.fromArray(q.shot.eye)
      c.lookAt(...q.shot.target)
      c.fov=q.shot.fov
      c.updateProjectionMatrix()
    }
    return update(...args)
  }
  window.survey=()=>{
    const city=q.scene.getObjectByName("Shibuya · surveyed skyline")
    const ground=q.scene.children.find(o=>o.geometry?.name==="Terrain · local ground")
    let count=0,abrupt=0
    if(ground){
      const {index,attributes,drawRange}=ground.geometry
      count=drawRange.count/3
      if(Number.isFinite(count)){
        for(let i=0;i<drawRange.count;i++){
          if(!(attributes.normal.getY(index.array[i])>.87))abrupt++
        }
      }
    }
    const snap=q.snap()
    return {active:!!city,ground:count,abrupt,calls:snap.calls,triangles:snap.triangles,
      skyline:city?city.geometry.drawRange.count/3:0, ...r.info.memory}
  }
  window.inspectFrame=shot=>{
    q.shot=shot
    runDrive.advance(2)
    graphicsProbe.capture("district")
    runDrive.advance(1,true)
    const pixels=graphicsProbe.images.district
    let nearBlack=0
    for(let i=0;i<pixels.length;i+=4){
      if(pixels[i]<5 && pixels[i+1]<5 && pixels[i+2]<5)nearBlack++
    }
    return {...survey(),nearBlack:nearBlack/(pixels.length/4)}
  }
}"""


def run(args):
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-dev-shm-usage",
            "--disable-accelerated-2d-canvas", "--disable-gpu-compositing"
        ])
        try:
            errors = []
            width, height = (387, 805) if args.phone else (846, 494)
            page = browser.new_page(viewport={"width": width, "height": height}, is_mobile=args.phone,
                                    has_touch=args.phone, service_workers="block", locale="zh-CN")
            page.set_default_timeout(190000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            for name in ("webgl-resources.js", "city-visual-probe.js"):
                page.add_init_script(path=HERE/name)
            page.add_init_script(CLOCK)
            page.route("https://tiles.openfreemap.org/**", lambda route: route.fulfill(json={"tiles": []}))
            page.goto(args.url+"?city=tokyo&source=atlas&time=day&weather=clear&quality=high&wet=0&lang=zh")
            page.wait_for_function("runDrive.ready")
            page.wait_for_function("()=>{ runDrive.advance(1);return !!cityProbe.camera }", polling=120)
            page.evaluate(INSPECT)

            def click(selection):
                page.locator(selection).first.evaluate("e=>e.click()")

            def ready(city):
                page.wait_for_function("""city=>{
                    runDrive.advance(2)
                    const q=cityProbe
                    if(!q.scene || q.tiles().length!==9 ||
                        !q.tiles().every(t=>q.tileSources.get(t.name)==='archive'))return false
                    return city==='tokyo'? survey().active&&q.scene.getObjectByName('Shibuya · scramble shopping streets'):
                      !survey().active&&q.scene.getObjectByName('Landmark · paris')
                }""", arg=city, polling=150)
                page.evaluate("runDrive.advance(16)")

            def expose(label, eye, target, fov, tokyo=True):
                data = page.evaluate("shot=>inspectFrame(shot)", {"eye": eye, "target": target, "fov": fov})
                print(label, json.dumps(data), flush=True)
                assert not errors, errors
                assert data["nearBlack"] < .008, data
                if tokyo:
                    assert data["active"] and data["abrupt"] == 0
                    assert 10000 <= data["ground"] < 24000 and data["skyline"] > 1000
                if args.output:
                    page.screenshot(path=args.output/(label+".jpg"), quality=95)
                return data

            def travel(city):
                page.evaluate("cityProbe.shot=null")
                click("[data-action=settings]")
                page.locator("[name=destination]").select_option(city, force=True)
                click("[data-action=teleport]")
                ready(city)

            ready("tokyo")
            page.evaluate("document.querySelector('#ui').style.visibility='hidden'")
            first = expose("station", [-42, 143, 180], [136, 56, 39], 54)
            click("[data-quality=fast]")
            fast = expose("yoyogi-fast", [-4, 242, 110], [-101, 53, -419], 43)
            assert fast["textures"] < first["textures"]
            click("[data-quality=high]")
            expose("yoyogi", [-4, 242, 110], [-101, 53, -419], 43)
            travel("paris")
            assert not expose("etoile", [-67, 56, 43], [0, 19, 0], 59, False)["active"]
            travel("tokyo")
            expose("return", [-92, 63, 94], [12, 17, -56], 50)
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            mem = page.evaluate("cityProbe.renderer.info.memory")
            gl = page.evaluate("graphicsProbe.resources()")
            print(json.dumps({"memory": mem, "WebGL": gl}), flush=True)
            assert not errors, errors
            assert mem["geometries"] == mem["textures"] == 0
            assert not any(gl["alive"].values())
            assert all(gl["unreleased"][k] == 0 for k in ("Buffer","VertexArray","Renderbuffer","Program"))
            assert gl["unreleased"]["Texture"] <= 4 and gl["unreleased"]["Framebuffer"] <= 3
        finally:
            browser.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("url", nargs="?", default="http://127.0.0.1:3000/")
    cli.add_argument("--phone", action="store_true")
    cli.add_argument("--output", type=Path)
    options = cli.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    run(options)
