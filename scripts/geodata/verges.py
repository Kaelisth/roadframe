"""Detailed, non-navigable roads, footways and lay-bys. A separate
paving mesh is clipped to the exact triangles of the terrain on disk.
No inferred road class is admitted into the driving graph."""
from pathlib import Path
import argparse
import gzip
import struct

import numpy as np
import shapely as sp
from scipy.spatial import cKDTree

from atlantic import assets, Atlantic, DEST, objects


def hardstandings(geo):
    pedestrians = []
    drives = []
    roads = []
    lots = []
    polygon = []
    def trace(shape):
        p = sp.get_coordinates(shape)
        x, z = geo.to_local(*p.T)
        return np.c_[x, z]
    for row in objects(geo.folder, "roads-local.json"):
        ref = row.get("vegsystemreferanse", {})
        category = ref.get("vegsystem", {}).get("vegkategori")
        if not category or row["detaljnivå"] == "Vegtrase":
            continue
        pts = trace(sp.from_wkt(row["geometri"]["wkt"]))
        s = ref.get("strekning", {})
        if ref.get("kortform", "").startswith("FV64 S13D1 m") and "sideanlegg" not in ref:
            if s.get("til_meter", 0) < 8220:
                continue
            if s.get("fra_meter", 0) < 8220:
                # Stitch the last 3 metres into the traffic splitter.
                p = geo.measure(np.array([8219.5]))[0, :2]
                pts = np.array([p, pts[-1 if s["retning"] == "MED" else 0]])
        line = sp.LineString(pts)
        if row["typeVeg"] in ("Fortau", "Gang- og sykkelveg"):
            pedestrians.append(line.buffer(1.22, quad_segs=3))
        elif category == "P":
            drives.append(line.buffer(1.673, quad_segs=3))
        else:
            d = 1.984 if row["typeVeg"] == "Kanalisert veg" else 3.23 if category == "F" else 2.2
            roads.append(line.buffer(d, quad_segs=3))
    for kind in (43, 47):
        for ref, tags, row in assets(geo.folder, kind):
            m = sp.from_wkt(row["geometri"]["wkt"])
            if m.geom_type != "Polygon":
                continue
            shape = sp.Polygon(trace(m)).buffer(0)
            if kind == 43:
                polygon.append((ref["meter"], shape))
            lots.append(shape)
    return [sp.union_all(f).simplify(.065) for f in (roads, drives, pedestrians, lots)], polygon


def open_space(geo):
    areas, _ = hardstandings(geo)
    surface = sp.union_all(areas).buffer(.626)
    paths = [sp.LineString(np.c_[*geo.to_local(*m.T)]).buffer(1.55) for _, m in geo.walks]
    return sp.union_all([surface, *paths])


def paving(folder):
    from heath import heights
    geo = Atlantic(folder)
    terrain = heights()
    patches, _ = hardstandings(geo)
    sq = geo.measure(np.arange(0, 8221, 5))[:, :2]
    search = cKDTree(sq)
    xyz = terrain.tri.points / 32
    d = search.query(xyz)[0]
    tris = terrain.tri.simplices
    nearby = (d[tris].min(axis=1)<458) & (d[tris].max(axis=1)<639)
    faces = sp.polygons(xyz[tris[nearby]])
    tree = sp.STRtree(faces)
    print("terrain faces", len(faces))
    pieces = []
    for i, surface in enumerate(patches):
        parts = sp.get_parts(sp.make_valid(surface))
        idx, f = tree.query(parts, predicate="intersects")
        cut = sp.intersection(parts[idx], faces[f])
        tri = sp.get_parts(sp.constrained_delaunay_triangles(cut))
        pts = sp.get_coordinates(tri).reshape(-1, 4, 2)[:, :3, :]
        use = np.rint(pts*32).astype("i4")
        # Winding is inverted when the second planar coord becomes Z.
        a, b = np.moveaxis(use[:, 1:]-use[:, 0:1], 1, 0)
        normal = a[:, 1]*b[:, 0]-a[:, 0]*b[:, 1]
        use[normal < 0] = use[normal < 0, ::-1]
        use = use[normal != 0]
        unique, ix = np.unique(use.reshape((-1, 2)), axis=0, return_inverse=True)
        y = terrain(*unique.T)
        index = ix.reshape((-1, 3))
        index = index[np.min(y[index], axis=1) > .055]
        xyz = np.c_[unique, np.rint(y*64)].astype("<i4")
        payload = np.diff(xyz.T, axis=1, prepend=0).astype("<i4").tobytes()
        data = struct.pack("<II", len(unique), len(index)) + payload + index.astype("<u4").tobytes()
        pieces.append(data)
        print(i, len(unique), len(index))
    packed = gzip.compress(b"".join(pieces), compresslevel=9, mtime=0)
    print("paving", len(packed))
    (DEST/"paving.bin").write_bytes(packed)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("cache", type=Path)
    paving(cli.parse_args().cache)
