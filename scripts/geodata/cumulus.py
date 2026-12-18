"""Author a looping cloud-density volume and a diffuse self-shadow field.

Pure numerical synthesis. Layer order in the file is altitude, south,
east, and then two interleaved unsigned components for WebGL RG8. Values
are *not* colours. The render pass integrates an optical path in metres.
"""
import gzip
from pathlib import Path

import numpy as np
from scipy import ndimage as nd

N = 160
H = 32
rng = np.random.default_rng(54481)
z, y, x = np.mgrid[:H, :N, :N].astype("f4")
x = (x + 0.5) / N
y = (y + 0.5) / N
z = (z + 0.5) / H


def noise(n, nz=1, u=x, v=y, w=z):
    """Periodic cubic lattice. No duplicated boundary voxels."""
    random = rng.normal(size=(nz, n, n)).astype("f4")
    if nz == 1 and u is x:
        layer = nd.map_coordinates(random[0], [v[0] * n, u[0] * n], mode="grid-wrap")
        return (layer - layer.mean()) / layer.std()
    p = nd.map_coordinates(random, [w * nz, v * n, u * n], mode="grid-wrap")
    return (p - p.mean()) / p.std()


def cellular(n, nz, u, v, w):
    """Approximate distance to a cloud core on a tiled, sheared grid."""
    a, b, c = u * n, v * n, w * nz
    offsets = rng.random((3, nz, n, n), dtype="f4") * 0.76 + 0.12
    i, j, k = [np.floor(q).astype("i4") for q in (a, b, c)]
    result = np.full(x.shape, 12, "f4")
    for dz in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                ox, oy, oz = offsets[:, (k + dz) % nz, (j + dy) % n, (i + dx) % n]
                d = (a - i - dx - ox) ** 2 + (b - j - dy - oy) ** 2 + (c - k - dz - oz) ** 2
                np.minimum(result, d, out=result)
    return 0.47 - np.sqrt(result)


def clamp(u):
    return np.clip(u, 0, 1)


def build():
    # The base of a convective cloud is flattened by the condensation
    # level. Upper air shears the turrets relative to the lower layer.
    u = x - 0.024 * z + 0.009 * noise(8, 2)
    v = y + 0.009 * z + 0.007 * noise(5, 2)
    pressure = 0.39 * noise(3) + 0.4 * noise(7) + 0.27 * noise(13)
    lapse = np.maximum(z - 0.25, 0)
    plume = 0.37 * noise(9, 2, u, v) + 0.17 * noise(16, 3, u, v) + 0.084 * noise(37, 6, u, v)
    cap = 1.1 * cellular(13, 3, u, v, z) + 0.633 * cellular(29, 6, u, v, z)
    rise = (pressure + plume + cap - 0.603 - 2.02 * lapse**1.51)
    rise += 0.066 * noise(55, 9) + 0.042 * noise(84, 15)
    rise -= 8.26 * np.maximum(0, 0.196 - z - 0.023 * noise(13))
    density = clamp(rise * 1.98) * clamp(13 * (z - 0.024)) * clamp((0.978 - z) * 7)
    # Mean transmittance to the brighter upper hemisphere. Weight the
    # local column more highly than distant scattered illumination.
    column = np.cumsum(density[::-1], axis=0)[::-1] / H
    ambient = (
        0.256 * column
        + 0.481 * nd.gaussian_filter(column, (0.77, 2.14, 2.14), mode=("nearest", "wrap", "wrap"))
        + 0.263 * nd.gaussian_filter(column, (2.01, 7.9, 7.9), mode=("nearest", "wrap", "wrap"))
    )
    # Quantise shadow energy away from the clouds to compress empty air.
    haze = np.exp(-ambient * 7.63)
    haze = np.where(nd.maximum_filter(density, 3, mode="wrap") > 0, haze, 1)
    data = np.empty((H, N, N, 2), "u1")
    data[..., 0] = np.rint(density * 255)
    data[..., 1] = np.rint(haze * 63).astype("u1") * 4 + 3
    assert not data[[0, -1], :, :, 0].any()
    coverage = np.mean(column[0] > 0.021)
    dest = Path("src/data/sky/cumulus.bin")
    dest.write_bytes(gzip.compress(data.tobytes(), 9, mtime=0))
    print("Cloud fraction", coverage, "liquid", density.mean(), "encoded", dest.stat().st_size)


if __name__ == "__main__":
    build()
