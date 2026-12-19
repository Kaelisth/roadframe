"""Drive the production client into two recorded Shibuya junctions.

Synthetic time accelerates the journey between rendered checkpoints in
software WebGL. Input is the real W key or a touch on the accelerator.
No car pose, velocity, road or tile is injected.
"""
import argparse
import json
import math
import os
import re
from zipfile import ZipFile
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE


def verify(browser, args, city):
    phone = args.phone
    page = browser.new_page(
        viewport=({'width': 390, 'height': 844} if phone else {'width': 880, 'height': 495}),
        locale='zh-CN', has_touch=phone, is_mobile=phone, service_workers='block')
    page.set_default_timeout(270000)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    for script in ('webgl-resources.js', 'city-visual-probe.js'):
        page.add_init_script(path=HERE / script)
    page.add_init_script(CLOCK)
    url = args.url + f'?city={city}&source=atlas&quality=fast&time=day&car=gt&lang=zh&wet=0'
    if args.portable:
        # Use the single-file bytes as shipped. Intercept just one document,
        # require the workers, maps, images and fonts to work without HTTP.
        with ZipFile(args.portable) as bundle:
            assert bundle.namelist() == ['Roadframe.html']
            document = bundle.read('Roadframe.html')

        def serve(route):
            if route.request.url == url and route.request.resource_type == 'document':
                return route.fulfill(content_type='text/html; charset=utf-8', body=document)
            errors.append('External request in portable mode: ' + route.request.resource_type)
            route.abort('internetdisconnected')

        page.context.route(re.compile('^https?://'), serve)
    page.goto(url, wait_until='domcontentloaded')
    page.wait_for_function('runDrive.ready')
    page.wait_for_function("""()=>{
      runDrive.advance(1)
      return cityProbe.tiles().filter(o=>cityProbe.tileSources.get(o.name)==='archive').length===9
    }""", polling=110)
    page.evaluate("""()=>{
      const q=cityProbe,r=q.renderer
      for(const name of ['clear','copyFramebufferToTexture']){
        const orig=r[name].bind(r)
        r[name]=(...a)=>{if(!q.loading)return orig(...a)}
      }
      runDrive.advance(22)
      const car=q.scene.getObjectByName('Coupe · axles').parent
      window.record=[]
      window.sample=(n,draw)=>{
        for(let i=0;i<n;i++){
          runDrive.advance(1,draw&&i===n-1)
          record.push(car.position.toArray())
        }
      }
    }""")
    cdp = page.context.new_cdp_session(page) if phone else None

    def control(key, down):
        if not phone:
            (page.keyboard.down if down else page.keyboard.up)(key.lower())
            return
        if not down:
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
            return
        box = page.locator(f'[data-drive=Key{key}]').bounding_box()
        assert box and min(box['height'], box['width']) > 40
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{
            'x': box['x']+box['width']/2, 'y': box['y']+box['height']/2, 'id': 1}]})

    # Dōgenzaka narrows to 8 m. Meiji-dori has a crossing and flyover.
    # The optional turn coasts to the zebra, then turns right for 0.5 s.
    at = 90 if city == 'tokyo' else 174
    path = [('W', at-8, 'entry'), ('W', 9, 'middle'), ('W', 20, 'exit')]
    if args.right:
        path = [('W', 46, ''), ('', 40, 'entry'), ('D', 10, ''),
                ('', 19, 'middle'), ('W', 30, 'exit')]
    held = ''
    for key, n, label in path:
        if held != key:
            if held:
                control(held, False)
            if key:
                control(key, True)
            held = key
        page.evaluate('([n, draw])=>sample(n,draw)', [n, bool(label)])
        if label and args.output:
            args.output.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=args.output / f'{city}-{label}.png')
        assert page.evaluate('cityProbe.renderer.getContext().getError()') == 0
    if held:
        control(held, False)
    trace = page.evaluate('record')
    positions = [(p[0], p[2]) for p in trace]
    speeds = [math.dist(p, q) * 72 for p, q in zip(positions, positions[1:])]
    target = (-96, -13) if args.right else (-93, -4) if city == 'tokyo' else (66, 239)
    i = min(range(len(trace)), key=lambda j: math.dist(positions[j], target))
    window = speeds[max(0, i-5):i+6]
    summary = {'city': city, 'touch': phone, 'right': args.right, 'zip': bool(args.portable),
               'closest': positions[i], 'minimum': min(window), 'maximum': max(window), 'final': positions[-1],
               'max_drop': max(0, max(a-b for a, b in zip(window, window[1:]))),
               'max_rise': max(abs(a[1]-b[1]) for a, b in zip(trace, trace[1:]))}
    print(json.dumps(summary), flush=True)
    assert math.dist(positions[i], target) < 9 and 5 < i < len(speeds) - 5, summary
    if args.right:
        assert positions[-1][0] < -122 and positions[-1][1] < -23, summary
        assert min(speeds[82:]) > 46, summary
    else:
        assert summary['minimum'] > (78 if city == 'tokyo' else 132), summary
    assert summary['max_drop'] < 5 and summary['max_rise'] < .4, summary
    if not phone:
        page.keyboard.press('b')
        page.evaluate('runDrive.advance(1,true)')
        assert page.evaluate("cityProbe.scene.getObjectByName('Road corridor debug').geometry.drawRange.count>0")
        if args.output:
            page.screenshot(path=args.output / f'{city}-bounds.png')
        page.keyboard.press('b')
        page.evaluate('runDrive.advance(1)')
        assert page.evaluate("!cityProbe.scene.getObjectByName('Road corridor debug')")
    page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
    resources = page.evaluate('({gl:graphicsProbe.resources(),three:cityProbe.renderer.info.memory})')
    print(json.dumps(resources), flush=True)
    assert not any(resources['three'].values()) and not any(resources['gl']['alive'].values()), resources
    assert not any(resources['gl']['unreleased'].values()), resources
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('url')
    cli.add_argument('--city', choices=['tokyo', 'meiji'])
    cli.add_argument('--phone', action='store_true')
    cli.add_argument('--right', action='store_true', help='turn into Bunkamura-dori in Tokyo')
    cli.add_argument('--output', type=Path)
    cli.add_argument('--portable', type=Path, help='test Roadframe.zip as an isolated document')
    options = cli.parse_args()
    if options.right:
        options.city = 'tokyo'
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
            args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'])
        try:
            for place in ([options.city] if options.city else ['tokyo', 'meiji']):
                verify(browser, options, place)
        finally:
            browser.close()
