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
from cityRuns import WATCH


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


# Centreline stations in the public tile crop. The test driver feeds only
# ordinary key events. The camera, physical body and road solver are live.
SOUTH = """end => {
  const car=cityProbe.scene.getObjectByName('Coupe · axles').parent
  const route=[[177.55,-99.66],[180.94,-42.89],[183.86,-19.6],[187.25,-6.5],[191.13,6.12],
    [193.07,10.97],[218.3,75.98],[225.1,93.94],[242.08,138.09],[248.39,151.67],
    [261,169.14],[274.59,186.12]]
  function axis(z){
    const i=Math.max(1,route.findIndex(p=>p[1]>z))
    const [x0,z0]=route[i-1],[x1,z1]=route[i]
    return x0+(x1-x0)*(z-z0)/(z1-z0)
  }
  const keys=window.driveKeys??=new Set()
  function key(code,hold){
    if(keys.has(code)===hold)return
    if(hold)keys.add(code);else keys.delete(code)
    window.dispatchEvent(new KeyboardEvent(hold?'keydown':'keyup',{code,bubbles:true}))
  }
  const pos=()=>[car.position.x+178.485, car.position.z-84]
  let [x,z]=pos(),drift=0,gap=0,frames=0
  if(!runDrive.tracking)runDrive.tracking=true
  key('KeyW',true)
  key('ShiftLeft',true)
  while(z<end&&frames++<284){
    const v=Math.atan2(axis(z+13)-x,-13)+car.rotation.y
    const aim=Math.atan2(Math.sin(v),Math.cos(v))
    key('KeyA',aim<-.052)
    key('KeyD',aim>.052)
    runDrive.advance(1)
    const [nx,nz]=pos()
    gap=Math.max(gap,Math.hypot(nx-x,nz-z))
    drift=Math.max(drift,Math.abs(axis(nz)-nx))
    x=nx
    z=nz
  }
  for(const code of Array.from(keys))key(code,false)
  return {x,z,frames,drift,gap,peak:Math.max(...runDrive.speeds)}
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
            page.add_init_script(CLOCK+(WATCH if args.express else ""))
            page.route("https://tiles.openfreemap.org/**", lambda route: route.fulfill(json={"tiles": []}))
            place="shuto" if args.express else "meiji" if args.east else "tokyo"
            light="time=dusk&wet=0" if args.express else "time=night&wet=1" if args.east else "time=day&wet=0"
            page.goto(args.url+"?city="+place+"&source=atlas&weather=clear&quality=high&lang=zh&"+light)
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
                    return city!=='paris'? survey().active&&q.scene.getObjectByName('Shibuya · Meiji road survey'):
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

            ready(place)
            page.evaluate("document.querySelector('#ui').style.visibility='hidden'")
            if args.express:
                def road_view(label):
                    data=page.evaluate("""()=>{
                      runDrive.advance(1,true)
                      const p=cityProbe.scene.getObjectByName('Coupe · axles').parent.position
                      const y=p.y
                      const boards=cityProbe.scene.getObjectByName('Route 3 · overhead safety boards')
                      return {...survey(), x:p.x, z:p.z, y, boards:!!boards && boards.visible}
                    }""")
                    print(label, json.dumps(data), flush=True)
                    assert not errors, errors
                    assert data["boards"] and data["active"] and data["y"]>12
                    if args.output:
                        page.screenshot(path=args.output/(label+".jpg"), quality=96)
                    return data
                first=road_view("aoyama")
                assert abs(first["x"])<2 and 13.5<first["y"]<14.5
                click("[data-action=drives]")
                page.wait_for_function("!!window.offers?.sprint")
                metres,checks=page.evaluate("""()=>{
                  const r=offers.sprint.legs[0].route;return [r.length,r.controls?.length]}""")
                print("Route 3",metres,checks,flush=True)
                assert abs(metres-1251)<6 and checks==8
                click("[data-action=cruise]")
                page.evaluate("runDrive.tracking=true")
                shots=set()
                for i in range(125):
                    progress=page.evaluate("""()=>{
                      const p=cityProbe.scene.getObjectByName('Coupe · axles').parent.position
                      let delta=0,peak=-1
                      for(let k=0;k<30;k++){
                        const y=p.y
                        runDrive.advance(1)
                        delta=Math.max(delta,Math.abs(p.y-y))
                        peak=Math.max(peak,p.y)
                      }
                      return {delta,peak,x:p.x,z:p.z,metres:runDrive.metres}
                    }""")
                    assert progress["delta"]<.16, progress
                    title=page.locator(".rf-run-copy b").text_content()
                    if title=="巡航已到达":
                        break
                    for d,label in [(170,"river"),(470,"station-west"),(701,"exit"),(982,"curve")]:
                        if progress["metres"]>=d and label not in shots:
                            shots.add(label)
                            if label=="exit":
                                click("[data-quality=fast]")
                            road_view(label)
                info=page.evaluate("runDrive.tracking=false;runDrive.summary()")
                print("Cruise",title,info,flush=True)
                assert title=="巡航已到达" and len(shots)==4
                assert 1238<info["metres"]<1265 and info["maxStep"]<1.7 and len(info["address"])>=3
                last=road_view("west")
                assert last["y"]>21 and last["x"]< -1094 and last["z"]>490
                travel("paris")
                assert not page.evaluate("!!cityProbe.scene.getObjectByName('Route 3 · overhead safety boards')")
                travel("shuto")
                click("[data-quality=high]")
                road_view("reentry")
            elif args.east:
                def east_view(label):
                    data=page.evaluate("""()=>{
                      runDrive.advance(1,true)
                      const obj=cityProbe.scene.getObjectByName('Shibuya · Meiji road survey')
                      return {...survey(), fittings:obj.geometry.drawRange.count/3}
                    }""")
                    assert not errors, errors
                    assert data["active"] and data["fittings"]>38000, data
                    print(label, json.dumps(data), flush=True)
                    if args.output:
                        page.screenshot(path=args.output/(label+".jpg"), quality=96)
                    return data
                first=east_view("meiji")
                assert first["fittings"]>75000
                for i,z in enumerate((-24,52,146)):
                    info=page.evaluate(SOUTH,z)
                    print("driving",json.dumps(info),flush=True)
                    assert info["z"]>=z and info["drift"]<3.3 and info["gap"]<=info["peak"]/72+.023, info
                    if i==2:
                        click("[data-quality=fast]")
                    east_view(["station","underpass","route246"][i])
                assert info["peak"]>=150
                travel("paris")
                assert not page.evaluate("cityProbe.scene.getObjectByName('Shibuya · Meiji road survey')!==undefined")
                travel("meiji")
                click("[data-quality=high]")
                east_view("meiji-return")
            else:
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
            assert not any(gl["unreleased"].values()), gl
        finally:
            browser.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("url", nargs="?", default="http://127.0.0.1:3000/")
    cli.add_argument("--phone", action="store_true")
    cli.add_argument("--express", action="store_true", help="Cruise across Shibuya above Route 246")
    cli.add_argument("--east", action="store_true", help="Drive Meiji-dōri through the station")
    cli.add_argument("--output", type=Path)
    options = cli.parse_args()
    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)
    run(options)
