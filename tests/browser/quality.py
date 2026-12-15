"""Smoke-test the built app in Chromium with its deterministic Mock tiles.

Start a local server with `npm run build && npm run preview`, then run
`python tests/browser/quality.py http://localhost:3000` in an environment with
Playwright for Python and its Chromium browser installed. A system Chromium can
be selected with CHROMIUM_PATH. Add --ldr to exercise the WebGL 2 path without
floating-point colour attachments. No browser dependencies are required by npm test.
"""
import argparse
import os
from pathlib import Path

from playwright.sync_api import sync_playwright


def test_quality(url, ldr=False):
    errors = []
    with sync_playwright() as automation:
        browser = automation.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        try:
            page = browser.new_page(viewport={"width": 640, "height": 400}, device_scale_factor=2)
            page.set_default_timeout(120000)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
            page.add_init_script(path=Path(__file__).with_name("webgl-resources.js"))
            if ldr:
                # Deny only the two HDR colour extensions. Real WebGL 2 draws,
                # SMAA masks, mirror textures and the final output stay active.
                page.add_init_script("""(() => {
                    const api = WebGL2RenderingContext.prototype
                    const original = api.getExtension
                    window.deniedColorFormats = new Set()
                    api.getExtension = function(name) {
                        if (['EXT_color_buffer_float','EXT_color_buffer_half_float'].includes(name)) {
                            deniedColorFormats.add(name)
                            return null
                        }
                        return original.call(this, name)
                    }
                })()""")
            page.route("https://tiles.openfreemap.org/**", lambda route: route.fulfill(json={"tiles": []}))
            page.goto(url, wait_until="domcontentloaded")
            page.keyboard.press("h")
            page.locator("[data-mode=mock]").click()
            page.keyboard.press("h")
            page.wait_for_function("document.querySelector('[data-field=loadedTiles]')?.textContent === '9'")
            page.locator("[data-action=pause]").click()
            assert page.locator("[data-quality=high]").get_attribute("aria-pressed") == "true"
            page.wait_for_function("window.graphicsProbe.frame > 0")

            for preset in ["night", "dusk", "day"]:
                page.locator(f"[data-preset={preset}]").click()
                page.locator("[data-action=settings]").click()
                for quality, ratio in [("fast", 1.25), ("high", 1.5)]:
                    button = page.locator(f"[data-quality={quality}]")
                    button.click()
                    frame = page.evaluate("window.graphicsProbe.frame")
                    page.wait_for_function("n => window.graphicsProbe.frame >= n + 2", arg=frame)
                    assert button.get_attribute("aria-pressed") == "true"
                    scale = page.evaluate("document.querySelector('#world').width / document.querySelector('#world').clientWidth")
                    assert abs(ratio - scale) < 0.01, (quality, ratio, scale)
                page.locator('[data-action=settings-close]').click()

            # Compare pixels drawn to the canvas. HUD changes are outside the framebuffer.
            wet_road = page.locator("[data-action=wet]")
            if wet_road.get_attribute("aria-pressed") != "true":
                wet_road.click()
            page.evaluate("window.graphicsProbe.capture('wet')")
            page.wait_for_function("!!window.graphicsProbe.images.wet")
            wet_road.click()
            page.evaluate("window.graphicsProbe.capture('dry')")
            page.wait_for_function("!!window.graphicsProbe.images.dry")
            assert page.evaluate("window.graphicsProbe.difference('wet', 'dry')") > 0.02
            if ldr:
                assert page.evaluate("deniedColorFormats.size === 2")
                assert page.evaluate("""() => {
                    const gl = document.getElementById('world').getContext('webgl2')
                    return gl && gl.getError() === gl.NO_ERROR
                }""")
            assert not errors, errors

            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }))")
            resources = page.evaluate("window.graphicsProbe.resources()")
            assert resources["contextLost"], resources
            assert all(value == 0 for value in resources["alive"].values()), resources
            for kind in ["Buffer", "VertexArray", "Renderbuffer", "Program"]:
                assert resources["unreleased"][kind] == 0, resources
            print("LDR" if ldr else "Default", "High/Fast, three lighting presets, wet/dry framebuffer and WebGL disposal passed.")
        finally:
            browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("url", nargs="?", default="http://localhost:3000")
    parser.add_argument("--ldr", action="store_true")
    args = parser.parse_args()
    test_quality(args.url, args.ldr)
