"""Alpine radiance detail from SWISSIMAGE with OSM glacier outlines.
Produces material weights for the High shader, not a baked sky or backdrop."""
from pathlib import Path
import json
import sys
import numpy as np
from scipy import ndimage as nd
from PIL import Image
from rasterio import features
from rasterio.transform import from_origin
from furka import build_field,OUT


def ice(cache):
    entries=json.loads((cache/'ice.json').read_bytes())
    shape=build_field(cache,False)
    def paths(is_glacier):
        # Transform to an east/north raster so row zero faces north.
        for name,*rings in entries:
            if (name=='ice')!=is_glacier:continue
            for ring in rings:
                if len(ring)>=4:
                    yield {'type':'Polygon','coordinates':[[[x,-z] for x,z in ring]]},1
    transform=from_origin(-3073,3073,2,2)
    glacier,water=(features.rasterize(paths(b),out_shape=shape.shape,transform=transform,dtype='uint8')>0
                   for b in [True,False])
    r,g,b=build_field(cache,True).astype('f4')
    # Bare rock inside retreating glacier outlines stays exposed. The flat
    # water level measured in swissALTI3D catches the recent proglacial lake.
    level=shape[1265,1375]
    sea=np.abs(shape-level)<.137
    humid=(g-r>9)&(g-b>9)&(g>127)&(b>105)
    basin=nd.binary_opening(sea&humid,iterations=3)
    water=(water & ((nd.maximum_filter(shape,3)-nd.minimum_filter(shape,3))<2.1)) | basin
    assert 19500<basin.sum()<90000
    factor=np.clip((b-r+17)/23,0,1)
    field=np.maximum(glacier*factor,np.clip((b-168)*.041,0,1)*np.clip((shape-320)*.004,0,1))
    field[water]=-1
    # Preserve the measured bedding of the rock. Soften deep shadows
    # and road-scale objects which already have independent geometry.
    light=.236*r+.65*g+.114*b
    tone=np.sqrt(np.clip(light/178.,.0,1.42))
    low=nd.gaussian_filter(tone,9)
    brightness=np.clip(.347+.51*(tone-.594)+.38*(tone-low),.16,.829)
    meadow=np.clip((g-b)/(g+b+16)*3.8,0,1)*np.clip((g-r+24)/25,0,1)
    # Two signed chroma axes independent of the luminance-like base.
    result=np.stack([brightness+field*.17,brightness+meadow*.145,brightness-field*.17],axis=2)
    img=Image.fromarray(np.rint(np.clip(result,0,1)*255).astype('u1'))
    img=img.resize((2048,2048),Image.Resampling.LANCZOS)
    img.save(OUT/'icefield.jpg',quality=86,optimize=True)
    print(round(level+2230,2),'m, ice and water pixels',glacier.sum(),water.sum())


if __name__=='__main__':
    ice(Path(sys.argv[1]))
