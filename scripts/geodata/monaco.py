"""Author the harbour circuit in a single Mercator chart.

Read open OSM ways and IGN public elevation grids. The surface grid is
only used to infer roofs, never the road under an overhang or a tunnel.
All source files and their original projections stay in the build cache.
"""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from subprocess import run
import json, math, sys

import numpy as np
import pyproj
import rasterio
import shapely as sh
from scipy.ndimage import gaussian_filter1d, map_coordinates, median_filter
from shapely.geometry import LineString, Point

LON,LAT=7.4212652,43.7350269
K=math.cos(math.radians(LAT))
M=pyproj.Transformer.from_crs(4326,3857,always_xy=True)
L=pyproj.Transformer.from_crs(3857,2154,always_xy=True)
T=pyproj.Transformer.from_crs(2154,3857,always_xy=True)
X,Y=M.transform(LON,LAT)
OUT=Path('src/data/atlas/harbour')
OSM='https://download.geofabrik.de/europe/monaco-latest.osm.pbf'
BBOX=(1054900,6301400)
CELLS=2880
HALF=1440
LAYERS={'tm':'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93',
        'sm':'IGNF_LIDAR-HD_MNS_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93',
        'ortho':'ORTHOIMAGERY.ORTHOPHOTOS'}


def fetch(cache,url):
    if not cache.is_file():
        cache.parent.mkdir(exist_ok=True,parents=True)
        temp=cache.with_suffix(cache.suffix+'.part')
        run(['curl','--compressed','-LSsf','--max-time','135','--retry','2','-o',str(temp),url],check=True)
        temp.rename(cache)


def download(root):
    fetch(root/'monaco.osm.pbf',OSM)
    def part(args):
        name,i,j=args
        a,b=BBOX[0]+HALF*i,BBOX[1]+HALF*j
        ext,kind=('jpg','jpeg') if name=='ortho' else ('tif','geotiff')
        url=('https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&EXCEPTIONS=text/xml&REQUEST=GetMap&LAYERS='
             +LAYERS[name]+'&FORMAT=image/'+kind+f'&STYLES=&CRS=EPSG:2154&BBOX={a},{b},{a+HALF},{b+HALF}'
             +f'&WIDTH={CELLS}&HEIGHT={CELLS}')
        fetch(root/f'{name}{i}{j}.{ext}',url)
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(part,[(name,i,j) for i in range(2) for j in range(2) for name in LAYERS]))


def local(lon,lat):
    x,y=M.transform(lon,lat)
    return np.stack(((np.asarray(x)-X)*K,(Y-np.asarray(y))*K),axis=-1)


def chart(x,y):
    a,b=T.transform(x,y)
    return np.stack(((np.asarray(a)-X)*K,(Y-np.asarray(b))*K),axis=-1)


def lambert(x,z):
    return L.transform(X+x/K,Y-z/K)


def vectors(root):
    """Keep only way geometry, unpersonalized attributes and relation IDs."""
    import osmium
    f=root/'ways.json'
    if not f.exists():
        class Read(osmium.SimpleHandler):
            def way(self,w):
                ways[str(w.id)]=[dict(w.tags),[(n.lon,n.lat) for n in w.nodes]]
            def relation(self,r):
                relations[str(r.id)]=[dict(r.tags),[(m.ref,m.role,m.type) for m in r.members]]
            def node(self,n):
                if n.tags:nodes[str(n.id)]=[dict(n.tags),[n.location.lon,n.location.lat]]
        ways,relations,nodes={},{},{}
        Read().apply_file(str(root/'monaco.osm.pbf'),locations=True)
        f.write_text(json.dumps([ways,relations,nodes],separators=(',',':')))
    ways,relations,nodes=json.loads(f.read_text())
    return ({int(i):(tags,local(*np.array(pts).T)) for i,(tags,pts) in ways.items() if len(pts)>1},
            {int(i):q for i,q in relations.items()},
            {int(i):(tags,local(*pts)) for i,(tags,pts) in nodes.items()})


class Grid:
    """Lambert-93 half-metre pixels, indexed at the centre of a cell."""
    def __init__(self,root,name):
        from PIL import Image
        photo=name=='ortho'
        self.a=np.empty((2*CELLS,2*CELLS,3),dtype='u1') if photo else np.empty((2*CELLS,2*CELLS),dtype='f4')
        for i in range(2):
            for j in range(2):
                path=root/f'{name}{i}{j}'
                if photo:
                    with Image.open(path.with_suffix('.jpg')) as picture:a=np.asarray(picture)
                else:
                    with rasterio.open(path.with_suffix('.tif')) as dataset:
                        assert dataset.shape==(CELLS,CELLS)
                        a=dataset.read(1)
                        a[a<-12]=np.nan
                self.a[(1-j)*CELLS:(2-j)*CELLS,i*CELLS:(1+i)*CELLS]=a

    def __call__(self,p,order=1):
        a,b=lambert(p[...,0],p[...,1])
        coords=((BBOX[1]+2*HALF-b)*2-.5,(a-BBOX[0])*2-.5)
        if self.a.ndim==3:
            return np.stack([map_coordinates(c,coords,order=order) for c in np.moveaxis(self.a,2,0)],axis=-1)
        return map_coordinates(self.a,coords,order=order,cval=np.nan)


# OSM relation 148194 contains both directions of split links, a pit lane
# and an exit. The circuit follows the through lane along Albert Ier.
# A negative id means travel against OSM way order on the closed course.
LOOP=[166399479,1453878835,1081401616,157719644,254596486,-35092475,1551240830,1551240829,161775592,
      -1082515450,-161752645,-4229658,4230009,4230006,434567309,166399501,-568187257,-4230007,
      1148675745,1470365906,1470365907,1148199871,-41929969,-4230891,-1230247123,-160004393,
      -4229536,-1451501763,-348019480,1081401613,-485746484,503475642,1081401614,214636589,
      1081401615,-39839529,1081401617,168681959,60767229,4226740,1019174508]
COUNT=2048


def centre(ways,rel):
    race={i for i,_,typ in rel[148194][1] if typ=='w'}
    points=[]
    for k in LOOP:
        assert abs(k) in race or k==-35092475
        tags,p=ways[abs(k)]
        assert tags.get('access') not in ('private','no')
        if k<0:p=p[::-1]
        # The relation skips a short common approach on Princesse Alice.
        # Retain only the portion from the climb to the first fork.
        if k==-35092475:p=p[:4]
        if k==1551240829:p=p[1:]
        if points:assert np.linalg.norm(points[-1]-p[0])<.01, k
        points.extend(p[1:] if points else p)
    line=LineString(points)
    assert line.is_ring and 3300<line.length<3380
    zero=line.project(Point(0,0))
    assert line.distance(Point(0,0))<.1
    # The half metre authoring path includes every intersection and the
    # two quayside chicanes. Smooth survey corners without cutting across
    # the hotel hairpin. Then resample by arc length for even kerb spacing.
    p=sh.get_coordinates(sh.line_interpolate_point(line,
        (np.arange(6656)*line.length/6656+zero)%line.length))
    q=gaussian_filter1d(p,7.65,axis=0,mode='wrap')
    # Follow the through carriageway at the small divided junction, where
    # the mapping of separate turn lanes creates an artificial 4 m kink.
    d=np.arange(len(q))*line.length/len(q)
    m=np.exp(-((d-644)/26)**4)[:,None]
    q+=m*(gaussian_filter1d(p,27,axis=0,mode='wrap')-q)
    loop=LineString(np.vstack([q,q[:1]]))
    s=np.arange(COUNT)*loop.length/COUNT
    q=sh.get_coordinates(sh.line_interpolate_point(loop,s))
    q-=q[0]
    return q,s


def profile(p,s,ground):
    direction=np.roll(p,-1,axis=0)-np.roll(p,1,axis=0)
    direction/=np.linalg.norm(direction,axis=1)[:,None]
    normal=np.stack((-direction[:,1],direction[:,0]),axis=1)
    elev=ground(p[:,None]+normal[:,None]*np.linspace(-1.95,1.95,7)[None,:,None])
    h=np.median(elev,axis=1)
    assert np.isfinite(h).all()
    # Both portals are near the 8 m contour. The laser only surveyed
    # the buildings and embankment above the water-facing tunnel.
    body=(s>1496)&(s<1892)
    h[body]=np.interp(s[body],[1496,1630,1790,1892],[7.68,7.32,7.02,7.65])
    h=gaussian_filter1d(median_filter(h,11,mode='wrap'),10.8,mode='wrap')
    curvature=np.linalg.norm(np.roll(direction,-1,axis=0)-np.roll(direction,1,axis=0),axis=1)/(2*s[1])
    width=np.interp(s,
        [0,130,175,260,440,680,880,1060,1155,1330,1460,1510,1880,1970,2150,2270,2470,
         2550,2640,2750,2830,2960,3100,3200,3290],
        [12.65,12.65,10.65,10.8,10.4,10.4,11.35,10,9.35,9.55,9.7,11.2,11.2,10.65,9.1,10.2,10.4,
         10.6,10.9,9.4,9.5,10.1,11.1,12.2,12.65])
    print('Loop length %.2f m · heights %.2f–%.2f m · peak slope %.2f%% · minimum radius %.2f m'%(
        s[-1]+s[1],h.min(),h.max(),np.max(abs(np.gradient(h,s)))*100,1/max(curvature)))
    print('Hairpin',np.round(p[np.argmax(curvature)],2),'at',round(s[np.argmax(curvature)]))
    return h,width,curvature


def bake(root):
    ways,rel,_=vectors(root)
    p,s=centre(ways,rel)
    h,w,c=profile(p,s,Grid(root,'tm'))
    print('Bounds',p.min(0),p.max(0),'heading',math.atan2(p[2,0],-p[2,1]))
    # 1/1024 m XY deltas, absolute road surface at 1/512 m and width.
    plan=np.rint(p*1024).astype(int)
    delta=np.diff(np.vstack([np.zeros((1,2),int),plan]),axis=0)
    cols=np.column_stack([delta,np.rint(h*512),np.rint(w*512)])
    assert np.max(abs(cols))<32767
    OUT.mkdir(exist_ok=True,parents=True)
    (OUT/'lap.bin').write_bytes(cols.astype('<i2').tobytes())
    np.save(root/'lap.npy',np.column_stack([plan/1024,s,h,w,c]))


if __name__=='__main__':
    root=Path(sys.argv[1])
    download(root)
    bake(root)
