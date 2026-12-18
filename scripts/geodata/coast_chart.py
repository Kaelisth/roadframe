"""Chart the islands, rest stops and walkable deck at the same z15 origin
and quantization as TileData.plan. The separate ODbL building layer can be
regenerated or omitted without modifying the DTM + NVDB chart."""
import argparse
import json
from pathlib import Path
import gzip

import numpy as np
from rasterio import features, Affine
from scipy.ndimage import binary_closing, binary_opening
import shapely as sp
from shapely.geometry import shape

from atlantic import Atlantic, assets, DEST
from nordic_data import read, CX, CY
from skerries import sample
from verges import hardstandings


def islands(geo, bounds):
    left, top, right, bottom = bounds
    dtm, mid = read(geo.folder, "DTM"), read(geo.folder, "middle")
    rows = []
    for z in range(top, bottom, 240):
        xz = np.mgrid[z+1:min(z+240, bottom):2, left+1:right:2]
        e, n = geo.utm(*xz[::-1])
        high = (abs(e-CX) < 4096) & (abs(n-CY) < 1536)
        height = sample(mid, e, n, 8, 0)
        height[high] = sample(dtm, e[high], n[high], 1, 0)
        rows.append(height > .046)
    land = binary_closing(binary_opening(np.vstack(rows))).astype("u1")
    shore = []
    for geom, _ in features.shapes(land, mask=land, transform=Affine(2, 0, left, 0, 2, top)):
        p = shape(geom)
        if p.area > 55:
            shore.append(sp.make_valid(p).simplify(1.62))
    return sp.union_all(shore)


def cabins():
    buildings = []
    records = json.loads(gzip.decompress((DEST/"cottages.bin").read_bytes()))
    for x, z, yaw, *row in records:
        a = np.array(row[7:]).reshape((-1, 2))/32
        c, s = np.cos(yaw/4096), np.sin(yaw/4096)
        buildings.append(sp.Polygon(a@np.array([[c, s], [-s, c]]) + [x/32, z/32]))
    return sp.STRtree(buildings)


def waypoints(geo):
    for ref, tags, row in assets(geo.folder, 39):
        feature = sp.from_wkt(row["geometri"]["wkt"])
        p = feature.centroid
        yield (*geo.to_local(p.x, p.y), tags["Navn"], "parking")
    for bridge in geo.spans:
        p = geo.measure(np.array([.5*(bridge["start"]+bridge["end"])]))[0]
        yield *p[:2], bridge["name"], "culture"


def walks():
    buf = np.frombuffer((DEST/"walks.bin").read_bytes(), "<i4")
    paths = []
    while buf.size:
        stop = 4*buf[0]+1
        path = buf[1:stop].reshape(-1, 4)[:, :2]/500
        if not paths:
            start = path[0]
            path = np.vstack([path, path[0]])
        paths.append(sp.LineString(path).simplify(.38).buffer(1.68, quad_segs=2))
        buf = buf[stop:]
    return sp.union_all(paths), start


def polygon(out, geometry, tag, nw, unit):
    if geometry.is_empty or geometry.area < 1.1:
        return
    if geometry.geom_type != "Polygon":
        for sub in geometry.geoms:
            polygon(out, sub, tag, nw, unit)
        return

    def add(ring, winding):
        xy = np.rint((sp.get_coordinates(ring)[:-1]-nw)*unit).astype(int)
        assert len(xy) < 32000 and np.abs(xy).max() < 32000
        out.extend([len(xy)*winding, tag, *xy.ravel().tolist()])

    add(geometry.exterior, 1)
    for hole in geometry.interiors:
        add(hole, -1)


def generate(folder):
    geo = Atlantic(folder)
    # Cover every 3 x 3 window plus a one-tile look-ahead.
    half = np.pi*6378137
    span = half*2/(1 << 15)
    size = geo.unit*span
    corner = np.array([geo.merc_x+half, half-geo.merc_y])*geo.unit
    xy = geo.measure(np.arange(0, 8221, 2))[:, :2]
    active = np.unique(np.floor((xy+corner)/size).astype(int), axis=0)
    ids = np.unique((active[:, None, :]+np.mgrid[-2:3, -2:3].reshape(2, -1).T).reshape(-1, 2), axis=0)
    lo = np.floor(ids.min(axis=0)*size-corner).astype(int)-80
    hi = np.ceil((ids.max(axis=0)+1)*size-corner).astype(int)+80
    shore = islands(geo, (*lo, *hi))
    park, trailhead = walks()
    pois = [(*trailhead, "Eldhusøya · Svevestien", "park"), *waypoints(geo)]
    lots = hardstandings(geo)[0][-1].simplify(.6)
    houses = cabins()
    base, roofs = {}, {}
    for tile in ids:
        x, y = tile
        name = f"{x}/{y}"
        nw = tile*size-corner
        unit = 8/(geo.unit*np.cosh((half-span*(y+.5))/6378137))
        # The overlap hides subpixel seams when rotating the radar.
        clip = sp.box(*(nw-1.8), *(nw+size+1.8))
        plan, cottages = [], []
        polygon(plan, clip.difference(shore), -1, nw, unit)
        polygon(plan, clip.intersection(lots), -4, nw, unit)
        polygon(plan, clip.intersection(park), -3, nw, unit)
        for index in np.sort(houses.query(clip)):
            polygon(cottages, clip.intersection(houses.geometries[index]), 5, nw, unit)
        pins = []
        for a, b, title, kind in pois:
            coords = [a, b]-nw
            if (coords >= 0).all() and (coords < size).all():
                u, v = coords*unit/8
                pins.append(dict(x=round(u, 2), z=round(v, 2), name=title, kind=kind))
        if pins or plan:
            base[name] = [plan, pins]
        if cottages:
            roofs[name] = cottages
    for name, data in [("soundings", base), ("villages", roofs)]:
        binary = json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode()
        packed = gzip.compress(binary, compresslevel=9, mtime=0)
        print(name, len(data), len(binary), len(packed))
        (DEST/f"{name}.bin").write_bytes(packed)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("cache", type=Path)
    generate(cli.parse_args().cache)
