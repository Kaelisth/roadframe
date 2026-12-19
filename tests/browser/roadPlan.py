"""Drive the same Shibuya fork with Canvas2D, including the B overlay."""
import argparse
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from drive import CLOCK


def check(browser, url, phone, output):
    label = 'phone' if phone else 'desk'
    page = browser.new_page(
        viewport=({'width': 390, 'height': 844} if phone else {'width': 920, 'height': 560}),
        is_mobile=phone, has_touch=phone, locale='zh-CN', service_workers='block')
    page.set_default_timeout(180000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.add_init_script("window.cityProbe={};" + CLOCK)
    page.goto(url + '?city=tokyo&time=day&source=atlas&car=gt&renderer=map&lang=zh',
              wait_until='domcontentloaded')
    page.wait_for_function("""()=>{
      if(!runDrive.ready)return false
      runDrive.advance(2)
      return document.querySelector('[data-field=loadedTiles]')?.textContent==='9'
        && document.querySelector('#boot')?.hasAttribute('data-ready')
    }""", polling=110)
    page.wait_for_function("getComputedStyle(document.getElementById('boot')).visibility==='hidden'")
    assert page.locator('#ui.rf-flat').count()
    # At phone widths both the map mode label and the route button
    # used to occupy the same slot over the next junction.
    assert page.evaluate("""()=>{
      const box = selector => document.querySelector(selector).getBoundingClientRect()
      const tag = box('.rf-map-notice')
      return tag.width > 0 && tag.left >= 0 && tag.right <= innerWidth &&
        tag.top >= 0 && tag.bottom <= innerHeight &&
        ['.rf-run-key', '.rf-map-action', '.rf-heading', '.rf-speed'].every(selector=>{
          const other = box(selector)
          return other.right <= tag.left || other.left >= tag.right ||
            other.bottom <= tag.top || other.top >= tag.bottom
        })
    }""")
    page.evaluate("""()=>{
      runDrive.advance(22)
      const g=document.getElementById('world').getContext('2d')
      window.ink=()=>{
        const totals={orange:0,cyan:0}
        const stroke=g.stroke.bind(g)
        g.stroke=(...args)=>{
          if(g.strokeStyle==='#ff9254')totals.orange++
          if(g.strokeStyle==='#53edfc')totals.cyan++
          return stroke(...args)
        }
        runDrive.advance(1)
        delete g.stroke
        return totals
      }
    }""")
    empty = {'orange': 0, 'cyan': 0}
    assert page.evaluate('ink()') == empty
    page.keyboard.press('b')
    page.evaluate('runDrive.advance(6)')
    assert page.evaluate('ink()') == {'orange': 1, 'cyan': 1}
    page.keyboard.down('w')
    for frame, count in [('entry', 80), ('island', 13), ('exit', 20)]:
        page.evaluate('n=>runDrive.advance(n)', count)
        if output:
            page.screenshot(path=output / f'plan-{label}-{frame}.png')
    page.keyboard.up('w')
    speed = int(page.locator('[data-field=speed]').first.text_content())
    assert speed > 140, speed
    page.keyboard.press('b')
    page.evaluate('runDrive.advance(6)')
    assert page.evaluate('ink()') == empty
    page.keyboard.press('g')
    page.locator('.rf-atlas[open]').wait_for()
    page.locator('[data-action=pin-site]').click()
    page.keyboard.press('g')
    page.evaluate('runDrive.advance(3)')
    page.locator('.rf-pin-meter').wait_for(state='visible')
    assert page.evaluate("""()=>{
      const tag=document.querySelector('.rf-map-notice')
      const pin=document.querySelector('.rf-pin-meter').getBoundingClientRect()
      const r=tag.getBoundingClientRect()
      return tag.scrollHeight<=tag.clientHeight+1 && (pin.bottom<=r.top||pin.top>=r.bottom)
    }""")
    if output:
        page.screenshot(path=output / f'plan-{label}-pin.png')
    page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
    assert not errors, errors
    print('Canvas2D', label, 'open junction, bounds on/off, exit speed', speed, flush=True)
    page.close()


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('url')
    cli.add_argument('--output', type=Path)
    args = cli.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
                                   args=['--disable-dev-shm-usage'])
        try:
            for mobile in (False, True):
                check(browser, args.url, mobile, args.output)
        finally:
            browser.close()
