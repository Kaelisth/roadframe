"""Reconstruct the plant layer and low-water armour separately from the
ground TIN. Every recorded base is fitted to its actual render triangle."""
import argparse
import gzip
import struct
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage as nd
from scipy.spatial import cKDTree, Delaunay
from scipy.interpolate import LinearNDInterpolator

from atlantic import Atlantic, DEST
from nordic_data import WEST, SOUTH, read
from skerries import sample, ramp, colour


def heights():
    pack = gzip.decompress((DEST/"hustadvika.bin").read_bytes())
    _, n, _ = struct.unpack_from("<III", pack)
    data = np.frombuffer(pack, "<i4", count=n*3, offset=12)
    x, z, y = data.reshape((3, n)).cumsum(axis=1)
    # Triangulate the identical quantised vertices in their original
    # order. Share the submergence adjustment with the coastal shader.
    mesh = Delaunay(np.c_[x, z].astype("f8"))
    return LinearNDInterpolator(mesh, np.where(y > 0, y, y*2.48)/64.)


def buildings():
    import json
    records = json.loads(gzip.decompress((DEST/"cottages.bin").read_bytes()))
    pieces = []
    for x, z, t, *row in records:
        a = np.array(row[7:]).reshape((-1, 2))/32
        dx, dz = np.cos(t/4096), np.sin(t/4096)
        ring = a@np.array([[dx, dz], [-dz, dx]]) + [x/32, z/32]
        pieces.append(shapely.Polygon(ring).buffer(1.28))
    return shapely.STRtree(pieces)


def cover(bands, e, n):
    r, ir = sample(bands[0], e, n, 10), sample(bands[3], e, n, 10)
    return ramp((ir-r)/(ir+r+1), .17, .86)*ramp(ir, 307, 1260)


def grow(folder):
    rng = np.random.default_rng(640701)
    geo = Atlantic(folder)
    dtm, dom = read(folder, "DTM"), read(folder, "DOM")
    road = geo.road(dtm, dom)
    path = cKDTree(np.c_[road.x, road.z])
    from verges import open_space
    keep_clear = open_space(geo)
    shapely.prepare(keep_clear)
    habitat = buildings()
    bands = colour(folder)
    render = heights()
    print("site")
    def land(e, n):
        x, z = geo.to_local(e, n)
        x, z = np.round(x*8)/8, np.round(z*8)/8
        y = render(x*32, z*32)
        d, k = path.query(np.c_[x, z])
        grass = cover(bands, e, n)
        return x, z, y, d, grass
    def outside(x, z):
        points = shapely.points(x, z)
        query = habitat.query(points, predicate="within")
        keep = np.ones(len(x), bool)
        keep[query[0]] = False
        return keep & ~shapely.contains_xy(keep_clear, x, z)
    result = []
    def populate(kind, x, z, y, radius, axis):
        ok = np.isfinite(y) & (abs(x)<4080) & (radius > .03)
        stamps = np.c_[x[ok]*8, z[ok]*8, y[ok]*128, radius[ok]*256, axis[ok]*4096]
        assert np.max(abs(stamps), initial=0) < 32767
        print(kind, len(stamps))
        result.append(np.rint(stamps).astype("<i2"))

    # Suppress conductors, crossing decks and bright returns on roofs.
    # Cluster apexes of the measured canopy, retaining height differences
    # between birch scrub, garden trees and mature shelter belts.
    delta = np.maximum(0, dom-dtm)
    w = nd.gaussian_filter(np.minimum(delta, 23.), .78)
    mask = (w == nd.maximum_filter(w, 6)) & (w > 1.22) & (dtm > .81)
    j, i = np.nonzero(mask)
    e, n = WEST+i+.5, SOUTH+j+.5
    x, z, y, d, green = land(e, n)
    h = np.minimum(delta[j, i], 23.)
    canopy = nd.gaussian_filter((delta>1.2).astype("f4"), 2.4)[j, i]
    keep = (d>6.2) & (green>.35) & (d<935) & (canopy>.269) & outside(x, z)
    keep &= (d < 328) | (h > 4.12)
    keep &= ~((d < 10) & (canopy < .511))
    keep &= ~((d < 12) & (canopy < .356))
    keep &= abs(y-dtm[j, i]) < 2.
    tree = keep & (h > 3.13)
    pine = (h > 9.8) | ((h > 5.6) & (green>.62) & (rng.random(len(h)) < .34))
    for kind, possible in (("rowan",tree & ~pine), ("spruce",tree & pine), ("juniper",keep & ~tree & (d < 231))):
        radius = np.clip(.219*h+.69, 1.21, 4.83) * (.79+.36*rng.random(len(h)))
        populate(kind, x[possible], z[possible], y[possible], h[possible], radius[possible])
    del mask, delta, w, dom

    # Coastal gneiss. Align long outcrops with the strike of the
    # measured cliff and vary their scale with slope and setback.
    shore = (dtm > .015) & (nd.minimum_filter(dtm, 4)<.02)
    j, i = np.nonzero(shore)
    mask = rng.random(len(i)) < .24
    e, n = WEST+i[mask]+.5, SOUTH+j[mask]+.5
    x, z, y, d, green = land(e, n)
    def along(e, n):
        a, b = np.array([sample(dtm, e+du, n+dv)-sample(dtm, e-du, n-dv)
                         for du, dv in ((2., 0.), (0., 2.))])
        # The UTM33 grid at Vevang is rotated relative to ENU.
        return np.arctan2(-a, b)+.119
    angles = along(e, n)+rng.uniform(-.349, .348, len(e))
    use = (d > 5.3) & (d < 574) & (y < 3.3)
    radius = rng.uniform(.42, 1.43, len(x))*(1.+np.clip(y*.52, 0, 1.22))
    radius = np.minimum(radius, (d-4.)*.71)
    use &= y > -radius*.438
    use &= outside(x, z)
    populate("shelves", x[use], z[use], y[use], radius[use], angles[use])


    # Road shoulder. A few decimetres of relief are decisive in the
    # foreground. Only expose spoil where the vegetation signature
    # falls off or where the ground is too precipitous for grass.
    dx, dz = np.gradient(road.x), np.gradient(road.z)
    norm = np.hypot(dx, dz)
    for grass in (False, True):
        count = 82500 if grass else 54600
        a = rng.integers(0, len(dx), count)
        b = rng.uniform(-1.25, 1.25, count)
        side = (4.72 + rng.random(count)**(2.54 if grass else 1.81)*(27 if grass else 20))
        side *= rng.choice([-1, 1], count)
        u, v = dx[a]/norm[a], dz[a]/norm[a]
        e, n = geo.utm(road.x[a]+b*u-side*v, road.z[a]+b*v+side*u)
        x, z, y, d, green = land(e, n)
        grade = np.hypot(*[sample(dtm, e+du, n+dv)-sample(dtm, e-du, n-dv)
                            for du, dv in ((1., 0.), (0., 1.))])*.5
        valid = outside(x, z) & (y>.81 if grass else y>-.13)
        # Bare, low-gradient ground beside the settlements is apron,
        # quayside or playing field. High gradients elsewhere are the
        # exposed fill and blasted cuttings which collect rock armour.
        valid &= (grade > .142) | ((green>.423) & grass)
        valid &= (d > 6) | (abs(y-road.y[a]) < 4.2)
        if grass:
            chance = .052+.48*ramp(green,.184,.776)*(1-ramp(grade,.39,.74))
            chance *= .64+.36*np.sin(x*.81)*np.cos(z*.73)
            valid &= (d>4.76) & (rng.random(count)<chance)
            size = rng.uniform(.119, .591, count)*(.79+.31*green)
            angles = rng.uniform(0, 6.28, count)
        else:
            erosion = ramp(grade,.11,.51)
            chance = .084+.595*erosion+.386*(1-ramp(green,.27,.67))
            chance *= (1.-.834*ramp(green,.39,.76))
            valid &= (d>5.) & (rng.random(count)<chance)
            size = (.23+1.382*rng.random(count)**2.21)*(.61+erosion*.66)
            size = np.minimum(size, (d-4.35)*.64)
            size *= np.where(d < 6.9,.61,1.)
            angles = along(e, n)+rng.uniform(-.52, .52, count)
        populate("thrift" if grass else "armour", x[valid], z[valid], y[valid],
                 size[valid], angles[valid])

    # The raised walk brings the eye much closer to the salt pasture.
    # Seed clusters in the lee of ledges, leaving the paths themselves
    # and the exposed road apron open. Distribute small clumps rather
    # than rows of identical seedheads along the railing.
    m = next(w for title,w in geo.walks if "Eldhus" in title)
    from shapely import LineString
    pathline = LineString(np.c_[*geo.to_local(*m.T)])
    samples = shapely.get_coordinates(shapely.line_interpolate_point(
        pathline,np.arange(0,pathline.length,.7)))
    strip = cKDTree(samples)
    def edge_strip(rock):
        population = 3256 if rock else 5428
        seeds = samples[rng.integers(0,len(samples),population)]
        seeds += rng.normal(size=seeds.shape)*8.76
        points = np.repeat(seeds, 2 if rock else 5, axis=0)
        points += rng.normal(size=points.shape)*(.853 if rock else .366)
        e,n = geo.utm(*points.T)
        x,z,y,d,g = land(e,n)
        inset = strip.query(points)[0]
        use = (inset < (17 if rock else 10.8)) & (inset>1.17) & (y>.19)
        use &= outside(x,z) & (d>5.3)
        grad = np.hypot(*[(sample(dtm,e+u,n+v)-sample(dtm,e-u,n-v))*.5
                         for u,v in ((1.,0.),(0.,1.))])
        if rock:
            use &= (grad>.21)&(g<.616)
            size = rng.uniform(.164,.796,len(x))
            angle = along(e,n)+rng.uniform(-.661,.612,len(x))
        else:
            use &= (g>.178)&(grad<.693)&(y>1.53)
            size = rng.uniform(.19,.615,len(x))*(.71+.3*g)
            angle = rng.uniform(0,6.28,len(x))
        populate("ledge" if rock else "sea-pinks",x[use],z[use],y[use],size[use],angle[use])
        additions = result.pop()
        # Share each instanced batch and archive header. Discard points
        # which quantise to the same eighth of a metre.
        row = 4 if rock else 5
        part = np.vstack([result[row], additions])
        _,idx = np.unique(part[:,:2],axis=0,return_index=True)
        result[row] = part[np.sort(idx)]
    edge_strip(True)
    edge_strip(False)
    raw = struct.pack("<7I", 0x48543634, *map(len, result)) + b"".join(part.tobytes() for part in result)
    result = gzip.compress(raw, compresslevel=9, mtime=0)
    (DEST/"heath.bin").write_bytes(result)
    print(len(result), "bytes")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("folder", type=Path)
    grow(cli.parse_args().folder)
