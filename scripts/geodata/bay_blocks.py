"""Reconstruct the street walls and measurable roof steps of the Bay Area.

The 2010 outlines are a useful cadastral split, not a current skyline. Fit
them to USGS returns, replace confirmed new towers from the engineering
inventory and keep old roof readings only where there are too few returns.
"""
from collections import Counter,defaultdict
import gzip
import math
from pathlib import Path
import struct

import numpy as np
from scipy.ndimage import gaussian_filter1d, label, binary_closing, map_coordinates
from scipy.spatial import cKDTree
import shapely as sg
from shapely.affinity import translate

from bay_city import K,ORIGIN,project
from grade import N,STEP

EDGE=2*math.pi*6378137
SIDE=EDGE/32768
Q=32
# Offset between the legacy survey and the B23 survey, estimated from
# returns along 15,933 long facades of buildings over 10 m tall.
EAST,SOUTH=.26,.69
REGION=sg.box(-1639,-1360,1308,1355)
SCALE=2048/2000


def pieces(polygon,area):
    if polygon.is_empty:return
    if not polygon.is_valid:polygon=sg.make_valid(polygon)
    if polygon.geom_type=='Polygon':
        if polygon.area>=area:yield polygon
    elif polygon.geom_type in ('GeometryCollection','MultiPolygon'):
        for part in polygon.geoms:yield from pieces(part,area)


def ground(xz,grid):
    return map_coordinates(grid,(xz[:,[1,0]]/STEP+N/2).T,order=1)


class Returns:
    def __init__(self,cloud,grid):
        c=cloud[cloud[:,3]==1,:3]
        self.points=c[c[:,2]>ground(c,grid)+2.4]
        self.tree=cKDTree(self.points[:,:2])
        self.grid=grid

    def sample(self,p):
        xmin,zmin,xmax,zmax=p.bounds
        r=.5*math.hypot(xmax-xmin,zmax-zmin)
        i=self.tree.query_ball_point(((xmin+xmax)/2,(zmin+zmax)/2),r)
        a=self.points[i]
        return a[sg.contains_xy(p,a[:,0],a[:,1])]

    def pavement(self,p):
        values=ground(sg.get_coordinates(p),self.grid)
        return min(values),max(values),np.median(values)


class Sites:
    def __init__(self,registry):
        self.rows=registry
        self.points=[project(r['the_geom']) for r in registry]
        self.tree=sg.STRtree(self.points)
        self.spatial=sg.get_coordinates(self.points)

    def nearest(self,p):
        ids=self.tree.query(p,predicate='contains')
        c=p.centroid
        if len(ids):
            which=np.argmin(np.linalg.norm(self.spatial[ids]-[c.x,c.y],axis=1))
            return self.rows[ids[which]]
        i=self.tree.nearest(c)
        if self.points[i].distance(p)<1.25:return self.rows[i]
        return {}


def integer(number):
    try:return round(float(number))
    except (TypeError,ValueError):return 0


def colour(photo,roof):
    # Median across the interior discards the strong blue cast of
    # street shadow, bright HVAC equipment and isolated vegetation.
    step=max(1.6,math.sqrt(roof.area)/11)
    x0,z0,x1,z1=roof.bounds
    x,z=np.meshgrid(np.arange(x0+step*.5,x1,step),np.arange(z0+step*.5,z1,step))
    good=sg.contains_xy(roof,x,z)
    if not good.any():return 0x977
    col=(SCALE*(x[good]/K+2200)).astype(int)
    row=(SCALE*(z[good]/K+2000)).astype(int)
    rgb=np.median(photo[row,col],axis=0)
    out=np.clip(np.rint((rgb*.54+[76,77,79])/17),5,14).astype(int)
    return int(out[0]<<8|out[1]<<4|out[2])


def contours(p):
    return [np.asarray(r.coords[:-1]) for r in (p.exterior,*p.interiors)
            if r==p.exterior or sg.Polygon(r).area>3.6]


def axis_of(p):
    # Orientation of the longest facade, modulo a right angle. This
    # behaves better than a bounding rectangle on triangular parcels.
    vertices=np.asarray(p.exterior.coords)
    sides=np.diff(vertices,axis=0)
    v=sides[np.argmax(np.sum(sides*sides,axis=1))]
    vx,vz=v/np.linalg.norm(v)
    return np.array([[vx,-vz],[vz,vx]])


def levels(pts,base,area,hint):
    """Look for broad, statistically supported returns. Use a stronger
    ground rejection on rooftops over a steep hill or tall structures."""
    floor=max(3.5,min(13,hint*.27))
    heights=pts[:,2]-base
    heights=heights[(heights>=floor)&(heights<338)]
    if heights.size<max(8,area*.046):return []
    bucket=np.bincount(np.rint(heights*2).astype(int),minlength=686)
    smooth=gaussian_filter1d(bucket.astype(float),1.55)
    peaks=np.where((smooth>np.roll(smooth,-1))&(smooth>=np.roll(smooth,1)))[0]
    found=[]
    for n in sorted(peaks,key=lambda k:-smooth[k]):
        h=n/2
        if any(abs(h-y)<3.5 for y in found):continue
        nearby=heights[abs(heights-h)<=1.55]
        if len(nearby)<max(8,min(58,area*.065),heights.size*.094):continue
        found.append(float(np.median(nearby)))
        if len(found)==4:break
    return sorted(found)


def inset(footprint,samples):
    """Trace separate wings on a grid aligned to the dominant building axis.
    Quantiles keep isolated antenna, tree and wall echoes out of the trace."""
    if len(samples)<12:return []
    centre=np.array(footprint.centroid.coords[0])
    turn=axis_of(footprint)
    local=(samples[:,:2]-centre)@turn
    size=max(1.7,min(3.75,math.sqrt(footprint.area)*.045))
    bins=np.floor(local/size).astype(int)
    bins+=2-bins.min(axis=0)
    mask=np.zeros(bins.max(axis=0)+3,dtype=bool)
    mask[tuple(bins.T)]=True
    parts,n=label(binary_closing(mask,np.ones((3,3)))|mask,np.ones((3,3)))
    groups=parts[tuple(bins.T)]
    outlines=[]
    for k in sorted(range(1,n+1),key=lambda i:-np.sum(groups==i))[:3]:
        pts=local[groups==k]
        if len(pts)<max(12,len(local)*.084):continue
        lo,hi=np.percentile(pts,[1.2,98.8],axis=0)
        if min(hi-lo)<2.3:continue
        cells=np.argwhere(parts==k)
        # Preserve notches when there is enough support for a non-rectangular wing.
        box=sg.box(*(lo-.38),*(hi+.38))
        if len(cells)>17 and len(cells)*size**2<box.area*.83:
            stripes=[]
            for row in np.unique(cells[:,0]):
                col=cells[cells[:,0]==row,1]
                for portion in np.split(col,np.flatnonzero(np.diff(col)>1)+1):
                    stripes.append(sg.box(row,portion[0],row+1,portion[-1]+1))
            trace=sg.union_all(stripes)
            extent=(np.floor(local/size).astype(int)).min(axis=0)-2
            shape=sg.transform(trace,lambda a:(a+extent)*size)
            box=shape.intersection(box).simplify(size*1.05)
        patch=sg.transform(box,lambda a:a@turn.T+centre)
        for p in pieces(patch.intersection(footprint),16):
            p=p.simplify(.56)
            if p.area>max(14,footprint.area*.036):outlines.append(p)
    return outlines


def outline(pts,footprint,datum,hint,is_tower=False):
    heights=levels(pts,datum,footprint.area,hint)
    if not heights:return
    # Very broad low echoes below a commercial tower often represent
    # overhangs above public space. Keep the actual tower sky profile.
    if is_tower:
        heights=[h for h in heights if h>=hint*.7 and h<hint*1.19]
        if not heights:return
    elif hint>20 and heights[-1]<.45*hint:return
    elif hint>6 and heights[0]<hint*.46 and heights[-1]>hint*.84:
        heights=[h for h in heights if h>=hint*.46]
    # Extend the dominant slab to the building edge. Every upper step must
    # land entirely on the preceding roof. Leave a slight ledge at the join.
    slabs=[(heights[0],[footprint])]
    for h in heights[1:]:
        base,prev=slabs[-1]
        if h<base+3.15:continue
        upper=pts[pts[:,2]>datum+h-1.25]
        patches=[]
        for lower in prev:
            rim=lower.buffer(-.36,join_style='mitre',mitre_limit=2)
            if rim.area<38:continue
            for part in pieces(rim,24):
                samples=upper[sg.contains_xy(part,upper[:,0],upper[:,1])]
                patches.extend(inset(part,samples))
        area=sum(p.area for p in patches)
        if not patches or area<max(24,.063*footprint.area):
            continue
        if area>sum(p.area for p in prev)*.888:
            slabs[-1]=(h,prev)
        else:
            slabs.append((h,patches))
    return slabs


def packets(key,style,year,storeys,cap,ground_y,slabs):
    """One whole polygon per tile crossing. A common datum for every slab
    prevents a raised wing from following the hill independently."""
    loops=[]
    for h,plots in slabs:
        for p in plots:
            loops.append((round(h*Q),contours(p)))
    n=len(loops)
    if n>31:raise ValueError('Too many roof steps')
    body=struct.pack('<IHhHHBB',key,style,round(ground_y*Q),year,cap,storeys,n)
    all_points=np.vstack([a for _,rings in loops for a in rings])
    xyz=all_points/K+[ORIGIN[0]+EDGE/2,EDGE/2-ORIGIN[1]]
    x,z=np.floor((xyz.min(axis=0)-8)/SIDE).astype(int)
    east,south=np.floor((xyz.max(axis=0)+8)/SIDE).astype(int)
    for tx in range(x,east+1):
        for tz in range(z,south+1):
            correction=1/math.cosh((EDGE*.5-SIDE*(tz+.5))/6378137)
            coords=np.rint((xyz-(np.array([tx,tz])+.5)*SIDE)*correction*Q)
            if np.max(abs(coords))>=32767:raise ValueError('Oversize building')
            pos=0
            out=bytearray(body)
            for h,rings in loops:
                out.extend(struct.pack('<HH',h,len(rings)))
                for ring in rings:
                    out.extend(struct.pack('<H',len(ring)))
                    out.extend(coords[pos:pos+len(ring)].astype('<i2').tobytes())
                    pos+=len(ring)
            yield (tx,tz),out


def register(inventory,cloud,stats):
    """Model tall inventory outlines only after confirming roof echoes,
    excluding proposed towers or incomplete construction sites."""
    for r in inventory:
        g=project(r['polygon'])
        if not REGION.contains(g):continue
        art=r.get('name','')
        parts=list(pieces(g,150))
        if not parts:continue
        p=max(parts,key=lambda item:item.area).simplify(.44)
        height=float(r.get('height_ft',0))*.3048
        pts=cloud.sample(p)
        datum=cloud.pavement(p)[2]
        if height<39 or np.sum(pts[:,2]>datum+height*.73)<max(17,p.area*.029):
            stats['unconfirmed']+=1
            continue
        if 'Transamerica Pyramid' in art:continue
        stats['confirmed']+=1
        yield p,r,height


# The three special low-rise models have reserved packet numbers. Match
# permanent survey keys before allocating indices to the remaining parcels.
ARCHITECTURE={'201006.0000550':118,'201006.0000687':159,'201006.0000706':165}


def plots(footprints,towers,stats):
    high=sg.STRtree([p for p,_,_ in towers])
    assigned=set(ARCHITECTURE.values())
    free=(i for i in range(12500) if i not in assigned)
    found=set()
    for r in footprints:
        index=ARCHITECTURE.get(r['sf16_bldgid'])
        if index is None:
            index=next(free)
        else:
            assert index not in found
            found.add(index)
        g=translate(project(r['shape']),EAST,SOUTH)
        if not REGION.contains(g) or g.area<18 or max(np.ptp(sg.get_coordinates(g),axis=0))>418:continue
        for item in sorted(high.query(g,predicate='intersects')):
            p=towers[item][0]
            # A coincident surveyed outline supersedes the legacy walls.
            if p.intersection(g).area>g.area*.72:
                g=None
                break
            g=g.difference(p.buffer(.05,join_style='mitre'))
        if g is None:continue
        for suffix,p in enumerate(pieces(g.simplify(.38),18)):
            if p.area/p.length<1.16:continue
            stats['footprints']+=1
            hint=max(0,float(r.get('hgt_median_m') or 0))
            assert suffix<16
            yield 1+index*16+suffix,p,hint,None
    if found!=assigned:raise ValueError('Check the recorded downtown landmarks against DataSF')
    for p,r,h in towers:yield 200000+int(r['objectid']),p,h,r


def compile_buildings(folder,footprints,registry,vintages,cloud,photo):
    stats=Counter()
    sites=Sites(vintages)
    district=defaultdict(list)
    rows=[]
    grid=np.load(folder/'grid.npy')/32
    returns=Returns(cloud,grid)
    towers=list(register(registry,returns,stats))
    print('Inventory',dict(stats),flush=True)
    for key,p,hint,tower in plots(footprints,towers,stats):
        parcel=sites.nearest(p)
        low,high,middle=returns.pavement(p)
        y=round(max(middle,high-min(2.32,max(1.22,hint*.21)))*Q)/Q
        inside=p.buffer(-min(.97,math.sqrt(p.area)*.036),join_style='mitre')
        pts=returns.sample(inside)
        years=integer(tower.get('completion_date')) if tower else integer(parcel.get('vintage'))
        year=years if 1830<=years<=2025 else 0
        floors=integer((tower or {}).get('stories_above_grade')) or integer(parcel.get('storeys'))
        kind=parcel.get('zone','')
        res=kind in ('MRES','SRES')
        style=0
        slabs=outline(pts,p,y,hint,bool(tower))
        if not slabs:
            if not 3.6<hint<=330:
                stats['low']+=1
                continue
            if len(pts)<p.area*.03 and not tower:
                stats['removed']+=1
                continue
            slabs=[(hint,[p])]
        else:stats['peaks']+=1
        top=slabs[-1][0]
        if not 3.5<top<340:continue
        if not 2.6<top/max(1,floors)<6.8 or not 1<=floors<=63:floors=0
        skin=(tower or {}).get('facade_material','')
        if 'glass' in skin or 'alumin' in skin:style=3
        elif 'stone' in skin or 'cotta' in skin or 'brick' in skin:style=2
        elif res and top<24 and (0<year<=1945 or parcel.get('material')=='D'):style=1
        elif 0<year<1952:style=2
        elif not tower and top>44 and year>=1983:style=3
        if res:style|=4
        if tower:style|=8
        if slabs[0][0]>62 and len(slabs)>1 and slabs[-1][0]-slabs[0][0]<15:style|=16
        # The two institutional parcels at the top of the hill extend far down
        # the plaza. Set their levels at their east-facing doors, not at the
        # maximum rear street elevation. Separate the connected school.
        if key==1889:y=96.1
        if key==2641:y=94.
        if key in (200506,200585,200261,1889,2641):style|=32
        if key==200281:style=8
        cap=colour(photo,p)
        for tile,chunk in packets(key,style,year,floors,cap,y,slabs):
            district[tile].append(chunk)
        stats['blocks']+=1
        stats['wings']+=sum(len(s) for _,s in slabs)
        stats['stepped']+=int(len(slabs)>1)
        stats['associated']+=int(bool(parcel))
        stats['year']+=int(year>0)
        stats['storeys']+=int(floors>0)
        stats['style'+str(style&3)]+=1
        rows.append((key,round(p.centroid.x,1),round(p.centroid.y,1),round(y,2),
                     int(p.area),round(hint,2),[round(u,1) for u,_ in slabs],style,
                     year,floors,(tower or {}).get('name',''),kind))
        if not len(rows)%1400:print(len(rows),flush=True)
    print('Fitted survey',dict(stats))
    # Human-readable numeric diagnostics only, kept alongside the raw input.
    import json
    (folder/'blocks.json').write_text(json.dumps(rows))
    raw=bytearray(b'SFC1')
    for (x,z),groups in sorted(district.items()):
        section=struct.pack('<H',len(groups))+b''.join(groups)
        raw.extend(struct.pack('<HHI',x,z,len(section)))
        raw.extend(section)
    encoded=gzip.compress(raw,compresslevel=9,mtime=0)
    print('District',len(raw),len(encoded),'tiles',sorted(district))
    Path('src/data/city/downtown-sf.bin').write_bytes(encoded)
