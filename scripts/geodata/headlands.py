"""Triangulated irregular network for the Pacific bluff. The elevation
residual is from USGS 3DEP. A tiny shear selects the same diagonal on
co-circular road cells as the driveable grid. The shoreline is denser."""
import struct

import numpy as np
from pydelatin import Delatin
from scipy import ndimage as nd
from scipy.spatial import Delaunay

from ecology import ramp


def triangulate(cache, deck, ground, clearance):
    local = np.load(cache/'bixby-height.npy')
    ij = np.indices(local.shape,dtype='f4')
    def sample(h):
        return nd.map_coordinates(h, ij*.25, order=1)
    z, x = ij*2-2048
    r = np.maximum(abs(x),abs(z))
    level = sample(ground)
    dist = sample(clearance)
    canyon = ramp(sample(deck)-level, 5., 19.)
    transition = ramp(r, 1632., 1472.)
    weight = np.maximum(ramp(dist, 18., 46.), canyon)*transition
    surface = level+np.where(np.isfinite(local),local-level,0.)*weight
    # The target error is tighter at the headlands than in the
    # inland foothills. The sampling weights are NOT vertical scaling
    # of the surface. The final elevations come from the physical grid.
    synthetic = surface*(1+.925*ramp(surface,131.,74.)*ramp(x,563.,71.)*transition)
    tin = Delatin(synthetic.astype('f4'),max_error=1.42)
    i, j = np.rint(tin.vertices[:, :2]).astype('i').T
    j = 2048-j
    chosen = np.zeros_like(local,dtype=bool)
    chosen[j,i] = True
    # Replace detail inside road footprints with the very same grid
    # that is used for height interpolation in the vehicle controller.
    corridor = (dist<19.)&(canyon<.1)
    chosen[corridor] = ((x[corridor]%8==0)&(z[corridor]%8==0))
    chosen[r>1984.] = False
    chosen[(r>=1984.)&(x%64==0)&(z%64==0)] = True
    yy, xx = np.nonzero(chosen)
    px, pz = xx*2-2048, yy*2-2048
    mesh = Delaunay(np.c_[px+pz*.0003, pz])
    # Delaunay uses CCW XY winding. Here north is negative Z.
    tri = mesh.simplices[:,[0,2,1]]
    # Put the smallest index first and group nearby faces for the post
    # transform cache. All offsets fit in two unsigned 16-bit fields.
    tri = np.take_along_axis(tri,(np.argmin(tri,axis=1)[:,None]+np.arange(3))%3,axis=1)
    tri = tri[np.argsort(tri[:,0],kind='stable')]
    a,b,c = tri.T
    area = (pz[b]-pz[a])*(px[c]-px[a])-(pz[c]-pz[a])*(px[b]-px[a])
    assert np.min(area)>0 and np.sum(area)==2*4096**2
    heights = np.rint(surface[yy,xx]*32).astype('i')
    assert len(xx)<65536 and len(tri)<131072
    assert heights.min()>=-32768 and heights.max()<=32767
    print('Pacific TIN',len(xx),'vertices',len(tri),'triangles')
    def delta(series):
        return np.diff(series,prepend=0).astype('<i2').tobytes()
    return b''.join([struct.pack('<II',len(xx),len(tri)),
                     delta(px), delta(pz), delta(heights),
                     delta(a), (b-a).astype('<u2').tobytes(), (c-a).astype('<u2').tobytes()])
