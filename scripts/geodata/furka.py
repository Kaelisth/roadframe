"""Prepare Alpine TIN, driving surface and material weights in survey metres.
Requires the separate Swiss cache and OSM district plan. The highway uses
OSM for rights/plan, swissTLM3D for gradient, swissALTI3D for the cut slopes.
"""
import argparse
import gzip
import json
from pathlib import Path
import struct

import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree, Delaunay
import rasterio

from ecology import ramp,shade
from passline import ascent
from swiss import BASE,WEST,SOUTH,N,LON,LAT,to_grid,sheets

RADIUS=3072
METRES=12
STEER=3
OUT=Path('src/data/relief')


def build_field(cache,photo=False):
    dst=cache/('albedo.npy' if photo else 'mountains.npy')
    if dst.exists():return np.load(dst)
    # One sample per 2 m pixel. Transform the grid before resampling
    # so the narrow ribbon and the rock lips use the very same CRS.
    tiles=sheets(cache,'swissimage-dop10' if photo else 'swissalti3d','2')
    bands=3 if photo else 1
    shape=(bands,N*500,N*500)
    data=np.empty(shape,dtype='u1' if photo else 'f4')
    for (x,y),name in tiles.items():
        i=x-WEST
        j=N-1-(y-SOUTH)
        with rasterio.open(name) as tile:
            piece=tile.read()
            assert piece.shape==data[:,:500,:500].shape
            data[:,j*500:(j+1)*500,i*500:(i+1)*500]=piece
    if not photo:
        data-=BASE
        assert np.isfinite(data).all() and abs(data).max()<2048
    d=np.arange(-RADIUS,RADIUS+1,2)
    world=np.empty((bands,len(d),len(d)),dtype=data.dtype)
    for j in range(0,len(d),96):
        x,z=np.meshgrid(d,d[j:j+96])
        # Project the patch corners on a 32 m lattice. Bilinear residual
        # here is below a millimetre and avoids millions of datum shifts.
        px,pz=np.meshgrid(d[::16],d[j:j+97:16])
        if pz.shape[0]<2:px,pz=np.meshgrid(d[::16],[d[j],d[j]+32])
        a,b=to_grid(px,pz)
        uv=np.meshgrid(np.arange(x.shape[0])/16,np.arange(x.shape[1])/16,indexing='ij')
        ix=(nd.map_coordinates(a,uv,order=1)-WEST*1000)*.5-.5
        iy=((SOUTH+N)*1000-nd.map_coordinates(b,uv,order=1))*.5-.5
        assert np.min(ix)>0 and np.min(iy)>0 and max(np.max(ix),np.max(iy))<N*500-1
        for k in range(bands):
            world[k,j:j+96]=nd.map_coordinates(data[k],[iy,ix],order=1)
    result=world if photo else world[0]
    np.save(dst,result)
    return result


def sample(grid,x,z,pitch=2):
    mid=(grid.shape[-1]-1)*.5
    return nd.map_coordinates(grid,[mid+z/pitch,mid+x/pitch],order=1,mode='nearest')


def roadbed(cache,alps):
    track,chain=ascent(cache)
    src=json.loads((cache/'furka-plan.json').read_text())
    assert abs(src['lon']-LON)<1.e-6 and abs(src['lat']-LAT)<1.e-6
    # Fit adjacent roads to the DTM, with one height at shared endpoints.
    # Do not bridge the gap between two stacked hairpins in plan view.
    trunk=cKDTree(track[:,:2])
    paths=[track]
    for r in src['runs']:
        points=np.asarray(r['points'])
        t=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(points,axis=0),axis=1))]
        if t[-1]<.01:continue
        steps=np.linspace(0,t[-1],int(t[-1]/.8)+2)
        xy=np.stack([np.interp(steps,t,axis) for axis in points.T],axis=1)
        d,_=trunk.query(xy)
        y=sample(alps,*xy.T)
        y=nd.gaussian_filter1d(y,4.25,mode='nearest')
        paths.append(np.column_stack((xy,y))[d>5.4])
    trees=np.vstack(paths)
    kd=cKDTree(trees[:,:2])

    def grid(x,z):
        bed=sample(alps,x,z)
        dist,k=kd.query(np.stack((x,z),axis=-1))
        gap,main=trunk.query(np.stack((x,z),axis=-1))
        # Do not let a coarser access ramp tilt the main carriageway.
        conflict=(k>=len(track))&(gap<7.62)
        dist[conflict]=gap[conflict]
        k[conflict]=main[conflict]
        y=trees[k,2]
        trunk_mask=k<len(track)
        # Along-track linear interpolation on the two neighbouring stations
        # removes the half-metre stair steps in the attitude filter.
        l=np.clip(k[trunk_mask],1,len(track)-2)
        t=track[l+1]-track[l-1]
        rel=np.c_[x[trunk_mask],z[trunk_mask]]-track[l,:2]
        u=np.sum(t[:,:2]*rel,axis=1)/np.maximum(.01,np.sum(t[:,:2]**2,axis=1))
        y[trunk_mask]+=t[:,2]*np.clip(u,-1.15,1.15)
        factor=ramp(dist,6.34,10.44)
        # Close the road cut rapidly on the outside of a bend. On the uphill
        # side, leave room for the retaining works and the painted edge.
        return y+factor*(bed-y),dist

    sites=np.arange(-256,257)*METRES
    x,z=np.meshgrid(sites,sites)
    field,margin=grid(x,z)
    # Store only the 3 m samples near a road. A span index means the main
    # thread never has to redo a nearest-neighbour query on a driving tick.
    hubs=np.argwhere(margin<=32)
    occupied=np.zeros((2049,2049),bool)
    occupied[hubs[:,0]*4,hubs[:,1]*4]=True
    candidate=nd.maximum_filter(occupied,size=5,mode='constant')
    j,i=np.nonzero(candidate)
    xx,zz=(i-1024)*STEER,(j-1024)*STEER
    fine,dist=grid(xx,zz)
    keep=dist<18
    i,j,xx,zz,dist,fine=(v[keep] for v in (i,j,xx,zz,dist,fine))
    # Tight consistency around the hotel's actual foundation. It is
    # between two road levels and must not rest on the uphill one.
    assert len(i)>32000
    values=np.rint(fine*32)
    assert np.max(abs(values))<32767
    levels=values.astype('<i2')
    linear=j*2049+i
    breaks=np.r_[0,np.where(np.diff(linear)!=1)[0]+1,len(linear)]
    spans=[struct.pack('<I',len(breaks)-1)]
    for a,b in zip(breaks,breaks[1:]):
        spans.append(struct.pack('<IH',int(linear[a]),int(b-a)))
        spans.append(levels[a:b].tobytes())
    print('Verge grid',len(i),'samples in',len(breaks)-1,'spans')
    return field,margin,np.c_[xx,zz,levels/32,dist],b''.join(spans)


def appearance(cache,alps):
    rgb=build_field(cache,True).astype('f4')
    r,g,b=rgb
    # SWISSIMAGE luminance, neutral stone and alpine-grass membership.
    # Compress cast shadows since sun and moving cloud are relit in engine.
    color=(.30*r+.58*g+.12*b)
    grass=ramp((g-b)/(g+b+27.),.003,.353)*ramp((g-r)/(g+r+36.),-.113,.031)
    value=(color-31.)/184.
    relief=alps-nd.gaussian_filter(alps,3.)
    value=np.clip(value*.937+.13*np.tanh(relief/1.5)+.074,.044,.989)
    d=480*np.sinh(((np.arange(768)+.5)/768-.5)*6.48)
    x,z=np.meshgrid(d,d)
    local=1.-ramp(np.maximum(abs(x),abs(z)),2540.,3064.)
    mass=.19+local*(sample(grass,x,z)-.19)
    light=.48+local*(sample(value,x,z)-.48)
    def encode(base,sun):
        opened=1.-local*(1.-sample(shade(alps[::4,::4],*sun),x,z,8))
        return (np.rint(np.clip(base,0,1)*63)+64*np.rint(opened*3)).astype('u1').tobytes()
    return encode(mass,(-78,79,14))+encode(light,(-75,24,-48))


def peaks(cache,alps,deck,margin,fine):
    from pydelatin import Delatin
    region=np.load(cache/'skyline.npy').astype('f4')-BASE
    total=np.arange(-88,89)*96
    x,z=np.meshgrid(total,total)
    apron=sample(region,x,z,32)
    # Same triangular apron lattice as Grade.sample() outside the DTM.
    apron=nd.gaussian_filter(apron,.62)*ramp(np.maximum(abs(x),abs(z)),6144.,3408.)
    apron[56:121,56:121]=deck[::8,::8]
    def simplify(data,count,pitch):
        tin=Delatin(data.astype('f4'),max_points=count)
        p=np.rint(tin.vertices[:,:2]).astype('i')
        p[:,1]=len(data)-1-p[:,1]
        return (p-len(data)//2)*pitch
    remote=simplify(region,22600,32)
    remote=remote[np.max(abs(remote),axis=1)>3264]
    near=simplify(alps,37400,2)
    # Concentrate a second band of high-frequency detail in sight of
    # the glacier turn, where even the short rock cuts occupy much of a frame.
    detail=simplify(alps[1280:1793,1280:1793],7260,2)
    local=np.vstack([near,detail])
    small=fine[fine[:,3]<11.8]
    roadxy=small[:,:2].astype(int)
    kd=cKDTree(roadxy)
    local=local[kd.query(local)[0]>3.32]
    xy=np.unique(np.vstack([roadxy,local,remote]),axis=0)
    px,pz=xy[np.lexsort((xy[:,0],xy[:,1]))].T
    radius=np.maximum(abs(px),abs(pz))
    height=sample(alps,px,pz)
    height+=ramp(radius,2650.,3100.)*(sample(region,px,pz,32)-height)
    connected=kd.query(np.c_[px,pz])
    a=connected[0]==0.
    # Keep the exact grid samples and diagonal beneath the full road
    # width. The tall slope on the other side of the cut is not smoothed.
    height[a]=small[connected[1][a],2]
    height[~a & (connected[0]<8)]-=.38
    mesh=Delaunay(np.c_[px+pz*.00023,pz])
    tri=mesh.simplices[:,[0,2,1]]
    tri=np.take_along_axis(tri,(np.argmin(tri,axis=1)[:,None]+np.arange(3))%3,axis=1)
    tri=tri[np.argsort(tri[:,0],kind='stable')]
    a,b,c=tri.T
    area=(pz[b]-pz[a]).astype('i8')*(px[c]-px[a])-(pz[c]-pz[a]).astype('i8')*(px[b]-px[a])
    assert area.min()>0 and area.sum()==2*40960**2
    h=np.rint(height*16).astype('i')
    print('Furka',len(px),'points',len(tri),'triangles, height range',h.min()/16.,h.max()/16.)
    assert np.max(np.abs(h))<32768 and np.max(np.maximum(b,c)-a)<65536
    def delta(raw):
        return np.diff(raw,prepend=0).astype('<i2').tobytes()
    data=b''.join([struct.pack('<II',len(px),len(tri)),delta(px),delta(pz),delta(h),
                   delta(a),(b-a).astype('<u2').tobytes(),(c-a).astype('<u2').tobytes()])
    return data,apron


def bake(cache):
    alps=build_field(cache)
    deck,margin,fine,spans=roadbed(cache,alps)
    terrain,apron=peaks(cache,alps,deck,margin,fine)
    fields=appearance(cache,alps)
    def grid(a,multiplier):
        v=np.round(a*multiplier)
        assert np.max(abs(v))<32768
        return np.diff(v,axis=1,prepend=0).astype('<i2').tobytes()
    raw=b''.join([grid(deck,16),bytes(513*513*2),np.clip(np.rint(margin),0,255).astype('u1').tobytes(),
                  grid(apron,2),fields,terrain,spans])
    packed=gzip.compress(raw,compresslevel=9,mtime=0)
    print(len(raw),'bytes,',len(packed),'deflated')
    assert len(raw)<6200000
    (OUT/'furka.bin').write_bytes(packed)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    bake(parser.parse_args().cache)
