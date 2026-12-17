"""Survey extracts for the New York waterfront and street trees.
Public inputs only. Temporary authoring files live under the argument.
Run plan.mjs for brooklyn and new-york before this script.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import subprocess
from urllib.parse import urlencode

import numpy as np
import shapely as sg
from public_works import Chart, save, get

USGS = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/NY_NewYorkCity/'
NYC = 'https://data.cityofnewyork.us/resource/hn5i-inap.json'
BRIDGE = (-73.99634359, 40.70568705)
YAW = .7614
ORIGIN = (math.radians(BRIDGE[0])*6378137, math.asinh(math.tan(math.radians(BRIDGE[1])))*6378137)
K = math.cos(math.radians(BRIDGE[1]))
C, S = math.cos(YAW), math.sin(YAW)


def fetch(cache, url, name):
    file = cache / name
    if not file.exists():
        tmp = file.with_suffix('.tmp')
        subprocess.run(['curl', '-fSsL', '--compressed', '--max-time', '80', '--retry', '2',
                        '--max-filesize', '38000000', '-o', str(tmp), url], check=True)
        tmp.replace(file)
    return file


def lidar(cache):
    """Small sections of public 3DEP. EPT horizontal coordinates are 3857.
    Preserve original NAVD88 heights. Only keep a subset of the cloud."""
    import laspy
    cloud = cache/'ept'
    cloud.mkdir(exist_ok=True)
    root = json.loads(fetch(cloud, USGS+'ept.json', 'ept.json').read_text())
    x0, y0, z0, x1, _, _ = root['bounds']
    extent = x1-x0
    include = []

    def region(key):
        n, a, b, h = map(int, key.split('-'))
        step = extent / 2**n
        if n < 3 or n > 7 or z0+h*step > 370 or z0+(h+1)*step < -15:
            return False
        x, y = (x0+(a+.5)*step-ORIGIN[0])*K, (y0+(b+.5)*step-ORIGIN[1])*K
        return abs(x)<910+.5*K*step and abs(y)<1040+.5*K*step

    def visit(node):
        url = USGS+'ept-hierarchy/'+node+'.json'
        children = json.loads(fetch(cloud, url, node+'.json').read_text())
        for key, value in children.items():
            if not region(key):
                continue
            if value < 0:
                visit(key)
            else:
                include.append(key)

    visit('0-0-0-0')
    print('Selected lidar nodes', len(include), flush=True)

    def portion(key):
        laz = fetch(cloud, USGS+'ept-data/'+key+'.laz', key+'.laz')
        source = laspy.read(laz, laz_backend=laspy.LazBackend.Lazrs)
        x = (np.asarray(source.x)-ORIGIN[0])*K
        z = (ORIGIN[1]-np.asarray(source.y))*K
        height = np.asarray(source.z)
        keep = (abs(x)<920) & (abs(z)<1050) & (height> -10) & (height<370)
        cols = [x,z,height,np.asarray(source.classification),np.asarray(source.number_of_returns)]
        return np.stack([c[keep] for c in cols],axis=-1).astype('f4')

    with ThreadPoolExecutor(max_workers=4) as executor:
        data = np.concatenate(list(executor.map(portion, sorted(set(include)))))
    np.save(cache/'waterfront.npy',data)
    print('Local lidar returns',len(data))


def profile(x,z,y,angle,dx,dz,lanes):
    from scipy.optimize import least_squares
    s,c = math.sin(angle),math.cos(angle)
    r,u = (x-dx)*c-(z-dz)*s,(x-dx)*s+(z-dz)*c
    select = (abs(u)<237) & (y>28)
    select &= np.logical_or.reduce([abs(r-d)<3.2 for d in lanes])
    p = np.stack([u[select],y[select]],axis=-1)
    samples = []
    for z0 in range(-220,221,10):
        heights = p[abs(p[:,0]-z0)<5.5,1]
        if len(heights)<25:continue
        # Modal road surface in 25 cm bins. Ignore the elevated
        # promenade, truss, tower, vehicles, steel railings and water.
        h = np.argmax(np.bincount(np.rint(heights*4).astype(int)))/4
        samples.append([z0,np.median(heights[abs(heights-h)<.28])])
    u,h = np.array(samples).T
    def residual(model):
        return h - (model[0]-model[1]*(u/100)**2)
    result = least_squares(residual, [41,.76],loss='soft_l1',f_scale=.16)
    print(lanes,len(samples),'bins',np.round(result.x,5),'median abs error',round(np.median(abs(result.fun)),3))
    return np.round(result.x,4).tolist()


def profiles(cache):
    x,z,h,code,n = np.load(cache/'waterfront.npy').T
    water = np.median(h[code==9])
    print('Median water elevation', round(float(water),3))
    dx, dz = np.array([457.39,239.611]) @ np.array([[C,-S],[S,C]])
    fit = {
        'water':round(float(water),3),
        'brooklyn':profile(x,z,h,YAW,0,0,[-8.67,8.67]),
        'lower':profile(x,z,h,.39865,dx,dz,[.61]),
        'upper':profile(x,z,h,.39865,dx,dz,[-10.86,11.91]),
    }
    assert all(.43 < fit[key][1] < 1.22 for key in ('brooklyn','lower','upper'))
    Path('src/data/city/river.json').write_text(json.dumps(fit,indent=2)+'\n')


def forest(cache,hood):
    """NYC Parks ForMS. Trunk clearance is conservative and tested again
    after converting positions to decimetres. Do not move surveyed trunks
    into nicer alignments or replace empty plots or removed specimens."""
    from scipy.spatial import cKDTree
    from PIL import Image
    river=hood=='river'
    name='brooklyn' if river else 'new-york'
    chart=Chart(cache,name)
    local=Chart(cache,name)
    if river:
        local.lon,local.lat=BRIDGE
        local.k = 6378137*K
        local.y = ORIGIN[1]/6378137
    radius=1270 if river else 835
    location='40.7063,-73.9950,1610' if river else '40.7573,-73.9854,1400'
    url=NYC+'?'+urlencode({'$where':'within_circle(location,'+location+')',
        '$select':'location,dbh,tpstructure,tpcondition,genusspecies,objectid',
        '$limit':25000,'$order':'objectid'})
    rows=get(cache,hood+'-trees',url)
    if len(rows)>=25000:
        raise ValueError('Inventory requires paging')
    dx,dz=chart.project(local.lon,local.lat)
    k=chart.k/local.k

    def obstruction():
        for shell,*holes in chart.blocks:
            if len(shell)<3 or any(len(h)<3 for h in holes):continue
            p=sg.Polygon(shell,holes).buffer(0)
            if not p.is_empty:yield p
        for width,line in chart.streets:
            yield line.buffer(width*.5,quad_segs=4)
        for shell,*holes in json.loads((cache/(name+'-plan.json')).read_text()).get('water',[]):
            if len(shell)>2 and all(len(h)>2 for h in holes):yield sg.Polygon(shell,holes).buffer(0)
    solids=sg.STRtree(list(obstruction()))
    occupied=set()
    values=[]

    def place(x,z,d,h,family,room):
        if math.hypot(x,z)>radius:return False
        x=round(float(x),1)
        z=round(float(z),1)
        p=sg.Point(x*k+dx,z*k+dz)
        if len(solids.query(p,predicate='dwithin',distance=room)):return False
        if river and abs(x*C-z*S)<20 and abs(x*S+z*C)<875:return False
        cell=round(x/1.37),round(z/1.37)
        if cell in occupied:return False
        occupied.add(cell)
        values.extend([round(x*10),round(z*10),round(h*10),round(d*1000),family])
        return True

    if river:
        # Compare canopy returns with nearby ground, rejecting traffic,
        # rooftops and open water by class and positive green response.
        image=fetch(cache,'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox=-8238586,4967676,-8235884,4970378&bboxSR=3857&imageSR=3857&size=2688,2688&format=jpg&compressionQuality=95&f=image','riverA.jpg')
        rgb=np.array(Image.open(image).convert('RGB'),dtype=np.float32)
        assert rgb.shape==(2688,2688,3)
        x,z,y,kind,returns=np.load(cache/'waterfront.npy').T
        ok=(kind==2)
        soil=cKDTree(np.stack((x[ok],z[ok]),axis=1))
        ground=y[ok]
        i=np.rint((x/K+ORIGIN[0]+8238586)*2688/2702).astype(int)
        j=np.rint((4970378-ORIGIN[1]+z/K)*2688/2702).astype(int)
        r,g,b=rgb[np.clip(j,0,2687),np.clip(i,0,2687)].T
        valid=(kind==1)&(y>2.8)&(g>r*1.028)&(g>b*1.105)&(g>.5*(r+b)+6)
        near=np.stack((x[valid],z[valid]),axis=1)
        distances,idx=soil.query(near,k=4)
        rise=y[valid]-np.median(ground[idx],axis=1)
        feasible=(distances[:,0]<27)&(rise>3.45)&(rise<27)
        canopy=near[feasible]
        heights=rise[feasible]
        density=cKDTree(canopy)
        print('Vegetation samples',len(canopy))
    fitted=0
    for t in rows:
        if t.get('tpstructure')!='Full' or t.get('tpcondition') in ['Dead','Removed']:continue
        x,z=local.project(*t['location']['coordinates'])
        if math.hypot(x,z)>radius:continue
        name0=(t.get('genusspecies') or 'Other').split(' ')[0]
        d=min(1.27,max(.084,float(t.get('dbh') or 7)*.0254))
        f=1 if name0=='Platanus' else 2 if name0 in {'Tilia','Quercus','Fraxinus'} else (
            3 if name0 in {'Pinus','Thuja','Cupressus'} else 4 if name0 in {'Prunus','Pyrus','Malus'} else
            5 if name0 in {'Ginkgo','Ulmus','Populus'} else 0)
        h=min(19.9,2.42+(11.6 if f==4 else 14.3)*d**.54)
        corrected=False
        if river:
            q=density.query_ball_point([x,z],max(2.1,h*.235))
            if len(q)>=4:
                sample=float(np.quantile(heights[q],.88))
                if .62*h<sample<1.82*h:
                    h=.25*h+.75*sample
                    corrected=True
        if place(x,z,d,h,f,.78):
            fitted+=int(corrected)
    print(name,'inventory',len(values)//5,'heights informed by lidar',fitted)
    if river:
        # The Forestry inventory covers streets better than parks. Add
        # separated lidar crowns as estimated trees, never duplicate a trunk.
        taken=np.asarray(values).reshape((-1,5))[:,:2]*.1
        free=cKDTree(taken).query(canopy)[0]>5.4
        uv=canopy @ np.array([[C,S],[-S,C]])
        valid=(np.abs(uv[:,0])<731)&(np.abs(uv[:,1])<620)&free
        high=np.flatnonzero(valid)
        accepted=0
        for i in high[np.argsort(-heights[high])]:
            if not free[i]:continue
            x,z=canopy[i]
            neighbors=density.query_ball_point([x,z],2.81)
            if len(neighbors)<7:continue
            h=float(np.quantile(heights[neighbors],.81))
            if h<4.52:continue
            # A terminal point has little horizontal support. Move to the
            # centre of the returned crown before checking road clearance.
            x,z=np.mean(canopy[neighbors],axis=0)
            if place(x,z,max(.12,h*.029),h,1,1.43):
                accepted+=1
                free[density.query_ball_point([x,z],max(5.28,h*.57))]=False
        print('Additional estimated crowns',accepted)
    save('atlas/canopy/'+name,values)


def quays(cache):
    """Ribbons and apron polygons from the street/pier/landcover layers.
    The sea wall is the *actual* common land edge, not tile clipping caps."""
    from public_works import polygons
    from shapely.affinity import affine_transform
    from collections import defaultdict
    raw=json.loads((cache/'quays.json').read_text())
    objects=defaultdict(list)
    region=sg.box(-850,-667,728,631)
    for row in raw:
        group=row['group']
        kind=row.get('kind')
        rings=row['coords']
        if row['area']:
            part=sg.Polygon(rings[0],rings[1:]).buffer(0)
        elif len(rings[0])>=2:
            width=1.63 if group=='pier' else 1.32 if kind in ['cycleway','pedestrian'] else 1.09
            part=sg.LineString(rings[0]).buffer(width,quad_segs=3)
        else:continue
        if row['name']!='water' and not region.intersects(part):continue
        if row['name']=='water':group='water'
        if group=='pier':
            # The steel bridge foundations are already custom masonry.
            if part.centroid.distance(sg.Point(378,448))<26 or part.centroid.distance(sg.Point(537,31))<26:continue
        elif group=='path':
            group='bikes' if kind=='cycleway' else 'pavers' if row['area'] else 'walk'
        elif group in ['grass','wood','wetland']:group='green'
        elif group in ['playground','pitch','track']:group='court'
        elif group in ['rock','sand']:group='stone'
        objects[group].append(part)

    def merge(key):
        return sg.union_all(objects[key],grid_size=.04)
    water=merge('water')
    band=region.intersection(water.buffer(122)).difference(water)
    # Do not draw ground-level footways through the motor corridors.
    chart=Chart(cache,'brooklyn')
    blocks=json.loads((cache/'brooklyn-plan.json').read_text())
    dx,dz=chart.project(*BRIDGE)
    k=K/math.cos(math.radians(chart.lat))
    transform=[k*C,-k*S,k*S,k*C,-k*(C*dx-S*dz),-k*(S*dx+C*dz)]
    lanes=[]
    for road in blocks['runs']:
        if road['level'] or road['brunnel'] or len(road['points'])<2:continue
        line=affine_transform(sg.LineString(road['points']),transform)
        if line.intersects(band):lanes.append(line.buffer(.5*road['width']+.22,quad_segs=3))
    land=band.difference(sg.union_all(lanes,grid_size=.04))
    values=[]
    # Pier decks extend over water. Land-side paving never does.
    for group in ['green','stone','court','pier','pavers','walk','bikes']:
        area=merge(group).intersection(region if group=='pier' else land)
        if group=='pier':
            area=area.union(sg.Polygon([(-430.5,-402.5),(-439,-252),(-417,-251),(-408,-402)]))
        poly=area.simplify(.15,preserve_topology=True)
        polygons(values,poly,.63)
        print(group,round(area.area),'m²')
    # Give the Manhattan and Brooklyn skylines a strip of solid ground
    # below the buildings, even when seen beyond the nine active tiles.
    outer=sg.Point(0,0).buffer(2575,quad_segs=28)
    estuary=water.intersection(outer).simplify(1.2)
    polygons(values,outer.difference(estuary),15)
    polygons(values,estuary,15)
    wall=sg.orient_polygons(water).boundary.intersection(region)
    length=0
    for part in sg.get_parts(wall):
        if part.geom_type not in ['LineString','LinearRing'] or part.length<6:continue
        part=part.simplify(.52)
        if len(part.coords)<2:continue
        values.append(len(part.coords))
        length+=part.length
        values.extend(round(v*10) for point in part.coords for v in point)
    values.append(0)
    save('city/quays',values)
    print(round(length),'metres of shore')

if __name__ == '__main__':
    import sys
    path = Path(sys.argv[1])
    if not (path/'waterfront.npy').exists():
        lidar(path)
    profiles(path)
    forest(path,'river')
    forest(path,'mid')
    quays(path)
