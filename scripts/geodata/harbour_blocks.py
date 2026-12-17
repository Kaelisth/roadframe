"""Join façades traced by OpenStreetMap with IGN BD TOPO and surface heights.
The printed survey numbers and a few named sites are kept in the build
cache, not downloaded or interpreted from inside the browser.
"""
from collections import Counter
import json,struct,gzip,sys,math
from pathlib import Path

import numpy as np
import shapely as sh
from scipy.ndimage import binary_opening,gaussian_filter,median_filter
from scipy.spatial import cKDTree
from rasterio.features import shapes
from rasterio.transform import from_origin
from shapely.geometry import Polygon,MultiPolygon,shape
from monaco import chart,Grid,OUT,vectors,fetch

BD='https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment'
BOUNDS='&BBOX=1054500,6301400,1058750,6304400,EPSG:2154&SRSNAME=EPSG:2154&OUTPUTFORMAT=application/json'
NAMES={161769674:1,157719657:2,157719654:3,156242249:4,304229766:5,176722821:6,
       94252402:7,94400205:8}
COUNT=Counter()


def models(root):
    shells=[]
    vals=[]
    for filename,extra in [('mcBati.json',''),('mcBati2.json','&STARTINDEX=5000')]:
        f=root/filename
        fetch(f,BD+BOUNDS+extra)
        for obj in json.loads(f.read_text())['features']:
            a=obj['properties']
            if a.get('etat_de_l_objet') not in ('En service',None):continue
            house=sh.transform(sh.force_2d(shape(obj['geometry'])),lambda v:chart(*v.T))
            for poly in sh.get_parts(sh.buffer(house,0)):
                if poly.area<14:continue
                shells.append(poly)
                vals.append(a)
    return np.array(shells),vals


def buildings(root):
    ways,relations,_=vectors(root)
    consumed=set()
    for tags,members in relations.values():
        if 'building' not in tags:continue
        inner,outer=[],[]
        for i,role,kind in members:
            if kind!='w' or i not in ways:continue
            q=ways[i][1]
            if len(q)<4 or not np.allclose(q[0],q[-1]):continue
            poly=sh.buffer(Polygon(q),0)
            if role=='inner':inner.append(poly)
            else:
                outer.append((i,poly))
                consumed.add(i)
        for i,poly in outer:
            yield i,tags,poly.difference(sh.union_all(inner))
    for i,(tags,q) in ways.items():
        if i in consumed or tags.get('building','no') in ('no','roof','construction','ruins','shed','hut','carport'):continue
        if tags.get('location')=='underground' or len(q)<4 or not np.allclose(q[0],q[-1]):continue
        yield i,tags,sh.buffer(Polygon(q),0)


def floor_band(rows,radius,slice_=None):
    p=rows[:,:2]
    d=np.roll(p,-1,axis=0)-np.roll(p,1,axis=0)
    d/=np.linalg.norm(d,axis=1)[:,None]
    normal=np.column_stack([-d[:,1],d[:,0]])
    a=normal*((rows[:,4]*.5+radius)[:,None])
    def strip(r):
        return sh.buffer(Polygon(np.vstack([(p+a)[r],(p-a)[r][::-1]])),0)
    if slice_ is not None:return strip(slice_)
    return strip(
        np.r_[np.flatnonzero(rows[:,2]>1858),np.flatnonzero(rows[:,2]<1518)])


def levels(tags):
    for key in ('building:levels','levels'):
        try:return min(55,max(0,int(float(tags.get(key)))))
        except (TypeError,ValueError):pass
    return 0


def storey(q):
    try:return min(198,max(0,float(str(q).split('m')[0])))
    except ValueError:return 0


def parts(poly,m=12):
    for piece in sh.get_parts(poly):
        if piece.geom_type=='Polygon' and piece.area>m:
            yield sh.orient_polygons(piece)


def upper_contours(tin,mask,geo,level,area):
    # Use a coarse median to exclude poles, chimneys and tree crowns.
    m=binary_opening(mask&(tin>level),np.ones((3,3),'?'))
    if np.sum(m)*geo.a**2<.06*area:return
    for f,_ in shapes(m.astype('u1'),mask=m,transform=geo):
        a=shape(f)
        if a.area<96 or a.area<area*.037:continue
        yield sh.buffer(a,-.18).simplify(1.24)


class Blocks:
    def __init__(self,root):
        self.root=root
        self.ground,self.surface,self.ortho=(Grid(root,name) for name in ('tm','sm','ortho'))
        self.rows=np.load(root/'lap.npy')
        self.tree=cKDTree(self.rows[:,:2])
        self.no_build=floor_band(self.rows,1.34)
        self.tunnel=floor_band(self.rows,1.8,(self.rows[:,2]>1504)&(self.rows[:,2]<1871))
        # Pit structures are authored to their different day-of-race footprint.
        self.pits=sh.buffer(sh.LineString(self.rows[np.r_[np.flatnonzero(self.rows[:,2]>3195),
                                                    np.flatnonzero(self.rows[:,2]<136)],:2])
                             .offset_curve(20),11.9)
        self.site=self.no_build.union(self.pits)
        self.existing,self.attributes=models(root)
        self.index=sh.STRtree(self.existing)
        self.pieces=[]
        self.cache=[]

    def observe(self,poly):
        a,b,c,d=poly.bounds
        scale=np.clip(math.sqrt(poly.area/820.),.89,2.37)
        x=a+np.arange(scale*.5,c-a,scale)
        z=d-np.arange(scale*.5,d-b,scale)
        if not x.size or not z.size:return
        u,v=np.meshgrid(x,z)
        valid=sh.contains_xy(poly,u,v)
        if not valid.any():return
        xyz=np.stack([u,v],axis=-1)
        gr=self.ground(xyz)
        roof=self.surface(xyz)
        roof=median_filter(np.nan_to_num(roof),3)
        rgb=self.ortho(xyz[valid]).astype('f4')
        r,g,b=rgb.T
        sky=(r>g*1.196)&(r>b*1.274)&(r>87)
        if np.sum(valid)<3:return
        return gr,roof,valid,np.mean(sky)>.227,from_origin(a,d,scale,scale)

    def record(self,poly,index,bed,floor,eave,heightRoof,sty,storeys,place,dist,red,kind,flags=0):
        # CCW exteriors in our east/south chart. The game sees each footprint
        # with its basement, entrance shelf and eave as different heights.
        if eave-floor<2.12:return
        ground=floor-.22 if flags else min(bed-2.68,floor-2)
        if poly.intersects(self.tunnel):ground=max(ground,13.37)
        if eave-ground<1.75:return
        if place==4 and ground>10.1:
            # Only the central volume bridges the carriageway.
            ground=13.61
        seed=(index*1664525+1013904223)&0xff
        height=eave-floor
        if not storeys or abs(storeys*3.35-height)>max(5,height*.34):
            storeys=max(1,round(height/(3.63 if place else 3.16)))
        detail=dist<175 or place>0
        profile=sty or (1 if height>22 or seed<49 else 2 if seed%3!=0 else 3)
        if red and height<29:profile=2
        roof=0
        if red:roof=1
        if place:profile=1 if place in (4,5,6,8) else 2
        if place in (1,2,7):roof=2
        if place in (3,4,5,6):roof=0
        if place in (1,2,7):storeys={1:3,2:8,7:6}[place] if not flags else max(1,round(height/3.65))
        loft=0 if not roof else max(.89,min(heightRoof-eave,4.75))
        # Discard deep, skinny notches in the peripheral buildings.
        eps=.16 if place else .29 if detail else .58 if dist<450 else 1.05 if dist<1150 else 1.6
        simple=poly.simplify(eps,preserve_topology=True)
        rings=[]
        for k,ring in enumerate([simple.exterior,*simple.interiors]):
            if k and Polygon(ring).area<13:continue
            v=np.round(sh.get_coordinates(ring)[:-1]*12)
            v=v[np.any(v!=np.roll(v,1,axis=0),axis=1)]
            if len(v)>2:rings.append(v)
        if not rings or len(rings[0])>1900:return
        if any(np.abs(v).max()>32767 for v in rings):return
        attr=[round(ground*32),round(floor*32),round(eave*32),round(loft*32),
              min(255,storeys),profile,roof,seed,place,flags,len(rings)]
        self.pieces.append((dist,struct.pack('<4h7B',*attr)+b''.join(
            struct.pack('<H',len(ring))+ring.astype('<i2').tobytes() for ring in rings)))
        COUNT[kind]+=1
        COUNT['points']+=sum(len(r) for r in rings)
        if place:COUNT['named']+=1
        if red:COUNT['tile']+=1
        if flags:COUNT['penthouse']+=1
        self.cache.append([index,dist,attr,sh.to_wkb(poly,hex=True)])

    def add(self,poly,index,tags,source=None):
        if max(map(abs,poly.bounds))>2620:return
        q=sh.get_coordinates(poly)
        ds,ii=self.tree.query(q)
        i=ii[np.argmin(ds)]
        dist=float(np.min(ds))
        if dist>1750:return
        if dist>1160 and poly.area<51:return
        if dist>640 and poly.area<26:return
        if dist<72 and poly.intersects(self.site):
            for part in parts(poly.difference(self.site)):
                self.make(part,index,tags,source,dist,i)
        else:self.make(poly,index,tags,source,dist,i)

    def make(self,poly,index,tags,source,dist,i):
        place=NAMES.get(index,0)
        if source is None:
            candidates=self.index.query(poly,predicate='intersects')
            if candidates.size:
                overlap=sh.area(sh.intersection(poly,self.existing[candidates]))
                if overlap.max()>.06*poly.area:source=self.attributes[candidates[np.argmax(overlap)]]
        attrs=source or {}
        h=(attrs.get('hauteur') or 0)
        level=(attrs.get('altitude_minimale_sol') or 0.)
        crown=(attrs.get('altitude_maximale_toit') or 0.)
        low=level
        curb=level
        tiles=tags.get('roof:shape') in ('hipped','gabled','pyramidal')
        nb=levels(tags) or attrs.get('nombre_d_etages') or 0
        high=0
        step=0
        if dist<900 or index>0:
            measure=self.observe(poly)
            if measure is not None:
                g,tin,m,tiles,geo=measure
                if np.isfinite(g[m]).any():
                    l0,l1,base=np.nanpercentile(g[m],[4,24,49])
                    low=max(.19,l0)
                    curb=max(1.3,min(l1+.4,base))
                    # IGN heights sometimes include the retaining wall or
                    # the roof deck on the seaward side of an apartment.
                    if level and abs(curb-level)<12:curb=min(curb,level+1.31)
                    if dist<14 and not poly.intersects(self.tunnel):
                        curb=np.clip(curb,self.rows[i,3]-4.2,self.rows[i,3]+3.2)
                    tops=tin[m&(tin>curb+1.5)]
                    if tops.size>.185*np.sum(m):
                        r1,r2,r3,r4=np.percentile(tops,[28,56,77,92])
                        if r2>curb+2.68:
                            high=r2
                            if poly.area>440 and r3-r1>7.8 and dist<446 and place not in (1,2,3,5,7):
                                step=r1+(r3-r1)*.48
                                high=r1
                            if tiles:crown=max(r3,r4)
        if curb==0 and source is None:return
        if not high:
            manual=storey(tags.get('height','0'))
            if manual:high=curb+manual
            elif h>0:high=max(level+h,curb+2.47)
            elif nb:high=curb+nb*3.26
            else:high=curb+min(19.2,max(4.8,poly.area**.38))
        if place in (1,2,3,5,7):
            curb,high,crown={1:(42.,56.9,61.),2:(42.2,72.8,77.2),3:(41.6,52.,54.8),
                             5:(2.6,23.3,27.9),7:(45.1,69.4,74.7)}[place]
        if place in (4,6) and poly.intersects(self.tunnel):curb=max(curb,13.58)
        if place==8:high=43
        if high<=curb+2:high=curb+3.18
        typ=3 if tags.get('building') in ('office','retail','commercial') else 0
        kind='OSM' if index>0 else 'BD TOPO'
        self.record(poly,index,low,curb,high,crown,typ,nb,place,dist,tiles,kind)
        if step:
            for fragment in upper_contours(tin,m,geo,step,poly.area):
                for wing in parts(fragment.intersection(poly.buffer(-.41)),49):
                    # A second, inset shell preserves the stepped skyline.
                    self.record(wing,index+31,high+2.45,high,r3,max(crown,r4),typ,0,place,dist,tiles,'annex',1)

    def bake(self):
        base=[]
        for index,tags,building in buildings(self.root):
            for poly in parts(building):
                base.append(poly)
                self.add(poly,index,tags)
        base=np.asarray(base)
        around=sh.STRtree(base)
        for k,(poly,source) in enumerate(zip(self.existing,self.attributes)):
            hits=around.query(poly,predicate='intersects')
            if hits.size:
                other=sh.union_all(np.take(base,hits))
                if poly.intersection(other).area>.184*poly.area:continue
                poly=poly.difference(other)
            for part in parts(poly,18):self.add(part,-k-1,{},source)
        print(COUNT)
        self.pieces.sort(key=lambda a:a[0])
        data=struct.pack('<4sI',b'MCT1',len(self.pieces))+b''.join(b for _,b in self.pieces)
        (OUT/'blocks.bin').write_bytes(gzip.compress(data,mtime=0))
        print(len(data),'bytes, gzipped',(OUT/'blocks.bin').stat().st_size)
        (self.root/'plinth.json').write_text(json.dumps(self.cache,separators=(',',':')))


if __name__=='__main__':
    Blocks(Path(sys.argv[1])).bake()
