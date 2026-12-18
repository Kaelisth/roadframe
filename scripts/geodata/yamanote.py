"""Survey skyline and slopes of the four wards adjoining the Shibuya valley.

MLIT PLATEAU 2025 CityGML LoD2, CC BY 4.0 (no photographic data here).
The city ground is a smoothed derivative of GSI DEM5A and DEM tiles.
Coordinates use exactly the metric chart of shibuya.py. No network at runtime.
"""
import argparse
import concurrent.futures
import gzip
import json
import math
import struct
from pathlib import Path
from urllib.request import urlopen

import fast_simplification
import numpy as np
from scipy import ndimage as nd

import kawaguchi
import shibuya as city

REGIONS = {
    13113: city.BASE,
    13103: 'c7/1aabcb-eb54-4cfe-9b75-3a6458c9d29e/13103_minato-ku_pref_2025_citygml_1_op_bldg_3dtiles_13103_minato-ku_lod2_no_texture/',
    13110: '84/6f6772-5536-45b6-a7bd-fae36735a79a/13110_meguro-ku_pref_2025_citygml_1_op_bldg_3dtiles_13110_meguro-ku_lod2_no_texture/',
    13112: '1a/57c9bb-cbed-47c0-be15-bbe662eabce4/13112_setagaya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13112_setagaya-ku_lod2_no_texture/',
}
DOMAIN = 1820
OUT = Path('src/data/city')


def parcels(cache, ward):
    folder = cache / f'{ward}_lod2'
    folder.mkdir(parents=True, exist_ok=True)
    url = REGIONS[ward]
    if not url.startswith('https://'):
        url = 'https://assets.cms.plateau.reearth.io/assets/' + url

    def read(key):
        name = Path(key).name
        dst = folder/name
        if ward == 13113 and (cache/name).is_file():
            return cache/name
        if not dst.is_file():
            with urlopen(url+key, timeout=60) as response:
                body = response.read()
                if name.endswith('.b3dm'):
                    assert body[:4] == b'b3dm' and struct.unpack_from('<I', body, 8)[0] == len(body)
                dst.write_bytes(body)
        return dst

    root = json.loads(read('tileset.json').read_bytes())['root']
    files = sorted(set(city.leaves(root, DOMAIN)))
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for path in pool.map(read, files):
            tmp = folder/(path.stem+'.npz')
            if not tmp.is_file():
                data = path.read_bytes()
                _, _, _, a, c, d, _ = struct.unpack_from('<4s6I', data)
                table = json.loads(data[28+a+c:28+a+c+d])['attributes']
                count, meta, tri = [], [], []
                for i, points in city.primitives(data):
                    low, high = points.min((0, 1)), points.max((0, 1))
                    x, _, z = (low+high)*.5
                    dist = math.hypot(x, z)
                    h = high[1]-low[1]
                    if dist >= DOMAIN or h < 4:
                        continue
                    count.append(len(points))
                    tri.append(points.astype('f4'))
                    meta.append((x, z, high[0]-low[0], high[2]-low[2], h, low[1], dist, i,
                                 len(points), int(table[i].get('bldg:storeysAboveGround') or 0)))
                np.savez(tmp, meta=np.asarray(meta), count=np.asarray(count),
                         tri=np.concatenate(tri) if tri else np.empty((0, 3, 3)))
            with np.load(tmp) as source:
                index = 0
                tri = source['tri']
                for length, info in zip(source['count'], source['meta']):
                    yield info, tri[index:index+length]
                    index += length


def mix(t):
    t = np.clip(t, 0., 1.)
    return t*t*(3.-2.*t)


def relief(cache):
    chart = kawaguchi.Chart(dict(lon=city.LON, lat=city.LAT))
    low, high = [kawaguchi.elevations(cache/'upland', 'tokyo'+str(z), chart, 8, 641, z,
                                      scale=chart.cos) for z in (14, 15)]
    # Replace missing measurements and suppress single-pixel walls, railway
    # cuttings and parapets, while retaining the ascent out of the valley.
    heights = np.where(np.isfinite(high), high, low)
    assert np.isfinite(heights).all()
    floor = nd.gaussian_filter(nd.median_filter(heights, 3), 1.64)
    z, x = np.mgrid[-2560:2561:20, -2560:2561:20]
    field = nd.map_coordinates(floor, (z/8+320, x/8+320), order=1)-floor[320, 320]

    # Keep fixed station platforms and hand-surveyed crossings level.
    def outside(x1, z1, x2, z2):
        return np.hypot(np.maximum(np.maximum(x1-x, x-x2), 0), np.maximum(np.maximum(z1-z, z-z2), 0))
    plaza = outside(-184, -142, 111, 95)
    station = outside(-18, -467, 197, 96)
    east = outside(70, -309, 269, 241)
    field *= mix(np.minimum(np.minimum(plaza, station), east)/152.)
    field *= mix((2560-np.maximum(np.abs(x), np.abs(z)))/384.)
    # A 1:6 ramp is a limit for the road editor, not a claim about individual
    # real streets. Share each excess between the two incident vertices.
    for _ in range(54):
        for axis in (0, 1):
            gradient = np.diff(field, axis=axis)
            excess = .49*(gradient-np.clip(gradient, -2.45, 2.45))
            if axis == 0:
                field[:-1] += excess
                field[1:] -= excess
            else:
                field[:, :-1] += excess
                field[:, 1:] -= excess
    raw = np.rint(field*32).astype('i4')
    assert not np.any(raw[[0, -1]]) and not np.any(raw[:, [0, -1]])
    delta = raw.copy()
    delta[1:] -= delta[:-1].copy()
    delta[:, 1:] -= delta[:, :-1].copy()
    packet = bytearray()
    run = 0
    for v in delta.ravel().tolist():
        if run and (run == 127 or v):
            packet.append(run)
            run = 0
        if not v:
            run += 1
        elif -63 <= v <= 63:
            packet.append(v+192)
        else:
            packet += struct.pack('<Bh', 128, v)
    if run:
        packet.append(run)
    print('street grade', raw.shape, raw.min()/32, raw.max()/32,
          'steepest neighbours', [abs(np.diff(raw, axis=i)).max()/32 for i in (0, 1)], len(packet))
    (OUT/'shibuya-hills.bin').write_bytes(packet)
    return raw/32.


def small_mesh(info, tri):
    x, z, width, depth, h, base, distance, _, count, _ = info
    # Orthogonal faces, towers with real crowns and roof returns matter
    # more than small internal steps. The rest of the neighbourhood can
    # still be seen under the sky from bridges and long-lens photographs.
    target = 12 + .064*(width+depth) + min(h*.35, 49)
    if h > 46:
        target += min(122., math.sqrt(count)*1.8)
    target = max(14, int(target*(1.12 if distance < 690 else .79)))
    tri = tri.astype('f8')-[x, base, z]
    v, indices = np.unique(np.rint(tri.reshape(-1, 3)*64.).astype('i4'), axis=0, return_inverse=True)
    points = v/64.
    triangles = indices.reshape(-1, 3).astype('i4')
    if len(triangles) > target:
        p, faces = fast_simplification.simplify(points, triangles, target_count=target, agg=5.6)
        # Reject a proposed reduction which would take the top floors
        # off a tower or move a wall outside its measured box.
        if (len(faces) >= 8 and p[:, 1].max() >= .88*h and np.isfinite(p).all() and
                np.all(np.abs(p[:, 0]) < width*.5+2) and np.all(np.abs(p[:, 2]) < depth*.5+2)):
            points = np.clip(p, [-width*.5, 0., -depth*.5], [width*.5, h, depth*.5])
            triangles = faces
    # Only remove downward faces at the foot of the solid.
    q = np.rint(points*8.).astype('i4')[triangles]
    n = np.cross(q[:, 1]-q[:, 0], q[:, 2]-q[:, 0])
    keep = (q[:, :, 1].max(1) > 2) & (np.abs(n).max(1) != 0)
    values, inverse = np.unique(q[keep].reshape(-1, 3), axis=0, return_inverse=True)
    return values, inverse


def assemble(cache):
    packets = []
    total, selected, vertices, tris = 0, 0, 0, 0
    for ward in REGIONS:
        before = selected
        for info, tri in parcels(cache, ward):
            x, z, width, depth, h, _, distance, _, _, floors = info
            total += 1
            if h < np.interp(distance, (0., 656., 1164., 1818.), (8., 8., 11.7, 17.9)):
                if width*depth < 982 or h < 6:
                    continue
            shape, inverse = small_mesh(info, tri)
            points = len(shape)
            count = len(inverse)//3
            if count < 3:
                continue
            assert count < 65536 and points < 8192 and shape[:, 1].max() < 32767
            cx, cz = round(x*8), round(z*8)
            # Quantise in 12.5 cm, keeping seam lengths and floor levels
            # well within the precision of an image at 400+ metres.
            seed = int(abs(cx*1729+cz*3413)) % 4096
            style = 3 if h > 63 or (h > 35 and seed % 5 >= 2) else 2 if seed % 6 == 0 else 0
            header = struct.pack('<hh4H', cx, cz, points, count, shape[:, 1].max(), seed+4096*style)
            flags = inverse.astype('u1' if points <= 256 else '<u2').tobytes()
            # Add an alignment byte after odd-sized index runs.
            blob = header+shape.T.astype('<i2').tobytes()+flags+bytes(len(flags)%2)
            packets.append((math.floor(x/72), math.floor(z/72), blob))
            selected += 1
            vertices += points
            tris += count
        print('city', ward, 'visible parcels', selected-before, flush=True)
    header = struct.pack('<4s3I', b'SBY1', selected, vertices, tris)
    raw = header + b''.join(blob for _, _, blob in sorted(packets))
    packed = gzip.compress(raw, compresslevel=9, mtime=0)
    print('Shibuya', total, selected, vertices, tris, len(raw), len(packed))
    (OUT/'shibuya-skyline.bin').write_bytes(packed)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    relief(args.cache)
    assemble(args.cache)
