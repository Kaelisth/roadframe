"""Small, reproducible extracts of municipal open data for Roadframe.
Only geometry, floor counts, species groups and dimensions are retained.
Sources and licences are listed alongside the derived databases.
"""
from pathlib import Path
import json
import math
import struct
import subprocess
from urllib.parse import quote

import numpy as np
import shapely as sg
from shapely.geometry import shape

PARIS = 'https://opendata.paris.fr/api/explore/v2.1/catalog/datasets/'
SFO = 'https://data.sfgov.org/resource/tkzw-k3nq.json'
ARC = 2.2950, 48.8738
IRON = 2.2945, 48.85826


def get(cache, name, url):
    path = cache / (name + '.json')
    if not path.is_file():
        subprocess.run(['curl', '-fsSL', '--compressed', '--max-time', '65',
                        '--max-filesize', '20000000', '--retry', '2', '-o', str(path), url], check=True)
    sources = json.loads(path.read_text())
    if not isinstance(sources, list) or not sources:
        raise ValueError(f'Invalid response from {name}')
    return sources


def city(cache, name, dataset, metres, columns, centre=ARC, attr='geo_point_2d'):
    x, y = centre
    where = f"within_distance({attr}, geom'POINT ({x} {y})', {metres}m)"
    url = PARIS + dataset + '/exports/json?where=' + quote(where, safe='') + '&select=' + columns
    return get(cache, name, url)


class Chart:
    """The same Mercator chart and cos(anchor latitude) as LocalFrame."""
    def __init__(self, cache, key):
        data = json.loads((cache / (key+'-plan.json')).read_text())
        self.lon = data['lon']
        self.lat = data['lat']
        self.streets = [(width, sg.LineString(points)) for width, *points in data['streets'] if len(points) > 1]
        self.blocks = data['blocks']
        self.k = 6378137 * math.cos(math.radians(self.lat))
        self.y = math.asinh(math.tan(math.radians(self.lat)))

    def project(self, lon, lat):
        return (np.radians(lon-self.lon)*self.k, (self.y - np.arcsinh(np.tan(np.radians(lat))))*self.k)

    def local(self, feature):
        return sg.transform(shape(feature['geometry']), self.project, interleaved=False)

    def carriageways(self, radius, shoulder):
        expanded = []
        for width, line in self.streets:
            if line.distance(sg.Point(0, 0)) > radius+width:
                continue
            expanded.append(line.buffer(width/2+shoulder, quad_segs=5))
        return sg.union_all(expanded, grid_size=.02)


def pieces(obj, minimum):
    for part in sg.get_parts(obj):
        if part.geom_type == 'Polygon' and part.area >= minimum:
            yield part


def polygons(out, obj, minimum=.4):
    for poly in pieces(sg.set_precision(obj, .1), minimum):
        for i, ring in enumerate([poly.exterior, *poly.interiors]):
            points = list(ring.coords)[:-1]
            if len(points) < 3:
                continue
            out.append(-len(points) if i else len(points))
            out.extend(round(p*10) for v in points for p in v)
    out.append(0)


def save(name, values):
    path = Path('src/data') / (name + '.bin')
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_bytes(struct.pack(f'<{len(values)}h', *values))
    print(name, len(values)*2, 'bytes')


def streets(cache):
    chart = Chart(cache, 'paris')
    origin = sg.Point(3, 2)

    def plan(name, suffix, scope=540):
        data = city(cache, name, 'plan-de-voirie-'+suffix, scope, 'lib_level,lib_classe,geo_shape')
        shapes = [chart.local(f['geo_shape']).buffer(0) for f in data if f['geo_shape']]
        return sg.union_all(shapes, grid_size=.02).buffer(.09, quad_segs=2).buffer(-.09, quad_segs=2)

    def trim(obj):
        return sg.set_precision(obj.simplify(.17), .1)
    # The municipal map includes a stairwell drawn across a tunnel. It
    # must never cut across the driving plane or the ceremonial paving.
    boundary = origin.buffer(251, quad_segs=40)
    drive = plan('parisStreets', 'chaussees').intersection(boundary)
    drive = trim(drive.union(origin.buffer(84, quad_segs=56)))
    official = plan('parisSidewalks', 'trottoirs-emprises')
    roadspace = chart.carriageways(265, .58)
    walk = official.intersection(boundary).difference(origin.buffer(82, quad_segs=54))
    walk = trim(walk.difference(roadspace).difference(drive))
    trim_edge = walk.intersection(sg.union_all([drive, roadspace]).buffer(.39, quad_segs=2))
    trim_edge = trim(trim_edge)
    crossings = plan('parisZebras', 'passages-pietons', 364)
    crossings = trim(crossings.intersection(drive).intersection(origin.buffer(228)).difference(origin.buffer(86)))
    data = []
    for layer in [drive, walk, trim_edge, crossings]:
        polygons(data, layer, .33)
        print(round(layer.area), 'm²')
    save('etoile', data)


def volumes(cache):
    chart = Chart(cache, 'paris')
    key = 'parisVolumes'
    records = city(cache, key, 'volumesbatisparis', 455,
                   'objectid,geom,nb_pl,h_et_max,b_rdc,c_nat_b,m2', attr='geom_x_y')
    data, count, raised = [], 0, 0
    for rec in sorted(records, key=lambda f: f['objectid']):
        if rec['c_nat_b'] != 'V' or not rec['geom'] or not rec['b_rdc']:
            continue
        g = chart.local(rec['geom']).buffer(0)
        if g.is_empty or not 84 < g.centroid.distance(sg.Point(0, 0)) < 363:
            continue
        # nb_pl includes the ground floor. An eave height in metres is an
        # interpretation of these floor counts, never a surveyed roof pitch.
        floors = min(19, max(1, rec['nb_pl'] or 1, (rec['h_et_max'] or 0)+1))
        for p in pieces(sg.set_precision(g.simplify(.19), .1), 15):
            top = round(38 + 32.5*(floors-1))
            crown = sg.Polygon()
            if 3 <= floors <= 10 and p.area > 51:
                crown = p.buffer(-1.53, join_style='mitre', mitre_limit=2).simplify(.19)
                crown = sg.set_precision(crown, .1)
                if crown.area < 12:
                    crown = sg.Polygon()
                else:
                    raised += 1
            data.append(top)
            polygons(data, p)
            # Upper flat and sloping surfaces share their edge coordinates.
            polygons(data, crown)
            count += 1
    if count < 300 or raised < 220:
        raise ValueError('Unexpectedly few usable volumes')
    save('paris', data)
    print(count, 'ground sections,', raised, 'recessed crowns')


def woodland(cache, key):
    chart = Chart(cache, key)
    fields = 'idbase,geo_point_2d,genre,hauteurenm,circonferenceencm'
    if key == 'san-francisco':
        where = 'latitude between 37.785 and 37.798 and longitude between -122.409 and -122.393'
        url = SFO+'?$limit=5000&$select=treeid,species,mapdbh,latitude,longitude&$where='+quote(where, safe='')
        trees = get(cache, 'sfTrees', url)
        if len(trees) == 5000:
            raise ValueError('Increase inventory page size')
    elif key == 'paris':
        trees = city(cache, 'arc', 'les-arbres', 450, fields)
    else:
        trees = city(cache, 'treeEiffel', 'les-arbres', 637, fields, IRON)
    solid = []
    for shell, *holes in chart.blocks:
        if len(shell) < 3 or not all(len(h) > 2 for h in holes):
            continue
        poly = sg.Polygon(shell, holes).buffer(0)
        if not poly.is_empty and poly.distance(sg.Point(0, 0)) < 945:
            solid.append(poly)
    index = sg.STRtree(solid)
    space = chart.carriageways(950, .72)
    sg.prepare(space)
    values, totals, occupied = [], [0]*7, set()
    for t in sorted(trees, key=lambda e: int(e.get('idbase') or e['treeid'])):
        if key == 'san-francisco':
            name = (t.get('species') or '').strip().split(' ')[0]
            if name in {'Tree', 'Empty', 'Removal', 'Vacant', ''}:
                continue
            x, z = chart.project(float(t['longitude']), float(t['latitude']))
            diameter = float(t.get('mapdbh') or 7)*.0254
            height = min(19, 2.55+13*max(.08, diameter)**.55)
        else:
            pos = t['geo_point_2d']
            if not pos:
                continue
            x, z = chart.project(pos['lon'], pos['lat'])
            name = t.get('genre') or ''
            diameter = (t.get('circonferenceencm') or 64) / (100*math.pi)
            height = t.get('hauteurenm') or 5.1
        if math.hypot(x, z) > (934 if key == 'eiffel' else 490 if key == 'san-francisco' else 448):
            continue
        if key == 'paris' and math.hypot(x-3, z-2) < 84:
            continue
        p = sg.Point(round(x, 1), round(z, 1))
        if sg.contains(space, p) or len(index.query(p, predicate='dwithin', distance=1.06)):
            continue
        cell = round(x/1.2), round(z/1.2)
        if cell in occupied:
            continue
        occupied.add(cell)
        family = (1 if name == 'Platanus' else 2 if name in {'Tilia', 'Aesculus', 'Ficus'} else
                  3 if name in {'Taxus','Cedrus','Pinus','Cupressus'} else 4 if name in {'Prunus','Pyrus','Magnolia'} else
                  5 if name in {'Ginkgo', 'Populus', 'Ulmus'} else 6 if name in {'Phoenix', 'Washingtonia'} else 0)
        totals[family] += 1
        values.extend([round(p.x*10), round(p.y*10), min(324, max(36, round(height*10))),
                       min(1230, max(84, round(diameter*1000))), family])
    save('atlas/canopy/'+key, values)
    print(key, len(values)//5, 'trees by form', totals)


def lighting(cache, key):
    chart = Chart(cache, key)
    source = 'eclairage-public'
    fields = ('cod_ouvrag,foyer,lib_ouvrag,geo_point_2d,support_hauteur,support_famille,'
              'support_libelle,luminaire_libelle,lampe_temperature_couleur,crosse_libelle,lampe_puissance')
    arc = key == 'paris'
    recs = (city(cache, 'arcLighting', source, 406, fields) if arc else
            city(cache, 'ironLighting', source, 551, fields, IRON))
    attached = {}
    for rec in recs:
        if rec['lib_ouvrag'] == 'Candélabre' and rec['geo_point_2d']:
            attached.setdefault(rec['cod_ouvrag'], []).append(rec)
    space = chart.carriageways(885, .29)
    sg.prepare(space)
    roads = sg.STRtree([line for _, line in chart.streets])
    blocks = sg.STRtree([sg.Polygon(shell, holes).buffer(0) for shell, *holes in chart.blocks
                        if len(shell) > 2 and all(len(h) > 2 for h in holes)])
    def meters(rec):
        h = rec['support_hauteur']
        return 0 if h in ('None', '', None) else float(h)

    positions = []
    counts = [0]*5
    for code, bulbs in sorted(attached.items()):
        rec = max(sorted(bulbs, key=lambda t: t['foyer']), key=meters)
        pos = rec['geo_point_2d']
        x, z = chart.project(pos['lon'], pos['lat'])
        p = sg.Point(round(x, 1), round(z, 1))
        if sg.contains(space, p) or len(blocks.query(p, predicate='dwithin', distance=.38)):
            continue
        if not arc and math.hypot(x, z) < 116:
            # Pont d'Iéna carries a dedicated historic lantern model.
            continue
        h = meters(rec)
        if not 2.9 < h < 18:
            h = 4.15 if rec['support_famille'] == 'Candélabre de style' else 6.3
        temp = rec['lampe_temperature_couleur']
        k = 2700 if temp in (None, 'None', '') else min(5700, max(1700, float(temp)))
        street = chart.streets[roads.nearest(p)][1]
        foot = street.interpolate(street.project(p))
        yaw = math.atan2(foot.x-p.x, foot.y-p.y)
        kind = (4 if len(bulbs) >= 4 else 3 if len(bulbs) >= 2 else
                1 if rec['support_famille'] == 'Candélabre de style' else 2)
        counts[kind] += 1
        positions.extend([round(x*10), round(z*10), round(h*10), round(yaw*1e4), round(k/10), kind])
    save('atlas/lanterns/'+key, positions)
    print(key, len(positions)//6, 'poles by type', counts)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('type', choices=['streets', 'buildings', 'trees', 'lights'])
    args = parser.parse_args()
    if args.type == 'streets':
        streets(args.cache)
    elif args.type == 'buildings':
        volumes(args.cache)
    elif args.type == 'lights':
        for name in ['paris', 'eiffel']:
            lighting(args.cache, name)
    else:
        for name in ['san-francisco', 'paris', 'eiffel']:
            woodland(args.cache, name)
