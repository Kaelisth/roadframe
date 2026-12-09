"""Production smoke test for cities, camera, sound and optional local services.

Run against `npm run preview`. Requires Playwright for Python and Chromium.
The map, forecast and station responses are local fixtures. The radio still
plays a real WAV through Chromium, and the engine runs a real AudioContext.
"""
import io
import json
import os
import sys
import wave
from pathlib import Path

from playwright.sync_api import sync_playwright


def programme():
    stream = io.BytesIO()
    with wave.open(stream, "wb") as sound:
        sound.setparams((1, 2, 8000, 0, "NONE", ""))
        sound.writeframes(bytes(8000 * 2 * 40))
    return stream.getvalue()


def check(url):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.getenv("CHROMIUM_PATH"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )
        try:
            page = browser.new_page(viewport={"width": 740, "height": 525})
            page.set_default_timeout(60000)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.add_init_script(path=Path(__file__).with_name("webgl-resources.js"))
            page.add_init_script("""(() => {
                const OriginalContext = AudioContext;
                window.audioContexts = [];
                window.AudioContext = class extends OriginalContext {
                    constructor(...args) { super(...args); window.audioContexts.push(this); }
                };
                const play = HTMLMediaElement.prototype.play;
                window.stationPlayers = new Set();
                HTMLMediaElement.prototype.play = function(...args) {
                    window.stationPlayers.add(this); return play.apply(this,args);
                };
                window.addEventListener('unhandledrejection', e => { window.unhandled = String(e.reason); });
            })()""")
            page.route("https://tiles.openfreemap.org/**", lambda r: r.fulfill(json={"tiles": []}))
            api = {"forecast": 45}
            pending_forecasts = []

            def forecast(route):
                if api["forecast"] == "hold":
                    pending_forecasts.append(route)
                else:
                    route.fulfill(json={"current": {"weather_code": api["forecast"]}})

            page.route("**/v1/forecast?**", forecast)
            station_url = "https://fixture.example/radio.wav"
            station = {"name": "City test FM", "url_resolved": station_url, "url": station_url,
                       "countrycode": "FR", "geo_lat": 48.87, "geo_long": 2.29,
                       "codec": "MP3", "hls": 0, "lastcheckok": 1}
            second_url = "https://fixture.example/second.wav"
            stations = [station, {**station, "name": "Next test FM", "url_resolved": second_url, "url": second_url}]
            page.route("**/json/stations/search?**", lambda r: r.fulfill(json=stations))
            sample = programme()
            page.route(station_url, lambda r: r.fulfill(content_type="audio/wav", body=sample))
            page.route(second_url, lambda r: r.fulfill(content_type="audio/wav", body=sample))
            page.goto(url, wait_until="domcontentloaded")
            page.locator("[data-quality=fast]").evaluate("e=>e.click()")
            page.wait_for_function("document.querySelector('[data-field=loadedTiles]')?.textContent==='9'")
            settings = page.locator("#rf-settings")

            def open_settings():
                if not settings.is_visible():
                    page.locator("[data-action=settings]").click()

            def pressed(selector):
                page.wait_for_function("s=>document.querySelector(s)?.getAttribute('aria-pressed')==='true'", arg=selector)

            assert page.evaluate("audioContexts.length") == 0
            destinations = {"san-francisco": "Financial District", "new-york": "Manhattan", "paris": "Arc de Triomphe"}
            for city, district in destinations.items():
                open_settings()
                page.locator("[name=destination]").select_option(city)
                page.locator("[data-action=teleport]").click()
                page.wait_for_function("document.querySelector('[data-field=loadedTiles]')?.textContent==='9'")
                assert page.locator("[data-field=district]").text_content() == district
                page.wait_for_function("""['minor','service','tertiary','secondary','primary','trunk','motorway']
                    .includes(document.querySelector('[data-field=roadClass]').textContent)""")
            page.keyboard.press("c")
            open_settings()
            pressed("[data-camera=cockpit]")
            page.locator("[data-weather=rain]").click()
            pressed("[data-action=wet]")
            page.locator("[data-action=weather-sync]").click()
            pressed("[data-weather=fog]")
            # An unavailable reading falls back to the manually selected rain.
            api["forecast"] = None
            page.locator("[data-action=weather-sync]").click()
            pressed("[data-weather=rain]")
            pressed("[data-action=wet]")
            # A later live report must preserve a road switch edited in flight.
            page.locator("[data-weather=clear]").click()
            api["forecast"] = "hold"
            with page.expect_request("**/v1/forecast?**"):
                page.locator("[data-action=weather-sync]").click()
            page.locator("[data-action=wet]").evaluate("e=>e.click()")
            pressed("[data-action=wet]")
            assert len(pending_forecasts) == 1
            pending_forecasts.pop().fulfill(json={"current": {"weather_code": 45}})
            pressed("[data-weather=fog]")
            pressed("[data-action=wet]")
            page.locator("[data-weather=rain]").click()
            page.keyboard.press("m")
            page.wait_for_function("audioContexts.some(c=>c.state==='running')")
            page.keyboard.press("m")
            page.wait_for_function("document.querySelector('[data-action=mute]').getAttribute('aria-pressed')==='false'")
            page.keyboard.press("m")
            page.wait_for_function("audioContexts.some(c=>c.state==='running')")
            page.locator("[data-action=radio]").click()
            page.wait_for_function("src=>Array.from(stationPlayers).some(p=>p.src===src && p.currentTime>0 && !p.paused)", arg=station_url)
            page.wait_for_function("document.querySelector('[data-field=radioStatus]').textContent==='City test FM'")
            assert "City test FM" in page.locator("[data-field=radioStatus]").inner_text()
            page.locator("[data-action=station-next]").click()
            page.wait_for_function("document.querySelector('[data-field=radioStatus]').textContent==='Next test FM'")
            # Media events also occur on a station that fails after it already started.
            page.evaluate("src=>Array.from(stationPlayers).find(p=>p.src===src).dispatchEvent(new Event('error'))", second_url)
            page.wait_for_function("document.querySelector('[data-field=radioStatus]').textContent.toLowerCase().includes('unavailable')")
            page.locator("[data-action=radio]").click()
            page.wait_for_function("src=>Array.from(stationPlayers).some(p=>p.src===src && p.currentTime>0 && !p.paused)", arg=station_url)
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:false}))")
            page.wait_for_function("audioContexts.every(c=>c.state==='closed')")
            assert page.evaluate("Array.from(stationPlayers).every(p=>p.paused && !p.getAttribute('src'))")
            assert page.evaluate("window.unhandled === undefined")
            resources = page.evaluate("graphicsProbe.resources()")
            for kind in ["Buffer", "VertexArray", "Renderbuffer", "Program"]:
                assert resources["unreleased"][kind] == 0, json.dumps(resources)
            assert resources["contextLost"] and not any(resources["alive"].values()), json.dumps(resources)
            assert not errors, errors
            print("City travel, cockpit, weather sync, synthesized audio, station playback/fallback and disposal passed.")
        finally:
            browser.close()


if __name__ == "__main__":
    check(sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3000")
