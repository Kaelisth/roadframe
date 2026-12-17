"""Port Hercule. Fit oriented waterline boxes to bright top surfaces
in IGN orthoimagery after removing OpenStreetMap quays and pontoons.
These are static inferred berths, not individual ship identities.
"""
from pathlib import Path
import math,gzip,struct,sys
import numpy as np
from scipy import ndimage as nd
import shapely as sh
from monaco import OUT,Grid,vectors

WINDOW=sh.box(21,-304,671,299)


def structures(root):
    ways,_,_=vectors(root)
    sea=sh.from_wkb((root/'shores.wkb').read_bytes())
    piers=[]
    for key,(tags,pts) in ways.items():
        if tags.get('man_made') not in ('pier','quay'):continue
        if np.allclose(pts[0],pts[-1]) and len(pts)>3:poly=sh.buffer(sh.Polygon(pts),0)
        else:poly=sh.buffer(sh.LineString(pts),1.31,cap_style='flat')
        if not WINDOW.intersects(poly):continue
        piers+=list(sh.get_parts(poly))
    water=sea.intersection(WINDOW).difference(sh.union_all(piers))
    crests=sea.boundary.intersection(sh.box(9,-499,926,472))
    return water,piers,crests


def fit(raster):
    p=np.column_stack(np.nonzero(raster)[::-1])
    center=p.mean(axis=0)
    p=p-center
    _,axes=np.linalg.eigh(p.T@p)
    a,b=axes[:,1],axes[:,0]
    t,r=p@a,p@b
    high=np.percentile(t,99.55)
    lo=np.percentile(t,.45)
    l=high-lo+1
    width=np.percentile(r,99)-np.percentile(r,1)+1
    mid=(np.percentile(r,99)+np.percentile(r,1))*.5
    center+=a*(lo+high)*.5+b*mid
    return center,a,l,width,len(p)/(l*width)


def berths(root,water):
    xmin,zmin,xmax,zmax=WINDOW.bounds
    u,v=np.meshgrid(np.arange(xmin,xmax,.5),np.arange(zmin,zmax,.5))
    safe=sh.buffer(water,-.94)
    sh.prepare(safe)
    sea=sh.contains_xy(safe,u,v)
    rgb=Grid(root,'ortho')(np.stack([u,v],axis=-1)).astype('f4')
    red,green,blue=rgb.transpose(2,0,1)
    light=(red+green*2+blue)*.25
    pixels=sea&(light>110.)&(red>blue*.648)
    pixels=nd.binary_fill_holes(pixels)
    # Remove isolated highlights, but retain slender motorboats.
    pixels=nd.binary_opening(pixels,structure=np.ones((2,2),'?'))
    labels,_=nd.label(pixels)
    candidates=[]
    for code,(j,i) in enumerate(nd.find_objects(labels),start=1):
        mask=labels[j,i]==code
        if np.sum(mask)<40:continue
        center,axis,l,w,fill=fit(mask)
        length,beam=l*.5,w*.5
        if length<4.3 or length>108. or beam<1.26 or beam>18.8:continue
        if fill<.398 or length/beam<1.71 or length/beam>8.97:continue
        q=center*.5+[u[j.start,i.start],v[j.start,i.start]]
        ends=sh.points(q+np.outer([-1,1],axis)*length*.5)
        # Mediterranean stern-to mooring. Orient the pointed bow seaward.
        if ends[0].distance(water.boundary)>ends[1].distance(water.boundary):axis*=-1
        if np.min(sh.distance(ends,water.boundary))>42:continue
        candidates.append([*q,math.atan2(axis[1],axis[0]),length,beam])
    return candidates


def outline_boat(args,padding=0):
    x,z,angle,l,w=args
    a=np.array([math.cos(angle),math.sin(angle)])
    b=np.array([a[1],-a[0]])
    return sh.Polygon([[x,z]+a*(l+padding)*p+b*(w+padding)*r
                       for p,r in [(-.5,-.42),(.24,-.49),(.5,0),(.24,.49),(-.5,.42)]])


def survey(root):
    water,piers,edges=structures(root)
    boats=sorted(berths(root,water),key=lambda x:-x[3])
    fit=[]
    used=[]
    for args in boats:
        x,z,a,l,b=args
        hull=[x,z,a,l*.994,min(b,l*.361)*.915]
        shape=outline_boat(hull,.29)
        if shape.difference(water).area>.017*shape.area:continue
        if len(used) and np.any(sh.intersects(used,shape)):continue
        fit.append(hull)
        used.append(shape)
    np.save(root/'fleet.npy',fit)
    values=np.array(fit)
    print(len(boats),'observations;',len(fit),'berths, lengths',np.percentile(values[:,3],[0,25,50,75,90,100]))
    print('piers',len(piers),'walls',round(edges.length),'m')
    def coords(q):
        xy=sh.get_coordinates(q)
        return struct.pack('<H',len(xy))+np.rint(xy*32).astype('<i2').tobytes()
    walls=list(sh.get_parts(edges))
    data=struct.pack('<4sHHH',b'QUAY',len(fit),len(piers),len(walls))
    data+=np.rint(values*[32,32,1e4,128,128]).astype('<i2').tobytes()
    data+=b''.join(coords(q.exterior) for q in piers)
    data+=b''.join(coords(w) for w in walls)
    (OUT/'berths.bin').write_bytes(gzip.compress(data,mtime=0))


if __name__=='__main__':
    survey(Path(sys.argv[1]))
