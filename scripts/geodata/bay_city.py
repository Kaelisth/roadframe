"""San Francisco building survey. Public data, authoring only.

Run bay_city.py CACHE. The cache holds source GeoJSON and EPT returns.
No network, survey points or street addresses are needed at runtime.
"""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import math
import sys
from urllib.parse import urlencode

import numpy as np
import shapely as sg
from east_river import fetch

USGS='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23/'
SOC='https://data.sfgov.org/resource/'
LON, LAT=-122.4014,37.7913
ORIGIN=math.radians(LON)*6378137,math.asinh(math.tan(math.radians(LAT)))*6378137
K=math.cos(math.radians(LAT))


def survey(cache):
    """DataSF 2016 building footprint split, plus engineering inventory."""
    params={'$select':'sf16_bldgid,gnd_min_m,hgt_median_m,peak_1st_m,shape',
            '$where':'within_box(shape,37.8057,-122.4229,37.7757,-122.3837)',
            '$limit':'30000','$order':'sf16_bldgid'}
    roof=fetch(cache,SOC+'ynuv-fyni.json?'+urlencode(params),'footprints-sf.json')
    fields='name,height_ft,facade_material,completion_date,stories_above_grade,polygon,objectid'
    workers=fetch(cache,SOC+'5kya-mfst.json?'+urlencode({'$select':fields}),'towers.json')
    return json.loads(roof.read_text()),json.loads(workers.read_text())


def scan(cache,name='survey',contains=None,*,source=USGS,depth=6,deck=False):
    """Load returns to depth six. Preserve NAVD88 heights, classify the
    ground separately, remove USGS low/high noise and water. Bound the
    import to the playable part of the financial district and Nob Hill."""
    import laspy
    file=cache/(name+'.npy')
    if file.exists():
        return np.load(file,mmap_mode='r')
    if contains is None:
        def contains(x,z,margin):
            return (abs(x+170)<1500+margin)&(abs(z)<1380+margin)
    cache.mkdir(exist_ok=True,parents=True)
    root=json.loads(fetch(cache,source+'ept.json','ept.json').read_text())
    x0,z0,y0,x1,_,_=root['bounds']
    span=x1-x0
    def directory(node):
        return json.loads(fetch(cache,source+'ept-hierarchy/'+node+'.json',node+'.json').read_text())
    chosen=[]
    def overlaps(key):
        n,x,z,y=map(int,key.split('-'))
        step=span/2**n
        if n>depth or y0+y*step>368 or y0+(y+1)*step< -8:
            return False
        dx=(x0+(x+.5)*step-ORIGIN[0])*K
        dz=(ORIGIN[1]-z0-(z+.5)*step)*K
        return contains(dx,dz,step*K/2)
    def walk(root):
        for key,count in directory(root).items():
            if not overlaps(key):continue
            if count==-1 and key!=root and int(key.split('-')[0])<depth:
                walk(key)
            elif int(key.split('-')[0])>=3:
                chosen.append(key)
    walk('0-0-0-0')
    print('Processing',len(chosen),'3DEP nodes',flush=True)
    def part(key):
        packet=fetch(cache,source+'ept-data/'+key+'.laz',key+'.laz')
        r=laspy.read(packet,laz_backend=laspy.LazBackend.Lazrs)
        x=(np.asarray(r.x)-ORIGIN[0])*K
        z=(ORIGIN[1]-np.asarray(r.y))*K
        h=np.asarray(r.z)
        c=np.asarray(r.classification)
        good=contains(x,z,0)&(h<368)&(h> -6)&((c==1)|(c==2)|(c==6)|(deck&(c==17)))
        return np.stack([arr[good] for arr in [x,z,h,c,np.asarray(r.intensity)]],axis=1).astype('f4')
    with ThreadPoolExecutor(max_workers=4) as pool:
        result=[]
        for i,block in enumerate(pool.map(part,sorted(chosen))):
            if i and i%40==0:
                print(i,'nodes',flush=True)
            result.append(block)
    points=np.concatenate(result)
    print('Survey',len(points),'returns, ground',int((points[:,3]==2).sum()),flush=True)
    np.save(file,points)
    return points


def project(geometry):
    def converter(pos):
        a=np.radians(pos)*1
        a[:,0]=(a[:,0]*6378137-ORIGIN[0])*K
        a[:,1]=(ORIGIN[1]-np.arcsinh(np.tan(a[:,1]))*6378137)*K
        return a
    return sg.transform(sg.geometry.shape(geometry),converter)


def orthophoto(cache):
    """A 77 cm NAIP sample per pixel. Offline only, for aggregate
    roof-reflectance classes. The source image isn't distributed."""
    from ecology import request,NAIP
    from PIL import Image
    def part(ix,iz):
        x,z=ORIGIN[0]-2200+ix*2000,ORIGIN[1]-iz*2000
        query=(f'?bbox={x:.2f},{z:.2f},{x+2000:.2f},{z+2000:.2f}&bboxSR=3857&imageSR=3857'
               '&size=2048,2048&format=jpg&compressionQuality=94&f=image')
        path=request(cache,f'spectrum-{ix}-{iz}.jpg',NAIP+query)
        with Image.open(path) as img:
            assert img.size==(2048,2048)
            return np.asarray(img.convert('RGB'))
    return np.concatenate([np.concatenate([part(i,j) for i in range(2)],axis=1)
                           for j in range(2)],axis=0)


def typology(cache):
    """Only the grouped building attributes. No addresses or individual records."""
    fields=('the_geom,min(year_property_built) as vintage,max(number_of_stories) as storeys,'
            'min(construction_type) as material,min(use_code) as zone')
    params={'$select':fields,'$where':('closed_roll_year=2025 and within_box(the_geom,'
           '37.8057,-122.4229,37.7757,-122.3837)'),'$group':'the_geom','$limit':'30000'}
    path=fetch(cache,SOC+'wv5m-vpq2.json?'+urlencode(params),'vintage.json')
    return json.loads(path.read_text())


def build(folder):
    from bay_blocks import compile_buildings
    folder.mkdir(exist_ok=True,parents=True)
    houses=typology(folder)
    print('Typology',len(houses))
    data,register=survey(folder)
    print('DataSF',len(data),len(register),flush=True)
    cloud=scan(folder)
    photo=orthophoto(folder)
    if not (folder/'grid.npy').exists():
        from grade import main
        main(folder)
    compile_buildings(folder,data,register,houses,cloud,photo)


if __name__=='__main__':
    build(Path(sys.argv[1]))
