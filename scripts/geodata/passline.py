"""Extract the Swiss national 3D road centreline near the Rhône glacier.
Only the road geometry member of the February 2026 shapefile release
is needed. HTTP byte ranges omit all other layers and property records.
See README.md for terms and the separate OSM road-attribute source.
"""
from concurrent.futures import ThreadPoolExecutor
import argparse
import json
from pathlib import Path
import struct
import subprocess
import zipfile
import zlib

import numpy as np

TLM = ('https://data.geo.admin.ch/ch.swisstopo.swisstlm3d/swisstlm3d_2026-02/'
       'swisstlm3d_2026-02_2056_5728.shp.zip')
SIZE = 3591345815

def part(cache, a,b):
    name=cache/f'tlm-{a}.dat'
    if not name.exists() or name.stat().st_size!=b-a:
        subprocess.run(['curl','-fsSL','--retry','3','--max-time','110','--max-filesize',str(b-a),
            '--range',f'{a}-{b-1}',TLM,'-o',str(name)],check=True)
    if name.stat().st_size!=b-a:
        raise ValueError('Server did not return a complete byte range')
    return name


def crop(cache):
    tail=SIZE-47415
    with zipfile.ZipFile(part(cache,tail,SIZE)) as z:
        record=next(t for t in z.infolist() if t.filename.endswith('TLM_STRASSE.shp'))
    assert record.compress_type==zipfile.ZIP_DEFLATED
    start=tail+record.header_offset
    head=part(cache,start,start+256).read_bytes()
    assert head[:4]==b'PK\x03\x04'
    base=start+30+sum(struct.unpack_from('<HH',head,26))
    n=record.compress_size
    step=8*1024**2
    def segment(i):
        return part(cache,base+i,base+min(n,i+step))
    unpack=zlib.decompressobj(-15)
    crc=0
    rows=[]
    skip=100
    buf=b''
    with ThreadPoolExecutor(3) as pool:
        for item in pool.map(segment,range(0,n,step)):
            block=unpack.decompress(item.read_bytes())
            crc=zlib.crc32(block,crc)
            buf+=block
            i=skip
            skip=0
            while len(buf)-i>=8:
                number,words=struct.unpack_from('>ii',buf,i)
                size=words*2
                off=i+8
                if off+size>len(buf):break
                i=off+size
                if size<44:continue
                kind,x,y,X,Y,parts,count=struct.unpack_from('<i4d2i',buf,off)
                if X<2669200 or Y<1155200 or x>2676750 or y>1162090:continue
                if kind!=13:raise ValueError(f'Expected PolyLineZ, got {kind}')
                indices=np.frombuffer(buf,dtype='<i4',count=parts,offset=off+44)
                coords=off+44+4*parts
                points=np.frombuffer(buf,dtype='<f8',count=2*count,offset=coords).reshape(-1,2)
                heights=np.frombuffer(buf,dtype='<f8',count=count,offset=coords+16*count+16)
                xyz=np.column_stack((points,heights))
                for path in np.split(xyz,indices[1:]):
                    if len(path)>1:
                        rows.append([number,path.round(3).tolist()])
            buf=buf[i:]
    assert not buf and unpack.eof and crc==record.CRC
    print('Verified',len(rows),'3D line strings near Furka Pass',flush=True)
    return rows


# From the western approach in Gletsch up to the pass and down the
# eastern ramp. Reverse individual records by connectivity, not traffic
# direction. The latter is always read separately from the OSM vector tile.
ASCENT=[67748,67747,67746,67765,67745,67753,67754,67744,67743,67742,
        67755,67756,67757,67758,67740,67760,67759,67738,67739,67741,67761,75810,75761]


def ascent(cache):
    from scipy.interpolate import CubicSpline,PchipInterpolator
    from swiss import to_local
    network={k:to_local(np.array(p)) for k,p in json.loads((cache/'network.json').read_text())}
    pieces=[]
    for key in ASCENT:
        part=network[key]
        if pieces:
            last=pieces[-1][-1]
            if np.linalg.norm(part[0]-last)>np.linalg.norm(part[-1]-last):part=part[::-1]
            assert np.linalg.norm(part[0]-last)<.1,(key,part[0],last)
            part=part[1:]
        pieces.append(part)
    curve=np.vstack(pieces)
    distance=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(curve[:,:2],axis=0),axis=1))]
    center=CubicSpline(distance,curve[:,:2],axis=0)
    h=PchipInterpolator(distance,curve[:,2])
    station=distance[np.argmin(np.linalg.norm(curve[:,:2],axis=1))]
    # Uniform two-metre chords near a turn, longer ones in the straights.
    q=np.arange(0,distance[-1],.5)
    from scipy.ndimage import gaussian_filter1d
    track=np.column_stack((center(q),gaussian_filter1d(h(q),5)))
    return track,q-station


def chords(track):
    from shapely.geometry import LineString
    path=LineString(track).simplify(.065,preserve_topology=False)
    return np.array(path.coords)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache',type=Path)
    root=parser.parse_args().cache
    root.mkdir(exist_ok=True,parents=True)
    (root/'network.json').write_text(json.dumps(crop(root),separators=(',',':')))
