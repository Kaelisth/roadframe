"""Principal coast and urban canals, municipal open data and GSI DEM."""

import gzip
import struct
import sys
from pathlib import Path

from PIL import Image
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import Delaunay
from pydelatin import Delatin
from rasterio import Affine
from rasterio.features import rasterize
import shapely as G

from daiba import DATA, SEA, routes, ramp
from tokyo_bay import ORIGIN, SCALE, streets
from ecology import request, JAPAN
from shiodome import colors


def plain(cache):
    path = cache / "kanto.npy"
    if path.is_file():
        return np.load(path)
    # The horizon spans Kanto, Mount Fuji to the Boso peninsula.
    z = 9
    world = 2**z * 256
    off = (np.arange(1025) - 512) * 238.0
    px = ((ORIGIN[0] + off / SCALE) / 40075016.68557849 + 0.5) * world - 0.5
    py = (0.5 - (ORIGIN[1] - off / SCALE) / 40075016.68557849) * world - 0.5
    x0, x1 = int(px.min() // 256), int(px.max() // 256) + 1
    y0, y1 = int(py.min() // 256), int(py.max() // 256) + 1
    mosaic = np.empty(((y1 - y0) * 256, (x1 - x0) * 256), dtype="f4")
    for y in range(y0, y1):
        for x in range(x0, x1):
            if (x, y) in {(456, 202), (455, 203), (456, 203)}:
                # These three z9 cells are the open Pacific, with no
                # land DEM. Do not interpret arbitrary 404s as sea.
                i, j = (x - x0) * 256, (y - y0) * 256
                mosaic[j : j + 256, i : i + 256] = -15
                continue
            tile = request(cache, f"dem-{z}-{x}-{y}.png", f"{JAPAN}/dem_png/{z}/{x}/{y}.png")
            raw = np.array(Image.open(tile).convert("RGBA"), dtype="i4")
            h = raw[:, :, :3] @ np.array([65536, 256, 1], dtype="i4")
            h[h >= 8388608] -= 16777216
            metres = h.astype("f4") * 0.01
            metres[(h == -8388608) | (raw[:, :, 3] == 0)] = -15
            i, j = (x - x0) * 256, (y - y0) * 256
            mosaic[j : j + 256, i : i + 256] = metres
    v, u = np.meshgrid(py - y0 * 256, px - x0 * 256, indexing="ij")
    height = nd.map_coordinates(mosaic, [v, u], order=1)
    np.save(path, height)
    return height


def water(W):
    shore = G.line_merge(
        G.MultiLineString([v for a, v in W.values() if a.get("natural") == "coastline"]), directed=True
    )
    lines = sorted(G.get_parts(shore), key=lambda g: -g.length)
    boundary = lines[0].coords
    assert boundary[0][1] > 4400 and boundary[-1][0] > 5100
    limit = G.box(-5500, -4980, 5340, 4810)
    port = G.Polygon([*boundary, (6200, -780), (6200, 6900), (890, 6900)]).buffer(0)
    drains = [
        G.Polygon(v).buffer(0)
        for a, v in W.values()
        if a.get("natural") == "water" and v[0] == v[-1] and len(v) > 3
    ]
    flats = [G.Polygon(a).buffer(0) for a in lines[1:] if a.is_closed]
    wet = G.union_all([port.difference(G.union_all(flats)), *drains]).intersection(limit)
    wet = wet.buffer(1.3).buffer(-1.3).simplify(0.765)
    main = [g for g in G.get_parts(wet) if g.area > 480]
    result = G.union_all(main)
    assert result.contains(G.Point(0, -65))
    return result, limit.difference(result)


def horizontal(poly):
    """Clip first, then triangulate so a near-field shoreline triangle
    never spans half the bay under the nonlinear distant projection."""
    xx = np.arange(-5500, 5350, 265.0)
    zz = np.arange(-4980, 4840, 265.0)
    x, z = np.meshgrid(xx, zz)
    squares = G.box(x, z, x + 265, z + 265).ravel()
    tris = G.constrained_delaunay_triangles(G.intersection(poly, squares))
    q = G.get_coordinates(tris).reshape(-1, 4, 2)[:, :3]
    pts, idx = np.unique(np.rint(q * 4).reshape(-1, 2).astype("i4"), axis=0, return_inverse=True)
    return pts, idx.reshape(-1, 3)


def landscape(cache, wet, urban):
    sea, shelf = horizontal(wet)
    points, flat = horizontal(urban)
    # A hard-edged concrete quay rises from the tide to grade.
    sides = []
    for block in G.get_parts(wet):
        for ring in [block.exterior, *block.interiors]:
            q = G.get_coordinates(G.segmentize(ring, 118.0))
            top = np.column_stack([q[:, 0], np.full(len(q), -0.072), q[:, 1]])
            bottom = top.copy()
            bottom[:, 1] = SEA - 0.26
            sides.extend(
                [
                    np.stack([top[:-1], top[1:], bottom[:-1]], axis=1),
                    np.stack([bottom[:-1], top[1:], bottom[1:]], axis=1),
                ]
            )
    wall, walltri = np.unique(np.vstack(sides).reshape(-1, 3), axis=0, return_inverse=True)
    walltri = walltri.reshape(-1, 3) + len(points)
    flatpts = np.column_stack([points[:, 0] * 0.25, np.full(len(points), -0.086), points[:, 1] * 0.25])
    # A low shelf around the plan covers the outer edges of the survey
    # while the angular horizon retains the elevation of real peaks.
    h = plain(cache)
    z, x = (np.mgrid[:1025, :1025] - 512) * 238.0
    r = np.hypot(x, z)
    h = np.maximum(h, -26) * ramp((r - 5200) / 5300) - np.minimum(1870, r * r / 12742000) - 11
    h -= np.maximum(0, 1 - r / 5450) * 41
    model = Delatin(np.ascontiguousarray(np.flipud(h), "f4"), max_points=12300, max_error=15)
    # Vertical error alone may accept a 70 km triangle over the plain.
    # With depth compression it can cut across the *near* vehicle.
    # Force a tessellated annulus and leave the entire city to the quays.
    rim = (r < 18000) & (r > 3230) & ((x / 238) % 2 == 0) & ((z / 238) % 2 == 0)
    ring = np.column_stack([x[rim], z[rim]])
    far = np.unique(np.vstack([(model.vertices[:, :2] - 512) * 238, ring]), axis=0)
    uv = np.rint(far / 238).astype(int) + 512
    h = h[uv[:, 1], uv[:, 0]]
    farpts = np.column_stack([far[:, 0], h, far[:, 1]])
    fartri = Delaunay(far).simplices
    centre = far[fartri].mean(axis=1)
    keep = np.abs(centre).max(axis=1) > 4200
    assert np.linalg.norm(far[fartri[keep]], axis=2).min() > 3470
    fartri = fartri[keep] + len(flatpts) + len(wall)
    verts = np.vstack([flatpts, wall, farpts])
    rgb = np.full((len(verts), 3), [110, 62, 144], dtype="u1")
    rgb[len(points) : len(points) + len(wall)] = [91, 3, 222]
    rgb[-len(h) :, 0] = np.clip(82 + h * 0.05, 50, 245)
    rgb[-len(h) :, 1] = np.where(h > 32, 221, 47)
    rgb[-len(h) :, 2] = np.where(h > 30, 8, 83)
    tris = np.vstack([flat, walltri, fartri])
    assert len(sea) + len(verts) < 65536
    pack = [
        struct.pack("<4s4I", b"TYO1", len(verts), len(tris), len(sea), len(shelf)),
        sea.astype("<i4"),
        np.rint(verts[:, (0, 2)] * 8).astype("<i4"),
        shelf.astype("<u2"),
        np.rint(verts[:, 1] * 8).astype("<i2"),
        tris.astype("<u2"),
        rgb,
    ]
    file = DATA / "water.bin"
    file.write_bytes(gzip.compress(b"".join([pack[0], *[p.tobytes() for p in pack[1:]]]), 9, mtime=0))
    print("coast", len(verts) + len(sea), len(shelf) + len(tris), file.stat().st_size, "bytes")


RES = 3072
transform = Affine(2, 0, -2352, 0, 2, -4242)


def field(groups):
    return rasterize(groups, out_shape=(RES, RES), transform=transform, dtype="float32")


def layers(W):
    ways = []
    green = []
    for attrs, path in W.values():
        if attrs.get("tunnel") or attrs.get("bridge"):
            continue
        h = attrs.get("highway", "").removesuffix("_link")
        if h in (
            "primary",
            "trunk",
            "secondary",
            "motorway",
            "tertiary",
            "residential",
            "unclassified",
            "service",
            "pedestrian",
            "footway",
            "path",
            "steps",
        ):
            w = {
                "primary": 9.7,
                "trunk": 12.8,
                "secondary": 8.6,
                "motorway": 9.2,
                "tertiary": 7.4,
                "residential": 5.4,
                "unclassified": 4.8,
                "service": 3.85,
                "pedestrian": 3.45,
            }.get(h, 1.64)
            street = G.LineString(path)
            if (
                street.bounds[2] < -2352
                or street.bounds[3] < -4242
                or street.bounds[0] > 3792
                or street.bounds[1] > 1902
            ):
                continue
            g = (
                G.Polygon(path).buffer(0)
                if path[0] == path[-1] and attrs.get("area") == "yes" and len(path) >= 4
                else street.buffer(w * 0.5, quad_segs=2)
            )
            ways.append((g, 0.376 if w < 3.6 else 1.0))
        if (
            len(path) >= 4
            and path[0] == path[-1]
            and (
                attrs.get("leisure") in ("garden", "park")
                or attrs.get("landuse") in ("grass", "forest", "meadow", "recreation_ground", "flowerbed")
                or attrs.get("natural") in ("scrub", "wood", "grassland")
            )
        ):
            green.append((G.Polygon(path).buffer(0), 1))
    return field(sorted(ways, key=lambda x: x[1])), field(green)


def bake(cache):
    W = streets(cache)
    wet, urban = water(W)
    landscape(cache, wet, urban)
    paths, parks = layers(W)
    blocks = G.from_wkb((cache / "footprints.wkb").read_bytes())
    roof = field([(blocks, 1)])
    sea = field([(wet, 1)]) > 0.5
    image = colors(cache).astype("f4")
    r, g, b = image.transpose(2, 0, 1)
    light = np.clip((r * 0.24 + g * 0.53 + b * 0.23) / 235.0, 0.11, 0.935)
    leaf = np.maximum(
        ramp((g - r + 1) / 19) * ramp((g - b + 7) / 30), ramp((g - r + 14) / 25) * ramp((g - b - 3) / 22)
    )
    crowns = np.maximum(leaf, 0.489 * parks) * (1 - np.maximum(paths, roof))
    tree = nd.gaussian_filter(crowns, 1.42)
    vertical = nd.distance_transform_edt(sea).astype("f4")
    ao = nd.distance_transform_edt(roof < 0.5).astype("f4")
    shadow = nd.gaussian_filter(light, 1.63)
    grazing = ramp(ao / 6.0) * 0.32 + 0.68
    local = np.clip(0.841 + 0.79 * (light - shadow) + 0.52 * (shadow - 0.5), 0.16, 1.0) * grazing
    run = routes(cache)
    cover = np.zeros_like(local)
    for u, p, y, w in run:
        raised = y > 1.2
        indices = np.where(raised[::5])[0] * 5
        geometry = G.points(p[indices])
        cover = np.maximum(
            cover, field(zip(G.buffer(geometry, w[indices] * 0.65, quad_segs=2), np.ones(len(indices))))
        )
    local *= 1.0 - 0.61 * nd.gaussian_filter(cover, 1.64)
    lookup = np.where(sea, ramp(vertical / 11.0), local)
    pigment = np.stack([tree * 0.37 + crowns * 0.63, lookup, paths], axis=2)
    # Store a half-resolution classification field. No aerial raster is distributed.
    coarse = pigment.reshape(1536, 2, 1536, 2, 3).mean(axis=(1, 3))
    fieldmap = Image.fromarray(np.rint(np.clip(coarse, 0, 1) * 255).astype("u1"))
    fieldmap.save(DATA / "inlet.webp", quality=81, method=6)
    np.savez(
        cache / "zones.npz", green=tree, leaf=leaf, cover=cover, sea=sea, ao=ao, paths=paths, parks=parks
    )
    print("material survey", (DATA / "inlet.webp").stat().st_size)


if __name__ == "__main__":
    bake(Path(sys.argv[1]))
