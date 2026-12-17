"""Street-scale topography in a local chart, sampled from Terrarium.
Use the same downloads and Python dependencies as terrain.py.
"""
from pathlib import Path
import argparse

import numpy as np
from terrain import field


def land(cache, lat, lon, n, step):
    # Four terrain readings per cell, then a separable Gaussian. The
    # original integer metres would otherwise produce ridges on flat streets.
    m = (n+10)*4+1
    assert step % 4 == 0
    grid = field(cache, lat, lon, m, step//4, 14)
    values = np.frombuffer(grid, offset=20, dtype='<i2').reshape(m, m)
    kernel = np.exp(-.5*(np.arange(-16, 17)/(121/step))**2)
    kernel /= kernel.sum()
    a = np.maximum(0., values)
    for axis in range(2):
        a = np.apply_along_axis(lambda row: np.convolve(row, kernel, 'same'), axis, a)
    a = a[20:-20:4, 20:-20:4]
    k = np.arange(0, n+1)-n//2
    dist = np.hypot(*np.meshgrid(k, k))*step
    # The finite extract meets the global plane continuously. It has a
    # full ring of zero vertices and never cuts a cliff into adjacent data.
    t = np.clip((dist-step*n*.272)/(step*n*.221), 0, 1)
    a *= 1.-t*t*(3-2*t)
    # Suppress DEM spikes at tunnel portals and the abrupt face around
    # Telegraph Hill. Preserve the gradients of ordinary street blocks.
    for _ in range(50):
        for axis in (0, 1):
            d = np.diff(a, axis=axis)
            spill = .47*(d-np.clip(d, -step*.238, step*.238))
            b = a if axis else a.T
            shifted = spill if axis else spill.T
            b[:, :-1] += shifted
            b[:, 1:] -= shifted
    for _ in range(2):
        a = (.56*a + .11*(np.roll(a, 1, 0) + np.roll(a, -1, 0) +
                          np.roll(a, 1, 1) + np.roll(a, -1, 1)))
    print('centre', round(float(a[n//2, n//2]), 2), 'max', round(float(a.max()), 2),
          'max axis grade', round(max(np.max(abs(np.diff(a, axis=i))) for i in (0, 1))/step, 3))
    return np.rint(a*32).astype('<i2').tobytes()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    Path('src/data/nob-hill.bin').write_bytes(land(args.cache, 37.7913, -122.4014, 128, 32))
