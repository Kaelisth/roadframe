"""Verify the optional bilingual download page and round-trip both ZIPs."""
import hashlib
import os
from pathlib import Path
import sys
from zipfile import ZipFile

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def check(url):
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        try:
            page = browser.new_page(viewport={'width': 1280, 'height': 800}, locale='en-US')
            page.set_default_timeout(60000)
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            assert page.goto(url).ok
            sums = page.request.get(url + 'SHA256SUMS.txt').text().splitlines()
            assert len(sums) == 2
            for width, height in [(1280, 800), (320, 568), (390, 844), (844, 390)]:
                page.set_viewport_size({'width': width, 'height': height})
                for language in ['en', 'zh-CN']:
                    assert page.locator('html').get_attribute('lang') == language
                    assert page.locator('h1:visible').count() == 1
                    assert page.locator('a.file span:visible').count() == 2
                    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
                    page.locator('#language').click()
            assert page.evaluate('document.querySelector("figure img").naturalWidth>0')
            print('Two languages, four viewports and the screenshot passed.', flush=True)
            for line in sums:
                expected, name = line.split()
                assert name in ('Roadframe.zip', 'Roadframe-web.zip')
                with page.expect_download() as event:
                    page.locator(f'a[download][href="{name}"]').click()
                dl = event.value
                assert dl.suggested_filename == name
                assert hashlib.sha256(dl.path().read_bytes()).hexdigest() == expected
                export = ROOT / ('portable' if name == 'Roadframe.zip' else 'dist')
                with ZipFile(dl.path()) as archive:
                    originals = {p.relative_to(export).as_posix() for p in export.rglob('*')
                                 if p.is_file() and 'download' not in p.relative_to(export).parts}
                    assert set(archive.namelist()) == originals
                    for file in originals:
                        assert (export/file).read_bytes() == archive.read(file)
                    print(name, 'SHA-256 and', len(originals), 'files verified.', flush=True)
            assert not errors, errors
        finally:
            browser.close()


if __name__ == '__main__':
    check(sys.argv[1] if len(sys.argv)>1 else 'http://localhost:3000/download/')
