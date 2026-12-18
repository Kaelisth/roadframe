"""Shibuya valley tree groups and ground colour at telephoto range.

Use GSI aerial imagery in central Tokyo as colour and cover measurements.
See scripts/geodata/README.md for attribution and derivation. The street
map, walkable lanes and every close-up material remain separate.
"""
import argparse
import concurrent.futures
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as nd

from ecology import JAPAN, request
from shibuya import SCALE, ORIGIN
from terrain import METRES

OUT = Path('src/data/city')


def city_image(cache, n=2560):
    level = 16
    world = 256*2**level
    d = (np.arange(n)-(n-1)*.5)*(5120/n)/SCALE
    px = ((ORIGIN[0]+d)/METRES+.5)*world-.5
    py = (.5-(ORIGIN[1]-d)/METRES)*world-.5
    x0, x1 = int(px.min()//256), int((px.max()+1)//256)+1
    y0, y1 = int(py.min()//256), int((py.max()+1)//256)+1
    source = np.zeros(((y1-y0)*256, (x1-x0)*256, 3), dtype='u1')

    def tile(p):
        x, y = p
        filename = f'seamlessphoto-{level}-{x}-{y}.jpg'
        url = f'{JAPAN}/seamlessphoto/{level}/{x}/{y}.jpg'
        path = request(cache/'aerial', filename, url)
        i, j = (x-x0)*256, (y-y0)*256
        source[j:j+256, i:i+256] = np.asarray(Image.open(path).convert('RGB'))

    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        list(pool.map(tile, [(x, y) for x in range(x0, x1) for y in range(y0, y1)]))
    x, y = px[0]-256*x0+.5, py[0]-256*y0+.5
    a = (px[1]-px[0])
    return Image.fromarray(source).transform((n, n), Image.Transform.AFFINE,
          (a, 0., x-.5*a, 0., a, y-.5*a), resample=Image.Resampling.BICUBIC)


def coverage(image):
    rgb = np.asarray(image, dtype='f4')
    red, green, blue = rgb.transpose((2, 0, 1))
    light = red*.299 + green*.587 + blue*.114
    saturation = (green - (.55*blue+.45*red))/np.maximum(68., light)
    shade = nd.gaussian_filter(light, 3.55)
    local = nd.gaussian_filter(saturation, 2.37)
    broad = nd.gaussian_filter(saturation, 7.12)
    # Dark rooftops and railway cuttings can have similar luminance.
    # A cluster of neighbouring green hues must support every small crown.
    forest = np.clip((local-.039)*17.4, 0, 1)*np.clip((157.-shade)/57., 0, 1)
    forest *= .38+.62*np.clip((broad-.026)*20.,0,1)
    forest *= np.clip((.194-broad)*22., 0, 1)
    return forest, light, rgb


def assemble(cache):
    image = city_image(cache)
    tree, grey, rgb = coverage(image)

    # Each cell contributes up to one survey-sized group of two or three
    # crowns. Centre the group on the observed trees rather than filling
    # openings in a wood. Do not draw these as individual measured trees.
    n = tree.shape[0]
    step = 10
    density = nd.gaussian_filter(tree, 11.2)
    cover = nd.uniform_filter(tree, step)[step//2::step, step//2::step]
    band = density[step//2::step, step//2::step]
    height, width = cover.shape
    u, v = np.meshgrid(np.arange(width), np.arange(height))
    y = (v+.5)*step
    x = (u+.5)*step
    rng = np.random.default_rng(9637)
    ix, iz = np.indices((step, step))[::-1]
    fraction = tree.reshape(height, step, width, step).transpose((0, 2, 1, 3))
    total = fraction.sum((2, 3))+.001
    for t, axis in [(x,ix), (y,iz)]:
        middle = (fraction*(axis-(step-1)/2.)).sum((2, 3))/total
        t += middle + rng.uniform(-1, 1, size=t.shape)*(1.1+1.4*band)

    score = cover*.69+band*.31
    keep = (score > .195) & (cover > .17) & (band > .108)
    radius = (5.51+score*9.7)*rng.uniform(.88, 1.14, size=score.shape)
    rising = (5.32 + 10.7*band + 2.31*cover)*rng.uniform(.71, 1.24, size=score.shape)
    points = np.stack([x*2-2560, y*2-2560, radius, rising], 2)[keep]
    points = points[np.lexsort((points[:, 0]//88., points[:, 1]//88.))]
    assert np.isfinite(points).all() and 1000 < len(points) < 12000
    raw = np.zeros((len(points), 6), dtype='u1')
    raw[:, :4] = np.rint(4*points[:, :2]).astype('<i2').view('u1')
    raw[:, 4:] = np.rint(8*points[:, 2:]).astype('u1')
    (OUT/'harajuku.bin').write_bytes(raw.tobytes())
    print('forest groups', len(points), 'range', points.min(0), points.max(0))

    # A small, colour-balanced ortho mosaic for the floor visible behind
    # the active roads. Remove large-scale variations in survey exposure.
    # Preserve the contrast of distant streets, streams and playing fields.
    local = nd.gaussian_filter(grey, 24.3)
    scale = np.clip(137.+(grey-local)*.78+(local-102.)*.36, 55., 212.)
    surface = scale[:, :, None]+np.clip((rgb-grey[:, :, None])*1.18,-55.,55.)
    tint = (.52*tree+.48*np.minimum(1., density*1.64))[:, :, None]
    surface = surface*(1.-tint)+(scale[:, :, None]*[.46, .655, .36]+[6., 5., 9.])*tint
    tile = Image.fromarray(np.rint(np.clip(surface, 0, 255)).astype('u1'))
    tile = tile.resize((1280, 1280), Image.Resampling.LANCZOS)
    tile.save(OUT/'shibuya-basin.webp', quality=69, method=6)
    print('ground', (OUT/'shibuya-basin.webp').stat().st_size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    assemble(parser.parse_args().cache)
