"""Local ecological surveys for Roadframe.

Only derived fields are shipped. The elevation, exposure, vegetation
density and seasonal colour index are aligned to the same cos(lat)
ground-metre chart as the road worker. Source credits in README.md.
"""
import argparse
import io
import json
import math
from pathlib import Path
import subprocess

import numpy as np
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as nd

from terrain import METRES

NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage'
LIDAR = ('https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/'
         'CA_AZ_FEMA_R9_Lidar_2017_D18/TIFF/USGS_1M_10_x59y403_CA_AZ_FEMA_R9_Lidar_2017_D18.tif')
JAPAN = 'https://cyberjapandata.gsi.go.jp/xyz'
SENTINEL = 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs'
PRODUCTS = {
    'bixby': '10/S/EF/2025/9/S2B_10SEF_20250920_0_L2A',
    'iroha': '54/S/UF/2024/11/S2B_54SUF_20241112_0_L2A',
}


def request(cache, name, url, byte_range=None):
    cache.mkdir(parents=True, exist_ok=True)
    file = cache/name
    if file.exists():
        return file
    temp = file.with_suffix('.part')
    args = ['curl', '-fsSL', '--max-time', '150', '--retry', '2']
    if byte_range:
        args += ['-r', f'{byte_range[0]}-{byte_range[1]-1}']
    print('Reading', name, flush=True)
    subprocess.run(args + ['-o', str(temp), url], check=True)
    if byte_range and temp.stat().st_size != byte_range[1]-byte_range[0]:
        raise ValueError('Source did not support HTTP ranges')
    temp.replace(file)
    return file


def ramp(v, a=0., b=1.):
    k = np.clip((v-a)/(b-a), 0., 1.)
    return k*k*(3-2*k)


class Chart:
    def __init__(self, info):
        self.cos = math.cos(math.radians(info['lat']))
        self.x, self.y = Transformer.from_crs(4326, 3857, always_xy=True).transform(info['lon'], info['lat'])

    def coords(self, stride, n, epsg=None):
        d = (np.arange(n)-(n-1)*.5)*stride/self.cos
        x, y = np.meshgrid(self.x+d, self.y-d)
        if epsg is not None:
            return Transformer.from_crs(3857, epsg, always_xy=True).transform(x, y)
        return x, y


def sentinel(cache, name, chart, band, stride=12, n=1024):
    """Read only intersecting Cloud Optimized GeoTIFF blocks. Both selected
    Level-2A assets already have their reflectance offsets applied."""
    import tifffile
    product = PRODUCTS[name]
    base = product.split('/')[-1]+'-'+band
    url = f'{SENTINEL}/{product}/{band}.tif'
    header = request(cache, base+'-header.dat', url, (0, 65536))
    x, y = chart.coords(stride, n, 32600+int(product[:2]))
    with tifffile.TiffFile(io.BytesIO(header.read_bytes())) as tif:
        page = tif.pages[0]
        _, _, _, x0, y0, _ = page.tags['ModelTiepointTag'].value
        step = page.tags['ModelPixelScaleTag'].value[0]
        w, h = page.tilewidth, page.tilelength
        px, py = (x-x0)/step-.5, (y0-y)/step-.5
        assert px.min()>1 and py.min()>1 and px.max()<page.shape[1]-1 and py.max()<page.shape[0]-1
        left, right = int(px.min()-1)//w, int(px.max()+1)//w+1
        top, bottom = int(py.min()-1)//h, int(py.max()+1)//h+1
        plane = np.zeros(((bottom-top)*h, (right-left)*w), dtype='f4')
        cols = math.ceil(page.shape[1]/w)
        for j in range(top, bottom):
            first, last = j*cols+left, j*cols+right-1
            start = page.dataoffsets[first]
            end = page.dataoffsets[last]+page.databytecounts[last]
            packet = request(cache, f'{base}-{first}-{last}.dat', url, (start, end)).read_bytes()
            for i in range(left, right):
                k = j*cols+i
                offset = page.dataoffsets[k]-start
                tile = page.decode(packet[offset:offset+page.databytecounts[k]], k)[0]
                a, b = (i-left)*w, (j-top)*h
                plane[b:b+h, a:a+w] = tile.reshape(h, w)
    return nd.map_coordinates(plane, [py-top*h, px-left*w], order=1)


def lidar(cache, chart):
    """USGS returns metres in NAD83 / UTM 10N. Blur a little before the
    chart resample. Treat the hydro-flattened offshore pixels as water."""
    import rasterio
    x, y = chart.coords(2, 2049, 26910)
    with rasterio.open(request(cache, 'ground.tif', LIDAR)) as raster:
        assert raster.crs.to_epsg() == 26910
        col, row = ~raster.transform*(x, y)
        i, j = int(np.floor(col.min()))-5, int(np.floor(row.min()))-5
        pixels = raster.read(1, window=rasterio.windows.Window(i, j, 4192, 4192), boundless=True)
        pixels[pixels<-1000] = np.nan
        samples = nd.map_coordinates(pixels, [row-j-.5, col-i-.5], order=1)
    # Water is flattened to 0.6096 m. Lower submerged patches so the
    # triangulated bed cannot flicker through a moving wave surface.
    samples[samples<.65] = -2.2
    return samples


def aerial(cache):
    query = ('?bbox=-13572825,4349520,-13567737,4354608&bboxSR=3857&imageSR=3857'
             '&size=2048,2048&format=jpg&compressionQuality=93&f=image')
    return np.asarray(Image.open(request(cache, 'spect.jpg', NAIP+query)), dtype='f4')


def gsi(cache, chart):
    """Read 5 m elevations from the GSI DEM PNG tiles. No map artwork."""
    z = 15
    x, y = chart.coords(4, 1025)
    world = 256*2**z
    px, py = (x/METRES+.5)*world-.5, (.5-y/METRES)*world-.5
    i, j = int(px.min()//256), int(py.min()//256)
    a, b = int((px.max()+1)//256)+1, int((py.max()+1)//256)+1
    mosaic = np.zeros(((b-j)*256, (a-i)*256), dtype='f4')
    for y in range(j, b):
        for x in range(i, a):
            path = request(cache, f'dem5a-{z}-{x}-{y}.png', f'{JAPAN}/dem5a_png/{z}/{x}/{y}.png')
            rgb = np.asarray(Image.open(path).convert('RGB'), dtype='i4')
            h = rgb@np.array([65536, 256, 1], dtype='i4')
            h[h>=8388608] -= 16777216
            local = h*.01
            local[h==-8388608] = np.nan
            u, v = (x-i)*256, (y-j)*256
            mosaic[v:v+256,u:u+256] = local
    return nd.map_coordinates(mosaic, [py-j*256, px-i*256], order=1)


def sample(cache, world, name):
    chart = Chart(json.loads((world/(name+'-plan.json')).read_text()))
    heights = lidar(cache, chart) if name=='bixby' else gsi(cache, chart)
    np.save(cache/(name+'-height.npy'), heights)
    print(name, 'height', np.nanmin(heights), np.nanmax(heights), 'coverage', np.isfinite(heights).mean())
    if name=='bixby':
        aerial(cache)
    series = [sentinel(cache, name, chart, band) for band in ('B04', 'B03', 'B08')]
    np.save(cache/(name+'-spectrum.npy'), np.stack(series, axis=-1))
    print(name, 'reflectance', [np.percentile(v, [5, 50, 95]) for v in series])


def align_ground(cache, name, bed, floor, margin):
    """Retain the fitted lane and its shoulders exactly. Add dense elevation
    only to undisturbed ground and to the valley floor below elevated decks."""
    coast = name == 'bixby'
    local = np.load(cache/(name+'-height.npy'))
    skip = 4 if coast else 2
    good = np.isfinite(local).astype(float)
    smooth = nd.gaussian_filter(np.nan_to_num(local), .265*skip)[::skip, ::skip]
    reliability = nd.gaussian_filter(good, .265*skip)[::skip, ::skip]
    clean = smooth/np.maximum(.01, reliability)-(0 if coast else 1100.)
    strength = ramp(nd.gaussian_filter(reliability, 1.25), .34, .97)*ramp(reliability, .53, .94)
    axis = abs(np.arange(513)-256)*8
    strength *= ramp(np.maximum(*np.meshgrid(axis,axis)), 1900., 1564.)
    room = ramp(margin, 18., 41.)*strength
    # On the bridge approaches, clamp to the lower of ground/deck.
    if coast:
        valley = ramp(bed-floor, 4., 16.)*strength
        floor += valley*(np.minimum(clean, floor+8)-floor)
    base = floor+(clean-floor)*room
    return bed+(clean-bed)*room, base


def shade(h, sx, sy, sz):
    """Four horizon states for grazing and overhead sun. Ray steps grow
    logarithmically outside the nearest few ridges. The heights are in m."""
    length = math.hypot(sx, sz)
    edge = np.full_like(h, 2.)
    for t in [1,2,3,4,5,6,8,11,15,20,27,36,49,67,91]:
        d = nd.shift(h, [-sz*t/length, -sx*t/length], order=1, mode='nearest')
        edge = np.minimum(edge, sy/length-(d-h)/(8*t))
    return ramp(edge, -.14, .12)


def index_fields(cache, name, height):
    """NDVI with local high-frequency tone, terrain exposure and coastlines.
    Use sinh spacing on the outer chart for sub-5m centre resolution over
    a 12 km field. The camera moves on a fixed texture, so folds cannot pop.
    Layout is two bytes at a sample, six-bit pigment and reflectance each,
    high two bits of each channel store two sun-visibility coefficients."""
    coast = name == 'bixby'
    red, green, nir = np.load(cache/(name+'-spectrum.npy')).transpose(2, 0, 1)
    ndvi = (nir-red)/(nir+red+1)
    slope = (red-green)/(red+green+5)
    if coast:
        foliage = ramp(ndvi, .17, .82)
        luma = (red*.5+green*.5-30)/1050
        water = nir<167
    else:
        foliage = .66*ramp(ndvi, .39, .74)+.34*ramp(slope, .21, -.09)
        luma = (green+red-140)/1170
        water = (nir<200)&(ndvi<.15)
    broad = nd.gaussian_filter(luma, 3.1)
    tone = .46+(luma-.48)*.62+(luma-broad)*.51
    axis = 480*np.sinh((np.arange(768)-383.5)*3.24/384)
    x,z = np.meshgrid(axis,axis)
    def fetch(img, step):
        k = (img.shape[0]-1)*.5
        return nd.map_coordinates(img, [k+z/step,k+x/step], order=1, mode='nearest')
    mass = fetch(foliage, 12.)
    value = fetch(tone, 12.)
    water = fetch(nd.gaussian_filter(water.astype('f4'), .6), 12.) > .66
    if coast:
        # NAIP is a local colour measurement, not a photograph pasted on
        # the terrain. Vegetation/brightness modulate the procedural material.
        rgb = aerial(cache)
        r, g, b = rgb.transpose(2, 0, 1)
        aerial_mass = ramp((g-r)/(g+r+26), -.114, .122)*ramp(g-b, -9., 8.)
        v = (r*.42+g*.45+b*.13-27.)/161.
        tone = .45+(v-.46)*.77+(v-nd.gaussian_filter(v, 5.))*.56
        local = ramp(np.maximum(abs(x),abs(z)), 1990., 1580.)
        mass += .814*local*(fetch(nd.gaussian_filter(aerial_mass, .79), 2.)-mass)
        value += .856*local*(fetch(nd.gaussian_filter(tone, .66), 2.)-value)
        water &= np.maximum(abs(x),abs(z))>1700
    # Darken concavities and brighten narrow outcrops below the frequency of
    # the mesh. Finer shape still comes from the animated directional light.
    near = ramp(np.maximum(abs(x),abs(z)), 1792., 1460.)
    small = height-nd.gaussian_filter(height, 1.25)
    valley = height-nd.gaussian_filter(height, 6.)
    value += near*fetch(.139*np.tanh(small/2)+.066*np.tanh(valley/12), 8.)
    value = np.clip(value,.034,.985)
    mass[water],value[water] = 0.,0.
    def encode(base, sun):
        visibility = 1.-near*(1.-fetch(shade(height,*sun), 8.))
        return (np.rint(np.clip(base,0,1)*63)+64*np.rint(visibility*3)).astype('u1')
    # Keep the two bands separate on disk to help Deflate exploit runs.
    return encode(mass, (45,75,-40)).tobytes()+encode(value, (-75,24,-48)).tobytes()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('world', type=Path)
    parser.add_argument('regions', nargs='*')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    for region in args.regions or PRODUCTS:
        sample(args.cache, args.world, region)
