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
from contextlib import contextmanager, nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from shutil import copyfileobj
from threading import Thread
from zipfile import ZipFile
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK, HERE


@contextmanager
def single_document(file):
    # Streaming the 50+ MB bundle directly avoids base64 and JSON copies
    # in the browser automation protocol on CPU-constrained test runners.
    with ZipFile(file) as bundle:
        assert bundle.namelist() == ['Roadframe.html']

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path.partition('?')[0] != '/':
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(bundle.getinfo('Roadframe.html').file_size))
                self.end_headers()
                with bundle.open('Roadframe.html') as html:
                    copyfileobj(html, self.wfile)

            def log_message(self, *args):
                pass

        with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}/'
            finally:
                server.shutdown()
                thread.join()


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
    with single_document(args.portable) if args.portable else nullcontext(args.url) as base:
        url = base + f'?city={city}&source=atlas&quality=fast&time=day&car=gt&lang=zh&wet=0'
        if args.portable:
            def serve(route):
                if route.request.url == url and route.request.resource_type == 'document':
                    return route.continue_()
                errors.append('External request in portable mode: ' + route.request.resource_type)
                route.abort('internetdisconnected')

            page.context.route(re.compile('^https?://'), serve)
        page.goto(url, wait_until='domcontentloaded')
        if args.portable:
            page.context.set_offline(True)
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
    extended = args.outskirts and city == 'tokyo' and not args.right
    long_run = (args.continuous or extended) and not args.right
    if long_run:
        page.evaluate('runDrive.tracking=true; window.flowTrace=[]')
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
    if long_run:
        # Allow worker messages to arrive at every tile handoff. Keep
        # the same control held for 45 s in Shibuya, 32 s on Meiji-dori.
        elapsed = sum(n for _, n, _ in path)
        stops = (210, 322, 513, 741, 816, 834, 900) if city == 'tokyo' else (524, 551, 581, 607, 640)
        if extended:
            # Switch from the elevated motorway to generated streets.
            # Sample the curve, landing, first two crossings and grid.
            stops += (1120, 1200, 1232, 1255, 1266, 1290, 1440, 2000)
        for stop in stops:
            while elapsed < stop:
                count = min(38, stop-elapsed)
                elapsed += count
                page.evaluate("""([count,show])=>{
                  const flow=document.querySelector('[data-field=flow]')
                  for(let n=1;n<=count;n++){
                    runDrive.advance(1,show && n===count)
                    if(runDrive.speeds.length>520)
                      flowTrace.push(flow.hidden?0:flow.classList.contains('alert')?-1:1)
                  }
                }""", [count, elapsed == stop])
                page.wait_for_function('cityProbe.tiles().length===9', polling=90)
            assert page.evaluate('cityProbe.renderer.getContext().getError()') == 0
            print('checkpoint', stop, page.evaluate('runDrive.summary()'), flush=True)
            if args.output:
                page.screenshot(path=args.output / f'{city}-run-{stop}.png')
        result = page.evaluate("""place=>{
          runDrive.tracking=false
          // The side street at 27 s on Meiji-dori links two parallel
          // one-way strips. A neutral car used to cross to the wrong one.
          const speeds=runDrive.speeds
          const base={...runDrive.summary(),slowest:Math.min(...speeds.slice(120))}
          if(place==='meiji')return {...base,
            dividedFloor:Math.min(...speeds.slice(520)),
            forward:flowTrace.filter(v=>v>0).length,wrong:flowTrace.filter(v=>v<0).length}
          // The Ikejiri entrance at 41 s used to accept the merge,
          // then send the car into the opposite rail. Use the HUD's
          // integer km/h here, independent of the origin shift.
          const merge=speeds.slice(820,900)
          const edge=speeds.slice(1200,1400)
          const transition=edge.length?{
            edgeFloor:Math.min(...edge),
            edgeDrop:Math.max(0,...edge.slice(1).map((v,i)=>edge[i]-v)),
            wrong:flowTrace.slice(680,880).filter(v=>v<0).length,
            grid:cityProbe.tiles().filter(o=>cityProbe.tileSources.get(o.name)==='mock').length
          }:{}
          return {...base,...transition,
            rampFloor:Math.min(...speeds.slice(700,820)),mergeFloor:Math.min(...merge),
            mergeDrop:Math.max(0,...merge.slice(1).map((v,i)=>merge[i]-v))}
        }""", city)
        print(json.dumps(result), flush=True)
        assert result['slowest'] > 100 and result['maxStep'] <= 268/72 + .001, result
        if city == 'tokyo':
            if extended:
                assert result['metres'] > 6200 and result['shifts'] >= 2 and len(result['address']) >= 8, result
                assert result['grid'] == 9 and not result['wrong'], result
                assert result['edgeFloor'] > 255 and result['edgeDrop'] <= 3, result
                assert result['heightStep'] < .7, result
            else:
                assert result['metres'] > 2100 and result['shifts'] == 1 and len(result['address']) >= 3, result
            assert result['rampFloor'] > 200 and result['error'] < .03, result
            assert result['mergeFloor'] > 258 and result['mergeDrop'] <= 2, result
        else:
            assert result['metres'] > 1600 and result['shifts'] == 0 and len(result['address']) >= 2, result
            assert result['forward'] >= 95 and not result['wrong'] and result['dividedFloor'] > 185, result
    if held:
        control(held, False)
    trace = page.evaluate('record')
    positions = [(p[0], p[2]) for p in trace]
    speeds = [math.dist(p, q) * 72 for p, q in zip(positions, positions[1:])]
    target = (-96, -13) if args.right else (-93, -4) if city == 'tokyo' else (66, 239)
    i = min(range(len(trace)), key=lambda j: math.dist(positions[j], target))
    window = speeds[max(0, i-5):i+6]
    # The island tail is a car length beyond the old central window.
    # A clear entry followed by a kerb strike at the exit is still a failure.
    exit_run = [v for v, (x, _) in zip(speeds, positions[1:]) if -130 < x < -65]
    summary = {'city': city, 'touch': phone, 'right': args.right, 'zip': bool(args.portable),
               'closest': positions[i], 'minimum': min(window), 'maximum': max(window), 'final': positions[-1],
               'max_drop': max(0, max(a-b for a, b in zip(window, window[1:]))),
               'max_rise': max(abs(a[1]-b[1]) for a, b in zip(trace, trace[1:]))}
    if city == 'tokyo' and not args.right:
        assert len(exit_run) > 25 and positions[-1][0] < -130 and positions[-1][1] > 11, summary
        summary['exit_drop'] = max(0, max(a-b for a, b in zip(exit_run, exit_run[1:])))
        summary['exit_kmh'] = exit_run[-1]
        assert summary['exit_drop'] < .5, summary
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
    cli.add_argument('--continuous', action='store_true', help='hold the accelerator on both approaches, including the motorway and divided crossing')
    cli.add_argument('--outskirts', action='store_true', help='drive Shibuya to the generated grid for 100 seconds')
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
