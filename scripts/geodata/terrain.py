"""Derive numeric elevation grids from the open Mapzen / USGS Terrarium
height service on AWS. No colour or satellite imagery is used by this tool.
Rebuild with Python, numpy and pypng. See README.md for data attribution.
"""
from pathlib import Path
import argparse
import math
import struct
import subprocess

import numpy as np
import png

METRES = 40075016.68557849
BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium'
# Latitude, longitude, grid width, spacing in ground metres, zoom
REGIONS = [
    (37.834, -122.492, 161, 125, 11),
    (35.454, 138.751, 177, 203, 10),
]


def terrarium(cache, z, x, y):
    name = f'{z}-{x}-{y}.png'
    path = cache / name
    if not path.exists():
        print('Sampling', name, flush=True)
        subprocess.run(['curl', '-fsSL', '--max-time', '45', '--retry', '2', '-o', str(path),
                        f'{BASE}/{z}/{x}/{y}.png'], check=True)
    w, h, rows, _ = png.Reader(filename=str(path)).asRGB8()
    assert w == h == 256
    data = np.vstack([np.asarray(row, dtype=np.float64) for row in rows]).reshape(h, w, 3)
    return data[:, :, 0]*256 + data[:, :, 1] + data[:, :, 2]/256 - 32768


def field(cache, lat, lon, n, step, z):
    size = 256 * (2**z)
    scale = math.cos(math.radians(lat))
    # Pixel centres in the source DEM. The destination chart uses the same
    # isotropic cos(latitude) Web Mercator frame as the renderer.
    d = (np.arange(n) - n//2)*step*size/(METRES*scale)
    px = (lon+180)*size/360 + d - .5
    py = (1 - math.asinh(math.tan(math.radians(lat)))/math.pi)*size*.5 + d - .5
    left, top = int(px[0]//256), int(py[0]//256)
    tiles = [[terrarium(cache, z, x, y) for x in range(left, int((px[-1]+1)//256)+1)]
             for y in range(top, int((py[-1]+1)//256)+1)]
    grid = np.block(tiles)
    x, y = np.meshgrid(px-left*256, py-top*256)
    u, v = x.astype(int), y.astype(int)
    a, b = x-u, y-v
    h = (grid[v,u]*(1-a) + grid[v,u+1]*a)*(1-b) + (grid[v+1,u]*(1-a) + grid[v+1,u+1]*a)*b
    h = np.rint(h).astype('<i2')
    print((lat, lon), 'min/max m', int(h.min()), int(h.max()), 'grid', h.shape)
    return struct.pack('<ddHH', lat, lon, n, step) + h.tobytes()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    opts = parser.parse_args()
    opts.cache.mkdir(exist_ok=True, parents=True)
    content = b''.join(field(opts.cache, *a) for a in REGIONS)
    Path('src/data/ridges.bin').write_bytes(content)
    print('Wrote', len(content), 'bytes')
