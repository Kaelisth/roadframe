"""Registration of the west suspension crossing and Yerba Buena Island."""
from pathlib import Path
import math,sys
import numpy as np
from bay_city import scan

a=math.atan2(1800,2128)
dx,dz=math.sin(a),-math.cos(a)
x0,z0=1203,256


def st(x,z):
    return (x-x0)*dx+(z-z0)*dz,(z-z0)*dx-(x-x0)*dz


def region(x,z,r):
    s,t=st(x,z)
    span=1.42*r
    axis=(s> -1100-span)&(s<3720+span)&(abs(t)<108+span)
    island=(abs(x-3580)<1050+r)&(abs(z+2290)<910+r)
    return axis|island


TIDELANDS='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_AlamedaCo_2_2021/'


def east(x,z,r):
    return (x>3670-r)&(x<7360+r)&(abs(z+3140+(x-4840)*.184)<358+r*1.18)


def survey(cache):
    shore=scan(cache,'city-deck',lambda x,z,r:region(x,z,r)|east(x,z,r),deck=True)
    flats=scan(cache/'alameda','skyway',east,source=TIDELANDS,depth=8,deck=True)
    return shore,flats


# On the snapshot recorded by source.mjs, link the signed OSM motorway
# ways (and only those ways). Stop at the first complex junction on each
# shore. Both lists are in city -> Oakland order. The upper way runs west.
UPPER=[4179,4191,4190,4189,4192,4188,3838,4468,4466,4688,4685,4686,
       4659,4704,4754,4755,4753,4702,4700,4756,4758,4805,4804,4802]
LOWER=[4176,4178,4165,4169,4167,4180,4168,4166,4181,3837,4467,4465,4687,4684,4683,4682,
       4658,4703,4743,4744,4748,4701,4757,4759,4806,4798,4803,4799]


def alignment(data,ways,sign):
    result=[]
    for key in ways:
        road=data['runs'][key]
        a,b=st(*np.array(road['points']).T)
        p=np.array([a,b]).T[::sign]
        assert road['kind']=='motorway' and road['oneWay']==1 and np.min(np.diff(p[:,0]))>1
        if result:
            assert np.linalg.norm(result[-1]-p[0])<.43
            result[-1]=(result[-1]+p[0])*.5
            p=p[1:]
        result.extend(p)
    out=np.array(result)
    assert out[0,0]<-996 and out[-1,0]>6420
    return out


def shells(points,up,down):
    """Label deck returns against the two signed alignments. West of the
    island a nadir laser sees the upper carriageway. A narrow strip of
    second returns under the near edge gives the separation. Beyond the
    Yerba Buena split the two carriageways can be observed independently."""
    from scipy.interpolate import CubicSpline
    from scipy.optimize import least_squares
    x,z,h,c=points[:,:4].T
    u,t=st(x.astype(float),z.astype(float))
    def near(p,w):
        return abs(t-np.interp(u,*p.T))<w
    top=(c==17)&near(up,9.4)
    exposed=(c==17)&near(down,8.5)&((u>3363)|(u<-754))
    # The primary span has an almost constant slope near the island, then
    # changes to a sag under the hill. The middle of the tunnel is inferred.
    knots=np.array([-1144,-940,-740,-532,-352,-135,96,290,503,700,970,1200,1410,1670,
                    1890,2100,2330,2580,2730,2850,2918,3085,3180,3320,3415,3565,
                    3725,3890,4105,4350,4585,4840,5150,5450,5680,5900,6160,6250])
    def condense(mask):
        # A few strips are much denser than the rest of the survey. Do not
        # let these dominate the fit, and ignore the shoulders and cables.
        a,b=u[mask],h[mask]
        rows=[]
        bins=np.rint(a/7)
        for n in sorted(np.unique(bins)):
            i=bins==n
            if i.sum()>=4:rows.append([np.median(a[i]),np.median(b[i])])
        return np.array(rows)
    def fit(inputs,at):
        a,y=inputs.T
        base=np.interp(at,a,y)
        design=CubicSpline(at,np.eye(len(at)),bc_type='natural')(a)
        solution=least_squares(lambda z:design@z-y,base,jac=lambda z:design.copy(),loss='soft_l1',f_scale=.105)
        curve=CubicSpline(at,solution.x,bc_type='natural')
        print('Elevation fit',len(a),'bins · absolute deviation p50, p95',
              np.percentile(abs(curve(a)-y),[50,95]).round(3))
        return curve
    primary=condense(top&(u>=-1144)&(u<6244)&((u<2857)|(u>3148)))
    # Ground-classified echoes just outside the portals.
    portals=condense((c==2)&near(up,6.)&(((u>2858)&(u<2907))|((u>3097)&(u<3150))))
    # With no returns in the centre, constrain the sag with the last
    # visible pavement on either side, not an unconstrained control point.
    lobby=condense((c==1)&near(up,6)&(((u>2907)&(u<2934)&(abs(h-52.32)<.3))|
                                   ((u>3072)&(u<3097)&(abs(h-56.1)<.46))))
    deck=fit(np.vstack([primary,lobby,portals]),knots)
    inner=(u>100)&(u<2700)&(c==1)&(abs(t-3.46)<8.15)
    dy=deck(u[inner])-h[inner]
    sample=dy[abs(dy-8.1)<.24]
    gap=round(float(np.median(sample)),2)
    assert len(sample)>100 and 7.88<gap<8.29
    print('Under-deck edge echo',len(sample),gap,'m')
    # Distinct decks fan out below the eastern tunnel portal. Keep both
    # inferred sections smooth by giving lower the upper's end tangent.
    tail=condense(exposed&(u>3390)&(u<6220))
    at=np.arange(3170,3370,7)
    controls=np.column_stack([at,deck(at)-gap])
    lo=fit(np.vstack([controls,tail]),np.r_[3170,3260,3360,3480,3620,3780,3900,
        4110,4360,4585,4840,5150,5450,5680,5900,6150,6230])
    print('Open spans, NAVD88 metres',deck(np.array([-230,0,1330,2915,3085,3340,4360,6160])).round(2))
    def pack(curve):
        return [[int(k),round(float(curve(k)),3),round(float(curve(k,1)),6)] for k in curve.x]
    return {'top':pack(deck),'tail':pack(lo),'gap':gap}


def write_json(target,data):
    import json
    Path(target).write_text(json.dumps(data,separators=(',',':'))+'\n')


def grove(points,height):
    """Estimate the leafy canopy from the spread of above-ground returns.
    Class 1 also includes walls, pavement and girders. Only keep clusters
    with echoes in several height bands, excluding the known bridge cut."""
    from scipy import ndimage as nd
    x,z,y,c=points[:,:4].T
    u,t=st(x,z)
    plot=(c==1)&(x>2560)&(x<3950)&(z> -2760)&(z< -1690)&(y>5)
    plot&=(abs(t-4)>23+np.clip((u-3150)*.26,0,165))|((u>2917)&(u<3081))
    a,b=x[plot],z[plot]
    g=height(a,b)
    h=y[plot]-g
    m=(g>2.6)&(h>2.9)&(h<44)
    # 6 m cells. Compactly store stem position and height, never raw returns.
    step=6
    i,j=(a[m]-2560)//step,(b[m]+2760)//step
    grid=(j*256+i).astype('i4')
    count=lambda w:np.bincount(grid,weights=w,minlength=256**2).reshape(256,256)
    n=count(None)
    div=n.clip(1)
    mu=count(h[m])/div
    spread=np.sqrt(np.maximum(0,count(h[m]**2)/div-mu**2))
    # Heights in local maxima give tall eucalypts enough breathing room.
    top=mu+1.42*spread
    keep=(n>=6)&(spread>1.05)&(top>5)
    valid=np.where(keep,top,0)
    crown=keep&((top<14)|(top>=nd.maximum_filter(valid,3)*.795))
    # Avoid isolated masts and returns scattered from the water.
    crown&=nd.uniform_filter(keep.astype(float),3)>.22
    locations=np.column_stack([(count(a[m])/div)[crown],(count(b[m])/div)[crown],top[crown]])
    locations=locations[(-locations[:,2]).argsort(kind='stable')]
    print('Island canopy',len(locations),'stems')
    assert 400<len(locations)<7400
    coords=np.rint((locations-[2560,-2760,0])*[8,8,8]).astype('<u2')
    Path('src/data/city/eucalyptus.bin').write_bytes(coords.tobytes())


def island(cache,points):
    """A sparse extension to the 20 m city ground and the actual hill
    above the two motorway galleries. The coarse mesh has to pass under
    the lower deck, so the crown is a separate, hollow rock cut."""
    from scipy.spatial import cKDTree
    from scipy.ndimage import gaussian_filter
    from grade import ramps,encode
    x,z,y,c=points[:,:4].T
    g=(x>2430)&(x<3940)&(z< -1630)&(z> -3290)&(c==2)&(y>0)
    pts=points[g]
    tree=cKDTree(pts[:,:2])
    def height(x,z):
        d,i=tree.query(np.stack([x,z],axis=-1),12)
        return np.maximum(0,np.median(pts[i,2],axis=-1))*ramps((58-d[...,0])/42)
    grove(points,height)
    x,z=np.meshgrid(np.arange(2400,4020,20),np.arange(-3340,-1539,20))
    y=gaussian_filter(height(x,z),.55)
    u,v=st(x,z)
    k=ramps((abs(v-3.81)-34)/39)
    y-=np.maximum(0,y-38)*(1-k)
    y*=ramps(np.minimum.reduce([x-2400,4000-x,z+3340,-1540-z])/120)
    m=np.rint(y*32).astype(int)
    assert m.shape==(91,81) and not m[[0,-1]].any() and not m[:,[0,-1]].any()
    path=Path('src/data/city/yerba.bin')
    path.write_bytes(encode(m))
    print('Yerba Buena',len(pts),'observations',m.max()/32,'m',path.stat().st_size)
    u,t=np.meshgrid(np.arange(2750,3331,5),np.arange(-90,91,5))
    x=x0+dx*u-dz*(t+3.81)
    z=z0+dz*u+dx*(t+3.81)
    hill=gaussian_filter(height(x,z),.81)
    crown=np.rint(np.clip(hill,0,125)*2).astype('u1')
    assert crown.shape==(37,117)
    print('Tunnel crown',crown.max()/2)
    Path('src/data/city/tunnel.bin').write_bytes(crown.tobytes())


def main(cache):
    import json
    first,second=survey(cache)
    # The 2023 lidar block ends on the Oakland abutment. Do not blend
    # dissimilar vertical datums in the overlapping area.
    points=np.concatenate([first,second[second[:,0]>6593.45]])
    plan=json.loads((cache/'uncorrected.json').read_text())
    up,down=alignment(plan,UPPER,-1),alignment(plan,LOWER,1)
    fits=shells(points,up,down)
    island(cache,points)
    write_json('src/data/city/suspension.json',fits)
    write_json('src/data/atlas/habitat/i80.json',{'west':up.round(3).tolist(),'east':down.round(3).tolist()})


if __name__=='__main__':
    main(Path(sys.argv[1]))
