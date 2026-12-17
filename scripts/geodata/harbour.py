"""Triangulate the shore of Port Hercule, the surrounding city and
the coastal mountains. The derived vertex tints encode land cover, not
orthophotography. Keep the survey cache outside the shipping tree.
"""
from pathlib import Path
import gzip,struct,sys
import numpy as np
import shapely as sh
from scipy.ndimage import gaussian_filter,map_coordinates,distance_transform_edt
from scipy.spatial import Delaunay,cKDTree
from pydelatin import Delatin

from terrain import field
from monaco import LAT,LON,OUT,Grid,vectors
from bay_ridges import coastline,estuary
from ecology import ramp


def shores(root):
    ocean=coastline(root,13)
    ways,*_=vectors(root)
    # Use OSM ways instead of the smoothed cartographic outline in port.
    q=[sh.LineString(p) for t,p in ways.values() if t.get('natural')=='coastline']
    coast=sh.line_merge(sh.MultiLineString(q))
    rings=sorted(sh.get_parts(coast),key=lambda a:-a.length)
    p=sh.get_coordinates(rings[0])
    if p[0,0]>p[-1,0]:p=p[::-1]
    clip=sh.box(p[0,0]+28,p[-1,1]+130,1620,1020)
    inside=sh.buffer(sh.Polygon([*p,[2300,-1430],[2300,2300],[-530,1940]]),0)
    for extra in rings[1:]:
        if extra.is_ring:inside=inside.difference(sh.Polygon(extra))
    ocean=sh.union(ocean.difference(clip),inside.intersection(clip),grid_size=.0625)
    ocean=sh.simplify(sh.buffer(ocean,0),.165)
    sh.prepare(ocean)
    return ocean,p


class Survey:
    def __init__(self,root):
        self.fields=[]
        for name,n,step,zoom in [('mountains',1025,52,11),('crags',513,19,13)]:
            f=root/(name+'.npy')
            if not f.exists():
                data=field(root,LAT,LON,n,step,zoom)
                np.save(f,np.frombuffer(data[20:],'<i2').reshape(n,n))
            self.fields.append((np.load(f).astype('f4'),step))
        self.dt=Grid(root,'tm')
        self.photo=Grid(root,'ortho')
        self.route=np.load(root/'lap.npy')
        self.xz=self.route[:,:2]
        self.knots=cKDTree(self.xz)
        d=np.roll(self.xz,-1,axis=0)-np.roll(self.xz,1,axis=0)
        self.normal=np.column_stack([-d[:,1],d[:,0]])/np.linalg.norm(d,axis=1)[:,None]
        self.sea,self.shore=shores(root)
        self.pit_keys=np.r_[np.flatnonzero(self.route[:,2]>3140),np.flatnonzero(self.route[:,2]<198)]
        self.pit=cKDTree(self.xz[self.pit_keys])

    def samples(self,p,detail=True):
        dist=np.max(abs(p),axis=-1)
        high=np.zeros(p.shape[:-1])
        for a,step in self.fields:
            height=map_coordinates(a,[p[...,1]/step+a.shape[0]//2,
                                       p[...,0]/step+a.shape[0]//2],order=1)
            high+=(height-high)*ramp(dist,step*(a.shape[0]//2),step*(a.shape[0]//2-26))
        city=ramp(high,20.,105.)*ramp(dist,6800,950)
        sky=np.stack([120-city*39,.79-city*.51,city*.5],axis=-1)
        if detail:
            mask=dist<=1760
            q=p[mask]
            level=self.dt(q)
            lit=self.photo(q).astype('f4')
            r,g,b=lit.T
            light=(r+g*2+b)*.25
            leaf=ramp(g-r,-3.,12.)*ramp(g-b,4.,16.)
            rock=(1-leaf)*ramp(light,54.,128.)
            valid=np.isfinite(level)
            mix=ramp(np.max(abs(q-[244,-128]),axis=-1),1300,1100)*valid
            high[mask]+=mix*(np.nan_to_num(level)-high[mask])
            sky[mask]+=mix[:,None]*(np.stack([light,leaf,rock],axis=-1)-sky[mask])
        return high,sky

    def points(self,n,step,center,start,maximum):
        j,i=np.indices((n,n))
        xy=np.stack([i-n//2,j-n//2],axis=-1)*step+center
        high,shade=self.samples(xy,step<4)
        sea=sh.contains_xy(self.sea,xy[...,0],xy[...,1])
        # Keep sub-metre registration by supplying additional shoreline
        # vertices independently of the error-limited TIN.
        noise=gaussian_filter(shade[...,0],1.1)*.029 if step<4 else 0.
        height=np.where(sea,-3.,np.maximum(high,.74)+noise)
        dist=np.max(abs(xy-[244,-128]),axis=-1)
        valid=dist>start
        height*=ramp(dist,start-8,start+80)
        model=Delatin(height.astype('f4'),max_points=maximum)
        u,v=model.vertices[:,:2].round().astype('i').T
        v=n-1-v
        return xy[v,u][valid[v,u]]

    def floor(self,q):
        """Sink the terrain under the drivable deck. The tunnel has a
        separate ceiling and a true overburden instead of a road trench."""
        h,shade=self.samples(q)
        wet=sh.contains_xy(self.sea,*q.T)
        h=np.where(wet,-3.,np.maximum(h-.12,.75))
        d,i=self.knots.query(q)
        s,y,w=self.route[i,2:5].T
        inside=(s>1534)&(s<1840)
        edge=d-w*.5
        # The hotel and tunnel are separate meshes. Keep the TIN below
        # the full strip even at the portals so that no spanning triangle
        # forms a curtain between street level and the overburden.
        apron=np.where(inside,ramp(edge,4.61,2.59),ramp(edge,5.8,1.51))
        h+=apron*(y-.41-h)
        h-=np.maximum(d-7,0)*ramp(d,12,6)*.012
        distance,part=self.pit.query(q)
        i=self.pit_keys[part]
        side=np.sum((q-self.xz[i])*self.normal[i],axis=-1)
        t=self.route[i,2]
        table=(side>0)*ramp(distance,36,28)*np.maximum(ramp(t,3151,3230),ramp(t,185,135))
        bench=self.route[i,3]-.38
        h+=table*(np.minimum(bench,h)-h)
        shade[table>.54,2]=.77
        return h,shade

    def contour(self):
        p=self.xz
        w=self.route[:,4]*.5
        s=self.route[:,2]
        pts=[self.points(1025,2,[244,-128],-100,23100),
             self.points(513,19,[0,0],990,10800),
             self.points(1025,52,[0,0],4298,9980)]
        line=sh.LineString(self.shore)
        samples=np.arange(0,line.length,4.6)
        coast=sh.get_coordinates(sh.line_interpolate_point(line,samples))
        delta=np.roll(coast,-1,axis=0)-np.roll(coast,1,axis=0)
        norm=np.column_stack([-delta[:,1],delta[:,0]])/np.linalg.norm(delta,axis=1)[:,None]
        for a in (-.42,.49):
            pts.append(coast+a*norm)
        # Match the sampled road's outer edges closely on steep bends.
        use=np.where((s>1504)&(s<1875),True,np.arange(len(s))%2==0)
        pts.append(p[::4])
        for scale in (-1,1):
            for dist,step in [(1.25,1),(3.8,2)]:
                pts.append((p+scale*self.normal*(w+dist)[:,None])[use][::step])
        q=np.unique(np.rint(np.vstack(pts)*8),axis=0).astype('i4')
        h,shade=self.floor(q/8)
        faces=Delaunay(q).simplices[:,[0,2,1]]
        faces=faces[~np.all(h[faces]<-.12,axis=1)]
        kept,faces=np.unique(faces.ravel(),return_inverse=True)
        # Per-vertex normalized luminance, vegetation, paving. The packed
        # GPU data cannot be used to reconstruct any of the source imagery.
        data=(shade[kept]*[1,255,255]).round().clip(0,255).astype('u1')
        return q[kept],h[kept],data,faces.reshape(-1,3)


def bake(root):
    survey=Survey(root)
    coords,height,tint,tri=survey.contour()
    shore,waves=estuary(survey.sea,0,0)
    print('Land',len(coords),len(tri),'range',height.min(),height.max(),'Water',len(shore),len(waves))
    assert len(coords)+len(shore)<65536 and height.max()*16<32767
    header=struct.pack('<4s4I',b'MCO1',len(coords),len(tri),len(shore),len(waves))
    blocks=[header,np.rint(shore*4).astype('<i4'),coords.astype('<i4'),waves.astype('<u2'),
            np.rint(height*16).astype('<i2'),tri.astype('<u2'),tint]
    (OUT/'coast.bin').write_bytes(gzip.compress(b''.join(blocks),compresslevel=9,mtime=0))
    f=root/'shores.wkb'
    f.write_bytes(sh.to_wkb(survey.sea))
    print((OUT/'coast.bin').stat().st_size,'bytes')


if __name__=='__main__':
    bake(Path(sys.argv[1]))
