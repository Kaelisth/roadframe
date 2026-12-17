"""Generate drivable relief and a distant DEM for the two outdoor drives.
Input is public Terrarium elevations and the road centreline extract emitted
by plan.mjs. The roadbed profile is inferred rather than a surveyed gradient.
"""
import argparse
import gzip
import json
from pathlib import Path

import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree

from terrain import field
from ecology import align_ground, index_fields
from headlands import triangulate

N = 512
STEP = 8


def smooth(t):
    x = np.clip(t, 0, 1)
    return x*x*(3-2*x)


def sample(data, q):
    return nd.map_coordinates(data, (q/STEP+N*.5).T[::-1], order=1, mode="nearest")


def line(points):
    p = np.array(points)
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    d = np.linspace(0, length[-1], max(2, int(length[-1]) + 1))
    return np.stack([np.interp(d, length, axis) for axis in p.T], axis=1)


def flatten(name, source, roads):
    coast = name == 'bixby'
    axis = (np.arange(N+1)-N*.5)*STEP
    coords = np.stack(np.meshgrid(axis, axis), axis=-1)
    x, y = coords[..., 0], coords[..., 1]
    samples = np.stack(np.meshgrid(axis/16+160, axis/16+160), axis=0)
    h = nd.map_coordinates(source, samples[::-1], order=3, mode='nearest')
    soft = nd.gaussian_filter(h, .84)
    decks = []
    main, other = [], []
    for r in roads:
        pts = line(r['points'])
        if len(pts) < 2:
            continue
        main_road = r['kind'] in ('primary', 'trunk')
        bridge = r['brunnel'] == 'bridge'
        profile = sample(soft, pts)
        if bridge or r['brunnel'] == 'tunnel':
            profile = np.linspace(profile[0], profile[-1], len(pts))
        if coast and main_road and bridge:
            # Keep the canyon, not a solid embankment below the bridge.
            # Interpolate between the approach grades at the two abutments.
            abutments = sample(h, pts[[0, -1]])
            profile = np.linspace(*abutments, len(pts))
            decks.append(pts)
        if main_road and not bridge:
            profile = nd.gaussian_filter1d(profile, 19 if coast else 24, mode='nearest')
        elif not main_road:
            profile = nd.gaussian_filter1d(profile, 10, mode='nearest')
        # Remove raster stairsteps on local roads; real hairpins should lose
        # height along the run, not tilt a lane towards the outside wall.
        slope = .095 if coast and main_road else .128 if main_road else .19
        for rev in [False, True]:
            if rev:
                profile = profile[::-1]
            for i in range(1, len(profile)):
                profile[i] = min(profile[i-1]+slope, max(profile[i-1]-slope, profile[i]))
            if rev:
                profile = profile[::-1]
        (main if main_road else other).append(np.c_[pts, profile])
    relief = h.copy()
    margin = np.full_like(h, 255.)
    spine = None
    for lines in [other, main]:
        paths = np.concatenate(lines)
        dist, idx = cKDTree(paths[:, :2]).query(coords,distance_upper_bound=256)
        idx = np.minimum(idx, len(paths)-1)
        dist = np.minimum(dist, 255.)
        margin = np.minimum(dist, margin)
        p = paths[idx, 2]
        # The road is inset in the slope and has a short earthen shoulder.
        r = 12 if lines is main else 8
        weight = smooth((r+13-dist)/13)
        relief = p*weight+relief*(1-weight)
        if lines is main:
            spine = dist
    # Iterative anisotropy limit inside the carriageway footprint. Outside
    # the shoulder the DEM retains its cliffs, valleys and original slopes.
    for _ in range(14):
        for axis in [0, 1]:
            slope = np.diff(relief, axis=axis)
            m = margin if not axis else margin.T
            s = spine if not axis else spine.T
            g = relief if not axis else relief.T
            road = np.minimum(m[1:], m[:-1])
            near = np.minimum(s[1:], s[:-1])
            max_rise = STEP*(.126+.106*smooth((near-6.)/6)+.95*smooth((road-7)/7))
            diff = slope if not axis else slope.T
            delta = .42*(diff-np.clip(diff, -max_rise, max_rise))
            w = .5+.42*np.tanh((m[1:]-m[:-1])*.71)
            g[1:] -= delta*w
            g[:-1] += delta*(1-w)
    relief = .26*nd.gaussian_filter(relief,.81)+.74*relief
    land = relief.copy()
    for points in decks:
        dist, idx = cKDTree(points).query(coords)
        taper = np.minimum(idx, len(points)-1-idx)
        t = smooth((taper-5)/19)*smooth((110-dist)/36)
        land = np.minimum(land, (1-t)*land+t*h)
    # The regular global ground takes over outside a 4.1 km square.
    # A separate, much larger mesh keeps the distant mountain silhouettes.
    fade = smooth((2048-np.maximum(abs(x),abs(y)))/470)
    return relief*fade, land*fade, margin


def switchback(roads, base, dem):
    """A one-metre inset for the eastbound descent. Some adjacent arms
    of the same road are only eight metres apart in plan. Filtering a
    DEM across them would turn the road bank into a near-vertical wall."""
    x0, z0, width, height = -176, -320, 1184, 576
    runs = []
    for r in roads:
        if r['kind'] == 'trunk' and r['oneWay'] == 1 and r['points'][0][1] < 400:
            runs.append(line(r['points']))
    path = max(runs, key=len)
    # Extend the fit through the parent-tile seam and across both junctions.
    for _ in range(4):
        for points in runs:
            if np.linalg.norm(path[0]-points[-1]) < .15:
                path = np.r_[points[:-1],path]
            elif np.linalg.norm(path[-1]-points[0]) < .15:
                path = np.r_[path,points[1:]]
    values = sample(dem,path)
    curve = nd.gaussian_filter1d(values, 117, mode='nearest')
    # Integrate along arc length. Limit DEM noise to plausible grades.
    derivative = np.clip(np.gradient(curve), -.12, -.012)
    curve = curve[0]+np.cumsum(derivative)
    curve += nd.gaussian_filter1d(values-curve,240)
    path = np.c_[path, curve]
    # A projection to the nearest segment (not just the nearest sample)
    # keeps the deck continuous across cut cells and avoids corrugations.
    y,x = np.mgrid[z0:z0+height,x0:x0+width]
    coords = np.stack([x,y],axis=-1)
    dist, index = cKDTree(path[:,:2]).query(coords, distance_upper_bound=20.)
    index = np.minimum(index,len(path)-1)
    best = np.full(x.shape,1e8)
    road = np.zeros(x.shape)
    for adj in [0,-1]:
        i = np.clip(index+adj,0,len(path)-2)
        a,b = path[i],path[i+1]
        d, v = b-a,coords-a[...,:2]
        t = np.clip(np.sum(v*d[...,:2],axis=-1) / np.maximum(.001,np.sum(d[...,:2]**2,axis=-1)),0,1)
        cost = np.sum((v-t[...,None]*d[...,:2])**2,axis=-1)
        road = np.where(cost<best,a[...,2]+t*d[...,2],road)
        best = np.minimum(cost,best)
    side = np.sqrt(best)
    weight = smooth((15-side)/10)*smooth(np.minimum.reduce(
        [x-x0,y-z0,x0+width-1-x,z0+height-1-y])/65.)
    # Gaussian edging across the shoulders only, away from both wheel paths.
    finer = sample(base,coords.reshape(-1,2)).reshape(x.shape)
    fitted = finer*(1-weight)+weight*road
    mask = smooth((side-2.5)/3.)
    for _ in range(6):
        fitted += (nd.gaussian_filter(fitted, 1.02)-fitted)*mask
    q = np.rint(fitted*32).astype('<i2')
    q[weight==0] = -32768
    print('Inset',len(path), 'm', np.sum(weight>0),'vertices', 'peak grade',np.max(abs(np.diff(curve))))
    # Verify the stored, quantised surface on the longest continuous arm.
    pts = max(runs,key=len)
    grid = np.where(q == -32768, finer, q.astype(float)/32)
    def inspect(points):
        u,v = points.T - [[x0],[z0]]
        i,j = u.astype(int),v.astype(int)
        a,b = u-i,v-j
        return np.where(a+b <= 1,grid[j,i]*(1-a-b)+grid[j,i+1]*a+grid[j+1,i]*b,
                        grid[j+1,i+1]*(a+b-1)+grid[j,i+1]*(1-b)+grid[j+1,i]*(1-a))
    d = np.gradient(pts,axis=0)
    normal = np.stack([-d[:,1], d[:,0]],axis=1) / np.maximum(.01,np.linalg.norm(d,axis=1))[:,None]
    roll = (inspect(pts+normal*2.3)-inspect(pts-normal*2.3))/4.6
    slope = np.diff(inspect(pts))
    print('Final',len(pts),'m, median/90th/99th/max',
          'crossfall', np.round(np.percentile(abs(roll),[50,90,99,100]),3),
          'grade',np.round(np.percentile(abs(slope),[50,90,99,100]),3))
    return np.array([x0,z0,width,height],dtype='<i2').tobytes()+q.tobytes()


def derive(cache, world, region, environment):
    info = json.loads((world/(region+'-plan.json')).read_text())
    n, spacing = 321, 16
    coast = region == 'bixby'
    base = 0 if coast else 1100
    def data(n, step, zoom):
        raw = field(cache, info['lat'], info['lon'], n, step, zoom)
        a = np.frombuffer(raw, offset=20, dtype='<i2').reshape(n,n).astype(float)
        if coast:
            a -= 1.5
        else:
            # The western lake has invalid negative samples in some source
            # cells. The surrounding shoreline is approximately 1270 m ASL.
            a[a<300] = 1270
        return a-base

    source = data(n, spacing, 14)
    heights, ground, clearance = flatten(region, source, info['runs'])
    heights, ground = align_ground(environment, region, heights, ground, clearance)
    if not coast:
        u = np.arange(N+1)*.5+32
        sample_grid = np.stack(np.meshgrid(u,u),axis=0)[::-1]
        fine = switchback(info['runs'],heights,nd.map_coordinates(source,sample_grid,order=1))
    far = data(177,96,11)
    def delta(a, precision):
        q = np.rint(a*precision).astype('<i2')
        d = np.diff(q, axis=1, prepend=q[:, :1]*0)
        return d.astype('<i2').tobytes()
    raw = b''.join([
        delta(heights,16),
        np.rint((ground-heights)*16).astype('<i2').tobytes(),
        np.clip(np.rint(clearance),0,255).astype('u1').tobytes(),
        delta(far,2),
        index_fields(environment, region, ground),
        triangulate(environment, heights, ground, clearance) if coast else fine,
    ])
    payload = gzip.compress(raw, compresslevel=9, mtime=0)
    dest = Path('src/data/relief')
    dest.mkdir(exist_ok=True)
    (dest/(region+'.bin')).write_bytes(payload)
    print(region, 'bytes', len(payload), 'range', np.min(ground), np.max(ground),
          'elevation at departure', heights[N//2,N//2]+base)
    for road in info['runs']:
        if road['kind'] not in ('primary','trunk'):
            continue
        pts = line(road['points'])
        if not (np.min(np.linalg.norm(pts,axis=1)) < 300 and len(pts)>3):
            continue
        eh = sample(heights,pts)
        print('Base grid',len(pts),'m', road['brunnel'], 'height', round(eh[0]+base,2),
              round(eh[-1]+base,2),'gradient (median/90th/max)',
              np.round(np.percentile(np.abs(np.diff(eh)),[50,90,100]),3))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('world', type=Path)
    parser.add_argument('environment', type=Path)
    args = parser.parse_args()
    args.cache.mkdir(exist_ok=True, parents=True)
    for region in ['bixby', 'iroha']:
        derive(args.cache, args.world, region, args.environment)
