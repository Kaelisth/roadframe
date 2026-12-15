"""Production visual and resource checks. Start the built app with npm run preview.

Run python tests/browser/cityVisuals.py http://localhost:3000 with Playwright
and Chromium installed. Add --live for the actual OpenFreeMap nine-tile windows
and an invalid-key request to Google. No Google key or paid account is needed.
"""
import argparse
import json
import math
import os
import struct
import zlib
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright


HERE = Path(__file__).parent
CITIES = {
    "tokyo": ((35.6595, 139.7004), (35.6595, 139.6987)),
    "san-francisco": ((37.7913, -122.4014), (37.7952, -122.4028)),
    "new-york": ((40.7580, -73.9855), (40.7484, -73.9857)),
    "paris": ((48.8738, 2.2950), (48.8738, 2.2950)),
}


def local_offset(origin, anchor):
    lat, lon = map(math.radians, origin)
    target_lat, target_lon = map(math.radians, anchor)
    scale = 6378137 * math.cos(lat)
    return (target_lon - lon) * scale, (math.asinh(math.tan(lat)) - math.asinh(math.tan(target_lat))) * scale


def ecef_frame(lat, lon, elevation):
    """East, north and up basis and origin on the WGS84 ellipsoid, column-major."""
    phi, lam = map(math.radians, [lat, lon])
    a, b, s, c = math.sin(lam), math.cos(lam), math.sin(phi), math.cos(phi)
    e2 = 6.6943799901413165e-3
    n = 6378137 / math.sqrt(1 - e2 * s * s)
    return [-a, b, 0, 0, -b*s, -a*s, c, 0, b*c, a*c, s, 0,
            (n+elevation)*c*b, (n+elevation)*c*a, (n*(1-e2)+elevation)*s, 1]


def textured_tile():
    """Small, embedded GLB with an elevated rooftop, ground and an actual PNG texture."""
    def png_chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    image = (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">2I5B", 1, 1, 8, 2, 0, 0, 0)) +
             png_chunk(b"IDAT", zlib.compress(b"\0\x99\xbb\x88")) + png_chunk(b"IEND", b""))
    vertices = [(-200, 0, -200), (-200, 0, 200), (200, 0, 200), (200, 0, -200),
                (-28, 0, -42), (-28, 24, -42), (-8, 24, -42), (-8, 0, -42),
                (-28, 0, -64), (-28, 24, -64), (-8, 24, -64), (-8, 0, -64)]
    faces = [0,1,2,0,2,3, 4,6,5,4,7,6, 5,6,10,5,10,9,
             4,5,9,4,9,8, 7,11,10,7,10,6, 8,9,10,8,10,11]
    xyz = b"".join(struct.pack("<3f", *v) for v in vertices)
    uv = b"".join(struct.pack("<2f", (v[0]+200)/400, (v[2]+200)/400) for v in vertices)
    indices = struct.pack("<" + "H" * len(faces), *faces)
    data = bytearray()
    views = []
    for block in [xyz, uv, indices, image]:
        data.extend(bytes(-len(data) % 4))
        views.append({"buffer": 0, "byteOffset": len(data), "byteLength": len(block)})
        data.extend(block)
    doc = {
        "asset": {"version": "2.0", "copyright": "Local fixture contributors"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "Fixture rooftop"}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "indices": 2, "material": 0}]}],
        "materials": [{"doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}],
        "textures": [{"source": 0}], "images": [{"bufferView": 3, "mimeType": "image/png"}],
        "buffers": [{"byteLength": len(data)}], "bufferViews": views,
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(vertices), "type": "VEC3",
             "min": [-200,0,-200], "max": [200,24,200]},
            {"bufferView": 1, "componentType": 5126, "count": len(vertices), "type": "VEC2"},
            {"bufferView": 2, "componentType": 5123, "count": len(faces), "type": "SCALAR"},
        ],
    }
    meta = json.dumps(doc, separators=(",", ":")).encode()
    meta += b" " * (-len(meta) % 4)
    data.extend(bytes(-len(data) % 4))
    return (struct.pack("<4s4I", b"glTF", 2, 28+len(meta)+len(data), len(meta), 0x4e4f534a) +
            meta + struct.pack("<II", len(data), 0x004e4942) + data)


class TileFixture:
    """Simulate Google directory/child transport, retaining only paths and token-presence flags."""
    def __init__(self):
        self.mode = "success"
        self.requests = []
        self.tile = textured_tile()
        self.origin = CITIES["tokyo"][0]

    def handle(self, route):
        url = urlparse(route.request.url)
        query = parse_qs(url.query)
        if route.request.method == "OPTIONS":
            route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*",
                "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "X-Goog-Api-Key"})
            return
        self.requests.append({"path": url.path, "keyHeader": bool(route.request.headers.get("x-goog-api-key")),
                              "keyInUrl": bool(query.get("key")), "session": bool(query.get("session"))})
        if self.mode == "upstream":
            route.continue_()
            return
        if self.mode == "offline":
            route.abort("internetdisconnected")
            return
        if self.mode in (403, 429):
            route.fulfill(status=self.mode, json={"error": {"code": self.mode}})
            return
        ext = {"asset": {"version": "1.1", "gltfUpAxis": "Y"}, "geometricError": 0}
        bounds = {"box": [0,0,12,205,0,0,0,205,0,0,0,15]}
        if url.path.endswith("root.json"):
            ext["root"] = {"transform": ecef_frame(*self.origin, 62), "boundingVolume": bounds,
                           "geometricError": 0, "refine": "ADD",
                           "content": {"uri": "fixture/city.json?session=local-session"}}
            route.fulfill(json=ext)
        elif url.path.endswith("city.json"):
            ext["root"] = {"boundingVolume": bounds, "geometricError": 0, "refine": "ADD",
                           "content": {"uri": "roof.glb"}}
            route.fulfill(json=ext)
        elif url.path.endswith("roof.glb"):
            route.fulfill(content_type="model/gltf-binary", body=self.tile)
        else:
            route.fulfill(status=404, body="")


def check(url, live=False, pictures=None):
    fixture = TileFixture()
    errors, leaked, upstream = [], [], []
    if pictures:
        pictures.mkdir(parents=True, exist_ok=True)
    marker = "roadframe-browser-test-placeholder"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"),
              args=["--use-angle=swiftshader","--enable-unsafe-swiftshader","--disable-dev-shm-usage"])
        try:
            page = browser.new_page(viewport={"width": 640, "height": 420})
            page.set_default_timeout(90000)

            def issue(message):
                errors.append(message.replace(marker, "<redacted>"))
                print("Browser error", errors[-1], flush=True)

            def console(msg):
                if marker in msg.text or marker in msg.location.get("url", ""):
                    leaked.append(msg.type)
                if msg.type == "error" and not (msg.text.startswith("Failed to load resource") and
                                                "tile.googleapis.com" in msg.location.get("url", "")):
                    issue(msg.text)

            page.on("console", console)
            page.on("pageerror", lambda error: issue(str(error)))
            page.on("response", lambda res: upstream.append(res.status) if fixture.mode == "upstream" and
                    urlparse(res.url).netloc == "tile.googleapis.com" else None)
            page.add_init_script(path=HERE / "webgl-resources.js")
            page.add_init_script(path=HERE / "city-visual-probe.js")
            if not live:
                page.route("https://tiles.openfreemap.org/**", lambda r: r.fulfill(json={"tiles": []}))
            page.route("https://tile.googleapis.com/**", fixture.handle)
            page.goto(url, wait_until="domcontentloaded")
            print("Bundle", page.locator("script[type=module]").last.get_attribute("src"), flush=True)

            def click(selector):
                page.locator(selector).evaluate("el => el.click()")

            def after_frames(count=2):
                before = page.evaluate("cityProbe.frame")
                page.wait_for_function("n => cityProbe.frame >= n", arg=before+count, polling=50)

            def ready():
                # Skip transient loading renders under software WebGL. Worker downloads,
                # decode, normal stream updates and the measured frames run unchanged.
                page.evaluate("cityProbe.loading=true")
                try:
                    page.wait_for_function("live => cityProbe.snap().tiles===9 && (!live || cityProbe.snap().live===9)",
                                           arg=live, polling=100, timeout=150000)
                finally:
                    page.evaluate("cityProbe.loading=false")
                after_frames()

            def settings():
                if not page.locator("#rf-settings").is_visible():
                    click("[data-action=settings]")

            def wait_status(state):
                page.wait_for_function("""s=>{
                    const current=document.querySelector('[data-field=googleStatus]')?.dataset.state
                    return current===s || (s==='ready' && current==='unavailable')
                }""", arg=state)
                actual = page.locator("[data-field=googleStatus]").get_attribute("data-state")
                assert actual == state, (state, actual, fixture.requests)

            def start_google():
                settings()
                field = page.locator("input[name=googleKey]")
                if not field.is_visible():
                    click("[data-action=real-buildings]")
                field.fill(marker)
                click("[data-action=google-apply]")

            ready()
            assert not fixture.requests, "The free default must never request Google tiles"
            click("[data-action=pause]")
            settings()
            for view in [None, 'overview']:
                page.evaluate("""view=>{
                    const q=cityProbe, c=q.camera; q.watch()
                    q.shot=view || {position:c.position.clone(),orientation:c.quaternion.clone(),fov:c.fov}
                }""", view)
                before, initial = None, None
                for enabled in [True, False, True]:
                    btn = page.locator("[data-action=cinematic]")
                    if (btn.get_attribute("aria-pressed") == "true") != enabled:
                        click("[data-action=cinematic]")
                    after_frames(3)
                    snap = page.evaluate("cityProbe.snap()")
                    print("Shibuya", view or "chase", "on" if enabled else "off",
                          {k: snap[k] for k in ["drawn","calls","triangles","textures","instances"]}, flush=True)
                    if view:
                        assert snap["drawn"] == 9, snap
                    if before:
                        delta = 1 if enabled else -1
                        assert (snap["calls"]-before["calls"])*delta == 4, (snap,before)
                        assert (snap["triangles"]-before["triangles"])*delta == 4, (snap,before)
                        assert (snap["textures"]-before["textures"])*delta > 0, (snap,before)
                    if initial is None:
                        initial = snap
                    elif enabled:
                        assert initial["textures"] == snap["textures"], (initial,snap)
                    before = snap
            page.evaluate("cityProbe.shot = null")
            page.set_viewport_size({"width": 400, "height": 280})
            click("[data-quality=fast]")
            roads = page.evaluate("cityProbe.tiles().map(t=>t.getObjectByName('roads')?.geometry.uuid).sort()")
            start_google()
            wait_status("ready")
            after_frames()
            # The fixture's physical sidewalk is 62 m above the ellipsoid. Its
            # calibrated ground should be just below the OSM carriageway.
            terrain = page.evaluate("""()=>{
                const m=cityProbe.scene.getObjectByName('Fixture_rooftop')
                m.geometry.computeBoundingBox()
                const box=m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)
                return {floor:box.min.y,roof:box.max.y, x:box.min.x, z:box.max.z}
            }""")
            assert -.50 < terrain["floor"] < -.25 and abs(terrain["roof"]-terrain["floor"]-24) < .01, terrain
            assert abs(terrain["x"]+200)<.5 and abs(terrain["z"]-200)<.5, terrain
            assert roads == page.evaluate("cityProbe.tiles().map(t=>t.getObjectByName('roads')?.geometry.uuid).sort()")
            success = page.evaluate("cityProbe.snap()")
            assert success["visible"].get("buildings", 0) == 0 and success["visible"].get("roads",0) > 0, success
            assert all(r["keyHeader"] and not r["keyInUrl"] for r in fixture.requests), fixture.requests
            assert fixture.requests[-1]["session"], fixture.requests
            assert "Local fixture contributors" in page.locator("body").inner_text()
            click("[data-action=google-clear]")
            wait_status("off")
            assert page.locator("input[name=googleKey]").input_value() == ""
            for mode in ([403,429,"offline","upstream"] if live else [403,429,"offline"]):
                fixture.mode = mode
                start_google()
                wait_status("unavailable")
                after_frames()
                assert page.evaluate("cityProbe.snap().visible.buildings > 0 && cityProbe.snap().visible.roads > 0")
            if live:
                print("Rejected real Google request", upstream, flush=True)
            print("Textured GLB terrain", terrain, "with header-only credentials and attribution", flush=True)
            click("[data-quality=high]")
            if pictures and page.locator("#rf-dock-body").is_visible():
                click("[data-action=collapse]")
            for city, (origin, anchor) in CITIES.items():
                if city != "tokyo":
                    page.set_viewport_size({"width": 460, "height": 310})
                    settings()
                    page.locator("[name=destination]").select_option(city)
                    click("[data-action=teleport]")
                ready()
                # Manhattan's landmark is ~1 km from Times Square. Custom travel
                # also verifies landmark selection follows location across cities.
                custom = city == "new-york"
                if custom:
                    settings()
                    page.locator("[name=destination]").select_option("custom")
                    for name, value in zip(["latitude","longitude"], anchor):
                        page.locator("[name="+name+"]").fill(str(value))
                    click("[data-action=teleport]")
                    ready()
                page.wait_for_function("id=>!!cityProbe.scene?.getObjectByName('Landmark · '+id)", arg=city)
                state = page.evaluate("id=>cityProbe.stateAt(id)",city)
                x,z = local_offset(anchor if custom else origin, anchor)
                assert abs(state["pos"][0]-x)<.05 and abs(state["pos"][2]-z)<.05, (state,x,z)
                assert state["height"] > 30 and state["meshes"] >= 1 and state["roofOverAnchor"] == 0, state
                assert state["parapetFaces"] > 0 and state["pavementFaces"] > 0, state
                if pictures:
                    page.set_viewport_size({"width": 980, "height": 600})
                if page.locator("#rf-settings").is_visible():
                    click("[data-action=settings]")
                click("[data-preset=day]" if city in ["san-francisco","paris"] else "[data-preset=dusk]")
                # A closer, wider architectural view keeps tall towers inside the real fog range.
                eye, target_y, fov = {
                    "tokyo": ([38, 22, 49], 19, 52),
                    "san-francisco": ([105, 135, 125], 135, 82),
                    "new-york": ([96, 215, 141], 235, 96),
                    "paris": ([45, 21, 57], 25, 55),
                }[city]
                page.evaluate("shot=>{cityProbe.watch();cityProbe.shot=shot}",
                              {"eye":[x+eye[0],eye[1],z+eye[2]], "target":[x,target_y,z], "fov":fov})
                after_frames()
                sample = page.evaluate("cityProbe.snap()")
                assert "Landmark · "+city in sample["landmarks"], sample
                assert sample["instances"].get("Storefront signs",0) > 0, sample
                print(city, dict(**state, signs=sample["instances"].get("Storefront signs",0),
                                 beacons=sample["instances"].get("Rooftop beacons",0)), flush=True)
                if pictures:
                    page.screenshot(path=str(pictures / (city+".png")),
                                    style=".rf-shortcuts, .rf-halt { visibility: hidden !important }")
                page.evaluate("cityProbe.shot=null")
            # Destroy with a live, textured 3D tileset. All previously released
            # render targets and the active Google tile share this context.
            page.set_viewport_size({"width": 400, "height": 280})
            fixture.mode = "success"
            fixture.origin = CITIES["paris"][0]
            start_google()
            wait_status("ready")
            after_frames()
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:false}))")
            res = page.evaluate("({gpu:graphicsProbe.resources(), three:{...cityProbe.renderer.info.memory}})")
            print("Disposal", res, flush=True)
            assert not any(res["three"].values()), res
            assert res["gpu"]["contextLost"] and not any(res["gpu"]["alive"].values()), res
            for kind in ["Buffer","VertexArray","Renderbuffer","Program"]:
                assert res["gpu"]["unreleased"][kind] == 0, res
            assert not errors and not leaked, (errors, leaked)
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", default="http://localhost:3000", nargs="?")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--pictures", type=Path)
    args = parser.parse_args()
    check(args.url, args.live, args.pictures)
