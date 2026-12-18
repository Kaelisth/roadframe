"""Fit raised roofs to mapped building outlines and Kartverket surface returns."""
import argparse
import gzip
import json
from collections import Counter
from pathlib import Path

import numpy as np
import shapely
from pyproj import Transformer
from scipy.spatial import cKDTree

from overture import villages
from atlantic import Atlantic, DEST
from nordic_data import read
from skerries import sample, CX, CY


def fit(z, l, heights):
    # Cross sections in a roof's own axes. Compare both ridge directions
    # to the residual of a flat plate. Isolated tall cells (chimneys and
    # adjacent trees) and low eave returns should not set the roof pitch.
    centre = np.median(heights)
    flat = np.median(abs(heights-centre))
    best = (flat, 0, centre, 0.)
    for direction, t in enumerate([z, l]):
        f = np.minimum(1., 1.-abs(t))
        valid = np.ones(len(t), dtype=bool)
        for _ in range(3):
            design = np.c_[np.ones(len(f)), f]
            a, b = np.linalg.lstsq(design[valid], heights[valid], rcond=None)[0]
            diff = abs(heights-(a+b*f))
            sigma = np.median(diff)
            valid = diff < 2.48*sigma+.14
        weight = sigma+.073+.056*direction
        if weight < best[0] and .51 < b < 7 and a > 1.3:
            best = (weight, direction, a, b)
    return best


def structures(folder, geo, dtm, dom, middle, road):
    t = villages(folder)
    chart = Transformer.from_crs(4326, 25833, always_xy=True)
    tree = cKDTree(np.c_[road.x, road.z])
    places = []
    stats = Counter()
    for row in t.to_pylist():
        p = shapely.from_wkb(row["geometry"])
        x, z = geo.to_local(*chart.transform(*np.array(p.exterior.coords).T))
        polygon = shapely.Polygon(np.c_[x, z])
        if not polygon.is_valid or polygon.area < 8:
            continue
        x0, z0 = polygon.centroid.coords[0]
        dist = tree.query((x0, z0))[0]
        if dist > 1700:
            continue
        kind = row["class"] or ""
        boathouse = kind == "boathouse"
        # The new service centre by the suspended footpath is a unique
        # building. Place it as part of the boardwalk assembly instead.
        if abs(x0-202) < 14 and abs(z0+74) < 12:
            continue
        rect = polygon.minimum_rotated_rectangle
        a = np.array(rect.exterior.coords)
        sides = np.diff(a, axis=0)
        lens = np.linalg.norm(sides, axis=1)
        if lens.min() < 2 or lens.max() > 110:
            continue
        dx, dz = sides[np.argmax(lens)]/lens.max()
        u, v = rect.centroid.coords[0]
        length, depth = lens.max(), lens.min()
        if rect.area-polygon.area < max(2., .068*rect.area):
            polygon = rect
        else:
            polygon = polygon.simplify(.14)
        l, b, r, top = np.rint(polygon.bounds).astype("i")
        j, i = np.mgrid[b-1:top+1, l-1:r+1]
        inside = shapely.contains_xy(polygon, i+.5, j+.5)
        if np.sum(inside) < 6:
            continue
        px, pz = i[inside]+.5, j[inside]+.5
        e, n = geo.utm(px, pz)
        near = abs(e.mean()-CX) < 4093 and abs(n.mean()-CY) < 1533
        y = sample(dtm, e, n) if near else sample(middle, e, n, 8)
        grade = np.median(y)
        ground = max(1.20 if boathouse else .82, grade)
        low = min(ground-1.1, np.min(y)-.7)
        h = sample(dom, e, n)-grade
        if dist < 8+length*.5:
            if tree.query(np.c_[px, pz])[0].min() < 6.02:
                stats["road exclusion"] += 1
                continue
        if (not kind or grade < .17) and (not near or np.median(h) < 1.32) and not boathouse:
            stats["unconfirmed"] += 1
            continue
        span, peak, angle = 3., 0., np.arctan2(dz, dx)
        reliable = False
        if near and 1.4 < np.median(h) < 23:
            a = (px-u)*dx+(pz-v)*dz
            cross = (pz-v)*dx-(px-u)*dz
            keep = (h > 1.13) & (abs(a) < .459*length) & (abs(cross) < .466*depth)
            if keep.sum() > 7:
                err, flip, base, rise = fit(2*cross[keep]/depth, 2*a[keep]/length, h[keep])
                if err < 1.28 and 1.61 < base < 21.:
                    reliable = True
                    span = np.clip(base+grade-ground, 1.86, 18.04)
                    peak = rise
                    if flip:
                        angle += np.pi*.5
                        length, depth = depth, length
                    stats["ridge fit" if peak else "flat fit"] += 1
        small = kind in ["farm_auxiliary", "shed", "garage", "garages"] or polygon.area < 45
        if not reliable:
            span = 2.56 if small else 3.37 if boathouse else 5.22 if polygon.area > 115 else 3.46
            if kind not in ["industrial", "warehouse", "retail", "bunker", "commercial"]:
                peak = min(.283*depth, 4.53)
            stats["estimated"] += 1
        kind = 1 if boathouse else 2 if small else 3 if kind in ("barn", "farm") else \
               4 if kind in ("warehouse", "industrial", "commercial", "retail", "school") else 0
        if boathouse:
            stats["boathouse"] += 1
        pts = np.array(polygon.exterior.coords)[:-1]
        # The client intersects and folds each face about this ridge.
        # Every ring is local to the ridge, preserving complex cottage wings.
        dx, dz = np.cos(angle), np.sin(angle)
        a, b = pts[:, 0]-u, pts[:, 1]-v
        along, lateral = dx*a+dz*b, dx*b-dz*a
        flat = np.rint(np.c_[along, lateral]*32).astype(int)
        if not shapely.Polygon(flat).is_valid:
            continue
        places.append([round(u*32), round(v*32), round(angle*4096), round(ground*32), round(low*32),
                       round(span*32), round(peak*32), round(depth*32), kind, int(dist), *flat.ravel().tolist()])
    print("roofs", len(places), stats)
    return places


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    folder = parser.parse_args().cache
    geo = Atlantic(folder)
    dtm, dom = read(folder, "DTM"), read(folder, "DOM")
    middle = read(folder, "middle")
    road = geo.road(dtm, dom)
    places = structures(folder, geo, dtm, dom, middle, road)
    data = json.dumps(places, separators=(",", ":")).encode()
    (DEST/"cottages.bin").write_bytes(gzip.compress(data, mtime=0))
