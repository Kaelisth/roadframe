"""Terrain, coastal land use and night lighting seeds for the Bay.
All downloads are authoring inputs. No map token, URLs or image tiles
are required in the game. Coordinates use the Bay Bridge's ENU chart."""
from pathlib import Path
import sys,math,struct
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage as nd
from pydelatin import Delatin

from ecology import request,NAIP,ramp
from terrain import field
from bay_city import ORIGIN,K

# Cover the Marin headlands, East Bay hills and the northern Peninsula.
X,Z=3072,-2048
SIDE=61440
N=1025
STEP=60


def sampling(cache):
    cache.mkdir(exist_ok=True,parents=True)
    def height():
        x,y=ORIGIN[0]+X/K,ORIGIN[1]-Z/K
        lat=math.degrees(math.atan(math.sinh(y/6378137)))
        lon=math.degrees(x/6378137)
        data=field(cache,lat,lon,N,STEP,11)
        np.save(cache/'ridges.npy',np.frombuffer(data[20:],'<i2').reshape(N,N))

    def aerial():
        def part(index):
            i,j=index%2,index//2
            x,z=ORIGIN[0]+(X+(i-1)*SIDE/2)/K,ORIGIN[1]-(Z+j*SIDE/2)/K
            d=SIDE*.5/K
            query=(f'?bbox={x:.2f},{z:.2f},{x+d:.2f},{z+d:.2f}&bboxSR=3857&imageSR=3857'
                   '&size=2048,2048&format=jpg&compressionQuality=94&f=image')
            path=request(cache,f'aerial-{i}-{j}.jpg',NAIP+query)
            with Image.open(path) as img:
                assert img.size==(2048,2048)
                return np.array(img.convert('RGB'))
        photos=[part(i) for i in range(4)]
        full=np.concatenate([np.concatenate(photos[i:i+2],axis=1) for i in (0,2)],axis=0)
        np.save(cache/'aerial.npy',full)

    with ThreadPoolExecutor(2) as pool:
        heights=pool.submit(height)
        coverage=pool.submit(aerial)
        heights.result()
        coverage.result()


def coastline(cache,fine=14):
    import json
    import shapely as sh
    tiles=json.loads((cache/'basin.json').read_text())
    water=sh.Polygon()
    for z in (11,fine):
        parts=[]
        coverage=[]
        for tile in tiles:
            if tile['z']!=z:
                continue
            coverage.append(sh.box(*tile['bounds']))
            for poly in tile['polygons']:
                item=sh.Polygon(poly[0],poly[1:])
                parts.append(sh.intersection(sh.buffer(item,0),coverage[-1]))
        water=sh.union_all([water.difference(sh.union_all(coverage,grid_size=.05)),
                            sh.union_all(parts,grid_size=.05)],grid_size=.05)
        water=sh.buffer(sh.buffer(water,.32),-.32)
    water=water.simplify(.78)
    sh.prepare(water)
    return water


def estuary(ocean,cx=3600,cz=-1600):
    import shapely as sh
    # Small cells along the driving corridor keep the non-linear depth
    # compression from bridging the near/far boundary across the bay.
    geo=[]
    x,z=np.meshgrid(np.arange(-22000,23600,2400),np.arange(-22000,21700,2400))
    rect=sh.box(x,z,x+2400,z+2400)
    mask=sh.intersects(ocean,rect)
    for a,b,f in zip(x[mask],z[mask],rect[mask]):
        delta=max(abs(a+1200-cx)-4700,abs(b+1200-cz)-2560)
        if delta<3000:
            step=300 if delta<1100 else 800
            i,j=np.meshgrid(np.arange(a,a+2400,step),np.arange(b,b+2400,step))
            sub=sh.box(i,j,i+step,j+step).ravel()
        else:
            sub=[f]
        cells=sh.intersection(ocean,sub,grid_size=.25)
        geo.extend(sh.get_parts(cells))
    polygons=[g for g in geo if g.geom_type=='Polygon' and g.area>3]
    raw=sh.get_coordinates(sh.get_parts(sh.constrained_delaunay_triangles(polygons)))
    xyz=raw.reshape(-1,4,2)[:,:3].reshape(-1,2)
    vertices,ids=np.unique(xyz,axis=0,return_inverse=True)
    return vertices,ids.reshape(-1,3)


def ridges(cache,sea):
    import shapely as sh
    import gzip
    from scipy.spatial import Delaunay
    y=np.load(cache/'ridges.npy').astype('f4')
    photo=np.load(cache/'aerial.npy')
    # 16 observations of vegetation and paved area per terrain sample.
    def field(a):
        return nd.zoom(a.reshape(1024,4,1024,4).mean((1,3)),N/1024,order=1)
    r,g,b=photo.astype('f4').transpose(2,0,1)
    light=(r+2*g+b)*.25
    value=field(light)
    green=field(ramp(g-b,7.,29.)*ramp(g-r,-7.,14.))
    built=field(ramp(light,109,175)*ramp(g-b,20,-4.))
    built=nd.gaussian_filter(built,.85)
    J,I=np.indices(y.shape)
    x=(I-N//2)*STEP+X
    z=(J-N//2)*STEP+Z
    water=sh.contains_xy(sea,x,z)
    h=np.maximum(y,2.6)
    h=np.where(water,-17,h)
    h=nd.gaussian_filter(h,.42)
    # The close-range ALS and street atlas remain authoritative.
    town=ramp(np.maximum(abs(x),abs(z)),2390.,1780.)
    surface=np.load(cache.parent/'grid.npy')/32.
    block=nd.map_coordinates(surface,[120+z/20,120+x/20],order=1)
    h+=town*(np.where(water,-14,block-1)-h)
    fx=(x-1203)*.6458-(z-256)*.7635
    fz=(x-1203)*.7635+(z-256)*.6458
    h-=np.maximum(h-6,0)*ramp(np.maximum(abs(fx-2993)*.86,abs(fz)),496,268)
    dist=np.hypot(x-2950,z+1546)
    daylight=nd.gaussian_filter(value,.55)
    proxy=h*(.56+ramp(dist,24700,3800)*1.07)+.046*daylight
    tin=Delatin(proxy.astype('f4'),max_points=12480)
    xy=np.rint(tin.vertices[:,:2]).astype('i')
    xy[:,1]=N-1-xy[:,1]
    dense=((nd.binary_dilation(water)^nd.binary_erosion(water)) & (dist<14600))
    xx=np.column_stack([I[dense],J[dense]])
    xy=np.unique(np.vstack([xy,xx]),axis=0)
    idx=Delaunay(xy).simplices[:,[0,2,1]]
    i,j=xy.T
    idx=idx[~np.all(h[j[idx],i[idx]]<-5,axis=1)]
    tri=np.rint(np.column_stack([x[j,i]-X,z[j,i]-Z,h[j,i]*16])).astype('<i2')
    land=np.rint(np.column_stack([daylight[j,i],green[j,i]*255,built[j,i]*255])).clip(0,255).astype('u1')
    # No source imagery in the product. The three channels influence the
    # vertex tint and placement of lit streets on the distant hills.
    water_points,waves=estuary(sea)
    water_points=np.rint((water_points-[X,Z])*4).astype('<i4')
    print('Measured relief',len(tri),len(idx),'Bay',len(water_points),len(waves))
    assert max(len(tri),len(water_points))<=65535
    header=struct.pack('<4s4I',b'BAY1',len(tri),len(idx),len(water_points),len(waves))
    raw=b''.join([header,water_points.tobytes(),waves.astype('<u2').tobytes(),tri.tobytes(),
                  idx.astype('<u2').tobytes(),land.tobytes()])
    output=Path('src/data/atlas/habitat/basin.bin')
    output.write_bytes(gzip.compress(raw,compresslevel=9,mtime=0))
    print(output.stat().st_size,'bytes')


if __name__=='__main__':
    folder=Path(sys.argv[1])/'ridges'
    sampling(folder)
    ridges(folder,coastline(folder))
