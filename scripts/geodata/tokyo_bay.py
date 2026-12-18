"""Survey inputs for the two Tokyo Bay courses, scenery and Yurikamome.

BBBike Tokyo OSM cut, 12 Dec 2026 (ODbL). PLATEAU 2025 CC BY 4.0.
Geometry here is a derivative in a common ground-metre chart, not an
operational traffic map. No map, height or asset service used at runtime.
"""

import concurrent.futures
import hashlib
import json
import math
import struct
import urllib.request
from pathlib import Path

import numpy as np
from pyproj import Transformer
import shapely as G

import shibuya

LON, LAT = 139.763, 35.636
GEOID = 36.58
SCALE = math.cos(math.radians(LAT))
PROJECT = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
ORIGIN = PROJECT.transform(LON, LAT)
DATA = Path("src/data/atlas/daiba")
CATALOG = {
    "13102_bldg_lod2_no_texture": "92/43303e-6eb5-44ad-b65f-e21e63bdf98a/13102_chuo-ku_pref_2025_citygml_1_op_bldg_3dtiles_13102_chuo-ku_lod2_no_texture",
    "13103_bldg_lod2_no_texture": "c7/1aabcb-eb54-4cfe-9b75-3a6458c9d29e/13103_minato-ku_pref_2025_citygml_1_op_bldg_3dtiles_13103_minato-ku_lod2_no_texture",
    "13103_brid_lod2": "4c/2e16d4-56fd-492f-a67b-bbb38e8ef0d0/13103_minato-ku_pref_2025_citygml_1_op_brid_3dtiles_lod2",
    "13103_tran_lod3": "87/884fad-ac86-4b58-8672-9f3d7bdbd44c/13103_minato-ku_pref_2025_citygml_1_op_tran_3dtiles_lod3",
    "13108_bldg_lod2_no_texture": "69/e06917-ca70-4b93-810b-765fb29ce233/13108_koto-ku_pref_2025_citygml_1_op_bldg_3dtiles_13108_koto-ku_lod2_no_texture",
    "13108_brid_lod2": "e5/a12f70-6426-49c1-94d3-0f8299e0d53f/13108_koto-ku_pref_2025_citygml_1_op_brid_3dtiles_lod2",
    "13109_bldg_lod2_no_texture": "be/403449-37a8-4dbb-a756-c3d4e6639f5d/13109_shinagawa-ku_pref_2025_citygml_1_op_bldg_3dtiles_13109_shinagawa-ku_lod2_no_texture",
}
SOURCE = "https://assets.cms.plateau.reearth.io/assets/"
BBBIKE = "https://download.bbbike.org/osm/bbbike/Tokyo/Tokyo.osm.pbf"


def files(cache, name):
    url = SOURCE + CATALOG[name] + "/"
    target = cache / name
    target.mkdir(parents=True, exist_ok=True)

    def fetch(uri):
        path = target / uri
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            with urllib.request.urlopen(url + uri, timeout=65) as f:
                raw = f.read()
            path.write_bytes(raw)
        return path

    def visit(node):
        if "content" in node and not node.get("children"):
            a, b, d, e, _, h = node["boundingVolume"]["region"]
            w, s, e, n = map(math.degrees, (a, b, d, e))
            if "bldg" in name:
                skyline = w < 139.813 and e > 139.734 and s < 35.675 and n > 35.604
                inner = w < 139.799 and e > 139.744 and s < 35.666 and n > 35.62
                retain = skyline and (h > 101 or inner)
            else:
                retain = w < 139.802 and e > 139.744 and s < 35.665 and n > 35.625
            if retain:
                yield node["content"]["uri"]
        for child in node.get("children", []):
            yield from visit(child)

    root = json.loads(fetch("tileset.json").read_bytes())["root"]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as workers:
        yield from workers.map(fetch, sorted(set(visit(root))))


def origin():
    # The same Draco/3D Tiles reader is shared by two offline CLIs.
    shibuya.LON, shibuya.LAT = LON, LAT
    shibuya.SCALE, shibuya.ORIGIN = SCALE, ORIGIN


def glb(raw):
    """Kōtō uses 3D Tiles 1.1: node translation and strided vertex data."""
    (size,) = struct.unpack_from("<I", raw, 12)
    g = json.loads(raw[20 : 20 + size])

    def values(id, dimensions):
        a = g["accessors"][id]
        v = g["bufferViews"][a["bufferView"]]
        dtype = np.dtype({5126: "<f4", 5125: "<u4", 5123: "<u2", 5121: "u1"}[a["componentType"]])
        at = 28 + size + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.ndarray(
            (a["count"], dimensions),
            dtype,
            raw,
            at,
            (v.get("byteStride", dtype.itemsize * dimensions), dtype.itemsize),
        )

    for node in g["nodes"]:
        for mesh in g["meshes"][node["mesh"]]["primitives"]:
            if mesh.get("mode", 4) != 4:
                continue
            p = values(mesh["attributes"]["POSITION"], 3) + node["translation"]
            x, y, h = shibuya.ECEF.transform(p[:, 0], -p[:, 2], p[:, 1])
            xyz = np.column_stack([(x - ORIGIN[0]) * SCALE, h, (ORIGIN[1] - y) * SCALE])
            yield 0, xyz[values(mesh["indices"], 1).reshape(-1, 3)]


def decks(cache):
    """Return all near-horizontal bridge faces, including the undersides.
    Candidate heights are sorted at each station, never just the first hit."""
    target = cache / "horizontal.npz"
    if not target.exists():
        origin()
        heights, labels = [], []
        for dataset in ["13103_brid_lod2", "13108_brid_lod2"]:
            for i, path in enumerate(files(cache, dataset)):
                if path.suffix == ".glb":
                    items, code = glb(path.read_bytes()), 20000 + i
                else:
                    items, code = shibuya.primitives(path.read_bytes()), int(path.stem[4:]) * 100
                for key, faces in items:
                    norm = np.abs(np.cross(faces[:, 1] - faces[:, 0], faces[:, 2] - faces[:, 0]))
                    flat = (norm[:, 1] > 0.965 * np.linalg.norm(norm, axis=1)) & (norm[:, 1] > 0.12)
                    if flat.any():
                        heights.append(faces[flat])
                        labels.extend([code + key] * int(flat.sum()))
        np.savez(target, idx=labels, tr=np.concatenate(heights))
    data = np.load(target)
    tr = data["tr"]
    tree = G.STRtree(G.polygons(tr[:, :, (0, 2)]))
    norm = np.cross(tr[:, 1] - tr[:, 0], tr[:, 2] - tr[:, 0])
    norm /= norm[:, 1, None]
    label = data["idx"]

    def ray(x, z):
        hit = tree.query(G.Point(x, z), predicate="intersects")
        h = np.einsum("ij,ij->i", tr[hit, 0] - np.array([x, 0, z]), norm[hit])
        return sorted((float(y) - GEOID, int(label[i])) for y, i in zip(h, hit))

    return ray


def extract(cache):
    import osmium as o

    file = cache / "Tokyo.osm.pbf"
    if not file.exists():
        cache.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(BBBIKE, file)
    sha = hashlib.sha256(file.read_bytes()).hexdigest()
    if sha != "d42d5bfd2bd957789ed8aee883842f8b8078ec368e302e157c8a8df78c390044":
        print("Different OSM release. Check all junctions and station references before baking.")
    fp = o.FileProcessor(str(file), o.osm.NODE | o.osm.WAY).with_locations("flex_mem")
    fp = fp.with_filter(o.filter.EntityFilter(o.osm.WAY)).with_filter(
        o.filter.KeyFilter(
            "highway",
            "railway",
            "bridge",
            "natural",
            "water",
            "building",
            "building:part",
            "amenity",
            "leisure",
            "landuse",
            "man_made",
            "barrier",
            "waterway",
            "boundary",
            "landmark",
        )
    )
    ways = {}
    for way in fp:
        if not way.nodes:
            continue
        p = way.nodes[0]
        if not p.location.valid() or not (139.716 <= p.lon <= 139.818 and 35.587 <= p.lat <= 35.681):
            continue
        nodes = [(n.lon, n.lat) for n in way.nodes if n.location.valid()]
        if len(nodes) < 2:
            continue
        x, y = PROJECT.transform(*zip(*nodes))
        pts = [(round((a - ORIGIN[0]) * SCALE, 3), round((ORIGIN[1] - b) * SCALE, 3)) for a, b in zip(x, y)]
        ways[way.id] = [dict(way.tags), pts]
    (cache / "ways.json").write_text(json.dumps(ways, ensure_ascii=False, separators=(",", ":")))


def streets(cache):
    if not (cache / "ways.json").is_file():
        extract(cache)
    return json.loads((cache / "ways.json").read_bytes())
