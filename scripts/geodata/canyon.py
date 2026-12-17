"""US 163 in southeast Utah. Pull intersecting blocks only, never the
multi-gigabyte GeoTIFF sheets. Source elevation is USGS 3DEP, bare earth,
1/3 arc second (skyline) and 1 m (road corridor). Units are metres."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import io
import json
import math
from pathlib import Path

import numpy as np
from pyproj import Transformer
from scipy import ndimage as nd
import tifffile

from ecology import NAIP, Chart, request, ramp

USGS = 'https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/'
ORIGIN = {'lon':-109.98931622, 'lat':37.10246842}
BASE = 1500


def mosaic(cache, name, url, x, y, result):
    """Decode only a small rectangle of LAS-derived or national DEM data.
    Coordinates lie on a regular output chart, not a regular source chart."""
    raw = request(cache,name+'-header.dat',url,(0,65536))
    with tifffile.TiffFile(io.BytesIO(raw.read_bytes())) as src:
        page=src.pages[0]
        _,_,_,x0,y0,_=page.tags[33922].value
        dx,dy,_=page.tags[33550].value
        h,w=page.shape
        px,py=(x-x0)/dx-.5,(y0-y)/dy-.5
        mask=(px>=1)&(py>=1)&(px<w-2)&(py<h-2)&(~np.isfinite(result))
        if not mask.any():
            return
        px,py=px[mask],py[mask]
        tw,th=page.tilewidth,page.tilelength
        l,r=int(px.min()-1)//tw,int(px.max()+1)//tw+1
        t,b=int(py.min()-1)//th,int(py.max()+1)//th+1
        image=np.zeros(((b-t)*th,(r-l)*tw),dtype='f4')
        cols=math.ceil(w/tw)
        def row(j):
            first,last=j*cols+l,j*cols+r-1
            a=page.dataoffsets[first]
            z=page.dataoffsets[last]+page.databytecounts[last]
            packet=request(cache,f'{name}-{first}-{last}.dat',url,(a,z)).read_bytes()
            for i in range(l,r):
                k=i+j*cols
                start=page.dataoffsets[k]-a
                tile=page.decode(packet[start:start+page.databytecounts[k]],k)[0]
                u,v=(i-l)*tw,(j-t)*th
                image[v:v+th,u:u+tw]=tile.reshape(th,tw)
        with ThreadPoolExecutor(3) as pool:
            list(pool.map(row, range(t,b)))
        image[image<0]=np.nan
        result[mask]=nd.map_coordinates(image,[py-th*t,px-tw*l],order=1)


def heights(cache,near):
    out=cache/('corridor.npy' if near else 'panorama.npy')
    if out.exists():
        return np.load(out)
    chart=Chart(ORIGIN)
    step,size,epsg=(2,4097,32612) if near else (10,4097,4326)
    # The local y axis is positive south. A regular Web Mercator grid
    # with a common latitude correction coincides with LocalFrame.toLocal.
    d=(np.arange(size)-(size-1)*.5)*step/chart.cos
    trans=Transformer.from_crs(3857,epsg,always_xy=True)
    xx,yy=np.meshgrid(chart.x+d,chart.y-d)
    x,y=trans.transform(xx,yy)
    del xx,yy
    result=np.full((size,size),np.nan,dtype='f4')
    if near:
        for east in [58,59]:
            for north in [411,412]:
                sheet=f'x{east}y{north}'
                if not ((y.min()<north*10000) and (y.max()>(north-1)*10000)):
                    continue
                name='UT_WestEast_B22'
                url=f'{USGS}1m/Projects/{name}/TIFF/USGS_1M_12_{sheet}_{name}.tif'
                mosaic(cache,sheet,url,x,y,result)
    else:
        for north in [37,38]:
            for west in [110,111]:
                sheet=f'n{north}w{west}'
                url=f'{USGS}13/TIFF/current/{sheet}/USGS_13_{sheet}.tif'
                mosaic(cache,sheet,url,x,y,result)
    print(out, np.nanmin(result),np.nanmax(result),'coverage',np.isfinite(result).mean(),flush=True)
    assert np.isfinite(result).mean()>(.94 if near else .99999)
    np.save(out,result-BASE)
    return result-BASE


def photographs(cache):
    """Four tiles at 2 m per sample. The native pixels are never shipped:
    the road shader has its own geometry, paint, material and direction."""
    from PIL import Image
    chart=Chart(ORIGIN)
    out=np.empty((4096,4096,3),dtype='u1')
    r=4096/chart.cos
    for i in range(2):
        for j in range(2):
            x=chart.x+(i-1)*r
            y=chart.y-j*r
            box=','.join(str(round(v)) for v in (x,y,x+r,y+r))
            url=NAIP+f'?bbox={box}&bboxSR=3857&imageSR=3857&size=2048,2048&format=jpg&compressionQuality=94&f=image'
            im=np.array(Image.open(request(cache,f'naip-{i}-{j}.jpg',url)))
            assert im.shape==(2048,2048,3)
            out[2048*j:2048*(j+1),2048*i:2048*(i+1)]=im
    return out


def alignment(cache,plan,outer):
    """Fit the highway to lidar, including its crest and the side roads.
    Use a slightly wider grade grid here: the road is designed for speed."""
    from wilderness import line
    from scipy.spatial import cKDTree
    source=heights(cache,True)
    xyz=[]
    for segment in plan['runs']:
        points=line(segment['points'])
        if len(points)>1:
            xyz.append(points)
    capture=np.concatenate(xyz)
    axis=np.arange(-256,257)*16.
    x,z=np.meshgrid(axis,axis)
    sample=source[::8,::8].copy()
    # At a crossroad all incoming directions share the same draped surface.
    clearance,idx=cKDTree(capture).query(np.stack([x,z],axis=2))
    soft=nd.gaussian_filter(source,9.3)
    shoulder=nd.map_coordinates(soft,[2048+capture[:,1]*.5,2048+capture[:,0]*.5],order=1,mode='nearest')
    deck=sample+ramp(clearance,52.,11.)*(shoulder[idx]-sample)
    deck=deck+.38*ramp(clearance,42.,8.)*(nd.gaussian_filter(deck,.79)-deck)
    # The last 256 metres ease onto a halo of 128 m triangles. Edge
    # samples are exact multiples of 1/16 m after linear interpolation.
    radius=np.maximum(abs(x),abs(z))
    blend=nd.map_coordinates(outer,[88+z/128.,88+x/128.],order=1)
    deck+=ramp(radius,3840.,4096.)*(blend-deck)
    deck=np.round(deck*16.)/16
    return deck,clearance


def pigmentation(cache):
    rgb=photographs(cache)
    axis=480*np.sinh((np.arange(768)-383.5)*3.24/384)
    x,z=np.meshgrid(axis,axis)
    weight=ramp(np.maximum(abs(x),abs(z)),4030.,3340.)
    def read(data):
        return nd.map_coordinates(data,[2047.5+z*.5,2047.5+x*.5],order=1,mode='nearest')
    red,green,blue=(read(nd.gaussian_filter(b.astype('f4'),.64)) for b in rgb.transpose(2,0,1))
    energy=.53*red+.37*green+.10*blue
    contrast=energy-nd.gaussian_filter(energy,3.9)
    # Hue and brightness separate dry grasses, iron-rich ground and
    # cottonwoods. Preserve natural variation rather than painting roads.
    sage=ramp(green-red,-41.,-16.)*ramp(green-blue,8.,43.)
    scrub=sage*.64+.36*ramp(contrast,3.,-15.)
    tone=.49+np.clip((energy-183.)/138.,-.34,.36)+np.clip(contrast/72.,-.24,.24)
    def layer(field,base):
        channel=np.round(np.clip(base+(field-base)*weight,0.,1.)*63).astype('u1')
        return (channel|192).tobytes()
    return layer(scrub,.19)+layer(tone,.46)


def topology(cache,deck,margin):
    from pydelatin import Delatin
    from scipy.spatial import Delaunay
    import struct
    # The skyline subtends ~2.4 degrees from the pull-off. Reserve points
    # on the actual mesa rims and cliff faces, especially in that sightline.
    far=heights(cache,False)
    z,x=np.ogrid[-2048:2049,-2048:2049]
    window=(ramp(-x,332.,498.)*ramp(z,195.,314.)*ramp(abs(.64*x+.768*z),545.,174.)).astype('f4')
    measure=(far+.62*np.maximum(0.,far-160.))*(1+3.4*window)
    def simplify(data,n):
        tin=Delatin(data.astype('f4'),max_points=n)
        ij=np.round(tin.vertices[:,:2]).astype('i')
        ij[:,1]=4096-ij[:,1]
        return ij-2048
    far_selection=simplify(measure,34600)*10
    del window, measure
    near=heights(cache,True)
    local=simplify(near,11900)*2
    # Keep all grid crossings in the road corridor. The infinitesimal
    # shear selects the same 00-10-01 diagonal as Grade.sample().
    def distance(q):
        return nd.map_coordinates(margin,q[:,::-1].T/16+256,order=1,mode='nearest')
    local=local[(distance(local)>52)&(np.abs(local).max(axis=1)<4096)]
    outer=np.abs(far_selection).max(axis=1)
    far_selection=far_selection[outer>7470]
    road=np.argwhere(margin<54)[:,::-1]*16-4096
    # A common 128-m edge. Any intermediate samples (a crossing
    # highway, for example) are already collinear along that boundary.
    x,z=np.mgrid[-58:59,-58:59]
    halo=np.c_[x.ravel(),z.ravel()]*128
    halo=halo[np.max(abs(halo),axis=1)>=4096]
    poly=np.unique(np.vstack([local,far_selection,road,halo]),axis=0)
    px,pz=poly.T
    offset=np.lexsort((px,pz))
    px,pz=px[offset],pz[offset]
    radius=np.maximum(abs(px),abs(pz))
    horizon=nd.map_coordinates(far,[2048+pz/10.,2048+px/10.],order=1)
    raw=nd.map_coordinates(near,[2048+pz/2.,2048+px/2.],order=1,mode='nearest')
    shape=raw+ramp(radius,3560.,4096.)*(horizon-raw)
    bed=nd.map_coordinates(deck,[256+pz/16.,256+px/16.],order=1,mode='nearest')
    blend=(radius==4096)|((radius<4096)&(distance(np.c_[px,pz])<54))
    shape[blend]=bed[blend]
    mesh=Delaunay(np.c_[px+pz*.0003,pz])
    tri=mesh.simplices[:,[0,2,1]]
    tri=np.take_along_axis(tri,(np.argmin(tri,axis=1)[:,None]+np.arange(3))%3,axis=1)
    tri=tri[np.argsort(tri[:,0],kind='stable')]
    a,b,c=tri.T
    area=(pz[b]-pz[a]).astype('i8')*(px[c]-px[a])-(pz[c]-pz[a]).astype('i8')*(px[b]-px[a])
    assert np.min(area)>0 and np.sum(area)==2*40960**2
    h=np.rint(shape*32).astype('i')
    print('US 163',len(px),'vertices',len(tri),'triangles',len(road),'road samples',h.min(),h.max())
    assert h.min()>-32768 and h.max()<32768 and len(px)<65536
    def delta(seq):
        # First differences use two's-complement wrap for the 40.96 km field.
        return np.diff(seq,prepend=0).astype('<i2').tobytes()
    return b''.join([struct.pack('<II',len(px),len(tri)),delta(px),delta(pz),delta(h),
                     delta(a),(b-a).astype('<u2').tobytes(),(c-a).astype('<u2').tobytes()])


def build(cache):
    import gzip
    plan=json.loads((cache/'monument-plan.json').read_text())
    assert all(abs(plan[k]-v)<1e-7 for k,v in ORIGIN.items())
    # The underlying terrain continues past the finish. Ease back to
    # the global datum over another 3 km, without dropping a road over
    # the edge of a 150 m cliff. The far skyline retains its own heights.
    r=np.arange(-88,89)*128.
    xx,zz=np.meshgrid(r,r)
    raw=nd.map_coordinates(heights(cache,False),[2048+zz/10.,2048+xx/10.],order=1)
    dist=np.maximum(abs(xx),abs(zz))
    contour=nd.gaussian_filter(raw,1.36)
    weight=ramp(dist,7168.,4096.)
    far=np.round(contour*weight*2.)/2
    deck,margin=alignment(cache,plan,far)
    mesh=topology(cache,deck,margin)
    pigment=pigmentation(cache)
    def delta(a,precision):
        q=np.round(a*precision)
        return np.diff(q,axis=1,prepend=0).astype('<i2').tobytes()
    layers=[delta(deck,16),bytes(2*513*513),np.clip(np.round(margin),0,255).astype('u1').tobytes(),delta(far,2),pigment,mesh]
    raw=b''.join(layers)
    payload=gzip.compress(raw,compresslevel=9,mtime=0)
    print('terrain',len(raw),'bytes,',len(payload),'packed')
    assert len(raw)<4_000_000
    Path('src/data/relief/monument.bin').write_bytes(payload)


if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('cache',type=Path)
    parser.add_argument('part',choices=['lidar','panorama','imagery','build'])
    args=parser.parse_args()
    if args.part=='build':
        build(args.cache)
    elif args.part=='imagery':
        print(np.percentile(photographs(args.cache)[::8,::8],[2,15,50,85,98],axis=(0,1)))
    else:
        heights(args.cache,args.part=='lidar')
