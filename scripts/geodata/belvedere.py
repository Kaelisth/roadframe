"""Survey frame for Hôtel Belvédère. © swisstopo, swissBUILDINGS3D 3.0.
Read roof and floor triangles directly from the canton delivery. No runtime
projection library or Swiss national grid conversion on the client."""
import sys
import json
import subprocess
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from shapely import from_wkt
from shapely.geometry import Polygon
from shapely.ops import unary_union
from swiss import to_local,download

COLLECTION='swissbuildings3d_3_0'
EDITION=COLLECTION+'_2025_1231-33'
FILE=EDITION+'_2056_5728.gdb.zip'
DIGEST='1220B63FECC67F4BF9745026D71CFA86A492A78E87787858E05F09694EF0AC810E76'
UUID='{9AFF79AD-F51D-481E-B240-A6358B9927E7}'


def parts(cache):
    src=download(cache,FILE,f'https://data.geo.admin.ch/ch.swisstopo.{COLLECTION}/{EDITION}/{FILE}',DIGEST)
    with ZipFile(src) as db:
        folder=next(s.split('/')[0] for s in db.namelist() if '.gdb/' in s)
    for layer in ('Floor','Roof'):
        text=subprocess.check_output(['ogrinfo','-ro','-al',f'/vsizip/{src.resolve()}/{folder}',layer,
                                      '-where',f"UUID = '{UUID}'"],text=True)
        data=text.replace('TIN Z (','MULTIPOLYGON Z (').split('MULTIPOLYGON Z (')[1].split('\n')[0]
        soup=from_wkt('MULTIPOLYGON Z ('+data)
        yield [to_local(np.array(p.exterior.coords)) for p in soup.geoms]


def dimensions(cache):
    floor,roof=parts(cache)
    boundary=unary_union([Polygon(p[:,:2]) for p in floor]).simplify(.015)
    assert 493 < boundary.area < 495
    corners=np.array(boundary.exterior.coords)[:-1]
    ends=corners[corners[:,1]>-19]
    # The exposed end of the main block defines the local origin. Use the
    # longer valley-facing facade as an axis to avoid quantising the yaw.
    origin=ends.mean(axis=0)
    longest=np.argmax(np.linalg.norm(corners-np.roll(corners,1,axis=0),axis=1))
    axis=corners[longest]-corners[longest-1]
    if axis[0]<0:axis=-axis
    axis/=np.linalg.norm(axis)
    basis=np.array([[axis[0],-axis[1]],[axis[1],axis[0]]])
    hull=(corners-origin)@basis
    top=np.vstack(roof)
    levels,counts=np.unique(np.round(top[:,2],2),return_counts=True)
    crown=sorted(levels[counts.argsort()[-2:]])+[levels.max()]
    assert 45<crown[0]<46 and 53<crown[1]<54 and 57<crown[2]<58
    # Derive centre and radius from the surveyed arc, not its bounding box.
    tips=hull[hull[:,0]<-43.1]
    m=np.column_stack([2*tips,np.ones(len(tips))])
    a,b,c=np.linalg.lstsq(m,(tips*tips).sum(axis=1),rcond=None)[0]
    length=-np.mean(hull[(hull[:,0]>-37.1)&(hull[:,0]<-36.8),0])
    assert len(ends)==2 and 36.7<length<37.1 and axis[0]>.60 and axis[1]>.79
    rows={'origin':origin,'axis':axis.round(7),'half':np.linalg.norm(ends[0]-origin),
          'length':length,'drum':[a,b,np.sqrt(c+a*a+b*b)],'heights':crown,
          'base':floor[0][0,2],'mask':hull}
    return {k:np.round(v,7 if k=='axis' else 3).tolist() for k,v in rows.items()}


if __name__=='__main__':
    data=dimensions(Path(sys.argv[1]))
    Path('src/data/relief/belvedere.json').write_text(json.dumps(data,separators=(',',':'))+'\n')
