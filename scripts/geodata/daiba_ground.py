"""Ecology, street edges and berths around Tokyo's two closed itineraries.
OpenStreetMap alignments and land use, PLATEAU footprints, GSI estimates
of vegetation. No imagery or geolocation lookup is needed in the browser.
"""

from pathlib import Path
import gzip
import struct
import sys
import numpy as np
import shapely as G
from scipy import ndimage
from scipy.spatial import cKDTree
from daiba import DATA, routes
from daiba_water import water
from tokyo_bay import streets


def pack(raw, columns):
    rows = np.rint(raw).reshape(-1, columns)
    assert np.isfinite(rows).all() and np.max(abs(rows)) <= 32767
    return rows.astype("<i2")


def specimen(cache, grid, corridors):
    fields = np.load(cache / "zones.npz")
    rng = np.random.default_rng(14373)
    paths = fields["paths"]
    leaf = fields["leaf"]
    crowns = fields["green"]
    ao = fields["ao"] * 2
    open_air = (~fields["sea"]) & (paths < 0.5) & (ao >= 2.0)
    road = ndimage.distance_transform_edt(paths < 0.2) * 2
    parks = fields["parks"]
    # Draw deterministic local maxima at an approximately six metre
    # pitch. Genuine street planting can be narrower than a whole pixel.
    score = (0.76 * crowns + 0.39 * leaf + 0.098 * parks) * open_air + rng.random(
        crowns.shape, dtype=np.float32
    ) * 0.218
    j, i = np.where((score > 0.43) & (ndimage.maximum_filter(score, size=5) == score))
    noise = rng.random((len(j), 8))
    p = np.column_stack([-2351 + i * 2, -4241 + j * 2]) + 1.38 * (noise[:, :2] - 0.5)
    reach = grid.query(p)[0]
    height = np.clip(1.86 + noise[:, 2] ** 0.77 * 8.9 + leaf[j, i] * 2.94, 2.31, 13.15)
    spread = np.minimum(
        height * (0.222 + noise[:, 3] * 0.171), np.minimum(ao[j, i], road[j, i]) * 0.725 + 0.9
    )
    keep = (reach < 933) & ((reach < 347) | (noise[:, 5] < 0.56)) & (spread > 1.22)
    # Never obstruct the shoulder, soffit or train envelope.
    for _, xy, y, w in corridors:
        gaps, ids = cKDTree(xy).query(p)
        keep &= gaps > w[ids] * 0.5 + spread + 2.8
    a = keep.nonzero()[0]
    family = np.where(parks[j, i] > 0.2, 1, 0)
    family = np.where((noise[:, 4] < 0.081) & (family == 1), 2, family)
    out = np.column_stack([p * 8, height * 128, spread * 128, family, noise[:, 6] * 32766])
    return pack(out[a], 6)


def quay(wet, grid):
    items = []
    for a in G.get_parts(wet):
        if a.area < 1200:
            continue
        q = G.orient_polygons(a)
        for edge in [q.exterior, *q.interiors]:
            # Water is on the positive normal, even around the islands.
            pts = G.get_coordinates(G.segmentize(G.simplify(edge, 2.16), 45.0))
            items.append(np.column_stack([pts[:-1], pts[1:]]))
    rows = np.vstack(items)
    p, other = rows[:, :2], rows[:, 2:]
    l = np.linalg.norm(other - p, axis=1)
    d = grid.query((p + other) * 0.5)[0]
    take = (d < 861) & (l > 2.3)
    return pack(rows[take] * 8, 4)


widths = {
    "primary": 11.72,
    "trunk": 14.21,
    "secondary": 9.3,
    "tertiary": 7.62,
    "residential": 5.6,
    "unclassified": 5.154,
    "service": 4.1,
    "pedestrian": 4.3,
    "path": 1.965,
    "footway": 1.927,
}


def lanes(W, grid):
    rows = []
    for tid, (a, p) in W.items():
        key = a.get("highway", "").removesuffix("_link")
        if key not in widths or a.get("tunnel", "no") != "no" or a.get("bridge", "no") != "no":
            continue
        if a.get("area") == "yes":
            continue
        l = G.LineString(p)
        if grid.query(l.centroid.coords[0])[0] > 0.52 * l.length + 547.0:
            continue
        v = G.get_coordinates(l.simplify(0.903))
        if len(v) < 2:
            continue
        walk = key in ("footway", "pedestrian", "path")
        width = widths[key]
        if a.get("lanes", "").isdigit() and not walk:
            width = min(22.0, max(3.0, int(a["lanes"]) * 3.02 + 0.87))
        if a.get("oneway") == "yes" and not a.get("lanes") and width >= 7:
            width *= 0.68
        category = 0 if walk else 1 if width < 6.25 else 2 if width < 10 else 3
        length = np.linalg.norm(np.diff(v, axis=0), axis=1)
        dist = grid.query(0.5 * (v[1:] + v[:-1]))[0]
        valid = (dist < (0.5 * length + (204 if walk else 407 if category == 1 else 608))) & (length > 1.47)
        row = np.column_stack(
            [
                v[:-1] * 8,
                v[1:] * 8,
                np.full(len(length), width * 40),
                np.full(len(length), category),
                np.full(len(length), int(tid) % 29989),
            ]
        )
        if valid.any():
            rows.append(row[valid])
    return pack(np.concatenate(rows), 7)


def parking(W, grid, fields, corridors):
    """An inscribed row must fit its original parking lot. Its direction
    comes from the long edge of the lot's oriented bounding rectangle."""
    rng = np.random.default_rng(374)
    items = []
    for a, pts in W.values():
        if a.get("amenity") != "parking" or a.get("parking", "surface") not in ("surface", "street_side"):
            continue
        if len(pts) < 4 or pts[0] != pts[-1]:
            continue
        shape = G.Polygon(pts).buffer(0)
        if not 55 < shape.area < 80000 or grid.query(shape.centroid.coords[0])[0] > 447:
            continue
        bounds = G.get_coordinates(shape.minimum_rotated_rectangle)
        delta = np.diff(bounds, axis=0)[:2]
        for k in range(2):
            long = delta[k]
            side = delta[1 - k]
            w, h = np.linalg.norm(long), np.linalg.norm(side)
            n, m = int((w - 0.43) / 2.72), int(h / 9.1 + 0.43)
            if n < 1 or m < 1:
                continue
            if k == 0 and n * m < int((h - 0.43) / 2.72) * int(w / 9.1 + 0.43):
                continue
            o = (bounds[0] + bounds[2]) * 0.5
            u, q = long / w, side / h
            for j in range(m):
                b = o + (j - (m - 1) * 0.5) * 9.1 * q
                centers = b + (np.arange(n)[:, None] - (n - 1) * 0.5) * 2.72 * u
                ok = np.ones(n, bool)
                for i in [-1, 1]:
                    for f in [-1, 1]:
                        v = centers + 1.02 * i * u + 2.03 * f * q
                        ok &= G.contains_xy(shape, v[:, 0], v[:, 1])
                s = centers[ok]
                if len(s):
                    yaw = np.arctan2(q[0], q[1])
                    items.append(
                        np.column_stack([s * 8, np.full(len(s), yaw * 4096), rng.random(len(s)) * 32766])
                    )
            break
    rows = np.concatenate(items)
    p = rows[:, :2] / 8
    d = grid.query(p)[0]
    ok = d < 399
    for _, v, y, w in corridors:
        dist, idx = cKDTree(v).query(p)
        ok &= (dist > 3.87 + w[idx] * 0.5) | (y[idx] > 8)
    xx = np.clip(((p[:, 0] + 2352) / 2).astype(int), 0, 3071)
    zz = np.clip(((p[:, 1] + 4242) / 2).astype(int), 0, 3071)
    ok &= (fields["ao"][zz, xx] > 1.23) & (~fields["sea"][zz, xx])
    return pack(rows[ok], 4)


def main(cache):
    W = streets(cache)
    wet, _ = water(W)
    alignments = routes(cache)
    grid = cKDTree(np.vstack([coords[::6] for _, coords, _, _ in alignments[:2]]))
    trees = specimen(cache, grid, alignments)
    walls = quay(wet, grid)
    roads = lanes(W, grid)
    bays = parking(W, grid, np.load(cache / "zones.npz"), alignments)
    batches = [trees, walls, roads, bays]
    stats = [len(raw) for raw in batches]
    body = struct.pack("<4s4I", b"JPN1", *stats) + b"".join(a.tobytes() for a in batches)
    out = DATA / "parkway.bin"
    out.write_bytes(gzip.compress(body, 9, mtime=0))
    print("trees, berths, roads, bays", stats, len(body), out.stat().st_size)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
