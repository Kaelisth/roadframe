"""Material survey for Port Hercule. The field stores vegetation cover,
indirect light and transport masks, never the orthophoto itself. Derive
the water occlusion from the same polygons as piers and moored hulls.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
import shapely as sh
from scipy.ndimage import distance_transform_edt, gaussian_filter
from rasterio import Affine
from rasterio.features import rasterize
from marina import outline_boat,structures
from monaco import OUT,Grid,vectors

N=1536
S=.875
X,Z=-336,-880
LIMIT=sh.box(X,Z,X+S*N,Z+S*N)
ROAD={'primary':8.3,'secondary':7.6,'tertiary':7.,'residential':5.35,'service':3.63,
      'steps':1.9,'footway':1.86,'path':1.19,'pedestrian':3.61,'cycleway':1.74}


def mask(items):
    return rasterize(items,out_shape=(N,N),transform=Affine(S,0,X,0,S,Z),dtype='float32')


def curves(ways):
    borders=[]
    green=[]
    footprints=[]
    for tags,p in ways.values():
        shape=sh.LineString(p)
        if not LIMIT.intersects(shape) or 'tunnel' in tags:continue
        if sh.is_ring(shape):
            poly=sh.Polygon(shape)
            if tags.get('leisure') in ('garden','park') or tags.get('landuse') in ('grass','flowerbed','forest','meadow'):
                green.append((poly,.53 if tags.get('leisure')=='park' else .76))
            if tags.get('building') and tags.get('building') not in ('roof','bridge'):
                footprints.append((poly,1))
        h=tags.get('highway','').replace('_link','')
        if h in ROAD:
            w=ROAD[h]
            path=sh.Polygon(shape) if tags.get('area')=='yes' and sh.is_ring(shape) else sh.buffer(shape,w*.49)
            borders.append((path,.31 if w<3.63 else .97))
    return mask(sorted(borders,key=lambda p:p[1])),mask(green),mask(footprints)


def bake(root):
    ways,_,_=vectors(root)
    path,green,walls=curves(ways)
    print('roads, gardens, roofs',*[np.count_nonzero(m) for m in [path,green,walls]])
    eye=Grid(root,'ortho')
    tm,sm=Grid(root,'tm'),Grid(root,'sm')
    cover=np.zeros((N,N),np.float32)
    luma=cover.copy()
    obstacle=cover.copy()
    for z0 in range(0,N,96):
        rows=np.s_[z0:z0+96,:]
        y,x=np.mgrid[z0:z0+96,:N]
        p=np.stack([X+(x+.5)*S,Z+(y+.5)*S],axis=-1)
        rgb=eye(p).astype('f4')
        a,b,c=np.moveaxis(rgb,2,0)
        light=(a+2*b+c)*.25
        leaf=(b-a-.08*np.maximum(0,a-b))/np.maximum(light,36)
        cover[rows]=np.clip(5.2*leaf+.092,0,1)*np.clip((b-c+3.)/17,0,1)
        luma[rows]=np.clip(light/239.,.11,.95)
        obstacle[rows]=np.nan_to_num(sm(p)-tm(p))
    roof=np.maximum(walls,np.clip(obstacle/5.,0,1))
    # Use local texture energy and low-pass intensity. Mask rooftops
    # to avoid burning a different facade or parked car into a plaza.
    light=gaussian_filter(luma,.92)
    fine=np.clip(luma-light,-.105,.105)
    exposure=1-.33*gaussian_filter(roof,3.21)-.17*gaussian_filter(roof,.94)
    albedo=(.31+.416*light+.29*fine)*exposure
    garden=np.maximum(green*(1.-np.clip(path*2,0,1)),gaussian_filter(cover,.46))
    # Two radii: direct hull contact and a broader penumbra.
    _,piers,_=structures(root)
    fleet=np.load(root/'fleet.npy')
    occluders=[(p,1.) for p in piers]+[(outline_boat(row),1.) for row in fleet]
    sea=mask([(sh.from_wkb((root/'shores.wkb').read_bytes()),1.)])
    contact=mask(occluders)
    d=distance_transform_edt(sea)*S
    close=gaussian_filter(contact,.83)
    shadow=gaussian_filter(contact,3.5)
    depth=(1-np.exp(-d*.45))*.55+(1-np.exp(-d*.079))*.45
    marine=np.clip(.158+depth*.571-close*.433-shadow*.286,.065,.73)
    # Red describes plant cover on land and contains no vessel colours.
    shade=np.where(sea>0,marine,albedo)
    img=np.stack([garden,shade,path],axis=-1)
    img=np.rint(np.clip(img,0,1)*255).astype('u1')
    dest=OUT/'inlet.webp'
    Image.fromarray(img).save(dest,quality=88,method=6)
    with Image.open(dest) as encoded:
        loss=np.array(encoded).astype(float)-img
        print(dest.stat().st_size,'bytes; MAE',np.abs(loss).mean((0,1)))


if __name__=='__main__':
    bake(Path(sys.argv[1]))
