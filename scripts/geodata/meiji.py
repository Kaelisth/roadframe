"""Reconstruct the eastern approach to Shibuya Station.

The four public MLIT PLATEAU 2025 datasets use two generations of 3D
Tiles. Bake only surveyed features immediately around Meiji-dori. Keep
OSM's network topology, longitudinal stationing and driving surface at
runtime. Distances below are local ground metres from the crossing.
"""

import argparse
import gzip
import json
import math
import struct
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely as geom
from scipy.spatial import cKDTree

import shibuya

ROOT = 'https://assets.cms.plateau.reearth.io/assets/'
AREA = '/13113_shibuya-ku_pref_2025_citygml_1_op_'
ASSET = {
    'cross': 'ba/3b3ca7-270b-4fd9-b355-27b1ea7d7df5' + AREA + 'tran_3dtiles_lod3',
    'frn': 'ec/00bf52-fdbf-4c0c-8ed8-3a9e1f5ea146' + AREA + 'frn_3dtiles_lod3',
    'veg': '9f/a51d8e-3d44-447d-82f4-9a59ad51dfb9' + AREA + 'veg_SolitaryVegetationObject_3dtiles_lod3',
    'overpass': '37/acee1e-84d2-457d-a6a6-486d52cdb1a1' + AREA + 'brid_3dtiles_lod2',
}
DATA = Path('src/data/city')


def get(cache, layer, uri):
    name = uri.replace('/', '_') if layer == 'overpass' else Path(uri).name
    dest = cache / layer / name
    if not dest.is_file():
        dest.parent.mkdir(exist_ok=True, parents=True)
        print('Reading', layer, uri, flush=True)
        with urllib.request.urlopen(ROOT + ASSET[layer] + '/' + uri, timeout=45) as response:
            dest.write_bytes(response.read())
    return dest.read_bytes()


def objects(cache, layer, files):
    """Merge the separate components of one gml:id before inspecting bounds."""
    prefix = 'tran' if layer == 'cross' else layer
    geometry = defaultdict(list)
    for no in files:
        b = get(cache, layer, f'data/data{no}.b3dm')
        _, _, _, a, c, d, _ = struct.unpack_from('<4s6I', b)
        start = 28 + a + c
        metadata = json.loads(b[start:start+d])['attributes']
        for i, faces in shibuya.primitives(b):
            info = metadata[i]
            kind = info.get(prefix + ':function', info.get(prefix + ':class', 'tree'))
            geometry[info['gml:id'], kind].append(faces)
    for code, kind in sorted(geometry):
        faces = np.vstack(geometry[code, kind])
        lo, hi = faces.min((0, 1)), faces.max((0, 1))
        x, _, z = (lo + hi) * .5
        if 96 < x < 305 and -303 < z < 202:
            yield kind, code, faces


def decks(cache):
    """Two survey squares contain the northern pedestrian bridge, station
    skywalk, the flyover over Route 246, entry ramps and three footbridges.
    A bridge is split into material subsets with a shared feature number.
    """
    for code in (39568, 39570):
        data = get(cache, 'overpass', f'18/232800/{code}_brid_Bridge.glb')
        header_size, = struct.unpack_from('<I', data, 12)
        gltf = json.loads(data[20:20+header_size])

        def read(i):
            a = gltf['accessors'][i]
            v = gltf['bufferViews'][a['bufferView']]
            dims = {'VEC3': 3, 'SCALAR': 1}[a['type']]
            fmt = {5126: '<f4', 5123: '<u2', 5125: '<u4', 5121: '<u1'}[a['componentType']]
            stride = np.dtype(fmt).itemsize
            start = 28 + header_size + v.get('byteOffset', 0) + a.get('byteOffset', 0)
            return np.ndarray((a['count'], dims), fmt, buffer=data, offset=start,
                              strides=(v.get('byteStride', dims*stride), stride))

        models = defaultdict(list)
        for node in gltf['nodes']:
            mesh = gltf['meshes'][node['mesh']]
            for p in mesh['primitives']:
                attrs = p['attributes']
                xyz = read(attrs['POSITION']) + np.array(node.get('translation', [0, 0, 0]))
                x, y, z = shibuya.ECEF.transform(xyz[:, 0], -xyz[:, 2], xyz[:, 1])
                points = np.c_[(x - shibuya.ORIGIN[0]) * shibuya.SCALE, z, (shibuya.ORIGIN[1] - y) * shibuya.SCALE]
                ids = read(attrs['_FEATURE_ID_0']).ravel()
                tris = read(p['indices']).reshape((-1, 3))
                owner = ids[tris[:, 0]]
                for index in np.unique(owner):
                    models[int(index)].append(points[tris[owner == index]])
        for index, parts in sorted(models.items()):
            yield ('foot' if code == 39568 else ('small', 'express', 'access', 'foot', 'ramp', 'gallery')[index],
                   f'{code}-{index}', np.vstack(parts))


def region(cache):
    catalog = cache / 'frn_lod3.json'
    data = catalog.read_bytes() if catalog.is_file() else get(cache, 'frn', 'tileset.json')
    files = sorted(int(Path(uri).stem[4:]) for uri in shibuya.leaves(json.loads(data)['root'], 350))
    return (list(objects(cache, 'frn', files)), list(objects(cache, 'cross', range(65, 69))),
            list(objects(cache, 'veg', range(4))), list(decks(cache)))


# In the survey, a sloping road and its utilities are in ellipsoidal
# heights. The game levels station forecourts. Estimate a continuous datum
# from road vertices, paint and gutter levels before projecting furniture.
PAINT = {'横断歩道', '停止線', '規制標示', '区画線', '車線境界線', '車道外側線', '車道中央線', '道路標示'}
ROAD = {'車道交差部', '車道部'}


def road_datum(furniture, surfaces):
    vertices = np.vstack([p.reshape(-1, 3) for k, _, p in furniture + surfaces if k in PAINT or k in ROAD])
    points = np.unique(np.round(vertices, 2), axis=0)
    tree = cKDTree(points[:, [0, 2]])

    def elevation(p):
        distances, ids = tree.query(p, 15)
        weights = (2.25 + distances**2)**-1.2
        return np.sum(points[ids, 1] * weights, axis=-1) / np.sum(weights, axis=-1)
    return elevation


def smooth(polygons, tolerance=.055):
    joined = geom.union_all(polygons, grid_size=.015)
    return joined.buffer(.044, join_style=2).buffer(-.044, join_style=2).simplify(tolerance)


def ground(furniture, surfaces):
    band = geom.Polygon([(133,-276),(217,-276),(202,-137),(218,-50),
                         (246,-30),(245,28),(286,131),(305,182),(248,200),
                         (151,182),(162,132),(178,121),(178,73),(154,56),
                         (95,56),(95,-22),(146,-30)])
    sections = defaultdict(list)
    for kind, _, tris in surfaces:
        sections['drive' if kind in ROAD else 'walk'].extend(geom.polygons(tris[:, :, [0, 2]]))
    # The source cuts holes under overhead galleries, even where it
    # includes the surveyed lane paint beneath them. Infill below that
    # paint, bounded by the kerb to the east and the bus island to the west.
    apron = geom.Polygon([(183.4,20), (201,20), (220.8,72.9), (199.6,76.4),
                          (195,60.6), (180.1,32.4)])
    asphalt = smooth(sections['drive']).intersection(band).union(apron)
    walk = smooth(sections['walk']).intersection(band).difference(asphalt)
    curb = walk.intersection(asphalt.buffer(.29, join_style=2))
    yield asphalt
    yield walk
    yield curb
    decals = defaultdict(list)
    for kind, _, faces in furniture:
        if kind not in PAINT and kind not in ('点字ブロック', 'マンホール', '側溝'):
            continue
        role = {'点字ブロック': 'tactile', 'マンホール': 'iron', '側溝': 'drain', '車道中央線': 'gold'}.get(kind, 'paint')
        decals[role].extend(geom.polygons(faces[:, :, [0, 2]]))
    for role in ('paint', 'gold', 'tactile', 'iron', 'drain'):
        material = smooth(decals[role], .022)
        yield material.intersection(band)


def roads(path, shapes):
    words = []
    for section in shapes:
        area = 0
        for part in geom.get_parts(geom.set_precision(section, .02)):
            if part.geom_type != 'Polygon' or part.area < .015:
                continue
            area += part.area
            for i, ring in enumerate([part.exterior, *part.interiors]):
                xy = list(ring.coords)[:-1]
                words.append(len(xy) if i == 0 else -len(xy))
                words.extend(round(v * 50) for row in xy for v in row)
        words.append(0)
        print('Layer', round(area, 1), 'sq m ·', len(words), 'words')
    path.write_bytes(struct.pack(f'<{len(words)}h', *words))


# Labels are a material palette. Individual colour, daylight attenuation,
# illuminated glass, signal phasing and the new shop signs live in Three.js.
ZINC, RAIL, STONE, DARK, CABINET, GLASS, SIGNAL, IVORY, TEAL, METRO = range(10)
RUST, EXHIBIT, LIMIT, GRILLE, LAMP, TRAFFIC, WALK, CHROME, ISLAND, SIGN = range(10, 20)
ROUND, BUS, POST, HIGHWAY, SKYWAY, STAIRS, ADVERT, GUIDE, SILL, CANOPY = range(20, 30)


def vertical_board(xyz, role, uv, normal, front, panel, both=False):
    """Recover the outward face of louvred signals from the distribution
    of depth samples. The dense plane with the long visor is the front.
    For road signs, project the official board and paint a fresh type face.
    """
    plan = xyz[..., [0, 2]]
    pts = plan.reshape(-1, 2)
    points = pts - pts.mean(0)
    _, axes = np.linalg.eigh(points.T @ points)
    n = axes[:, 0]
    depth = points @ n
    hist, counts = np.unique(np.rint(100*depth).astype(int), return_counts=True)
    level = hist[np.argmax(counts)] * .01
    if depth.max() + depth.min() < 2*level:
        n = -n
        level = -level
        depth = -depth
    d = normal[:, [0, 2]] @ n
    selected = np.abs(d) > .81
    if front:
        selected &= np.abs(depth.reshape(-1, 3).mean(1) - level) < .022
    elif not both:
        selected &= d > 0
    if not selected.any():
        return
    role[selected] = panel
    y = xyz[..., 1]
    u = plan @ np.array([n[1], -n[0]])
    s = (u - u.min()) / max(.01, np.ptp(u))
    if not front:
        s[d < 0] = 1 - s[d < 0]
    uv[selected, :, 0] = s[selected]
    uv[selected, :, 1] = ((y - y.min()) / max(.01, np.ptp(y)))[selected]


def fixture(kind, xyz, grade):
    flat = xyz.reshape(-1, 3)
    low, high = flat.min(0), flat.max(0)
    width, height, depth = high - low
    reach = math.hypot(width, depth)
    x, y, z = (low + high)*.5
    is_bridge = kind in ('small', 'express', 'access', 'foot', 'ramp', 'gallery')
    # Avoid the two street-furniture posts in the southern splitter island
    # that maps to an open lane in the game. The raised ramp still spans it.
    if kind in ('柱', '視線誘導標') and abs(x-229.8)<.6 and abs(z-166.2)<1:
        return
    if kind in ('gallery', 'express'):
        # The gallery gets a glass envelope. The Route 3 section is fitted
        # to the OSM axis so the actual player, road surface, piers and
        # traffic share one continuous elevation across survey sheets.
        return

    # Both ends of a joint get exactly the same datum. Rigid features
    # retain the orientation of the original survey in this local plane.
    pos = xyz.copy()
    if is_bridge or reach > 4:
        # Avoid deforming the steel deck where it crosses a kerb or ditch.
        if is_bridge:
            datum = {'foot': 53.14 if z<0 else 51.92, 'small': 51.2,
                     'access': 51.35, 'ramp': 51.49}[kind]
        else:
            datum = grade(pos[..., [0, 2]])
    else:
        datum = grade([x,z])
    pos[..., 1] += .36 - datum
    if not is_bridge and high[1]-low[1]>1.1 and foot_at_grade(pos):
        pos[..., 1] -= pos[..., 1].min() - .33
    if kind == 'ramp':
        # One lower retaining wall crosses the end of a turn lane in
        # a more recent road survey. Keep the elevated part and its piers.
        bottom = pos[..., 1].min(1)
        w = pos.mean(1)
        conflict = (bottom < 2.9) & (w[:,0]<284) & (w[:,0]>233)
        pos = pos[~conflict]

    if not len(pos):
        return
    normal = np.cross(pos[:,1]-pos[:,0], pos[:,2]-pos[:,0])
    normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True), 1e-10)
    ny = normal[:,1]
    level = pos[...,1].mean(1)
    role = np.full(len(pos), ZINC, dtype=np.uint8)
    uv = np.zeros((len(pos),3,2))
    lod = 2
    if is_bridge:
        lod = 0
        role[:] = STONE
        role[ny < -.7] = GRILLE
        role[ny > .68] = HIGHWAY if kind == 'ramp' else STAIRS
        edge = (np.abs(ny) < .35) & (level > 3)
        role[edge] = TEAL if kind == 'ramp' else SKYWAY
    elif kind == '交通信号機':
        lod = 1
        role[:] = SIGNAL
        if height < .62 and reach > .85:
            vertical_board(xyz, role, uv, normal, True, TRAFFIC)
        elif .55 < height < 1.2 and reach < .77:
            vertical_board(xyz, role, uv, normal, True, WALK)
    elif kind == '照明施設':
        lod = 1
        role[:] = RAIL
        if height < 1.3 and level.max()>3:
            face = (ny<-.56) & (level < pos[..., 1].mean()+.015)
            role[face] = LAMP
            role[(ny>.51)&(level>pos[...,1].mean())] = CHROME
    elif kind in ('案内標識','補助標識','規制標識','指示標識'):
        lod = 1
        role[:] = CHROME
        if kind == '案内標識' and reach>1.05:
            vertical_board(xyz,role,uv,normal,False,SIGN if height>.74 else GUIDE,True)
        elif kind == '規制標識':
            vertical_board(xyz,role,uv,normal,False,ROUND,True)
    elif kind == '停留所':
        lod = 1
        role[:] = IVORY
        if reach>.74 and height<.6:
            role[ny>.44]=CANOPY
            role[ny<-.57]=LAMP
            role[np.abs(ny)<.23]=TEAL
        elif height>1 and reach>.19:
            vertical_board(xyz,role,uv,normal,False,BUS,True)
        else:
            role[:]=TEAL
    elif kind == '地下出入口':
        lod = 1
        role[:] = CHROME
        role[(np.abs(ny)<.4)&(level>1)] = GLASS
        role[ny<-.68] = LAMP
    elif kind == '柵・壁':
        role[:] = ZINC if height>.7 else RAIL
        if height>.46 and reach>.32:
            role[:] = STONE if reach>1.5 and len(pos)<=12 else RAIL
        role[ny>.66] = CHROME
    elif kind == '看板（自立式）':
        role[:] = SILL
        lod = 1
        if height>.48 and reach>.28:
            vertical_board(xyz,role,uv,normal,False,ADVERT,True)
    elif kind == '立像':
        role[:] = RUST
    elif kind == '電話ボックス':
        role[:] = GLASS
    elif kind == '郵便ポスト':
        role[:] = POST
    elif kind == '電線共同溝':
        role[:] = GRILLE
    elif kind == '柱':
        lod = 1
        role[:] = RAIL
    # Cabinet doors, actual standalone light boxes and minor guide panels.
    # Project only the two broad faces. A narrow side remains painted steel.
    cabinet = ((kind in ('その他', '電線共同溝', '道路情報管理施設')
                and len(xyz) == 12 and height > .83 and reach > .9)
               or (kind == '柵・壁' and height > 1.5 and reach > 1.65 and len(xyz) == 28))
    if cabinet:
        lod = 1
        role[:] = GRILLE
        vertical_board(xyz,role,uv,normal,False,CABINET,True)
    elif kind == 'その他' and reach > .7 and height > 4 and len(xyz) == 376:
        lod = 1
        role[:] = SILL
        vertical_board(xyz,role,uv,normal,False,ADVERT,True)
    # A roofed metro entrance has an illuminated fascia along the street.
    # Keep louvres and railing faces below this height as modeled glass.
    if kind == '地下出入口' and reach > 10 and level.max() > 3.2:
        local = pos[..., [0, 2]]
        pts = local.reshape(-1, 2)
        axes = np.linalg.eigh(np.cov(pts.T))[1]
        length = local @ axes[:, 1]
        edge = normal[:, [0, 2]] @ axes[:, 0]
        mask = (level > 2.54) & (np.abs(edge) > .922)
        if mask.any():
            role[mask] = METRO
            u = (length - length.min()) / np.ptp(length)
            if np.linalg.det(axes) > 0:
                u = 1-u
            u[edge < 0] = 1-u[edge < 0]
            uv[mask,:,0] = u[mask]
            elevation = pos[mask,:,1]
            uv[mask,:,1] = (elevation - elevation.min()) / max(.05, np.ptp(elevation))
    # Choose artwork once per fitting, never per pixel or per triangle.
    if int(z * .056) % 2:
        role[role == ADVERT] = EXHIBIT
    if y - np.asarray(datum).mean() < 3.1:
        role[role == ROUND] = LIMIT
    if z>189 or z<-276:
        if not is_bridge:
            return
    return lod, pos, role, uv


def foot_at_grade(positions):
    return .06 < positions[...,1].min() < .65


def sites(path, furniture, trees, datum):
    """Plan coordinates for instanced branching trees and pavement glow.
    The trunk is usually off-centre under the pruned crown. Measure the
    root spread and trunk independently at the foot of each survey mesh.
    """
    crowns, pools = [], []
    for _, _, faces in trees:
        xyz = faces.reshape(-1, 3)
        lo, hi = xyz.min(0), xyz.max(0)
        lower = xyz[xyz[:, 1] < lo[1]+1.8, :][:, [0, 2]]
        x, z = (lower.max(0) + lower.min(0)) * .5
        if z > 189 or z < -276:
            continue
        reach = np.ptp(xyz[:, [0, 2]], axis=0)
        diameter = np.clip(np.mean(np.ptp(lower, axis=0)), .16, .69)
        crowns.append((x, z, hi[1]-lo[1], np.mean(reach)*.5, diameter))

    for kind, _, faces in furniture:
        if kind != '照明施設':
            continue
        box = fixture(kind, faces, datum)
        if box is None:
            continue
        _, pos, role, _ = box
        lamp = pos[role == LAMP].reshape(-1, 3)
        if not len(lamp):
            continue
        x, y, z = (lamp.min(0) + lamp.max(0)) * .5
        if all(math.hypot(x-a, z-b) > 2.8 for a, b, _ in pools):
            pools.append((x, z, y))

    words = [len(crowns), len(pools)]
    for row in crowns + pools:
        words.extend(round(v*100) for v in row)
    path.write_bytes(struct.pack(f'<{len(words)}h', *words))
    print('Instanced crowns', len(crowns), 'pools', len(pools))


def assemble(furn, bridges, datum):
    shells = [[], [], []]
    for kind, _, part in furn + bridges:
        if kind in PAINT or kind in ('点字ブロック', '側溝', 'マンホール'):
            continue
        result = fixture(kind, part, datum)
        if result:
            lod, xyz, role, uv = result
            # The chart has a 1 cm quantum. Keep the origin east of
            # the railway so the full expressway fits in a signed short.
            # Fine hardware in railings needs centimetre accuracy. Two
            # centimetres suffice on the rolled poles, signals and lamp shells.
            unit = 2 if kind in ('柱', '照明施設', '交通信号機') else 1
            points = np.rint((xyz - [193,0,0])*(100/unit))*unit
            assert np.abs(points).max()<32767
            norm = np.cross(points[:,1]-points[:,0],points[:,2]-points[:,0])
            keep = np.linalg.norm(norm,axis=1)>1
            arrays = [points, np.broadcast_to(role[:,None,None], (len(role),3,1)), np.rint(255*uv)]
            data = np.concatenate(arrays,axis=-1)[keep]
            shells[lod].append(data.astype('<i2'))
    return shells


def serialize(path, levels):
    lengths = [sum(map(len, meshes)) for meshes in levels]
    values = np.concatenate([m for meshes in levels for m in meshes])
    coords = values.reshape(-1, 6)
    unique, first, back = np.unique(coords, axis=0, return_index=True, return_inverse=True)
    # Retain spatial locality in both the GPU vertex cache and the stream.
    order = np.argsort(first)
    vertices = unique[order]
    indices = np.argsort(order)[back.ravel()]
    n = len(vertices)
    header = struct.pack('<4sI3I', b'MJI1', n, *lengths)
    assert vertices[:,3:].max()<=255 and vertices[:,3:].min()>=0
    data = b''.join([header, vertices[:,0:3].astype('<i2').tobytes(),
                     vertices[:,3:].astype('u1').tobytes(), bytes((-n)%4),
                     indices.astype('<u2' if n<65536 else '<u4').tobytes()])
    print('Roles', np.bincount(coords[::3,3]).tolist())
    print('Meiji-dori', lengths, n, 'vertices', len(data), 'bytes')
    packed = gzip.compress(data, compresslevel=9, mtime=0)
    path.write_bytes(packed)
    print('Compressed', len(packed))


def main(cache):
    furn, tran, trees, bridges = region(cache)
    roads(DATA / 'meiji-lanes.bin', ground(furn, tran))
    datum = road_datum(furn, tran)
    sites(DATA / 'meiji-sites.bin', furn, trees, datum)
    mesh = assemble(furn, bridges, datum)
    serialize(DATA / 'meiji.bin', mesh)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    main(parser.parse_args().cache)
