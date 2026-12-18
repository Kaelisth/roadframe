"""Tokyo Bay · PLATEAU shells near the road, massing sections at a distance.
MLIT PLATEAU, GSI Seamless Photo, and OpenStreetMap contributors. See atlas notes.
"""

import gzip
from pathlib import Path
import struct
import sys

import mapbox_earcut as earcut
import numpy as np
from scipy.spatial import cKDTree
import shapely as G

from tokyo_bay import DATA, CATALOG, ORIGIN, SCALE, files, origin, shibuya
from daiba import routes


def solids(cache):
    origin()
    query = cache / "blocks.xyz"
    info = cache / "scores.npy"
    if not info.exists() or not query.exists():
        items = []
        with query.open("wb") as f:
            for dataset in CATALOG:
                if "bldg" not in dataset:
                    continue
                for path in files(cache, dataset):
                    for _, faces in shibuya.primitives(path.read_bytes()):
                        points = faces.reshape(-1, 3)
                        a, b = points.min(0), points.max(0)
                        if b[1] - a[1] < 2.6 or (b[0] - a[0]) * (b[2] - a[2]) < 13:
                            continue
                        if abs(a[0]) > 5400 or abs(a[2]) > 5350:
                            continue
                        items.append([*a, *b, f.tell() // 36, len(faces)])
                        faces.astype("<f4").tofile(f)
                print(dataset, len(items), f.tell() // 36, flush=True)
        np.save(info, np.array(items))
    return np.load(info), np.memmap(query, "<f4", "r").reshape(-1, 3, 3)


def aerial(cache):
    from ecology import JAPAN, request
    from PIL import Image
    from scipy.ndimage import map_coordinates

    # 6.144 km square centred on the two loops.
    z = 16
    world = 40075016.68557849
    off = (np.arange(3072) + 0.5 - 1536) * 2
    step = (2**z * 256) / world
    px = (ORIGIN[0] + (720 + off) / SCALE + world * 0.5) * step - 0.5
    py = (world * 0.5 - ORIGIN[1] + (-1170 + off) / SCALE) * step - 0.5
    x0, x1 = int(px.min() // 256), int((px.max() + 1) // 256) + 1
    y0, y1 = int(py.min() // 256), int((py.max() + 1) // 256) + 1
    rgb = np.empty(((y1 - y0) * 256, (x1 - x0) * 256, 3), "u1")
    for j in range(y0, y1):
        for i in range(x0, x1):
            file = request(cache, f"photo-{z}-{i}-{j}.jpg", f"{JAPAN}/seamlessphoto/{z}/{i}/{j}.jpg")
            u, v = (i - x0) * 256, (j - y0) * 256
            rgb[v : v + 256, u : u + 256] = np.asarray(Image.open(file).convert("RGB"))
    yy, xx = np.meshgrid(py - y0 * 256, px - x0 * 256, indexing="ij")
    return np.stack([map_coordinates(b, [yy, xx], order=1) for b in rgb.transpose(2, 0, 1)], axis=-1)


def colors(cache):
    atlas = cache / "ortho.npy"
    if not atlas.exists():
        np.save(atlas, aerial(cache))
    return np.load(atlas)


def pigments(image, x, z, extent):
    i, j = round((x + 2352) * 0.5), round((z + 4242) * 0.5)
    k = min(14, max(1, round(extent * 0.13)))
    if not k <= i < 3072 - k or not k <= j < 3072 - k:
        return 152, 154, 162
    r, g, b = np.median(image[j - k : j + k + 1, i - k : i + k + 1], axis=(0, 1))
    return int(r), int(g), int(b)


def roads(cache):
    groups = routes(cache)
    pts = np.concatenate([xy[::2] for _, xy, _, _ in groups])
    y = np.concatenate([h[::2] for _, _, h, _ in groups])
    width = np.concatenate([w[::2] for _, _, _, w in groups]) * 0.5
    return pts, y, width, cKDTree(pts)


def reduce_model(faces, distance, tall):
    if tall > 57 and distance < 860:
        levels = shibuya.levels(faces)
        if levels:
            return levels
    floor = shibuya.section(faces, min(2.15, 0.41 * tall))
    if floor.area < 18:
        floor = G.convex_hull(G.multipoints(faces.reshape(-1, 3)[:, (0, 2)]))
    roof = np.percentile(faces[:, :, 1], 99.5)
    if roof < 4:
        roof = tall
    return [(roof, floor)]


def ring_faces(ring, low, high):
    xy = np.asarray(ring.coords[:-1])
    m = len(xy)
    if m < 3:
        return []
    bottom = np.column_stack([xy[:, 0], np.full(m, low), xy[:, 1]])
    top = bottom.copy()
    top[:, 1] = high
    a = np.arange(m)
    b = (a + 1) % m
    return [np.stack([bottom, top, top[b]], axis=1), np.stack([bottom, top[b], bottom[b]], axis=1)]


def make_lod(layers, mask, distance):
    output = []
    bottom = -0.16
    for y, poly in layers:
        shape = poly.simplify(max(0.12, min(3.9, distance * 0.0025)), preserve_topology=True)
        if mask is not None:
            shape = shape.difference(mask)
        for block in G.get_parts(shape):
            if block.geom_type != "Polygon" or block.area < 8:
                continue
            p = G.orient_polygons(block)
            outer = [p.exterior] + [r for r in p.interiors if G.Polygon(r).area > 18]
            for r in outer:
                output.extend(ring_faces(r, bottom, y))
            xs = np.vstack([np.array(r.coords[:-1]) for r in outer])
            cuts = np.cumsum([len(r.coords) - 1 for r in outer]).astype(np.uint32)
            idx = earcut.triangulate_float64(xs, cuts).reshape(-1, 3)[:, ::-1]
            output.append(np.column_stack([xs[:, 0], np.full(len(xs), y), xs[:, 1]])[idx])
        bottom = y
    if output:
        return np.concatenate(output)


def pack(p, palette, seed, kind):
    # Decimetre solids, centimetre-order detail in the near pass. The
    # large offsets live once per building, not in a world-space float.
    points = np.rint(p * 32).astype(np.int32)
    a, b, d = points[:, 0], points[:, 1], points[:, 2]
    normal = np.cross(b - a, d - a)
    area = np.linalg.norm(normal, axis=1)
    visible = (
        (area > 14)
        & (points[:, :, 1].max(1) > 8)
        & ((normal[:, 1] >= -area * 0.99) | (points[:, :, 1].max(1) > 78))
    )
    if not np.any(visible):
        return b""
    q, reverse = np.unique(points[visible].reshape(-1, 3), return_inverse=True, axis=0)
    n = len(q)
    t = np.asarray(reverse).reshape(-1, 3)
    x, z = q[0, 0], q[0, 2]
    q[:, 0] -= x
    q[:, 2] -= z
    assert max(q.max(), -q.min()) < 32768
    out = struct.pack("<iiHHH6B", x, z, n, len(t), max(1, int(q[:, 1].max())), *palette, seed, kind, 0)
    return out + q.astype("<i2").tobytes() + t.astype("u1" if n < 256 else "<u2").tobytes()


def build(cache):
    rows, faces = solids(cache)
    pts, deck, width, search = roads(cache)
    ctr = 0.5 * (rows[:, (0, 2)] + rows[:, (3, 5)])
    delta = 0.5 * (rows[:, (3, 5)] - rows[:, (0, 2)])
    distance, _ = search.query(ctr)
    radius = np.linalg.norm(delta, axis=1)
    d = np.maximum(0, distance - radius)
    rise = rows[:, 4] - rows[:, 1]
    use = np.where(rise > np.maximum(3.0, (d - 300) * 0.032))[0]
    print("candidates", len(use), flush=True)
    photo = colors(cache)
    items = [[], []]
    clipped = actual = 0
    shade = []
    for i in use:
        x, z = ctr[i]
        begin, count = map(int, rows[i, -2:])
        tris = faces[begin : begin + count].astype(float)
        tris[:, :, 1] -= rows[i, 1]
        # Landmark replacements have separate steel / glass recipes.
        if abs(x + 1588) < 85 and abs(z + 2507) < 85 and rise[i] > 300:
            continue
        tv = abs(x - 1035.38) < 5 and abs(z - 1017.88) < 5 and rise[i] > 120
        theatre = abs(x - 2785.55) < 5 and abs(z - 662.54) < 5 and rise[i] > 62
        mask = None
        if d[i] < 9:
            near = search.query_ball_point([x, z], radius[i] + 9)
            inside = np.array(near)
            inside = inside[deck[inside] < rise[i] + 3.6]
            if len(inside):
                hull = G.convex_hull(G.multipoints(tris.reshape(-1, 3)[:, (0, 2)]))
                near = inside[G.distance(G.points(pts[inside]), hull) < width[inside] + 1.62]
                if len(near):
                    mask = G.union_all(G.buffer(G.points(pts[near]), width[near] + 1.65)).simplify(0.128)
                    clipped += 1
        precise = mask is None and (
            (d[i] < 103 and count < 2850) or (count < 2870 and rise[i] > 101 and d[i] < 730)
        )
        if not precise:
            # Bounded plinths keep the real entry footprints. The upper
            # galleries and observation sphere have their own open frames.
            layers = reduce_model(tris, d[i], rise[i])
            if tv or theatre:
                layers = [(36.87 if tv else 22.07, shibuya.section(tris, 4.0))]
            tris = make_lod(layers, mask, d[i])
            if tris is None:
                continue
        else:
            actual += 1
            tris[:, :, 1][tris[:, :, 1] < 0.12] = -0.145
        palette = pigments(photo, x, z, np.min(delta[i]) * 2)
        seed = (round(x * 9) * 9151 + round(z * 3) * 537) % 256
        style = 0 if rise[i] > 52 else 1 if rise[i] > 24 else 2 if np.max(delta[i]) < 28 else 3
        packet = pack(tris, palette, seed, style)
        if not packet:
            continue
        items[int(d[i] > 305 or rise[i] > 72)].append(packet)
        if d[i] < 560:
            # Plan masks for vegetation, attached shops and road lighting.
            shell = G.convex_hull(G.multipoints(tris.reshape(-1, 3)[:, (0, 2)]))
            if shell.area > 3:
                shade.append(shell)
    (cache / "footprints.wkb").write_bytes(G.to_wkb(G.GeometryCollection(shade)))
    print("Full geometry", actual, "masks", clipped, flush=True)
    for name, records in zip(("streets", "towers"), items):
        raw = struct.pack("<4sI", b"TYO1", len(records)) + b"".join(records)
        dest = DATA / (name + ".bin")
        dest.write_bytes(gzip.compress(raw, 9, mtime=0))
        print(name, len(records), len(raw), dest.stat().st_size)


if __name__ == "__main__":
    build(Path(sys.argv[1]))
