"""Recover a garden and hillside canopy inventory for the circuit.
Centre and approximate crown size are inferred, individual species
outside tagged OSM rows are artistic choices.
"""
import gzip,json,struct,sys
from collections import Counter,defaultdict
from pathlib import Path
import numpy as np
import shapely as sh
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from monaco import vectors,Grid,OUT
from harbour_blocks import floor_band

PALM,PINE,CYPRESS,LAUREL,OLEANDER=range(5)


def canopy(root):
    ways,_,nodes=vectors(root)
    dwellings=json.loads((root/'plinth.json').read_text())
    footprints=sh.from_wkb([q for k,d,a,q in dwellings if not a[9]])
    rows=np.load(root/'lap.npy')
    trees=[(t,q) for t,q in nodes.values() if t.get('natural')=='tree']
    road=cKDTree(rows[:,:2])
    sea=sh.from_wkb((root/'shores.wkb').read_bytes())
    shore=sh.buffer(sh.intersection(sea,sh.box(-1220,-1450,1750,1400)),1.54)
    no_go=floor_band(rows,3.21)
    buildings=sh.STRtree(footprints)
    parks=sh.union_all([sh.buffer(sh.Polygon(q),0) for t,q in ways.values()
                        if t.get('leisure') in ('park','garden') and len(q)>3])
    sh.prepare(parks)
    sh.prepare(shore)
    sh.prepare(no_go)
    floor,high,photo=[Grid(root,k) for k in ('tm','sm','ortho')]
    # Search maxima of canopy cover, offset by normalized elevation.
    x,z=np.meshgrid(np.arange(-989.,1592),np.arange(-1256.,901))
    q=np.stack([x,z],axis=-1)
    a=floor(q)
    h=np.clip(high(q)-a,0.,25.)
    r,g,b=photo(q).astype('f4').transpose(2,0,1)
    lightness=nd.gaussian_filter(g,1.1)
    plant=((g+.1)/(r+.1)>1.047)&(g-b>3)&(g>26)&(g<174)
    cover=nd.gaussian_filter(plant.astype('f4'),2.)
    rand=np.random.default_rng(123)
    field=cover*2.25+.0134*lightness+np.nan_to_num(h)*.106
    field=nd.gaussian_filter(field,1.22)+rand.normal(0,.01,cover.shape)
    peak=nd.maximum_filter(field,size=7)
    keep=(peak==field)&(cover>.24)&(a>1)
    places=q[keep]
    # The real street inventory gets priority over inferred canopy.
    survey=np.array([p for t,p in trees])
    plaza=np.array([[489,-480],[494,-488],[503,-493],[512,-497],[516,-505],
                    [518,-459],[526,-468],[539,-483],[547,-492],[553,-502],
                    [487,-556],[478,-563],[492,-569],[480,-576]])
    observations=np.vstack([plaza,survey,places])
    first=len(plaza)
    manual=first+len(survey)
    ds,ii=road.query(observations)
    sites=sh.points(observations)
    safe=(ds<1010)&(ds>8.81)&~sh.contains(no_go,sites)&~sh.contains(shore,sites)
    hits=buildings.query(sites,predicate='dwithin',distance=1.21)
    safe[hits[0]]=False
    used=defaultdict(list)
    result=[]
    stats=Counter()
    elev=floor(observations)
    canopyHeight=high(observations)-elev
    gridArea=sh.contains(parks,sites)
    for j,(point,d,i) in enumerate(zip(observations,ds,ii)):
        if not safe[j]:continue
        x,z=point
        y=elev[j]
        top=canopyHeight[j]
        s=rows[i,2]
        if not np.isfinite(y) or y<.9:continue
        if (s>3150 or s<187) and d<35 and x>rows[i,0]:continue
        if d<17.5 and 1514<s<1863 and y<14.6:continue
        if d<11.8 and s<1490:y=min(y,rows[i,3]+.25)
        if 19<x<68 and -12<z<253:continue
        if j>=manual and d>411 and not gridArea[j] and rand.random()<.47:continue
        if j>=manual and top>25.2:continue
        if j<first:kind=PALM
        elif j<manual and trees[j-first][0].get('genus')=='Areca':kind=PALM
        elif (392<x<799 and -706<z<-223 and d<90) or (d<22 and y<61):
            kind=rand.choice([PALM,PINE,LAUREL,CYPRESS],p=[.41,.204,.322,.064])
        elif gridArea[j]:kind=rand.choice([PALM,PINE,LAUREL,CYPRESS],p=[.118,.34,.471,.071])
        else:kind=rand.choice([PINE,LAUREL,CYPRESS],p=[.42,.492,.088])
        size=top if np.isfinite(top) and 3.7<top<21 else rand.uniform(5.23,11.89)
        if j>=manual and d<104 and top<3.64 and rand.random()<.45:
            size=rand.uniform(1.88,3.5)
            kind=OLEANDER
        if kind==PALM:size=np.clip(size,7.91,14.82)
        if kind==CYPRESS:size=np.clip(size,6.7,16.7)
        radius=size*[.422,.419,.123,.363,.68][kind]*rand.uniform(.861,1.192)
        radius=min(radius,d-6.24)
        ix,iz=int(x//7),int(z//7)
        threshold=radius*.47 if j>=manual else .89
        if any((x-a)**2+(z-b)**2<(threshold+m)**2 for l in range(iz-1,iz+2)
               for k in range(ix-1,ix+2) for a,b,m in used[(k,l)]):
            continue
        used[ix,iz].append((x,z,max(1.01,threshold)))
        stats['OSM' if j<manual and j>=first else 'plaza' if j<first else 'canopy']+=1
        stats[int(kind)]+=1
        result.append([x,y,z,size,radius,kind,d])
    print('trees',len(result),stats)
    a=np.array(result)
    print('near',[(r,int(sum(a[:,6]<r))) for r in (67,157,365)])
    a=a[a[:,6].argsort()]
    np.save(root/'canopy.npy',a)
    raw=np.round(a*[16,16,16,256,256,1,16]).astype('<i2')
    (OUT/'jardins.bin').write_bytes(gzip.compress(raw.tobytes(),mtime=0))


if __name__=='__main__':
    canopy(Path(sys.argv[1]))
