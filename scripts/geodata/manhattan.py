"""Reduce NYC Open Data surveys to measured walls, eaves and roof planes.

City of New York, Office of Technology and Innovation. DA12 and DA19 of the CityGML
3-D Building Model (tnru-abg2), registered against Building Footprints
(5zhs-2jue). See README.md for source dates and the list of substitutions.
All transverse coordinates are converted *before* tile partitioning.
"""
import argparse
import gzip
import hashlib
import json
import math
import re
import struct
import zlib
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlencode

import mapbox_earcut
import numpy as np
from pyproj import Transformer
from shapely.geometry import Polygon, shape
from shapely import transform, union_all

from ecology import request
from ny_towers import TOWERS, SKINS, tower

GML='https://s-media.nyc.gov/agencies/oti/DA_WISE_GML.zip'
BINS='https://data.cityofnewyork.us/resource/5zhs-2jue.geojson'
REGIONS={
    'dumbo':(-73.98990,40.70193,1070,'dumbo.geojson'),
    'midtown':(-73.9855,40.758,1160,'circle.geojson'),
    'downtown':(-74.00634,40.71065,1270,'downtown.geojson'),
}
# These storefronts already carry a screen rig surveyed against the OSM
# walls. Keep that base, the TKTS stairs, and the Empire State landmark.
BUILT={1024714,1022624,1022610,1024706,1024686,1076844,1024727,1022581,
       1085637,1024757,1015862,3413769}  # Jane's Carousel has a moving model.
FEET=1200/3937
EDGE=2*math.pi*6378137
SIDE=EDGE/32768
STATE=Transformer.from_crs(4326,2263,always_xy=True)
PROJECT=Transformer.from_crs(2263,3857,always_xy=True)
MAGIC=b'NYC1'
Q=32


def rows(archive,area):
    """Stream selected ZIP members. Check each source CRC before
    committing any output. Never materialise a whole XML document."""
    with archive.open('rb') as file:
        header=file.read(71)
        if header[:4]!=b'PK\x03\x04' or not header[30:].startswith(f'DA_WISE_GMLs/DA{area}_'.encode()):
            raise ValueError('Unexpected delivery area, refresh the ZIP range')
        crc=0
        decoder=zlib.decompressobj(-15)
        carry=b''
        while block:=file.read(1<<18):
            raw=decoder.decompress(block)
            crc=zlib.crc32(raw,crc)
            *records,carry=(carry+raw).split(b'</core:cityObjectMember>')
            yield from records
        if not decoder.eof or crc!=struct.unpack_from('<I',header,14)[0]:
            raise ValueError('Incomplete NYC survey')


def inventory(cache,place):
    lon,lat,radius,file=REGIONS[place]
    url=BINS+'?'+urlencode({'$where':f'within_circle(the_geom,{lat},{lon},{radius})','$limit':10000})
    raw=request(cache,file,url).read_bytes()
    print(place,hashlib.sha256(raw).hexdigest())
    out={}
    for f in json.loads(raw)['features']:
        p=f['properties']
        if p.get('feature_code')!='2100' or p.get('last_status_type')=='Marked for Construction':
            continue
        bid=int(p.get('bin') or 0)
        if not bid or bid in BUILT or bid%1000000==0:continue
        if bid//1000000!=(3 if place=='dumbo' else 1):continue
        parcel=transform(shape(f['geometry']),lambda xy:np.array(STATE.transform(*xy.T)).T).buffer(0)
        # The numbered building can have several parcels (garages, shared
        # podiums). Separate these with the stable agency identifier.
        if not parcel.is_empty:
            key=(bid,int(p['doitt_id']))
            out[key]=(parcel,int(p.get('construction_year') or 0),float(p.get('height_roof') or 0)*FEET)
    return out


def register(source,now):
    offsets=[]
    for key,row in source.items():
        if key not in now:continue
        current=now[key][0]
        ring=re.search(rb'<bldg:GroundSurface\b.*?<gml:posList>(.*?)</gml:posList>',row,re.S)
        if not ring:continue
        former=Polygon(np.fromstring(ring[1],sep=' ').reshape(-1,3)[:,:2]).buffer(0)
        if former.is_empty or abs(current.area-former.area)>current.area*.004:continue
        offsets.append(np.array(current.centroid.coords[0])-np.array(former.centroid.coords[0]))
    if len(offsets)<100:raise ValueError('Registration failed')
    offset=np.median(offsets,axis=0)
    print('Reference buildings',len(offsets),'median offset east/north (m)',offset*FEET)
    return offset


def gml(row,offset):
    surfaces=[]
    for s in re.finditer(rb'<bldg:(\w+Surface)\s(.*?)</bldg:\1>',row,re.S):
        for poly in re.findall(rb'<gml:Polygon>(.*?)</gml:Polygon>',s[2],re.S):
            parts=[]
            for ring in re.findall(rb'<gml:posList>([^<]+)',poly):
                p=np.fromstring(ring,sep=' ').reshape(-1,3)[:-1]
                p[:,:2]+=offset
                if len(p)>=3:parts.append(p)
            if parts:surfaces.append((s[1],parts))
    return surfaces


def boundary(geometry):
    if geometry.geom_type=='MultiPolygon':
        for poly in geometry.geoms:yield from boundary(poly)
    elif geometry.geom_type=='Polygon':
        yield [np.array(r.coords)[:-1,:2] for r in [geometry.exterior,*geometry.interiors]]


def compatible(old,current,height,year):
    if not old:return False
    footprints=[Polygon(r[0][:,:2],[hole[:,:2] for hole in r[1:]]).buffer(0)
                for kind,r in old if kind==b'GroundSurface']
    if not footprints:return False
    footprint=union_all(footprints)
    if footprint.is_empty:return False
    overlap=footprint.intersection(current).area/max(1,footprint.union(current).area)
    if overlap<.81:return False
    xyz=np.vstack([p for _,rings in old for p in rings])
    measured=float(np.ptp(xyz[:,2]))*FEET
    if measured<3 or measured>590:return False
    # A point roof height can exclude the mast or refer to a lower terrace.
    # Do not flatten such a roof. Reject post-survey replacements and growth.
    if height>measured*1.18+5:return False
    if year>2015 and abs(measured-height)>max(6,.13*height):return False
    return True


def massing(old,current,height):
    if old:
        base=min(np.min(p[:,2]) for k,parts in old if k==b'GroundSurface' for p in parts)
        for kind,parts in old:
            for p in parts:p[:,2]=(p[:,2]-base)*FEET
            yield kind,parts
    else:
        for ring in boundary(current):
            yield b'GroundSurface',[np.column_stack([r,np.zeros(len(r))]) for r in ring]


def panels(surfaces):
    """Weld identical survey positions. Most panels consist of two XZ
    points at two heights, so a pair of opposite corners is sufficient.
    Other faces retain holes and sloping roof planes by triangulation."""
    verts={}
    ground=[]
    walls=[]
    faces=[]
    for kind,rings in surfaces:
        ids=[]
        for ring in rings:
            path=[]
            for v in ring:
                point=tuple(v)
                index=verts.setdefault(point,len(verts))
                if not path or path[-1]!=index:path.append(index)
            if len(path)>1 and path[-1]==path[0]:path.pop()
            if len(path)<3:
                if not ids:break
                continue
            ids.append(path)
        if not ids:continue
        if kind==b'GroundSurface':
            for i,part in enumerate(ids):
                ground.extend([len(part) if not i else -len(part),*part])
            continue
        p=rings[0]
        if kind==b'WallSurface' and len(p)==4 and len(ids)==1 and len(ids[0])==4:
            for a in range(4):
                b,c,d=(a+1)&3,(a+2)&3,(a+3)&3
                if p[a,2]>=p[b,2] or p[a,2]!=p[d,2] or p[b,2]!=p[c,2]:continue
                if (p[a,:2]==p[b,:2]).all() and (p[c,:2]==p[d,:2]).all():
                    walls.append((ids[0][a],ids[0][c]))
                    break
            else:
                a=None
            if a is not None:continue
        # Project the face into its largest coordinate plane. Remove repeated
        # vertices by following the welded indices, not the original rings.
        normal=np.cross(p,np.roll(p,-1,axis=0)).sum(axis=0)
        axis=int(np.argmax(np.abs(normal)))
        if abs(normal[axis])<1.:continue
        which=np.array([(axis+1)%3,(axis+2)%3])
        index=[i for path in ids for i in path]
        local={verts[tuple(q)]:q for r in rings for q in r}
        chart=np.array([local[i] for i in index],dtype='f8')[:,which]
        ends=np.cumsum([len(s) for s in ids],dtype=np.uint32)
        tri=mapbox_earcut.triangulate_float64(chart,ends).reshape(-1,3)
        # Local triples are (east, south, up). The renderer swizzles the last
        # two axes, and CityGML orders every surface from outside.
        if normal[axis]<0:tri=tri[:,::-1]
        patch=np.take(index,tri)
        if kind in SKINS:
            if len(verts)>8192:raise ValueError('Crown index overflow')
            patch[:,0]+=SKINS[kind]<<13
        faces.extend(patch.tolist())
    return verts,ground,walls,faces


def model(key,source,entry,offset):
    current,year,height=entry
    row=source.get(key)
    original=gml(row,offset) if row else None
    custom=key[0] in TOWERS
    old=not custom and compatible(original,current,height,year)
    if not old and (not 3<height<585 or current.area*FEET**2<7):return
    surfaces=list(massing(original if old else None,current,height))
    if not surfaces:return
    if custom:surfaces.extend(tower(key[0],current))
    # Project once over the complete building. Height is already in metres.
    points=np.vstack([r for _,rings in surfaces for r in rings])
    east,north=PROJECT.transform(points[:,0],points[:,1])
    x,z=np.array(east)+EDGE/2,EDGE/2-np.array(north)
    if np.ptp(x)>572 or np.ptp(z)>572:return
    x0,z0=np.mean(x),np.mean(z)
    vertices=np.column_stack([np.rint((x-x0)*16),np.rint((z-z0)*16),np.rint(points[:,2]*Q)]).astype('i8')
    k=0
    for _,rings in surfaces:
        for i,p in enumerate(rings):
            rings[i]=vertices[k:k+len(p)]
            k+=len(p)
    verts,ground,walls,tris=panels(surfaces)
    if not ground or old and not walls:return
    if max(len(verts),len(ground),len(walls),len(tris))>=32767:raise ValueError(key)
    # Store the real physical roof level separately from high antennas.
    crown=max(0,vertices[:,2].max()/Q)
    ceiling=crown if old or custom else height
    official=height if old and 6<height<=ceiling and height>ceiling*.53 else ceiling
    fields=struct.pack('<I8H',key[0],year,round(ceiling*Q),round(official*Q),
                       len(verts),len(ground),len(walls),len(tris),2 if custom else int(old))
    tail=np.array(ground,dtype='<i2').tobytes()+b''.join(
        np.array(values,dtype='<u2').tobytes() for values in (walls,tris))
    cloud=np.array(list(verts.keys()))
    coords=cloud[:,:2]/16+[x0,z0]
    output={}
    for tx in range(int(x.min()/SIDE),int(x.max()/SIDE)+1):
        for tz in range(int(z.min()/SIDE),int(z.max()/SIDE)+1):
            k=1/math.cosh((EDGE*.5-SIDE*(tz+.5))/6378137)
            xy=np.rint((coords-(np.array([tx,tz])+.5)*SIDE)*k*Q)
            xyz=np.column_stack([xy,cloud[:,2]])
            if np.abs(xyz).max()>=32767:raise ValueError(key)
            output[tx,tz]=fields+xyz.astype('<i2').tobytes()+tail
    return old,len(walls),len(tris),output


def build(cache):
    index={place:inventory(cache,place) for place in REGIONS}
    keys=set().union(*(set(p) for p in index.values()))
    source={}
    for area,span in [(12,(86275704,130249474)),(19,(466573181,565460850))]:
        archive=request(cache,f'da{area}.zipdata',GML,span)
        for row in rows(archive,area):
            pair=re.findall(rb'<gen:value>(\d+)</gen:value>',row[:920])[:2]
            if len(pair)!=2:continue
            key=tuple(map(int,pair))
            if key in keys:source[key]=row
    output=Path('src/data/city')
    output.mkdir(parents=True,exist_ok=True)
    # Both river banks share a compressed district and worker cache.
    districts=defaultdict(lambda:defaultdict(list))
    for name,items in index.items():
        result=districts['downtown' if name=='dumbo' else name]
        offset=register(source,items)
        summary=Counter()
        for key in sorted(items):
            rec=model(key,source,items[key],offset)
            if not rec:continue
            old,count,triangles,tiles=rec
            summary['measured' if old else 'reconstructed']+=1
            summary['walls']+=count
            summary['triangles']+=triangles
            for tile,data in tiles.items():result[tile].append(data)
        print(name,dict(summary),flush=True)
    for name,result in districts.items():
        stream=bytearray(MAGIC)
        for tile in sorted(result):
            packet=struct.pack('<H',len(result[tile]))+b''.join(result[tile])
            stream.extend(struct.pack('<HHI',*tile,len(packet)))
            stream.extend(packet)
        packed=gzip.compress(stream,compresslevel=9,mtime=0)
        print(name,sorted(result),len(result),'tiles',len(stream),'bytes ->',len(packed),flush=True)
        (output/(name+'.bin')).write_bytes(packed)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('cache',type=Path)
    build(parser.parse_args().cache)
