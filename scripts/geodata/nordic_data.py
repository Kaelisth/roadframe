"""Download the measurements behind the Norwegian Atlantic Road.

Kartverket national terrain and surface observations in EPSG:25833.
Statens vegvesen NVDB road reference system, relative chainage and bridge
assets. Source identifiers and licence notes are in README.md. This is an
offline build tool. None of these servers is contacted by the client.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from subprocess import run
import argparse
import json

import numpy as np
import rasterio

ROOT = "https://hoydedata.no/arcgis/rest/services/"
NVDB = "https://nvdbapiles.atlas.vegvesen.no/"
IDENT = "X-Client: Roadframe-geodata/1.0 https://github.com/Kaelisth/roadframe"
NETWORK = {
    **{f"n{k}.json": f"vegobjekter/api/v4/vegobjekter/{k}?vegsystemreferanse=FV64S13D1&inkluder=alle"
       for k in (5, 14, 25, 28, 39, 43, 47, 95, 96, 99, 105, 181, 199, 623, 838)},
    "roads-local.json": ("vegnett/api/v4/veglenkesekvenser/segmentert?"
                         "kartutsnitt=109824,7008528,118016,7011600"),
    "road64.json": "vegnett/api/v4/veglenkesekvenser/segmentert?vegsystemreferanse=FV64S13D1",
    "bridge64.json": (
        "vegobjekter/api/v4/vegobjekter/60?kartutsnitt=109000,7005000,119000,7014500&inkluder=alle"
    ),
}
CX = 113920
CY = 7010064
WEST, SOUTH = CX-4096, CY-1536


def fetch(path, url):
    if path.is_file():
        return
    temp = path.with_suffix(path.suffix + ".part")
    run(["curl", "-fsSL", "--compressed", "--retry", "2", "--max-time", "100",
         "--max-filesize", "16000000", "-H", IDENT, "-o", str(temp), url], check=True)
    if path.suffix == ".json":
        items = json.loads(temp.read_bytes())
        count = len(items["objekter"])
        assert 0 < count < items["metadata"]["sidestørrelse"]
    else:
        with rasterio.open(temp) as src:
            assert src.crs.to_epsg() == 25833 and src.dtypes == ("float32",)
    temp.replace(path)
    print(path.name, path.stat().st_size)


def tiles(layer):
    if layer in ("middle", "far"):
        step = 8 if layer == "middle" else 32
        for j in range(2):
            yield f"{layer}-{j}.tif", "DTM", CX-1024*step, CY+(j-1)*1024*step, step, 1024*j, 0
    else:
        for i in range(4):
            for j in range(3):
                yield (f"{layer}-{i}-{j}.tif", layer, WEST+i*2048, SOUTH+j*1024, 1, 1024*j, 2048*i)


def obtain(folder):
    folder.mkdir(parents=True, exist_ok=True)
    for name, path in NETWORK.items():
        fetch(folder/name, NVDB+path)

    def grid(task):
        file, kind, x, y, step, _, _ = task
        args = (f"?bbox={x},{y},{x+2048*step},{y+1024*step}&bboxSR=25833&imageSR=25833"
                "&size=2048,1024&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image")
        fetch(folder/file, ROOT+kind+"/ImageServer/exportImage"+args)

    jobs = [part for layer in ("DTM", "DOM", "middle", "far") for part in tiles(layer)]
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(grid, jobs))


def read(folder, layer):
    """A south-to-north array. Sparse TIFF blocks over open water are zero."""
    shape = (2048, 2048) if layer in ("middle", "far") else (3072, 8192)
    data = np.empty(shape, "f4")
    for file, _, x, y, step, row, col in tiles(layer):
        with rasterio.open(folder/file) as src:
            assert src.shape == (1024, 2048) and src.crs.to_epsg() == 25833
            assert src.bounds == (x, y, x+2048*step, y+1024*step)
            data[row:row+1024, col:col+2048] = src.read(1, masked=True).filled(0)[::-1]
    assert np.all(np.isfinite(data))
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    folder = parser.parse_args().cache
    obtain(folder)
    for layer in ("DTM", "DOM", "middle", "far"):
        data = read(folder, layer)
        print(layer, np.percentile(data, [0, 50, 80, 99, 100]))
