"""City envelopes, Shibuya. MLIT PLATEAU Shibuya 2025 CC BY 4.0.

Use a common gml:id, not tile order or proximity, to match the hand-built
shops and ground-floor maps with the original LoD2 triangles. Preserve
the neighbourhood's metre chart and the existing 643 profile identifiers.
"""
import argparse
import gzip
import json
import math
import struct
from pathlib import Path
from collections import defaultdict
from dataclasses import dataclass

import numpy as np
from PIL import Image

import frontage as front
import shibuya as survey

TEXTURE = front.BASE.rsplit('data/', 1)[0]
OUT = Path('src/data/city')
# A survey pixel can be shared by two faces. Never assume that a UV also
# identifies a roof or a crease.
TILE = 2*math.pi*6378137/32768*survey.SCALE
X0 = (survey.LON+180)*32768/360
Y0 = .5*(1-math.asinh(math.tan(math.radians(survey.LAT)))/math.pi)*32768


@dataclass
class Base:
    serial: int
    cut: float
    height: float
    first: tuple[float, float]
    distance: float


def profiles(cache):
    # Byte-check the complete input, including buildings we will omit, to
    # avoid ever associating an envelope with the wrong cadastral floor.
    root = json.loads(survey.read(cache, 'tileset.json'))['root']
    stream = bytearray()
    match = {}
    for path in sorted(survey.leaves(root)):
        data = survey.read(cache, path)
        _, _, _, a, c, d, _ = struct.unpack_from('<4s6I', data)
        table = json.loads(data[28+a+c:28+a+c+d])['attributes']
        for batch, tris in survey.primitives(data):
            x, _, z = .5*(tris.min((0, 1))+tris.max((0, 1)))
            dist = math.hypot(x, z)
            if dist >= survey.RADIUS:
                continue
            tris[:, :, 1] -= tris[:, :, 1].min()
            levels = survey.levels(tris)
            encoded, _ = survey.encode(levels)
            if not encoded:
                continue
            stream.extend(np.asarray(encoded, '<i2').tobytes())
            key = table[batch]['gml:id']
            assert key not in match
            # Keep the physical pilasters, canopies and entrances from the
            # moving high-detail street kit up to the first cornice.
            height = levels[-1][0]
            storey = min(4.25, max(3., height / max(1, math.floor(height / 3.53 + .5))))
            cut = min(.76*encoded[0]*.1, storey+.81)
            match[key] = Base(len(match), cut, round(levels[-1][0], 2),
                              (encoded[2]*.1, encoded[3]*.1), dist)
    if stream != Path('src/data/shibuya.bin').read_bytes():
        raise ValueError('This survey needs its matching ground plan')
    return match


def sources(cache):
    folder = cache/'tex'
    folder.mkdir(exist_ok=True)
    root = folder/'tileset.json'
    if not root.exists():
        from urllib.request import urlopen
        with urlopen(TEXTURE+'tileset.json', timeout=40) as response:
            root.write_bytes(response.read())
    return [folder/Path(u).name for u in sorted(survey.leaves(json.loads(root.read_bytes())['root']))]


def source_parts(path, match):
    table, groups = front.load(path)
    assert len(groups) == 1
    owners, xyz, st, rgb = groups[0]
    items = []
    for batch in np.unique(owners):
        entry = table[batch]
        record = match.get(entry['gml:id'])
        if not record:
            continue
        points = xyz[owners == batch][:, :, [0, 2, 1]].copy()
        uv = st[owners == batch].astype('f8')
        # glTF Y up. The height axis is already in metres.
        points[:, :, 1] -= np.min(points[:, :, 1])
        storeys = int(entry.get('bldg:storeysAboveGround') or 0)
        if not 1 <= storeys <= 63:
            storeys = 0
        items.append((record, storeys, points, uv))
    return items, rgb

# Texture space in the desktop renderer is 6.55 million pixels. Rebuild
# islands at different scales, reserving more area for the first blocks.
EDGE = 2560
BORDER = 2


@dataclass
class Island:
    rect: tuple
    faces: np.ndarray
    detail: float
    width: int = 0
    height: int = 0
    x: int = 0
    y: int = 0


def patches(record, points, pixels):
    """Find continuous UV islands. A triangle may share an architectural
    vertex across two folds but face a different camera in the source."""
    # One pass over edges with merging by size. A single shared point
    # does not connect two charts. Integer rounding only resolves copies
    # on the same atlas, never between source buildings.
    xyz = np.rint(pixels*64).astype(np.int64)
    ids = xyz[:, :, 0]*1048576+xyz[:, :, 1]
    groups = {i: [i] for i in range(len(ids))}
    parent = list(range(len(ids)))
    visited = {}
    for i, (a, b, c) in enumerate(ids.tolist()):
        for u, v in ((a, b), (b, c), (a, c)):
            if u == v:
                continue
            e = min(u, v)*2**40+max(u, v)
            if e not in visited:
                visited[e] = i
                continue
            m, n = parent[visited[e]], parent[i]
            if m == n:
                continue
            if len(groups[m]) < len(groups[n]):
                m, n = n, m
            old = groups.pop(n)
            groups[m].extend(old)
            for j in old:
                parent[j] = m
    a = np.cross(points[:, 1]-points[:, 0], points[:, 2]-points[:, 0])
    area = .5*np.linalg.norm(a, axis=1)
    seen = (a[:, 1] > -1.71*area) & (points[:, :, 1].max(1) > record.cut+.03)
    raw = np.abs(np.linalg.det(pixels[:, 1:]-pixels[:, :1]))*.5
    d = record.distance
    weight = np.interp(d, (0, 85, 150, 240, 366), (4.5, 3.45, 2.15, 1.12, .81))
    for chunk in groups.values():
        inds = np.asarray(chunk)
        valid = seen[inds] & (raw[inds] > .03)
        if not valid.any():
            continue
        chosen = inds[valid]
        metres = area[chosen].sum()
        if metres < (2.5 if d < 137 else 5.25 if d < 233 else 13.):
            continue
        uv = pixels[chosen].reshape(-1, 2)
        lo = uv.min(0)
        hi = uv.max(0)
        width, height = hi-lo
        if min(width, height) < 1.6 or max(width, height) > 4036:
            continue
        cover = raw[chosen].sum()/(width*height)
        if cover < .077:
            continue
        roof = a[chosen, 1].sum() > metres
        detail = weight*(1.12 if roof else 1.)*min(1., math.sqrt(cover*1.66))
        detail *= math.sqrt(metres/raw[chosen].sum())
        yield Island((lo[0], lo[1], hi[0], hi[1]), chosen, min(.926, detail))


def pack(charts):
    def fit(factor):
        bins = defaultdict(list)
        for c in charts:
            x0, y0, x1, y1 = c.rect
            c.width = max(3, round(factor*c.detail*(x1-x0)))
            c.height = max(3, round(factor*c.detail*(y1-y0)))
            key = c.height+2*BORDER
            bins[key].append(c)
        # Within a height bucket fill the longer shelves first.
        rows = []
        bottom = 0
        for row in sorted(bins, reverse=True):
            for c in sorted(bins[row], key=lambda p:-p.width):
                width = c.width+2*BORDER
                if width > EDGE:
                    return False
                if rows and rows[-1][1]+width <= EDGE:
                    band = rows[-1]
                else:
                    band = next((s for s in rows if s[1]+width <= EDGE and s[2] < row*1.44+5), None)
                if band is None:
                    if bottom+row > EDGE:
                        return False
                    band = [bottom, 0, row]
                    rows.append(band)
                    bottom += row
                c.y, c.x = band[0]+BORDER, band[1]+BORDER
                band[1] += width
        return True
    low, high = .05, 1.04
    for _ in range(10):
        mid = (low+high)*.5
        if fit(mid):
            low = mid
        else:
            high = mid
    assert fit(low)
    print('resample', len(charts), round(low, 4), 'density multiplier')
    return low

def atlas_patch(rgb, chart, source, tex):
    """Remove the oblique sky cast and the largest exposure differences
    while retaining the colour of a particular cladding panel. Pad every
    chart in isolation, including concave corners, before making mipmaps."""
    x0, y0, x1, y1 = chart.rect
    w, h = chart.width, chart.height
    x0, y0 = max(x0, 0.), max(y0, 0.)
    x1, y1 = min(x1, rgb.width), min(y1, rgb.height)
    if x1 <= x0 or y1 <= y0:
        return
    local = (source[chart.faces]-[x0, y0])/[x1-x0, y1-y0]
    w0, h0 = w+2*BORDER, h+2*BORDER
    piece = rgb.resize((w, h), Image.Resampling.LANCZOS, (x0, y0, x1, y1))
    a = np.asarray(piece).astype('f4')*np.array([1.12, 1.02, .942], 'f4')
    from PIL import ImageDraw
    from scipy.ndimage import distance_transform_edt
    mask = Image.new('L', (w, h))
    g = ImageDraw.Draw(mask)
    p = np.floor(local*[w-.001, h-.001]).astype('i4')
    for tri in p.reshape((-1, 6)):
        g.polygon(tri.tolist(), fill=1)
    usable = (np.asarray(mask) != 0) & (a.sum(axis=2) > 67.)
    if not usable.any():
        return
    mean = a[usable].mean(axis=0)
    level = mean[0]*.299+mean[1]*.587+mean[2]*.114
    target = 130.+(level-127.)*.476
    a *= min(2.0, target/max(39., level))
    a = np.clip(a*.921+.079*target, 36., 237.).astype('u1')
    if not usable.all():
        inside = distance_transform_edt(~usable, return_indices=True, return_distances=False)
        a = a[tuple(inside)]
    strip = np.pad(a, ((BORDER, BORDER), (BORDER, BORDER), (0, 0)), 'edge')
    assert strip.shape[:2] == (h0, w0)
    yy, xx = chart.y-BORDER, chart.x-BORDER
    tex[yy:yy+h0, xx:xx+w0] = strip
    return np.clip(local, 0., 1.)*[w-1, h-1]+[chart.x+.5, chart.y+.5]


def trim(tris, axis, edge, plus):
    """Sutherland–Hodgman cuts in double precision. Interpolate XYZ and
    both texture coordinates even when slicing a nearly vertical wall."""
    dist = (tris[:, :, axis]-edge)*plus
    if (dist >= 0).all():
        return tris
    inside = np.min(dist, axis=1) >= 0
    partial = np.flatnonzero(~inside & (np.max(dist, axis=1) > 0))
    pieces = []
    for j in partial:
        poly = tris[j]
        r = []
        p, a = poly[-1], dist[j, -1]
        for q, b in zip(poly, dist[j]):
            if (a < 0) != (b < 0):
                r.append(p+(q-p)*(a/(a-b)))
            if b >= 0:
                r.append(q)
            p, a = q, b
        for k in range(1, len(r)-1):
            pieces.append([r[0], r[k], r[k+1]])
    return np.concatenate((tris[inside], np.asarray(pieces).reshape(-1, 3, 5)))


def tiles(record, storeys, pos, coords):
    cut = round(record.cut*64)
    packed = np.concatenate((pos, coords), axis=2)
    clipped = trim(packed, 1, cut/64, 1)
    if not len(clipped):
        return
    lo, hi = clipped.min((0, 1)), clipped.max((0, 1))
    assert lo[0] > -512 and lo[2] > -512 and hi[0] < 512 and hi[2] < 512
    height = round(hi[1]*64)
    for x in range(math.floor(X0+lo[0]/TILE), math.floor(X0+hi[0]/TILE)+1):
        v = trim(trim(clipped, 0, (x-X0)*TILE, 1), 0, (x+1-X0)*TILE, -1)
        for z in range(math.floor(Y0+lo[2]/TILE), math.floor(Y0+hi[2]/TILE)+1):
            t = trim(trim(v, 2, (z-Y0)*TILE, 1), 2, (z+1-Y0)*TILE, -1)
            q = np.rint(t*[64, 64, 64, 16, 16]).astype('i4')
            n = np.cross(q[:, 1, :3]-q[:, 0, :3], q[:, 2, :3]-q[:, 0, :3])
            keep = np.max(np.abs(n), axis=1) > 1
            if not keep.any():
                continue
            values, index = np.unique(q[keep].reshape(-1, 5), axis=0, return_inverse=True)
            assert len(values) < 65535
            # Store a separate stream per axis. The long runs of common
            # eaves, seams and party walls compress well even on tiny roofs.
            header = struct.pack('<6H', record.serial, len(values), len(index)//3, cut, height, storeys)
            part = header+values.T.astype('<u2').tobytes()+index.astype('<u2').tobytes()
            yield (x, z), part


def combine(inputs, chart_ids):
    atlas = np.full((EDGE, EDGE, 3), 132, 'u1')
    blocks = defaultdict(list)
    count, faces, vertices, area, captured = 0, 0, 0, 0., 0.
    for items, pic in inputs:
        source = Image.fromarray(pic)
        for record, storeys, points, uv in items:
            coords = np.zeros_like(uv)
            for patch in chart_ids[record.serial]:
                out = atlas_patch(source, patch, uv*source.size, atlas)
                if out is not None:
                    coords[patch.faces] = out
            tri = np.cross(points[:, 1]-points[:, 0], points[:, 2]-points[:, 0])
            size = np.linalg.norm(tri, axis=1)*.5
            size *= (points[:, :, 1].max(1)>record.cut) & (tri[:, 1]>-1.71*size)
            area += size.sum()
            captured += size[coords[:, 0, 0]>0].sum()
            for key, part in tiles(record, storeys, points, coords):
                blocks[key].append(part)
                v, t = struct.unpack_from('<2H', part, 2)
                faces += t
                vertices += v
            count += 1
        print('source buildings', count, flush=True)
    blob = bytearray(b'JPN1')
    for (x, y), packets in sorted(blocks.items()):
        data = struct.pack('<H', len(packets))+b''.join(packets)
        blob.extend(struct.pack('<HHI', x, y, len(data)))
        blob.extend(data)
    out = gzip.compress(blob, compresslevel=9, mtime=0)
    print('measured', count, faces, vertices, len(blob), len(out))
    print('valid surface', round(area), round(captured), round(captured/area, 4),
          'tiles', {k:len(v) for k, v in blocks.items()})
    assert count == 643
    (OUT/'shibuya-shells.bin').write_bytes(out)
    Image.fromarray(atlas).save(OUT/'shibuya-cladding.webp', format='WEBP', quality=89, method=6)


def bake(cache):
    match = profiles(cache)
    atlas = {}
    all_sources = sources(cache)
    for path in all_sources:
        items, rgb = source_parts(path, match)
        for record, _, pos, uv in items:
            assert record.serial not in atlas
            atlas[record.serial] = list(patches(record, pos, uv*rgb.shape[1::-1]))
    assert len(atlas) == len(match)
    pack([c for serial in sorted(atlas) for c in atlas[serial]])
    combine((source_parts(p, match) for p in all_sources), atlas)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    bake(parser.parse_args().cache)
