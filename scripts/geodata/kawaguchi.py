"""Kawaguchiko and the north face of Fuji. Convert GSI numeric tiles
to survey metres before tiling. No baked hillshade or third-party basemap.
See README.md for attribution and the survey / material repro steps.
"""
import argparse
import gzip
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image,ImageDraw
from scipy.spatial import Delaunay,cKDTree
from scipy import ndimage as nd

from ecology import Chart,JAPAN,request,sentinel,PRODUCTS,ramp
from terrain import METRES

LAKE=Chart(dict(lat=35.5129363,lon=138.7656247))
VOLCANO=Chart(dict(lat=35.374,lon=138.728))
DISTRICT=Chart(dict(lat=35.456,lon=138.748))


def offset(chart):
    return np.array([(chart.x-LAKE.x)*LAKE.cos,(LAKE.y-chart.y)*LAKE.cos])


def elevations(cache,name,chart,pitch,n,z,scale=LAKE.cos):
    path=cache/(name+'.npy')
    if path.is_file():return np.load(path)
    kind='dem5a' if z==15 else 'dem'
    world=256*2**z
    d=(np.arange(n)-(n-1)*.5)*pitch/scale
    px=((chart.x+d)/METRES+.5)*world-.5
    py=(.5-(chart.y-d)/METRES)*world-.5
    x0,x1=int(px.min()//256),int((px.max()+1)//256)+1
    y0,y1=int(py.min()//256),int((py.max()+1)//256)+1
    mosaic=np.empty(((y1-y0)*256,(x1-x0)*256),dtype='f4')
    for y in range(y0,y1):
        for x in range(x0,x1):
            png=request(cache,f'{kind}-{z}-{x}-{y}.png',f'{JAPAN}/{kind}_png/{z}/{x}/{y}.png')
            rgba=np.asarray(Image.open(png).convert('RGBA'),dtype='i4')
            h=rgba[:,:,:3]@np.array([65536,256,1],dtype='i4')
            h[h>=8388608]-=16777216
            metres=h.astype('f4')*.01
            metres[(h==-8388608)|(rgba[:,:,3]==0)]=np.nan
            i,j=(x-x0)*256,(y-y0)*256
            mosaic[j:j+256,i:i+256]=metres
    v,u=np.meshgrid(py-y0*256,px-x0*256,indexing='ij')
    array=nd.map_coordinates(mosaic,[v,u],order=1)
    print(name,'range',np.nanmin(array),np.nanmax(array),'coverage',np.isfinite(array).mean(),flush=True)
    if z<15:assert np.isfinite(array).all()
    np.save(path,array)
    return array


def sample_sources(cache):
    cone=elevations(cache,'cone',VOLCANO,8,1281,14)
    lake=elevations(cache,'lake',LAKE,8,1025,14)
    wide=elevations(cache,'wide',DISTRICT,32,1281,12)
    rim=elevations(cache,'rim',VOLCANO,4,1025,15)
    return wide,cone,rim,lake


def reflectance(cache,chart,month,band):
    key='lake' if chart is LAKE else 'fuji'
    path=cache/f'{key}-{month}-{band}.npy'
    if path.is_file():return np.load(path)
    PRODUCTS[key]={3:'54/S/TE/2025/3/S2B_54STE_20250322_0_L2A',
                   4:'54/S/TE/2025/4/S2B_54STE_20250421_0_L2A'}[month]
    pixels=sentinel(cache,key,chart,band,12,1024)
    np.save(path,pixels)
    return pixels

# The GSI DEM levels this lake at 830.50 m. The bridge's structural and
# vessel models assume exactly 9 m between still water and the road chart.
DATUM=839.5
RADIUS=2048
OUTPUT=Path('src/data/relief/fuji.bin')


def sample(grid,x,z,pitch=8):
    mid=(grid.shape[-1]-1)*.5
    return nd.map_coordinates(grid,[mid+z/pitch,mid+x/pitch],order=1,mode='nearest')


def centreline(src,ground):
    align=[]
    for line in src['runs']:
        p=np.asarray(line['points'])
        length=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]
        if length[-1]<.05:continue
        n=int(np.ceil(length[-1]/1.55))
        xy=np.column_stack([np.interp(np.linspace(0.,length[-1],n+1),length,a) for a in p.T])
        # The line elevations are filtered *along* each centre line. An
        # averaging kernel across the street would put the quarry wall on
        # the shoulder. In the short lakeside tunnel expose an open cut.
        h=np.maximum(-7.35,sample(ground,*xy.T))
        if line['brunnel']=='tunnel':h[:]=np.linspace(h[0],h[-1],len(h))
        h=nd.gaussian_filter1d(h,9.,mode='nearest')
        w=np.full_like(h,line['width']*.5)
        align.append(np.column_stack((xy,h,w)))
    points=np.vstack(align)
    print(len(points),'centreline stations')
    return cKDTree(points[:,:2]),points


def water(src):
    image=Image.new('L',(2049,2049))
    brush=ImageDraw.Draw(image)
    for rings in src['water']:
        for k,path in enumerate(rings):
            poly=[(round(x*.5)+1024,round(z*.5)+1024) for x,z in path]
            brush.polygon(poly,fill=int(k==0))
    lake=np.array(image,dtype=bool)
    # Parcel edges clipped on administrative tile lines should not leave
    # raised whiskers in the water.
    lake=nd.binary_closing(lake,iterations=1,border_value=1)
    d=nd.distance_transform_edt(~lake)-nd.distance_transform_edt(lake)
    return nd.gaussian_filter(d.astype('f4'),.74)*2.


def bridge_edges(x,z):
    dx,dz=x+95.67,z-132.61
    n=np.hypot(338.8,470.52)
    along=(-338.8*dx+470.52*dz)/n
    side=(470.52*dx+338.8*dz)/n
    return abs(side),abs(along)-.5*n


def street_levels(ground,src):
    steps=np.arange(-256,257)*8
    x,z=np.meshgrid(steps,steps)
    trees,deck=centreline(src,ground)
    dist,k=trees.query(np.stack((x,z),axis=-1))
    edge=dist-deck[k,3]
    raw=ground[256:769,256:769]
    base=nd.gaussian_filter(raw,1.12)
    level=base+(deck[k,2]-base)*ramp(edge,21.,4.)
    level=nd.gaussian_filter(level,.78)
    level=np.maximum(-7.35,level)
    # The structural deck is a rigid body. No displacement on the deck
    # or the deck's terminal transverse joints, a gradual rise on land.
    lateral,end=bridge_edges(x,z)
    clear=np.hypot(lateral,np.maximum(0,end))
    level*=ramp(clear,20.,94.)
    level=np.round(level*16)/16.
    wet=water(src)
    d=wet[::4,::4]
    asphalt=ramp(edge,20.,12.)
    near=np.maximum(abs(x),abs(z))
    floor=raw+(level-raw)*asphalt
    # Carve out a submerged bed independently of the road surface.
    # The bank meets the lake through beach, scree or a masonry revetment.
    shelf=np.minimum(-9.+.26*d,-9.+(level+9)*ramp(d,-1.,12.))
    shelf=np.where(d<0,-9.+np.maximum(-2.6,.65*d)-.41,shelf)
    floor+=ramp(d,14.,2.)*(shelf-floor)
    floor[d<0]=np.minimum(floor[d<0],-9.47)
    floor=np.minimum(floor,level+np.maximum(0.,edge-7.))
    # Don't turn the underside of the bridge into a viaduct-shaped island.
    unbroken=(d>=3.)&((lateral>20)|(end>9.))
    floor[(edge<10.5)&unbroken]=level[(edge<10.5)&unbroken]
    clearance=np.clip(np.rint(dist),0,255).astype('u1')
    print('Surfaces',level.min(),level.max(),floor.min(),floor.max(),
          'street support',np.sum((edge<12)&unbroken),'lake cells',np.sum(d<0))
    return level,floor,clearance,edge,wet

def every(grid,count,pitch,anchor):
    from pydelatin import Delatin
    result=Delatin(grid.astype('f4'),max_points=count)
    p=np.rint(result.vertices[:,:2]).astype('i')
    p[:,1]=len(grid)-1-p[:,1]
    return (p-len(grid)//2)*pitch+np.round(offset(anchor)).astype('i')


def encode_tin(points,heights):
    x,z=points.T
    mesh=Delaunay(np.c_[x+z*.00023,z])
    tri=mesh.simplices[:,[0,2,1]]
    tri=np.take_along_axis(tri,(np.argmin(tri,axis=1)[:,None]+np.arange(3))%3,axis=1)
    tri=tri[np.argsort(tri[:,0],kind='stable')]
    a,b,c=tri.T
    area=(z[b]-z[a]).astype('i8')*(x[c]-x[a])-(z[c]-z[a]).astype('i8')*(x[b]-x[a])
    assert area.min()>0 and area.sum()==2*40960**2
    # 1/16 m precision at the road. Use the top half of the positive
    # range for the high, distant slopes, in increments of 1/8 m.
    h=np.rint(np.where(heights>1024,8192+heights*8,heights*16)).astype('i')
    print('Fuji',len(x),'vertices',len(tri),'faces, elevation m',heights.min()+DATUM,heights.max()+DATUM)
    assert np.max(np.abs(h))<32768 and np.max(np.maximum(b,c)-a)<65536
    assert len(x)<170000
    def delta(series):
        return np.diff(series,prepend=0).astype('<i2').tobytes()
    return b''.join([struct.pack('<II',len(x),len(tri)),delta(x),delta(z),delta(h),
                     delta(a),(b-a).astype('<u2').tobytes(),(c-a).astype('<u2').tobytes()])


def mesh(wide,cone,rim,ground,road,floor,edge,wet):
    # A single watertight mesh reconstructed from four resolutions.
    far=every(wide,20600,32,DISTRICT)
    volcano=every(cone,24200,8,VOLCANO)
    crater=every(rim,7930,4,VOLCANO)
    coastal=every(ground,22050,8,LAKE)
    ex,ez=offset(VOLCANO)
    reach=lambda p:np.maximum(abs(p[:,0]-ex),abs(p[:,1]-ez))
    outside=lambda p:np.max(abs(p),axis=1)>2048
    far=far[(reach(far)>4890)&(np.max(abs(far),axis=1)>3840)]
    volcano=volcano[reach(volcano)>1960.]
    regional=coastal[outside(coastal)]
    # Refine the road apron and two banks. Choosing exact road nodes
    # before Delaunay + weak shear keeps the collision-grid diagonal.
    j,i=np.mgrid[0:513,0:513]
    x,z=(i-256)*8,(j-256)*8
    keep=(edge<=11.85)&(wet[::4,::4]>-9.)
    local=every(floor,19000,8,LAKE)
    keep[local[:,1]//8+256,local[:,0]//8+256]=True
    keep|=(abs(wet[::4,::4])<16.)
    keep|=(np.maximum(abs(x),abs(z))==2048)
    detail=np.c_[x[keep],z[keep]]
    d=np.arange(-88,89)*64
    xx,zz=np.meshgrid(d,d)
    apron=nd.gaussian_filter(sample(ground,xx,zz),.49)*ramp(np.maximum(abs(xx),abs(zz)),4096,3200.)
    apron[56:121,56:121]=road[::8,::8]
    apron=np.rint(apron*2)*.5
    points=np.unique(np.vstack([far,volcano,crater,regional,detail]),axis=0)
    points=points[np.lexsort((points[:,0],points[:,1]))]
    px,pz=points.T
    dref=offset(DISTRICT)
    h=sample(wide,px-dref[0],pz-dref[1],32)-DATUM
    q=reach(points)
    for layer,pitch,r in [(cone,8,5080),(rim,4,2048)]:
        value=sample(layer,px-ex,pz-ez,pitch)-DATUM
        h+=(value-h)*ramp(q,r,r-380)
    r=np.maximum(abs(px),abs(pz))
    h+=(sample(ground,px,pz)-h)*ramp(r,4096.,3620.)
    local=r<=2048
    h[local]=floor[pz[local]//8+256,px[local]//8+256]
    # Continue the water datum through the western arm outside OSM coverage.
    h[(px< -2048)&(px> -4560)&(abs(pz)<1500)&(abs(h+9.)<.35)]=-10.97
    return encode_tin(points,h),apron


def aerial(cache):
    """2 m colour measurements. The exported fields are surface classes
    and luminance, never a photograph projected over the lanes."""
    z=16
    w=2**z*256
    p=(np.arange(2048)+.5-1024)*2/LAKE.cos
    x=((LAKE.x+p)/METRES+.5)*w-.5
    y=(.5-(LAKE.y-p)/METRES)*w-.5
    x0,x1=int(x.min()//256),int((x.max()+1)//256)+1
    y0,y1=int(y.min()//256),int((y.max()+1)//256)+1
    rgb=np.empty(((y1-y0)*256,(x1-x0)*256,3),dtype='u1')
    for j in range(y0,y1):
        for i in range(x0,x1):
            source=request(cache,f'photo-{z}-{i}-{j}.jpg',f'{JAPAN}/seamlessphoto/{z}/{i}/{j}.jpg')
            u,v=(i-x0)*256,(j-y0)*256
            rgb[v:v+256,u:u+256]=np.asarray(Image.open(source).convert('RGB'))
    yy,xx=np.meshgrid(y-y0*256,x-x0*256,indexing='ij')
    return np.stack([nd.map_coordinates(b,[yy,xx],order=1) for b in rgb.transpose(2,0,1)],axis=-1)

def courtyards(cache,src,wet,edge):
    """Separate the hardscape, leaf and ground-occlusion responses.
    Channel order is planar to keep the independent fields compressible."""
    r,g,b=aerial(cache).astype('f4').transpose(2,0,1)
    # Distinguish shaded conifers, spring leaves, and dry lawns. Red/green
    # chromaticity on its own cannot discriminate a blue shadow from cedar.
    signal=ramp(g-r,2.,15.)
    grass=ramp(g-b,9.,28.)*ramp(g-r,-15.,9.)
    green=np.maximum(signal*(.48+.52*ramp(g-b,-16.,12.)),grass)
    photo_tone=(r*.32+g*.44+b*.24)/255.
    local=photo_tone-nd.gaussian_filter(photo_tone,7)
    image=Image.new('L',(2048,2048))
    brush=ImageDraw.Draw(image)
    for rings in src['blocks']:
        for j,path in enumerate(rings):
            if len(path)>2:brush.polygon([(round(1023.5+x*.5),round(1023.5+z*.5)) for x,z in path],fill=int(j==0))
    wall=nd.distance_transform_edt(~np.array(image,dtype=bool)).astype('f4')*2
    axis=(np.arange(2048)-1023.5)*2.
    x,z=np.meshgrid(axis,axis)
    verge=sample(edge,x,z)
    built=np.maximum(ramp(wall,43.,12.),.67*ramp(verge,23.,7.))
    land=ramp(wet[:-1,:-1],.1,7.)
    green*=land
    hard=(.42+.58*ramp(b-r,-38.,-2.))*ramp(g-r,14.,0.)
    paved=built*land*ramp(green,.631,.087)*(.244+.74*hard)*(.63+.37*ramp(photo_tone,.22,.52))
    light=np.clip(.79+.41*local+.37*(photo_tone-.5),.41,1.)*(.576+.424*ramp(wall,0.,7.))
    def encode(a,steps):
        f=a.reshape(1024,2,1024,2).mean((1,3))
        f=nd.gaussian_filter(f,.41)
        v=np.rint(np.clip(f,0.,1.)*steps)/steps
        return np.rint(255*v).astype('u1').tobytes()
    result=encode(green,31)+encode(paved,15)+encode(1-(1-light)*land,31)
    return result,green


def palette(cache,ground,green):
    from ecology import shade
    r,g,nir=[reflectance(cache,LAKE,4,b) for b in ('B04','B03','B08')]
    ndvi=(nir-r)/(nir+r+70.)
    leaf=ramp(ndvi,.29,.70)
    canopy=leaf*(.49+.51*ramp(nir,280.,1380.))
    hue=np.clip((g+r-165.)/1610.,.07,1.)
    detail=hue-nd.gaussian_filter(hue,2.3)
    values=np.clip(.09+hue*.77+detail*.63,.06,.94)
    axis=480*np.sinh(((np.arange(768)+.5)/768.-.5)*6.48)
    x,z=np.meshgrid(axis,axis)
    def section(field,sun):
        light=sample(shade(ground,*sun),x,z,8)
        w=ramp(np.maximum(abs(x),abs(z)),4050.,3510.)
        layer=sample(field,x,z,12)
        if field is canopy:
            # Thin hedges can lie between Sentinel-2 pixel centres.
            v=sample(green,x,z,2.)
            verdure=np.maximum(layer*.817+.183*v,.614*v)
            layer+=ramp(np.maximum(abs(x),abs(z)),2048.,1700.)*(verdure-layer)
        return (np.rint(layer*31)*2+np.rint((1.+w*(light-1.))*3)*64).astype('u1').tobytes()
    return section(canopy,(-78,79,14))+section(values,(-75,24,-48))


def snow(cache,cone):
    # Late March and April reflectance delineate the same radial gullies
    # at different stages of melt. Blend *coverage*, not the satellite image.
    snow=0.
    for month,strength in [(3,.31),(4,.69)]:
        red=reflectance(cache,VOLCANO,month,'B04')
        high=nd.gaussian_filter(red,1.32)
        snow+=strength*ramp(.70*red+.30*high,894.,8160.)
    d=(np.arange(1024)-511.5)*12*LAKE.cos/VOLCANO.cos
    x,z=np.meshgrid(d,d)
    h=sample(cone,x,z)
    snow*=ramp(h,1800.,2400.)
    snow*=ramp(np.maximum(abs(x),abs(z)),5100.,4270.)
    return np.rint(snow*255).astype('u1').tobytes()


def build(cache):
    wide,cone,rim,lake=sample_sources(cache)
    src=json.loads((cache/'fuji-plan.json').read_text())
    ground=lake-DATUM
    road,floor,clear,edge,wet=street_levels(ground,src)
    terrain,apron=mesh(wide,cone,rim,ground,road,floor,edge,wet)
    def grid(a,factor):
        return np.diff(np.rint(a*factor),axis=1,prepend=0).astype('<i2').tobytes()
    parcels,green=courtyards(cache,src,wet,edge)
    fields=palette(cache,ground,green)
    streaks=snow(cache,cone)
    data=b''.join([grid(road,16),np.rint((floor-road)*16).astype('<i2').tobytes(),
                   clear.tobytes(),grid(apron,2),fields,terrain,streaks,parcels])
    blob=gzip.compress(data,compresslevel=9,mtime=0)
    print('Wrote',len(data),'bytes compressed to',len(blob))
    OUTPUT.parent.mkdir(exist_ok=True,parents=True)
    OUTPUT.write_bytes(blob)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('cache',type=Path)
    build(parser.parse_args().cache)
