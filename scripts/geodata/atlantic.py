"""One road table for the FV64 survey, bridges, terrain contact and minimap."""
import argparse
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from pyproj import Transformer
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d, map_coordinates, median_filter
from shapely import from_wkt

from nordic_data import read, WEST, SOUTH

DEST = Path("src/data/norway")
START = 4015
STEP = 2.5
END = 8220
LL = Transformer.from_crs(25833, 4326, always_xy=True)
MERC = Transformer.from_crs(25833, 3857, always_xy=True)
BACK = Transformer.from_crs(3857, 25833, always_xy=True)


def objects(folder, name):
    return json.loads((folder/name).read_bytes())["objekter"]


def profile(folder):
    # NVDB sometimes reports both a parent alignment and parallel lane
    # records. A shared road number or chainage range is not a unique key.
    rows = []
    for record in objects(folder, "road64.json"):
        ref = record["vegsystemreferanse"]
        if " SD" in ref["kortform"] or "Vegtrase" not in record["detaljnivå"]:
            continue
        assert ref["kortform"].startswith("FV64 S13D1 ")
        leg = ref["strekning"]
        assert leg["retning"] == "MED"
        begin, end = leg["fra_meter"], leg["til_meter"]
        pt = np.array(from_wkt(record["geometri"]["wkt"]).coords)
        distance = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pt, axis=0), axis=1))]
        rows.append((begin, record["startnode"], record["sluttnode"],
                     np.c_[begin+(end-begin)*distance/distance[-1], pt]))
    rows.sort(key=lambda row: row[0])
    for a, b in zip(rows, rows[1:]):
        assert a[2] == b[1] and np.allclose(a[3][-1], b[3][0], rtol=0, atol=.015)
    points = np.vstack([r[3][:-1] for r in rows]+[rows[-1][3][-1:]])
    assert points[0, 0] < 1 and points[-1, 0] >= END and np.diff(points[:, 0]).min() > 0
    return CubicSpline(points[:, 0], points[:, 1:], axis=0, bc_type="natural")


def bridges(folder):
    spans = []
    promenades = []
    for record in objects(folder, "bridge64.json"):
        ref = record["lokasjon"]["vegsystemreferanser"][0]
        if not ref["kortform"].startswith("FV64 S13D1 "):
            continue
        values = {r["navn"]: r.get("verdi") for r in record["egenskaper"]}
        if values["Lengde"] < 10:
            continue
        if values["Bredde"] < 3:
            promenades.append((values["Navn"], np.array(from_wkt(record["geometri"]["wkt"]).coords)))
            continue
        v = ref["strekning"]
        spans.append(dict(name=values["Navn"], start=v["fra_meter"], end=v["til_meter"],
                          length=values["Lengde"], width=values["Bredde"], main=values["Lengste spenn"],
                          year=values["Byggeår"]))
    assert len(spans) == 7 and len(promenades) == 2
    return sorted(spans, key=lambda span: span["start"]), promenades


def assets(folder, kind):
    for record in objects(folder, "n"+str(kind)+".json"):
        ref = record["lokasjon"]["vegsystemreferanser"][0]
        if "sideanlegg" in ref or not ref["kortform"].startswith("FV64 S13D1 m"):
            continue
        line = ref["strekning"]
        yield line, {r["navn"]: r.get("verdi") for r in record["egenskaper"]}, record


def pavement(folder):
    # Measured wearing course, not total width between structure faces.
    # Exclude the flared roundabout aprons at either end of the section.
    samples = []
    for v, tags, _ in assets(folder, 838):
        s = .5*(v["fra_meter"]+v["til_meter"])
        width = tags["Dekkebredde"]
        if 5.7 < width < 8:
            samples.append([round(s, 1), width])
    types = ["1000-F", "1002-V", "1006.1-VF", "1006.1-FV", "1006.4-SS"]
    patterns = []
    for v, tags, _ in assets(folder, 99):
        if tags["Bruksområde"] == "Midtlinje":
            kind = tags["Type"].split("(")[-1][:-1]
            patterns.append([round(v["fra_meter"], 1), types.index(kind)])
    limits = [[round(v["fra_meter"], 1), tags["Fartsgrense"]] for v, tags, _ in assets(folder, 105)]
    assert len(samples) > 70 and len(patterns) == 22 and len(limits) == 2
    return dict(widths=sorted(samples), markings=sorted(patterns), limits=sorted(limits))


class Atlantic:
    def __init__(self, folder):
        self.folder = folder
        self.spline = profile(folder)
        self.spans, self.walks = bridges(folder)
        e, n, _ = self.spline(START)
        self.lon, self.lat = np.round(LL.transform(e, n), 9)
        self.merc_x, self.merc_y = MERC.transform(e, n)
        self.unit = np.cos(np.deg2rad(self.lat))

    def to_local(self, east, north):
        x, y = MERC.transform(east, north)
        return (x-self.merc_x)*self.unit, (self.merc_y-y)*self.unit

    def utm(self, x, z):
        return BACK.transform(x/self.unit+self.merc_x, self.merc_y-z/self.unit)

    def measure(self, meters):
        a = self.spline(meters).T
        x, z = self.to_local(a[0], a[1])
        return np.array([x, z, a[2]]).T

    def road(self, dtm, dom):
        # Cartographic Z sometimes follows the terrain through a raised
        # structure. Reconstruct the crown from 1 m cross-sections. Bare
        # earth is the cleaner measurement on shore and surface returns
        # remove the false dip east of the cantilever's crest.
        s = np.arange(END+1, dtype=float)
        e, n, elevation = self.spline(s).T
        dx, dy = np.gradient(e), np.gradient(n)
        h = np.hypot(dx, dy)
        dx /= h
        dy /= h
        deck = np.zeros(s.shape)
        for span in self.spans:
            deck[(s >= span["start"]-5) & (s <= span["end"]+5)] = 1
        deck = gaussian_filter1d(deck, 1.1)

        def strip(data, across):
            return map_coordinates(data, [n-SOUTH-.5-dx*across, e-WEST-.5+dy*across], order=1)

        offsets = np.arange(-2, 2.1, .4)
        ground = np.array([strip(dtm, d) for d in offsets])
        surface = np.array([strip(dom, d) for d in offsets])
        valid = np.median(np.abs(ground-elevation), axis=0) < 1.5
        use_dom = np.where(valid, deck, 1.)
        cross = ground*(1-use_dom)+surface*use_dom
        observed = np.median(cross, axis=0)
        correction = observed-elevation
        ok = (correction > -1) & (correction < 2.65)
        # Remove cars and rail tops. Filter in engineering station space,
        # before the map projection or any tile segmentation is applied.
        difference = np.interp(s, s[ok], correction[ok])
        corrected = elevation + median_filter(difference, size=9, mode="nearest")
        height = gaussian_filter1d(corrected, 5.4, mode="nearest")
        slope = np.median((cross[6:]-cross[4::-1])/(2*offsets[6:, None]), axis=0)
        banking = gaussian_filter1d(median_filter(np.clip(slope, -.067, .067), 15), 9.8)
        station = np.arange(0., END+.1, STEP)
        row = self.measure(station)
        row[:, 2] = np.interp(station, s, height)
        # Quantise the same table used to carve the verge and place the
        # rails. The first two signed words are deltas. The last two store
        # absolute deck millimetres and transverse rise per 10 000 units.
        row = np.round(row, 3)
        camber = np.rint(np.interp(station, s, banking)*10000)
        packed = np.c_[np.diff(row[:, :2], axis=0, prepend=row[:1, :2])*1000,
                       row[:, 2]*1000, camber]
        assert np.isfinite(packed).all() and np.abs(packed).max() < 32767
        header = np.asarray(np.rint(row[0, :2]*1000), "<i4").tobytes()
        return SimpleNamespace(x=row[:, 0], z=row[:, 1], y=row[:, 2], s=station, bank=camber*.0001,
                               blob=header+np.rint(packed).astype("<i2").tobytes())

    def output(self):
        DEST.mkdir(parents=True, exist_ok=True)
        road = self.road(read(self.folder, "DTM"), read(self.folder, "DOM"))
        starts = {}
        for stop, at, sign in (("atlantic", START, -1), ("vevang", 42.5, 1), ("karvag", 8175, -1)):
            i = int(at/STEP)
            lon, lat = LL.transform(*self.spline(at)[:2])
            dx, dz = road.x[i+1]-road.x[i-1], road.z[i+1]-road.z[i-1]
            starts[stop] = dict(s=at, lon=round(lon, 9), lat=round(lat, 9),
                                heading=round(np.arctan2(dx*sign, -dz*sign), 7))
        axis = dict(step=STEP, starts=starts, spans=self.spans)
        # Width/paint boundaries are small numeric control tables, stored
        # separately from the binary section records for inspection.
        (DEST/"pavement.json").write_text(json.dumps(pavement(self.folder), separators=(",", ":"))+"\n")
        (DEST/"alignment.json").write_text(json.dumps(axis, ensure_ascii=False, indent=2)+"\n")
        (DEST/"fv64.bin").write_bytes(road.blob)
        print(starts)
        d = np.hypot(np.diff(road.x), np.diff(road.z))
        print("FV64", len(d), "length", d.sum(), "crest", road.y.max(),
              "grade", np.max(np.abs(np.diff(road.y)/d)), "banking", np.percentile(road.bank, [0, 100]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    Atlantic(parser.parse_args().cache).output()
