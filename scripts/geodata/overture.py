"""Read a geographic subset of a versioned Overture building release.

Use the public STAC item for the region and read only Parquet row groups
whose bounding boxes meet it. Keep compressed ranges for offline re-bakes.
"""
import argparse
import io
import json
from pathlib import Path
from subprocess import run
from collections import Counter

import pyarrow.parquet as pq
import pyarrow as pa
import shapely

VERSION = "2026-12-16.0"


class Ranges(io.RawIOBase):
    def __init__(self, folder, item):
        self.folder = folder
        self.item = item
        file = folder/f"foot{item}.json"
        if not file.is_file():
            url = f"https://stac.overturemaps.org/{VERSION}/buildings/building/{item:05d}/{item:05d}.json"
            run(["curl", "-fsSL", "--compressed", "--max-time", "25", "-o", str(file), url], check=True)
        info = json.loads(file.read_bytes())["assets"]["aws"]
        self.size = info["file:size"]
        self.url = info["href"]
        assert self.url.startswith(f"https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/release/{VERSION}/")
        self.at = 0

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.at

    def read(self, n=-1):
        to = self.size if n < 0 else min(self.size, self.at+n)
        if to <= self.at:
            return b""
        file = self.folder/f"{self.item}-{self.at}-{to}.bin"
        if not file.is_file():
            temp = file.with_suffix(".part")
            run(["curl", "--max-time", "55", "--max-filesize", "12000000", "--retry", "2",
                 "-fsSL", "-r", f"{self.at}-{to-1}", "-o", str(temp), self.url], check=True)
            assert temp.stat().st_size == to-self.at
            temp.replace(file)
        reply = file.read_bytes()
        assert len(reply) == to-self.at
        self.at = to
        return reply

    def seek(self, n, whence=0):
        self.at = [0, self.at, self.size][whence]+n
        return self.at


def buildings(folder, item, bounds):
    file = pq.ParquetFile(Ranges(folder, item), pre_buffer=False)
    region = shapely.box(*bounds)
    groups = []
    for j in range(file.metadata.num_row_groups):
        row = file.metadata.row_group(j)
        box = {}
        for k in range(row.num_columns):
            col = row.column(k)
            path = col.path_in_schema
            if path.startswith("bbox."):
                box[path.split(".")[-1]] = col.statistics.min if path.endswith("min") else col.statistics.max
        shape = shapely.box(box["xmin"], box["ymin"], box["xmax"], box["ymax"])
        if not region.intersects(shape):
            continue
        t = file.read_row_group(j, use_threads=False, columns=[
            "geometry", "sources.list.element.dataset", "sources.list.element.license",
            "sources.list.element.provider", "class", "subtype", "height", "roof_shape", "num_floors"])
        g = shapely.from_wkb(t["geometry"].to_numpy())
        groups.append(t.filter(shapely.intersects(g, region)))
    return pa.concat_tables(groups)


def villages(folder):
    dest = folder/"village.parquet"
    if not dest.is_file():
        folder.mkdir(parents=True, exist_ok=True)
        t = buildings(folder, 239, (7.27, 62.992, 7.45, 63.043))
        sources = Counter((s.get("dataset"), s.get("license")) for r in t["sources"].to_pylist() for s in r)
        assert all(dataset in ("OpenStreetMap", "Microsoft ML Buildings") and lic == "ODbL-1.0"
                   for dataset, lic in sources)
        print("Atlantic Road", sources)
        pq.write_table(t, dest)
    return pq.read_table(dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    print(villages(parser.parse_args().cache).num_rows)
