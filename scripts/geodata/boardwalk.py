"""Join the two NVDB trailhead returns and reconstruct an accessible
vertical profile using the ground TIN, surface heights and deck spans.
Parking bay locations and picnic table furniture are visual estimates.
"""
from pathlib import Path
import argparse
import json
import struct

import numpy as np
from scipy.ndimage import gaussian_filter1d, maximum_filter1d
from scipy.interpolate import CubicSpline

from atlantic import Atlantic, DEST, assets
from skerries import sample
from heath import heights
from nordic_data import read
from verges import hardstandings


def path(geo, terrain, dom, trace, loop):
    x, z = geo.to_local(*trace.T)
    p = np.c_[x, z]
    if loop:
        p = np.vstack([p, p[0]])
    r = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    # Use a regular arclength step on the C2 line. Each pair of spans
    # shares its deck centre and normal. The southern return includes
    # the section of path which runs over the green roof.
    line = CubicSpline(r, p, bc_type="periodic" if loop else "natural")
    param = np.linspace(0, r[-1], int(r[-1]*3))
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line(param), axis=0), axis=1))]
    count = int(np.ceil(length[-1]/1.498))
    s = np.linspace(0, length[-1], count+1)
    if loop:
        s = s[:-1]
    t = np.interp(s, length, param)
    x, z = line(t).T
    dx, dz = line(t, 1).T
    norm = np.hypot(dx, dz)
    side = np.linspace(-1., 1., 7)[:, None] * (.915 if loop else .594)
    u, v = x-side*dz/norm, z+side*dx/norm
    y = terrain(u*32, v*32)
    e, n = geo.utm(u.ravel(), v.ravel())
    surface = sample(dom, e, n).reshape(u.shape)
    mode = "wrap" if loop else "nearest"
    bare = y.max(axis=0)
    low = np.maximum(y.min(axis=0), -1.1)
    clearance = bare+.196
    estimated = np.median(surface, axis=0)
    # Tops of exterior handrails appear as narrow, sharp high returns.
    # The centre track is a better constraint than an unfiltered maximum.
    desired = np.maximum(estimated, clearance)
    if loop:
        desired = np.where((s>618)&(s<653), np.maximum(9.867, desired), desired)
        desired = np.maximum(desired, 5.514)
    else:
        desired = np.maximum(desired, 2.375)
    y = gaussian_filter1d(desired, 1.64, mode=mode)
    y = np.maximum(y, clearance)
    max_grade = .089
    for i in range(44):
        y = np.maximum(y, maximum_filter1d(y, 3, mode=mode)-max_grade*(s[1]-s[0]))
    y = gaussian_filter1d(y, 1.12, mode=mode)+.121
    if loop:
        p = np.stack([x, z, y], axis=1)
        assert (np.linalg.norm(np.roll(p, 1, axis=0)-p, axis=1)<1.56).all()
        assert (y-bare > .081).all()
    print("walk", round(length[-1], 2), len(y), "grade", np.max(abs(np.diff(y)/(s[1]-s[0]))),
          "clearance", np.round(np.percentile(y-bare,[0,50,100]), 2))
    if loop:
        print("return", np.round(np.c_[s,x,z,y,bare][s>606][::5],2))
    values = np.rint(np.c_[x, z, y, low]*[500,500,1000,1000]).astype("<i4")
    return struct.pack("<I", len(values)) + values.tobytes()


def bays(geo, terrain):
    from shapely import Point
    _, areas = hardstandings(geo)
    stalls = []
    for station, lot in areas:
        if not 4251 < station < 4252:
            continue
        # Service-front loading area kept free. Sample short parking
        # banks along the curving road side, at least 6 m from the
        # path and roof. Store four pavement contacts for every bay.
        right = lot.buffer(.24)
        for origin, angle, n in [((173.,-44.43),.399,8), ((196.,-51.3),.414,6),
                                 ((215.,-60.),.391,8), ((236.,-68.42),.267,9),
                                 ((260.,-75.63),.311,7)]:
            tx, tz = np.cos(angle), -np.sin(angle)
            for i in range(n):
                x, z = origin[0]+2.754*i*tx, origin[1]+2.754*i*tz
                u, v = np.array([[x-a*tx+b*tz, z-a*tz-b*tx]
                                  for a in (-1.37, 1.37) for b in (-2.44, 2.44)]).T
                if not all(right.contains(Point(a,b)) for a,b in zip(u,v)):
                    continue
                h = terrain(u*32, v*32).reshape((2,2))
                y = terrain(x*32,z*32)
                diff = np.ptp(h)
                if diff>.4 or abs(h.mean()-y)>.12:
                    continue
                slope = (h[:,1]-h[:,0]).mean()/4.88
                bank = (h[0,:]-h[1,:]).mean()/2.74
                stalls.append([round(x,3),round(z,3),round(float(y)+.066,3),angle,
                               round(float(slope),4),round(float(bank),4)])
    # Use the actual location and height of the two pairs of information boards.
    signs = []
    for v, tags, item in assets(geo.folder, 623):
        if v["meter"]<4060 or v["meter"]>4334:
            continue
        from shapely import from_wkt
        e,n,z = from_wkt(item["geometri"]["wkt"]).coords[0]
        x, south = geo.to_local(e,n)
        signs.append([round(x,3),round(south,3),round(float(terrain(x*32,south*32)),3)])
    print(len(stalls),"bays",stalls[:2],"signs",signs)
    (DEST/"lookout.json").write_text(json.dumps({"bays":stalls, "boards":signs},separators=(",",":"))+"\n")


def generate(folder):
    terrain = heights()
    geo = Atlantic(folder)
    dom = read(folder, "DOM")
    bays(geo, terrain)
    walks = sorted(geo.walks, key=lambda p:-len(p[1]))
    deck = b"".join(path(geo, terrain, dom, p, i == 0) for i, (_, p) in enumerate(walks))
    (DEST/"walks.bin").write_bytes(deck)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("cache", type=Path)
    generate(cli.parse_args().cache)
