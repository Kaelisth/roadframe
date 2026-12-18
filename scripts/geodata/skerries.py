"""Adaptive land mesh, shoreline and surface attributes around FV64."""
import argparse
import gzip
import struct
from pathlib import Path

import numpy as np
from pydelatin import Delatin
from pyproj import Transformer
from scipy import ndimage as nd
from scipy.spatial import Delaunay, cKDTree

from atlantic import Atlantic, DEST
from nordic_data import WEST, SOUTH, CX, CY, read
from ecology import PRODUCTS, sentinel


class CoastGrid:
    def coords(self, stride, n, epsg):
        x = (np.arange(n)-n/2+.5)*stride
        e, y = np.meshgrid(CX+x, CY+x)
        return Transformer.from_crs(25833, epsg, always_xy=True).transform(e, y)


def colour(folder):
    # The selected Earth Search record has BOA offset applied. Read the
    # coastal blocks of B02/B03/B04/B08 for shoals, bare rock and pasture.
    PRODUCTS["FV64"] = "32/V/MQ/2025/7/S2C_32VMQ_20250716_0_L2A"
    cache = folder/"coast.npz"
    if not cache.is_file():
        layers = {b: sentinel(folder, "FV64", CoastGrid(), b, 10, 1536) for b in ("B04", "B03", "B02", "B08")}
        np.savez_compressed(cache, **layers)
    f = np.load(cache)
    return np.array([f[k] for k in ("B04", "B03", "B02", "B08")])


def ramp(x, a, b):
    t = np.clip((x-a)/(b-a), 0., 1.)
    return t*t*(3.-2.*t)


def sample(grid, e, n, pitch=1, order=1):
    return nd.map_coordinates(grid, [(n-CY)/pitch+len(grid)*.5-.5,
                                     (e-CX)/pitch+grid.shape[1]*.5-.5], order=order, mode="nearest")


def scatter(geo, grid, step, count, keep):
    # Isolate the sharply cut coves. A varying seabed is invisible from
    # the road and would needlessly consume the terrain error budget.
    positive = grid > .045
    smooth = nd.gaussian_filter(np.where(positive, grid, -min(6, .78*step)), .53 if step == 1 else .29)
    result = Delatin(smooth.astype("<f4"), max_points=count)
    p = np.rint(result.vertices[:, :2]).astype("i")
    p[:, 1] = len(grid)-1-p[:, 1]
    row, col = p.T[1], p.T[0]
    assert np.max(abs(smooth[row, col]-result.vertices[:, 2])) < .001
    e = (col+.5-grid.shape[1]*.5)*step+CX
    n = (row+.5-len(grid)*.5)*step+CY
    mask = keep(e, n)
    x, z = geo.to_local(e[mask], n[mask])
    return np.stack([x, z, smooth[row[mask], col[mask]]], axis=-1)


def shore_apron(geo, road, near):
    # Keep the banks and water below elevated decks. End caps support
    # the last section of asphalt on the approach to either abutment.
    deck = np.zeros(len(road.s), bool)
    for span in geo.spans:
        deck |= (road.s > span["start"]+2.) & (road.s < span["end"]-2.)
    positions = np.c_[road.x, road.z]
    path = cKDTree(positions)
    separation, idx = path.query(near[:, :2])
    keep = deck[idx] | (separation > 5.3)
    # Fill tightly spaced breaklines. Without these, Delaunay edges can
    # cut across a bend or lift a single triangle through the ribbon.
    dx = np.gradient(road.x)
    dz = np.gradient(road.z)
    length = np.hypot(dx, dz)
    nx, nz = -dz/length, dx/length
    strips = [near[keep]]
    for d in (-4.85, -3.95, -2.2, 0, 2.2, 3.95, 4.85):
        x, z = road.x+nx*d, road.z+nz*d
        y = road.y+road.bank*d-(.21 if abs(d) > 4. else .086)
        strips.append(np.c_[x, z, y][~deck])
    print("apron", np.sum(~keep), "old", len(road.s[~deck])*7, "new")
    return np.vstack(strips), path


def ground_cover(geo, road, dist, p, dtm, dom, bands):
    # Derive chlorophyll response, surface brightness and canopy height
    # independently. No aerial colour is painted directly on a triangle.
    x, z, y = p.T
    e, n = geo.utm(x, z)
    red, green, blue, nir = [sample(layer, e, n, 10) for layer in bands]
    plant = (nir-red)/(nir+red+1)
    distance = np.maximum(abs(e-CX), abs(n-CY))
    canopy = nd.gaussian_filter(np.minimum(np.maximum(dom-dtm, 0), 13.), 2)
    height = sample(canopy, e, n)
    forest = ramp(height, .3, 8.2)*ramp(y, 2, 6)
    forest *= ramp(np.maximum(abs(e-CX)/4096, abs(n-CY)/1536), 1., .92)
    cover = ramp(plant, .19, .85)*ramp(nir, 300, 1250)
    bright = ramp(.41*green+.32*red+.27*blue, 195., 1180.)
    wide = ramp(distance, 7450., 5570.)
    # A cold alpine cap on the distant coastal peaks, no tree cover
    # creeping up over the treeline. Still preserve bright granite.
    cover = cover*wide+(1-wide)*(.82*ramp(y, 640., 250.)+.07)
    bright = bright*wide+(1-wide)*(.31+.29*ramp(y, 370, 650))
    shoulder = ramp(dist, 7., 4.98)*ramp(y, 1., 3.)
    cover *= (1.-.88*shoulder)
    # Damp rock around the tideline, right through the intertidal belt.
    cover *= ramp(y, .95, 3.02)
    field = np.stack([cover, bright, forest, shoulder], axis=-1)
    return np.rint(np.clip(field, 0., 1.)*63).astype("u1")*4


def terrain(geo, road, bands, dtm, dom, middle):
    # Merge three surveys before triangulation so the sea, road, shore
    # and mountain silhouettes have no cracks or overlapping skirts.
    local = scatter(geo, dtm, 1, 79800, lambda e, n: np.ones(len(e), bool))
    local, path = shore_apron(geo, road, local)
    mid = scatter(geo, middle, 8, 30000,
                  lambda e, n: (abs(e-CX) > 4096) | (abs(n-CY) > 1536))
    far = scatter(geo, read(geo.folder, "far"), 32, 41000,
                  lambda e, n: np.maximum(abs(e-CX), abs(n-CY)) > 8192)
    points = np.vstack([local, mid, far])
    # Horizontal coordinates at 1/32 m. Vertical at 1/64 m. Interleave
    # small city blocks in Morton order before delta compression.
    packed = np.rint(points * [32, 32, 64]).astype("i4")
    _, unique = np.unique(packed[:, :2], axis=0, return_index=True)
    packed = packed[unique]
    def spread(values):
        v = (values+2097152).astype("i8")
        out = np.zeros_like(v)
        for i in range(23):
            out |= ((v >> i) & 1) << (i*2)
        return out
    order = np.argsort(spread(packed[:, 0])*2 + spread(packed[:, 1]))
    packed = packed[order]
    mesh = Delaunay(packed[:, :2].astype("f8"))
    tri = mesh.simplices[:, [0, 2, 1]]
    tri = np.take_along_axis(tri, (np.argmin(tri, axis=1)[:, None]+np.arange(3))%3, axis=1)
    tri = tri[np.lexsort((tri[:, 1], tri[:, 0]))]
    a, b, c = tri.T
    x, z = packed[:, :2].T.astype("i8")
    area = (z[b]-z[a])*(x[c]-x[a])-(x[b]-x[a])*(z[c]-z[a])
    assert area.min() > 0
    p = packed/[32., 32., 64.]
    dist = path.query(p[:, :2])[0]
    channels = ground_cover(geo, road, dist, p, dtm, dom, bands)
    # A long triangle under the ocean or in the distant mountains must
    # not change the weighting of shared shoreline normals.
    print("land", len(local), len(mid), len(far), "vertices", len(x), "faces", len(a),
          "elevation", p[:, 2].min(), p[:, 2].max())
    def delta(x):
        return np.diff(x, prepend=0).astype("<i4").tobytes()
    return b"".join([struct.pack("<III", 0x31415646, len(x), len(a)),
                     *(delta(values) for values in packed.T),
                     channels.T.copy().tobytes(), delta(a), (b-a).astype("<u4").tobytes(),
                     (c-a).astype("<u4").tobytes()])


def shoals(geo, bands, dtm, middle):
    # Sample at 2 m and reduce to a 4 m distance atlas in the same
    # local coordinates as the road. Inside the band the shader uses
    # this to turn swells into breakers and to pin foam to every skerry.
    sea = np.zeros((2048, 4096), bool)
    colour = np.zeros((1024, 2048), np.float32)
    for k in range(0, 2048, 128):
        j, i = np.mgrid[k:k+128, :4096]
        e, n = geo.utm(i*2-4095, j*2-1535)
        inside = (abs(e-CX) < 4096) & (abs(n-CY) < 1536)
        y = np.where(inside, sample(dtm, e, n), sample(middle, e, n, 8))
        sea[k:k+128] = y <= .035
        # Use blue and green backscatter as a colour cue. This is not
        # bathymetry. Reduce the influence of land pixels mixed at 10 m.
        b = sample(bands[2], e, n, 10)
        g = sample(bands[1], e, n, 10)
        ir = sample(bands[3], e, n, 10)
        sh = ramp(.62*g+.38*b, 124., 358.)*ramp(ir, 1230., 122.)
        colour[k//2:k//2+64] = sh.reshape(64, 2, 2048, 2).mean(axis=(1, 3))
    distance = 2*nd.distance_transform_edt(sea) - 2*nd.distance_transform_edt(~sea)
    distance = distance.reshape(1024, 2, 2048, 2).mean(axis=(1, 3))
    # Retain half-metre increments through the whitewater. Compress
    # uniform expanses of unobstructed water to a single repeated byte.
    d = np.clip(np.rint(distance*2+32), 0, 255).astype("u1")
    shade = np.rint(colour*31).astype("u1")*8
    shade[d < 28] = 0
    return d.tobytes()+shade.tobytes()


def generate(folder):
    geo = Atlantic(folder)
    dtm, dom = read(folder, "DTM"), read(folder, "DOM")
    middle = read(folder, "middle")
    road = geo.road(dtm, dom)
    bands = colour(folder)
    data = terrain(geo, road, bands, dtm, dom, middle)+shoals(geo, bands, dtm, middle)
    assert len(data) < 15_500_000
    out = gzip.compress(data, compresslevel=9, mtime=0)
    print("skerries", len(data), len(out))
    (DEST/"hustadvika.bin").write_bytes(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    generate(parser.parse_args().cache)
