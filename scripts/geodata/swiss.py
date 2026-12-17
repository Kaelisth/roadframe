"""Source and coordinate operations for the Furka Pass diorama.
Public Swiss Confederation geodata. Attribution and processing notes
in scripts/geodata/README.md. No Google access or runtime service."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse
import hashlib
import json
import math
import subprocess

import numpy as np
from pyproj import Transformer
from terrain import field

WEST,SOUTH=2669,1155
N=8
LON,LAT=8.38856973,46.57637126
K=math.cos(math.radians(LAT))
OX,OY=Transformer.from_crs(4326,3857,always_xy=True).transform(LON,LAT)
SWISS=Transformer.from_crs(3857,2056,always_xy=True)
METRES=Transformer.from_crs(2056,3857,always_xy=True)
BASE=2230
INDEX='https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.'


def to_local(points):
    x,y=METRES.transform(points[...,0],points[...,1])
    return np.stack([(x-OX)*K,(OY-y)*K,points[...,2]-BASE],axis=-1)


def to_grid(x,z):
    return SWISS.transform(x/K+OX,OY-z/K)


def download(cache,name,url,digest=None):
    dest=cache/name
    if not dest.exists():
        temp=dest.with_suffix(dest.suffix+'.part')
        subprocess.run(['curl','-fsSL','--max-time','125','--retry','2','-o',str(temp),url],check=True)
        temp.replace(dest)
    if digest is not None:
        if digest[:4]!='1220' or hashlib.sha256(dest.read_bytes()).hexdigest().lower()!=digest[4:].lower():
            raise ValueError('STAC hash mismatch: '+name)
    return dest


def catalogue(cache,collection,resolution):
    src={}
    # A single response never exceeds 100 catalogue items. Multiple
    # acquisition years are available for the same Swiss grid reference.
    ll=Transformer.from_crs(2056,4326,always_xy=True)
    for row in range(0,N,2):
        a,b=ll.transform((WEST+.28)*1000,(SOUTH+row+.28)*1000)
        c,d=ll.transform((WEST+N-.28)*1000,(SOUTH+row+1.72)*1000)
        name=f'{collection}-{row}.json'
        url=f'{INDEX}{collection}/items?bbox={a:.6f},{b:.6f},{c:.6f},{d:.6f}&limit=100'
        doc=json.loads(download(cache,name,url).read_bytes())
        for f in doc['features']:
            i=f['id']
            j=i.rsplit('_',1)[-1]
            if '-' not in j:continue
            x,y=map(int,j.split('-'))
            if not (WEST<=x<WEST+N and SOUTH<=y<SOUTH+N):continue
            for key,v in f['assets'].items():
                if f'_{resolution}_2056' not in key or not key.endswith('.tif'):continue
                if not (x,y) in src or key>src[x,y][0]:
                    src[x,y]=key,v
        if len(doc['features'])==100:raise ValueError('Check additional STAC pages')
    return src


def sheets(cache,collection,resolution):
    # A refreshed tile can change the silhouette and even the level of a pass.
    # Pin the release by asset and provider digest, not by item order.
    manifest=Path(__file__).with_name('swiss-sheets.json')
    if manifest.exists():
        src={}
        for name,sha in json.loads(manifest.read_bytes()).items():
            if not name.startswith(collection+'_'):continue
            item=name.split(f'_{resolution}_2056')[0]
            coord=tuple(map(int,item.rsplit('_',1)[1].split('-')))
            url=f'https://data.geo.admin.ch/ch.swisstopo.{collection}/{item}/{name}'
            src[coord]=(name,{'href':url,'checksum:multihash':'1220'+sha})
    else:
        src=catalogue(cache,collection,resolution)
    if len(src)!=N*N:
        raise ValueError('Missing sheets: '+str({(x+WEST,y+SOUTH) for x in range(N) for y in range(N)}-set(src)))
    def pull(item):
        coord,(key,asset)=item
        return coord,download(cache,key,asset['href'],asset['checksum:multihash'])
    with ThreadPoolExecutor(4) as pool:
        return dict(pool.map(pull,src.items()))


def build(cache):
    cache.mkdir(exist_ok=True,parents=True)
    for code in ['swissalti3d','swissimage-dop10']:
        parts=sheets(cache,code,'2')
        print(code,len(parts),sum(p.stat().st_size for p in parts.values()),flush=True)
    # A larger regional DEM supplies peaks and ridgelines beyond the
    # 8 km detailed swisstopo survey.
    dst=cache/'skyline.npy'
    if not dst.exists():
        tile=field(cache,LAT,LON,1281,32,12)
        np.save(dst,np.frombuffer(tile,dtype='<i2',offset=20).reshape(1281,1281))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    build(parser.parse_args().cache)
