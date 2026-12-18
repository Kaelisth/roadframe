"""Physical roadside fittings from public NVDB object types. Coordinates
are local to FV64. No photos, attachment URLs or owner records are stored."""
import argparse
import json
import re
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from shapely import from_wkt

from atlantic import Atlantic, DEST, assets, END
from nordic_data import read
from skerries import sample


def orientation(a):
    return a["lokasjon"]["stedfestinger"][0].get("sideposisjon", "")


class Projected:
    def __init__(self, folder):
        self.coast = Atlantic(folder)
        self.dtm, self.dom = read(folder, "DTM"), read(folder, "DOM")
        line = self.coast.road(self.dtm, self.dom)
        length = np.hypot(np.gradient(line.x), np.gradient(line.z))
        self.axis = line
        self.tx, self.tz = np.gradient(line.x)/length, np.gradient(line.z)/length
        self.tree = cKDTree(np.c_[line.x, line.z])

    def coordinates(self, record):
        geom = from_wkt(record["geometri"]["wkt"])
        e, n = np.array(geom.coords).T[:2]
        x, z = self.coast.to_local(e, n)
        _, i = self.tree.query(np.c_[x, z])
        dx, dz = x-self.axis.x[i], z-self.axis.z[i]
        s = self.axis.s[i]+dx*self.tx[i]+dz*self.tz[i]
        side = self.tx[i]*dz-self.tz[i]*dx
        return s, side

    def rails(self):
        rows = []
        for ref, tags, rec in assets(self.coast.folder, 5):
            start = max(0., ref["fra_meter"])
            end = min(END, ref["til_meter"])
            if end-start < 1.:
                continue
            s, d = self.coordinates(rec)
            side = -1 if orientation(rec) == "V" else 1
            if abs(np.median(d)) > 2:
                side = int(np.sign(np.median(d)))
            # Some lengths share reference positions with a lay-by.
            # Preserve the outward bow, but leave its far return for
            # the separate parking build rather than crossing the road.
            sort = np.argsort(s)
            at = np.linspace(start, end, max(2, 1+int((end-start)/7)))
            approach = np.interp(at, s[sort], side*d[sort])
            dist = np.round(gaussian_filter1d(np.clip(approach, 3.3, 5.1), .58)*100).astype(int)
            how = tags["Rekkverkstype"]
            kind = "bridge" if how.startswith("Bru") else "wood" if "trestolper" in how \
                   else "stone" if how == "Stabbesteiner" else "zinc"
            rows.append(dict(start=round(start, 2), end=round(end, 2), side=side,
                             kind=kind, pitch=tags.get("Stolpeavstand") or (1.98 if kind == "bridge" else 3),
                             clearance=[] if kind == "bridge" else dist.tolist()))
        return sorted(rows, key=lambda r: (r["side"], r["start"]))

    def signs(self):
        out = []
        for ref, tags, rec in assets(self.coast.folder, 96):
            s = ref["meter"]
            if s < 0 or s > END:
                continue
            _, d = self.coordinates(rec)
            side = -1 if orientation(rec) == "V" else 1
            offset = float(side*np.clip(d[0]*side, 4.15, 10.8))
            faces = tags.get("Ansiktsside, rettet mot", "")
            facing = -1 if "mot metrer" in faces else 1 if "i metrer" in faces else side*2
            code = tags["Skiltnummer"].split()[0]
            legend = tags.get("Tekst", "")
            icons = re.findall(r"@([0-9.]+)@", legend)
            text = " ".join(re.sub(r"@[^@]+@", " ", legend).replace("@", " ").split())
            out.append(dict(s=round(s, 1), offset=round(offset, 2), face=facing, code=code,
                            icons=icons, text=text, colour=tags.get("Farge", "")))
        return sorted(out, key=lambda p: p["s"])

    def lights(self):
        result = []
        for ref, tags, rec in assets(self.coast.folder, 181):
            s = ref["meter"]
            if 0 <= s <= END:
                _, d = self.coordinates(rec)
                side = -1 if orientation(rec) == "V" else 1
                result.append([round(s, 1), float(round(side*np.clip(d[0]*side, 4.3, 15.), 2)),
                               int(tags.get("Type") == "Tremast")])
        return sorted(result)

    def write(self):
        data = dict(rails=self.rails(), signs=self.signs(), lights=self.lights())
        (DEST/"fixtures.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"))+"\n")
        print({k: len(v) for k, v in data.items()})
        print("barrier metres", sum(b["end"]-b["start"] for b in data["rails"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    Projected(parser.parse_args().cache).write()
