"""Compact measured roofs and walls along Route 19. © swisstopo, 3D
buildings, sheets 1230-44/1231-33/1250-22/1251-11. OSM alignment filter."""
import json
import struct
import subprocess
import sys
from pathlib import Path
from zipfile import ZipFile

from shapely import from_wkt
from shapely.geometry import Polygon,LineString
from shapely.ops import unary_union
import numpy as np

from belvedere import UUID
from swiss import download,to_local

slabs=[
('2020_1251-11','122079AF064228FFC590333C22591B0B7E4A737EB1E17DF934EEF0711E35A6A44271'),
('2021_1230-44','1220DBDEF5DF1C162533FE577EF8CD5EF6FF8ED668F7CD879A4CEB3C62C460613DFA'),
('2021_1250-22','1220D7E8B275FA2F8A71FDFB62CE7B4BE890D852717A2F6E332329AAA610483A437F'),
('2025_1231-33','1220B63FECC67F4BF9745026D71CFA86A492A78E87787858E05F09694EF0AC810E76')]


def buildings(cache,key,digest):
    label='swissbuildings3d_3_0_'+key
    file=label+'_2056_5728.gdb.zip'
    src=download(cache,file,'https://data.geo.admin.ch/ch.swisstopo.swissbuildings3d_3_0/'+label+'/'+file,digest)
    with ZipFile(src) as f:
        folder=next(k.split('/')[0] for k in f.namelist() if '.gdb/' in k)
    text=subprocess.check_output(['ogrinfo','-ro','-al',f'/vsizip/{src.resolve()}/{folder}',
          '-spat','2669820','1155640','2675620','1159680','Floor','Roof','Wall'],text=True)
    items={}
    for part in text.split('OGRFeature(')[1:]:
        layer=part.split('):')[0]
        uuid=part.split('UUID (String) = ')[-1][:38]
        if uuid==UUID:continue
        wkt=part.replace('TIN Z (','MULTIPOLYGON Z (').split('MULTIPOLYGON Z (')[1].split('\n')[0]
        groups=from_wkt('MULTIPOLYGON Z ('+wkt).geoms
        data=np.array([p.exterior.coords[:3] for p in groups])
        items.setdefault(uuid,{})[layer]=to_local(data)
    return items


def encode(item):
    floor=item['Floor']
    base=unary_union([Polygon(t[:,:2]) for t in floor]).buffer(0)
    if base.area<8:return
    roofs,walls=item['Roof'],item['Wall']
    center=np.rint(np.array(base.centroid.coords[0])*2)*.5
    ground=np.min(floor[:,:,2])
    if roofs[:,:,2].max()-ground<1.9:return
    origin=np.r_[center,round(ground*16)/16]
    polygons=[base] if base.geom_type=='Polygon' else base.geoms
    points={}
    def vertex(p):
        q=tuple(int(v) for v in np.rint((p-origin)*64))
        return points.setdefault(q,len(points))
    def triangles(data):
        # Source order X, Z (south), up is a reflection of Three's X,Y,Z.
        return [[vertex(t[0]),vertex(t[2]),vertex(t[1])] for t in data]
    mesh=triangles(roofs)+triangles(walls)
    outlines=[]
    for polygon in polygons:
        ring=polygon.simplify(.068).exterior
        if polygon.area<1:continue
        line=[vertex(np.array([x,z,origin[2]])) for x,z in ring.coords[:-1]]
        if not ring.is_ccw:line.reverse()
        outlines.append(line)
    if not outlines:return
    assert len(points)<65535
    n=1 if len(points)<256 else 2
    def stream(raw):
        return np.asarray(raw,dtype='u1' if n==1 else '<u2').tobytes()
    return b''.join([
        struct.pack('<hhhHHHB',int(2*center[0]),int(2*center[1]),round(ground*16),
                    len(points),len(roofs),len(walls),len(outlines)),
        np.array(list(points),dtype='<i2').tobytes(),stream(mesh),
        *(struct.pack('<H',len(p))+stream(p) for p in outlines)])


def export(cache):
    streets=json.loads((cache/'furka-plan.json').read_bytes())['runs']
    trunk=unary_union([LineString(r['points']) for r in streets if r['kind']=='primary'])
    buildings_by_id={}
    for tag,digest in slabs:
        buildings_by_id.update(buildings(cache,tag,digest))
    data=[]
    for uuid,obj in sorted(buildings_by_id.items()):
        if not {'Floor','Roof','Wall'}<=obj.keys():continue
        base=Polygon(obj['Floor'][0,:,:2])
        if base.distance(trunk)>252:continue
        raw=encode(obj)
        if raw:data.append(raw)
    blob=b''.join(data)
    print(len(data),'houses,',len(blob),'bytes')
    Path('src/data/relief/structures/chalets.bin').write_bytes(blob)


if __name__=='__main__':
    export(Path(sys.argv[1]))
