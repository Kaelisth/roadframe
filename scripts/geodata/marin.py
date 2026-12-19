"""Golden Gate and the two landings. Run from the repository root.

Only numeric heights, cover indices and tree anchors are shipped.
Source tiles and point clouds remain in the external compiler cache.
"""
import gzip
import json
import math
from pathlib import Path
import struct
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import cKDTree

import bay_city as sf
from ecology import Chart, NAIP, ramp, request
from terrain import field

N, STEP, RADIUS = 513, 12, 3072
DATUM = 60


def soundings(cache, geo):
    """Retain nearshore ground and bridge-classified points from 3DEP."""
    k = geo.cos / sf.K
    x0, z0 = (sf.ORIGIN[0]-geo.x)*geo.cos, (geo.y-sf.ORIGIN[1])*geo.cos

    def near(x, z, r):
        dx, dz, margin = x*k+x0, z*k+z0, r*k
        span = (np.abs(dx-.0926*dz)<110+1.2*margin) & (np.abs(dz)<1650+margin)
        forts = (np.abs(dx)<880+margin) & (np.abs(dz)<1900+margin) & (np.abs(dz)>600-margin)
        return span | forts

    data = sf.scan(cache/'laser', 'gate', near, depth=6, deck=True)
    print('Surveyed',len(data),'returns, deck',np.sum(data[:,3]==17),flush=True)
    return (data[:,0].astype(float)*k+x0, data[:,1].astype(float)*k+z0,
            data[:,2].astype(float), data[:,3])


def orthophoto(cache, chart):
    """Aggregate the imagery into canopy and ground reflectance indices."""
    image = np.empty((4096, 4096, 3), 'uint8')
    step = RADIUS/chart.cos
    for j in range(2):
        for i in range(2):
            box = (chart.x+(i-1)*step, chart.y-j*step, chart.x+i*step, chart.y+(1-j)*step)
            query = ('?bbox='+','.join(f'{v:.2f}' for v in box)+'&bboxSR=3857&imageSR=3857'
                     '&size=2048,2048&format=jpg&compressionQuality=94&f=image')
            patch = request(cache, f'survey-{i}-{j}.jpg', NAIP+query)
            with Image.open(patch) as tile:
                image[2048*j:2048*(j+1), 2048*i:2048*(i+1)] = tile.convert('RGB')
    return image


def grid(n, step):
    a = (np.arange(n)-(n-1)*.5)*step
    return np.meshgrid(a, a)


def sample(field, step, x, z):
    return nd.map_coordinates(field, [(field.shape[0]-1)*.5+z/step,
                                      (field.shape[1]-1)*.5+x/step], order=1, mode='nearest')


def axis(x, z, info):
    c, s = math.cos(info['yaw']), math.sin(info['yaw'])
    return x*c-z*s, x*s+z*c


def median_lane(t):
    # Midpoints between the two US 101 carriageways in the bundled OSM extract.
    return np.interp(t, [-1500,-1413,-1360,-1310,-1240,1146,1170,1200,1230,1256,
                         1284,1310,1350,1420,1490],
                     [-122,-66,-33,-14,0,0,3,9,20,31,44,59,87,133,165])


def deck_line(info, cloud):
    x, z, y, cls = cloud
    r, t = axis(x, z, info)
    hit = (cls==17) & (np.abs(r-median_lane(t))<8.2)
    u, h = t[hit], y[hit]
    knots = np.arange(-1500, 1501, 25)
    levels = []
    for v in knots:
        samples = h[np.abs(u-v)<12.5]
        levels.append(np.median(samples) if len(samples)>30 else np.nan)
    good = np.isfinite(levels)
    assert good.sum() > 98
    # The road ends are classified as ground at each abutment.
    levels = np.interp(knots, np.r_[-1500, -1425, knots[good], 1350, 1500],
                       np.r_[76.6, 74.4, np.array(levels)[good], 55.25, 55.0])
    levels = nd.gaussian_filter1d(levels, .89)
    print('Deck', len(u), 'returns,', good.sum(), 'knots. Crest', round(levels.max(), 2))
    return levels


def draw_field(info, buildings=False):
    pixels = Image.new('1', (2048, 2048))
    pen = ImageDraw.Draw(pixels)

    def px(points):
        return [(round(x/3+1023.5), round(z/3+1023.5)) for x,z in points]

    if buildings:
        for ring in info['buildings']:
            pen.polygon(px(ring), fill=1)
    else:
        for sign, ring in sorted(info['water'], reverse=True):
            pen.polygon(px(ring), fill=int(sign>0))
    return np.array(pixels)


def roads(info):
    """Return a distance to ground-level traffic, separately from the span."""
    pixels = Image.new('1', (2048, 2048))
    pen = ImageDraw.Draw(pixels)
    for kind, layer, width, path in info['roads']:
        if kind=='motorway' and layer==1:
            continue
        nodes = [(round(x/3+1023.5), round(z/3+1023.5)) for x,z in path]
        pen.line(nodes, fill=1, width=max(1, math.ceil(width/3)), joint='curve')
    return nd.distance_transform_edt(~np.array(pixels))*3


def elevation(cache, info, cloud, deck, setback):
    raw = field(cache, info['lat'], info['lon'], 1081, 6, 14)
    dem = np.frombuffer(raw, offset=20, dtype='<i2').reshape(1081,1081).astype(float)
    x,z = grid(1025, 6)
    ground = dem[28:-28,28:-28].copy()

    # Interpolate lidar inside its surveyed bounds. A weighted support test
    # preserves real shoreline bluffs while ignoring gaps beneath the span.
    u,v,h,cls = cloud
    keep = cls==2
    samples = np.column_stack([u[keep],v[keep]])
    box = (np.abs(x)<940)&(np.abs(z)<1960)
    d,k = cKDTree(samples).query(np.column_stack([x[box],z[box]]), k=16)
    weights = 1/(5+d*d)
    fit = np.sum(h[keep][k]*weights, axis=1)/weights.sum(axis=1)
    confidence = 1-ramp(d[:,3], 5., 30.)
    ground[box] += confidence*(fit-ground[box])

    # Respect the same quays as the road atlas at Fort Baker and Crissy
    # Field. Outside the OSM coverage use the survey's sea-level contour.
    wet = draw_field(info)
    signed = (nd.distance_transform_edt(~wet)-nd.distance_transform_edt(wet))*3.
    dist = sample(signed,3,x,z)
    atlas = (x>-1665)&(x<2188)&(z>-2266)
    coast = np.where(atlas, dist, ground*2.)
    r,t = axis(x,z,info)
    gap = np.abs(r-median_lane(t))
    ground = np.where(coast<0, np.maximum(-12, np.minimum(coast*.36,ground)), np.maximum(.8,ground))
    ground = np.clip(ground, -12, np.maximum(coast*1.65+1,2.5))
    # Grade neighbourhood streets. The covered highway has its own spline.
    walk = sample(setback, 3, x, z)
    for sigma, reach in ((4.,38.),(2.,27.),(1.4,21.)):
        blend = (1-ramp(walk, 1., reach))*ramp(coast,0.,15.)
        land = (coast>0).astype(float)
        blurred = nd.gaussian_filter(land*ground, sigma)/np.maximum(.01,nd.gaussian_filter(land,sigma))
        ground += blend*(blurred-ground)

    line = np.interp(t, np.arange(-1500,1501,25), deck)
    under = (1-ramp(gap,19,38))*ramp(t,-1415,-1370)*(1-ramp(t,1245,1300))
    ground -= under*np.maximum(0,ground-line+5.5)
    ground = nd.gaussian_filter(ground, .69)
    # The mesh adds 42 cm to the road datum. Carry that lower datum
    # through the blend and an extra grid diagonal on either side, so
    # interpolation at an abutment never samples a falling cliff.
    abut = ((ramp(t,-1492,-1447)*(1-ramp(t,-1375,-1335)))+
            (ramp(t,1229,1270)*(1-ramp(t,1360,1480))))
    ground += (line-.42-ground)*(1-ramp(gap,30,56))*abut
    # Join the old street datum only where the chart ends on land.
    rim = ramp(np.maximum(np.abs(x),np.abs(z)),2800.,3060.)
    ground += (DATUM-ground)*rim*ramp(coast,0.,230.)
    result = ground[::2,::2]
    assert result.shape==(N,N)
    return result


def vegetation(cache, chart, info, ground, cloud, setback):
    # Six-metre cells encode two four-bit measurements, not an aerial
    # texture. Fine shadows distinguish tall canopies from grass.
    raw = orthophoto(cache, chart)
    means = raw.reshape(1024,4,1024,4,3).mean(axis=(1,3))
    red, green, blue = np.moveaxis(means,-1,0)
    light = .33*red+.52*green+.15*blue
    foliage = ramp(green-.54*red-.46*blue,-2,16)*ramp(green-red,-12,8)
    darkness = 1-ramp(light,50,141)
    wooded = foliage*(.15+.85*darkness)
    albedo = ramp(light,35,199)
    x,z = grid(1024,6)
    land = sample(ground,STEP,x,z)
    # In-fill edge texels without importing glare or the bridge shadow.
    valid = (land>.5)&(sample(setback,3,x,z)>3)
    r,t = axis(x,z,info)
    valid &= (np.abs(r-median_lane(t))>19)|(np.abs(t)>1410)
    _, nn = nd.distance_transform_edt(~valid,return_indices=True)
    edge = tuple(nn)
    pigment = np.rint(wooded[edge]*15).astype(np.uint8)*16+np.rint(albedo[edge]*15).astype(np.uint8)
    pigment[land<-2]=0

    # Recover height above terrain at each tree candidate from class 1.
    u,v,h,cls = cloud
    rises = np.zeros_like(x)
    high = cls==1
    i,j = np.floor(u[high]/6+512).astype(int),np.floor(v[high]/6+512).astype(int)
    np.maximum.at(rises,(j,i), h[high]-sample(ground,STEP,u[high],v[high]))
    peaks = nd.maximum_filter(rises,3)
    rng = np.random.default_rng(101)
    noise = rng.random(land.shape)
    density = np.clip(wooded*1.42-.29,0.,1.)*ramp(darkness,.35,.96)
    confidence = ramp(peaks,3.,11.)
    density *= np.where((np.abs(x)<800)&(np.abs(z)<1840),.17+.83*confidence,1.)
    weight = noise+.44*density
    eligible = (weight==nd.maximum_filter(weight,3)) & (density>.26) & valid & (land>2.7)
    eligible &= (np.abs(r-median_lane(t))>33)|(np.abs(t)>1420)
    eligible &= sample(nd.distance_transform_edt(~draw_field(info, True))*3,3,x,z)>5.4
    eligible &= (sample(setback,3,x,z)>5.4) & (np.hypot(x,z)<2920.)
    eligible &= np.hypot(*np.gradient(land,6))<.68
    pts = np.column_stack(np.where(eligible))
    # Prefer closer, larger and well-supported trees within a bounded draw.
    score = (np.hypot(x,z)-460*density+noise*275)[eligible]
    pts = pts[np.argsort(score)[:7600]]
    j,i = pts.T
    px,pz=x[j,i]+rng.uniform(-2.1,2.1,len(i)), z[j,i]+rng.uniform(-2.1,2.1,len(i))
    estimate = 4+rng.uniform(2.,10.,len(i))*density[j,i]+darkness[j,i]*2.
    size = np.clip(estimate+(np.clip(peaks[j,i],3.,24.)-estimate)*confidence[j,i]*.83, 4.5,24.)
    species = np.clip(wooded[j,i]+rng.uniform(-.34,.16,len(i)),0,1)
    anchors = np.rint(np.column_stack([px*8,pz*8,size*128,species*255])).astype('<i2')
    return pigment, anchors


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    info = json.loads(subprocess.check_output(['node','scripts/geodata/marin-plan.mjs']))
    chart = Chart(info)
    cloud = soundings(cache, chart)
    deck = deck_line(info, cloud)
    setback = roads(info)
    ground = elevation(cache, info, cloud, deck, setback)
    pigment, anchors = vegetation(cache, chart, info, ground, cloud, setback)

    # Delta of deltas greatly reduces the size of both level sea and
    # verges. Round to the same 1/32 m used by all other city grades.
    grid = np.rint((ground-DATUM)*32).astype('<i2')
    grid[1:] -= grid[:-1]
    grid[:,1:] -= grid[:,:-1]
    crown = np.rint((deck-DATUM-.42)*100).astype('<i2')
    out = struct.pack('<4sHH',b'GGT1',len(crown),len(anchors))
    out += crown.tobytes()+grid.tobytes()+pigment.tobytes()+anchors.tobytes()
    packed = gzip.compress(out, compresslevel=9, mtime=0)
    Path('src/data/relief/gate.bin').write_bytes(packed)
    print('Golden Gate',len(anchors),'trees,',len(out),'bytes,',len(packed),'compressed')


if __name__=='__main__':
    main(Path(sys.argv[1]))
