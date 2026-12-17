"""Three hand-modelled silhouettes on surveyed post-2014 addresses.

These are interpretations, not part of the municipal 3D survey. Rectangles
use the parcel's measured dimensions and yaw. The diagram above the podium
uses nominal architectural levels in metres, including the mast where present.
"""
import math
import numpy as np

TOWERS={1088469,1090825,1023728}
METRES_PER_FOOT=1200/3937
SKINS={b'Glass':1,b'Light':2,b'Alloy':3,b'Bronze':4,b'Ribs':5}


def tower(bin,parcel):
    # Normalise the lot's across-street axis to point roughly ENE, independent
    # of the order in which GEOS returns the rotated minimum rectangle.
    rect=np.array(parcel.minimum_rotated_rectangle.exterior.coords)[:4,:2]
    c=rect.mean(axis=0)
    v=rect-np.roll(rect,1,axis=0)
    a=max(v,key=lambda p:p[0])
    a/=np.linalg.norm(a)
    b=np.array([-a[1],a[0]])
    frame=np.array([a,b])
    w,d=np.ptp((rect-c)@frame.T,axis=0)*METRES_PER_FOOT
    faces=[]

    def draw(points,style=b'Alloy'):
        p=np.array(points,dtype=float)
        p[:,:2]=p[:,:2]@frame/METRES_PER_FOOT+c
        faces.append((style,[p]))

    def quad(x,y,w,d,z):
        return [(x+i*.5*w,y+j*.5*d,z) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))]

    def skin(lo,hi,style=b'Glass',cap=True):
        for j in range(len(lo)):
            draw([lo[j-1],lo[j],hi[j],hi[j-1]],style)
        if cap:draw(hi)

    def block(x,y,w,d,lo,hi,style=b'Glass'):
        skin(quad(x,y,w,d,lo),quad(x,y,w,d,hi),style)

    def disk(h,r,n,x=0,y=0):
        return [(x+r*math.cos(i*math.tau/n),y+r*math.sin(i*math.tau/n),h) for i in range(n)]

    def antenna(x,y,pieces):
        for lo,hi,r,t,style in pieces:
            skin(disk(lo,r,10,x,y),disk(hi,t,10,x,y),style)

    def band(lo,hi,outer,inner,style):
        # The annular broadcast platform is open in the middle.
        p=disk(lo,outer,24);q=disk(hi,outer,24)
        t=disk(lo,inner,24);u=disk(hi,inner,24)
        skin(p,q,style,False)
        skin(u,t,b'Alloy',False)
        for i in range(len(p)):
            draw([q[i-1],q[i],u[i],u[i-1]])
            draw([p[i],p[i-1],t[i-1],t[i]])

    if bin==1088469:
        # One World Trade Center, chamfered base and eight triangular faces.
        block(0,0,w*.97,d*.97,0,8,b'Glass')
        skin(quad(0,0,w*.97,d*.97,8),quad(0,0,w,d,56.7),b'Ribs')
        block(0,0,w+.44,d+.44,56.7,57.3,b'Light')
        lo=quad(0,0,w,d,57.3)
        hi=[(0,-d*.5,417.),(w*.5,0,417.),(0,d*.5,417.),(-w*.5,0,417.)]
        for i in range(4):
            j=(i+1)%4
            draw([lo[i],lo[j],hi[i]],b'Glass')
            draw([lo[j],hi[j],hi[i]],b'Glass')
            for p in (lo[i],lo[j]):
                # Polished edge caps along the triangular glazing.
                skin(quad(*p[:2],.74,.74,p[2]),quad(*hi[i][:2],.74,.74,417),b'Alloy',False)
        lantern=[(.998*x,.998*y,425.4) for x,y,_ in hi]
        skin(hi,lantern,b'Ribs',False)
        skin(lantern,[(x,y,426.2) for x,y,_ in lantern],b'Light')
        for i in range(12):
            angle=i*math.tau/12
            block(14.8*math.cos(angle),14.8*math.sin(angle),.79,.79,426.2,441.,b'Alloy')
        for level in (428.,434.,440.):
            band(level,level+1.65,17.4,12.7,b'Light' if level==440 else b'Alloy')
        antenna(0,0,[(426,448,4.6,4.6,b'Alloy'),(448,486,3.34,2.6,b'Ribs'),
                       (486,506,2.42,2.28,b'Alloy'),(506,527,1.8,1.45,b'Light'),
                       (527,538,1.65,.9,b'Alloy'),(538,541.3,.86,.66,b'Light')])
        for h in (455,467,479,494,507,519,527):
            r=3.65 if h<485 else (2.95 if h<506 else 2.1)
            antenna(0,0,[(h,h+1.2,r,r,b'Alloy')])
    elif bin==1090825:
        # One Vanderbilt. Four glazed volumes climb past the observation
        # terraces to an asymmetrical illuminated lantern.
        skin(quad(0,0,w-13,d-14,0),quad(0,0,w,d,22))
        block(0,0,w+.6,d+.6,22,23,b'Alloy')
        for a,b,level in [(-1,-1,307),(1,-1,333),(1,1,354),(-1,1,372)]:
            center=(a*w*.25,b*d*.25)
            tip=(a*9.4-2,b*9.74+1.5)
            lo=quad(*center,w*.5,d*.5,23)
            hi=quad(*tip,18.79,19.46,level)
            skin(lo,hi)
            for j in range(3):
                p,q=lo[j],hi[j]
                skin(quad(*p[:2],.49,.49,p[2]),quad(*q[:2],.47,.47,q[2]),b'Alloy',False)
            block(*tip,19.19,19.86,level,level+1.15,b'Light')
            if level>316:
                skin(quad(*tip,18.6,19.4,level+1),quad(*tip,17,17,level+13.1),b'Ribs')
        for h,r in [(382.,15.),(390.,12.)]:
            block(-11.4,11.1,r,r,h,h+8.3,b'Light')
        antenna(-11.4,11.1,[(395,408,1.8,1.32,b'Alloy'),(408,427,1.06,.37,b'Light')])
    else:
        # Steinway Hall and 111 West 57th. The slender tower occupies only
        # the back of the lot. The historical front stays below its cornice.
        block(0,0,w,d,0,40.8,b'WallSurface')
        block(0,-5,w-2,d-13,40.8,55.6,b'WallSurface')
        block(0,-7,w-7,d-26,55.6,66.4,b'WallSurface')
        block(0,-7,w-11,d-31,66.4,72.8,b'Alloy')
        width=min(18.5,w-.5)
        back=d*.47
        nose=back-22.
        top=40.8
        for i,h in enumerate([275,301,323,342,358,373,386,397,407,416,423,429,435.3]):
            if i:nose+=1.54
            lo=quad(0,(back+nose)/2,width,back-nose,top)
            hi=quad(0,(back+nose)/2,width,back-nose,h)
            for j in range(4):
                draw([lo[j-1],lo[j],hi[j],hi[j-1]],b'Bronze' if not j%2 else b'Glass')
            draw(hi)
            top=h
        for side in (-1,1):
            block(side*width*.5,back-1,.48,1.95,56,435.3,b'Light')
    return faces
