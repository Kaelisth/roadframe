"""Drive through two complete sky sweeps and exercise photo lighting.
The probe observes actual uniform values and WebGL objects in the production
build. Only the simulator clock, UI and the rendering of spare frames are
controlled. Use --phone for the touch layout and --print for a full PNG.
"""
import argparse
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE
from journeys import DIAL


def check(opts):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=[
            "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
            "--disable-accelerated-2d-canvas", "--disable-gpu-compositing", "--disable-dev-shm-usage"
        ])
        try:
            w, h = (362, 738) if opts.phone else (846, 474)
            page = browser.new_page(viewport={"width": w, "height": h}, service_workers="block",
                                    locale="zh-CN" if opts.phone else "en-US",
                                    is_mobile=opts.phone, has_touch=opts.phone)
            page.set_default_timeout(180000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            for script in ("webgl-resources.js", "city-visual-probe.js"):
                page.add_init_script(path=HERE / script)
            page.add_init_script(CLOCK)
            page.route("https://tiles.openfreemap.org/**", lambda route: route.fulfill(json={"tiles": []}))
            page.goto(opts.url + "?city=monument&source=atlas&time=dusk&weather=clear&car=s72&quality=high&wet=0")
            page.wait_for_function("runDrive.ready")
            page.wait_for_function("""()=>{
                runDrive.advance(1)
                return cityProbe.snap().tiles===9&&cityProbe.tiles().every(t=>cityProbe.tileSources.get(t.name)==="archive")
            }""", polling=75)
            page.evaluate("""()=>{
              const r=cityProbe.renderer, clear=r.clear.bind(r), render=r.render.bind(r)
              const mat=cityProbe.scene.getObjectByName('Atmospheric dome').material
              // Intermediate ticks submit the actual integration pass, but
              // skip duplicate city frames and full-size buffer clears.
              r.clear=(...a)=>{if(!cityProbe.loading)clear(...a)}
              let strips=0
              r.render=(o,c)=>{
                const old=cityProbe.loading
                if(o.name==='Cumulus · sliced optical integration'){
                  ++strips
                  cityProbe.loading=false
                }
                try{return render(o,c)}finally{cityProbe.loading=old}
              }
              window.inspectLight=()=>{
                const u=mat.uniforms,v=u.sunVector.value
                const dst=v.clone().multiplyScalar(1600).add(cityProbe.camera.position).project(cityProbe.camera)
                return {a:u.cloudA.value?.image.width??0,b:u.cloudB.value?.image.width??0,
                  blend:u.massMix.value,clouds:u.cloudStrength.value,strips,
                  aim:dst.toArray(),axis:v.toArray(),space:u.uHorizon.value.toArray(),
                  geometry:r.info.memory.geometries,textures:r.info.memory.textures}
              }
            }""")
            page.wait_for_function("()=>{runDrive.advance(3);return inspectLight().blend===1}")
            page.evaluate("runDrive.advance(55)")
            get = lambda: page.evaluate("inspectLight()")
            def tap(name):
                node = page.locator('[data-lens="' + name + '"]')
                if opts.phone:
                    node.tap()
                else:
                    node.click()
            def draw(label):
                page.evaluate("runDrive.advance(1,true)")
                if opts.output:
                    page.screenshot(path=opts.output / (label + ".jpg"), quality=93, animations="disabled")
                assert not errors, errors
                return get()
            def aim(info):
                assert max(abs(c - 1/3) for c in info["aim"][:2]) < .00005, info
            def switch(kind, value):
                page.locator('[data-' + kind + '="' + value + '"]').first.evaluate("e=>e.click()")
                page.evaluate("runDrive.advance(16)")
            initial = draw("drive")
            assert initial["a"] == initial["b"] >= 1280 and initial["strips"] >= 49, initial
            page.keyboard.press("k")
            tap("sky")
            tap("grid")
            tap("place")
            page.evaluate(DIAL, ["clouds", 64])
            first = draw("dusk")
            aim(first)
            assert first["clouds"] == .64, first
            if opts.phone:
                page.touchscreen.tap(w // 2, h // 2)
            else:
                page.mouse.click(w // 2, h // 2)
            assert page.locator(".rf-film-foot").is_hidden()
            page.keyboard.press("h")
            assert page.locator(".rf-film-foot").is_visible()
            tap("reset")
            reset = draw("reset")
            assert reset["clouds"] == 1
            assert max(abs(a-b) for a,b in zip(initial["axis"], reset["axis"])) < 1e-7
            tap("light")
            tap("light")
            page.evaluate(DIAL, ["roll", 12])
            tap("sky")
            page.evaluate(DIAL, ["hours", 6.5])
            tap("place")
            moon = draw("night")
            aim(moon)
            assert initial["space"] != moon["space"]
            if opts.print:
                tap("shutter")
                page.wait_for_function("document.querySelector('.rf-print img').naturalWidth>0")
                size = page.locator(".rf-print img").evaluate("i=>[i.naturalWidth,i.naturalHeight]")
                assert max(size) >= 1900
                print("PNG", size, flush=True)
                tap("back")
            page.keyboard.press("k")
            drive = draw("return")
            assert drive["space"] == initial["space"] and drive["axis"] != moon["axis"]
            for kind, value, active in (("quality", "fast", False), ("quality", "high", True),
                                         ("weather", "fog", False), ("weather", "clear", True)):
                switch(kind, value)
                s = draw(value)
                assert bool(s["a"]) is active and s["blend"] == int(active), s
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            results = page.evaluate("graphicsProbe.resources()")
            memory = page.evaluate("cityProbe.renderer.info.memory")
            assert memory["geometries"] == memory["textures"] == 0, memory
            assert not any(results["alive"].values()), results
            assert not errors, errors
            print(json.dumps({"viewport":[w,h], "solar":first["aim"][:2], "lunar":moon["aim"][:2],
                              "atlas":initial["a"], "memory":memory, "WebGL":results["alive"]}))
        finally:
            browser.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("url", nargs="?", default="http://127.0.0.1:3000/")
    cli.add_argument("--phone", action="store_true")
    cli.add_argument("--print", action="store_true")
    cli.add_argument("--output", type=Path)
    options = cli.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    check(options)
