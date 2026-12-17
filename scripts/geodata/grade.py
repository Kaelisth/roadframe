"""Filter downtown San Francisco ground returns for the driving mesh."""
from pathlib import Path
import numpy as np
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from terrain import field

STEP=20
N=240


def ramps(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)


def sample(points,sites):
    """Fit a tangent plane when observations surround the site. Where
    dense towers and bins occlude a street, regularise the grade to zero
    before extrapolating (and fade to the DEM outside the survey)."""
    tree=cKDTree(points[:,:2])
    for start in range(0,len(sites),4096):
        loc=sites[start:start+4096]
        d,i=tree.query(loc,48)
        delta=(points[i,:2]-loc[:,None,:])/10
        h=points[i,2]
        prior=np.median(h,axis=1)[:,None]
        rows=np.concatenate([np.ones((*h.shape,1)),delta],axis=-1)
        weights=1/(1+(d/12)**2)/(1+((h-prior)/(1.1+.125*d))**4)
        mat=rows.transpose(0,2,1)*weights[:,None,:]
        reg=.22+np.minimum(10,(d[:,0]/17)**3)
        system=mat@rows+reg[:,None,None]*np.diag([0.,1.,1.])
        plane=np.linalg.solve(system,mat@h[:,:,None])
        yield plane[:,0,0],d[:,0]


def ground(cache,cloud,lat,lon):
    m=(N+6)*5+1
    base=field(cache,lat,lon,m,4,14)
    h=np.frombuffer(base,offset=20,dtype='<i2').reshape(m,m)
    surface=nd.gaussian_filter(np.maximum(h,0.).astype('f8'),4.5)
    axis=(np.arange(m)-m//2)*4
    x,z=np.meshgrid(axis,axis)
    inside=(abs(x+170)<1500)&(abs(z)<1380)
    pts=cloud[(cloud[:,3]==2)&(cloud[:,2]>.1),:3]
    est,d=np.hstack(list(sample(pts,np.column_stack([x[inside],z[inside]]))))
    margin=np.minimum(1500-abs(x[inside]+170),1380-abs(z[inside]))
    amount=ramps(margin/120)*ramps((72-d)/40)
    surface[inside]+=amount*(est-surface[inside])
    # Keep the hillside out to the waterfront. A C1 roll-off to zero at
    # the perimeter avoids creating an impassable rim around the district.
    radius=(abs(x.astype('f8'))**6+abs(z.astype('f8'))**6)**(1/6)
    surface*=ramps((2356-radius)/785)
    grid=nd.gaussian_filter(surface,2.1)[15:-15:5,15:-15:5].copy()
    for _ in range(65):
        for a in (grid,grid.T):
            dif=np.diff(a,axis=1)
            flow=.48*(dif-np.clip(dif,-STEP*.238,STEP*.238))
            a[:,:-1]+=flow
            a[:,1:]-=flow
    grid=nd.gaussian_filter(grid,.53)
    grid=np.maximum(0.,np.rint(grid*32)).astype(int)
    assert not grid[::N].any() and not grid[:,::N].any()
    return grid


def encode(grid):
    """Predict from the three previous cells. Skip the flat border."""
    s=bytearray()
    repeat=0
    for h in np.diff(np.diff(np.pad(grid,((1,0),(1,0))),axis=0),axis=1).ravel():
        if h==0:
            repeat+=1
            if repeat==127:
                s.append(127)
                repeat=0
        else:
            if repeat:
                s.append(repeat)
                repeat=0
            if abs(h)<64:s.append(int(h)+192)
            else:s.extend((128,int(h)&255,(int(h)>>8)&255))
    if repeat:s.append(repeat)
    return bytes(s)


def main(folder):
    folder.mkdir(parents=True,exist_ok=True)
    from bay_city import scan,LAT,LON
    grid=ground(folder,scan(folder),LAT,LON)
    data=encode(grid)
    print('SF terrain',grid.shape,len(data),'centre height',grid[N//2,N//2]/32,
          'min/max',grid.min()/32,grid.max()/32)
    np.save(folder/'grid.npy',grid)
    Path('src/data/nob-hill.bin').write_bytes(data)


if __name__=='__main__':
    import sys
    main(Path(sys.argv[1]))
