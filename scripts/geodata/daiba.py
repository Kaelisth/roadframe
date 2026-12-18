"""Two closed Tokyo driving events. Direction and surveyed junction nodes
are from OSM, the routes and safe radii for race traffic are game design."""

import argparse
import struct
import math
from pathlib import Path

import numpy as np
import shapely as G

from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from scipy.interpolate import PchipInterpolator
from tokyo_bay import DATA, ORIGIN, PROJECT, SCALE, decks, streets

upper0 = [45019021, 202805895, 316305907, 316305910, 749205416, 45021992, 1219615734, 1219615735, 560259106]
upper1 = [45021974, 813455520, 749205425, 4847506, 316305908, 316305909, 45019025, 202805893]
lower0 = [
    1578102185,
    45177679,
    863283179,
    4848887,
    316305913,
    4848895,
    4847513,
    1580314930,
    1310888082,
    265010607,
]
lower1 = [4847514, 265010615, 45177681, 4848879, 316305911, 4848754, 333682057, 400830346, 265010616]
track0 = [172368551, 749205417, 500180268, 749205424, 500180281]
track1 = [500180277, 749205420, 275936305, 749205421]
east = [
    45019023,
    888066406,
    40636701,
    44882522,
    174976691,
    44882519,
    760585208,
    760583394,
    24053272,
    1381634771,
    636502356,
    24821259,
    1381634773,
    40911760,
    760583395,
    760585209,
    1264293942,
    174976692,
    44882724,
    44882521,
    1313249026,
    23169048,
]
west = [
    45021970,
    24402125,
    45068168,
    813251269,
    45068171,
    968218278,
    759284949,
    185937183,
    1165717956,
    929013756,
    854239336,
    1324119238,
    25824167,
    1326053825,
    1035329237,
    1563872431,
    1563872432,
    669617600,
    411816445,
    1352273264,
    4853797,
    861095931,
    207111988,
    315702267,
    24039738,
    45021975,
    4848762,
]
ue = [1578102187, 820360601, 1578102188, 486067307, 820360603, 820360604]
uw = [1580314930, 1310888082, 690896053]
upper = upper1 + east + upper0 + west
lower = lower1[1:] + ue + lower0[:7] + uw


def joined(W, seq, audit=False):
    """Trim intermediate ways to consecutive junction nodes, except reserved forks."""
    pts = []
    for i, k in enumerate(seq):
        p = W[str(k)][1]
        a = W[str(seq[i - 1])][1]
        b = W[str(seq[(i + 1) % len(seq)])][1]
        j, k1 = next(ii for ii, v in enumerate(p) if v in a), next(ii for ii, v in enumerate(p) if v in b)
        if audit and (j >= k1 or j > 0 or k1 < len(p) - 1):
            print(i, k, j, k1, len(p), p[j], p[k1])
        assert j < k1
        if pts:
            assert pts[-1] == p[j]
        pts.extend(p[j + (1 if pts else 0) : k1 + 1])
    assert pts[-1] == pts[0]
    return G.LineString(pts)


def trace(cache):
    W = streets(cache)
    ray = decks(cache)
    for seq in (upper, lower):
        g = joined(W, seq)
        print("length", g.length)
        for s in range(0, int(g.length), 100):
            p = g.interpolate(s)
            short = ",".join("%s/%i" % (round(y, 1), k) for y, k in ray(p.x, p.y))
            print("%d %d %d" % (s, round(p.x), round(p.y)), short)


# The two PLATEAU parapet centres come from the top of the tower caps
# (data31, part 0 and data32, part 3), not a straight line in the OSM file.
WEST = np.array([-250.707, -167.440])
EAST = np.array([279.725, 40.386])
CENTRE = (WEST + EAST) * 0.5
AXIS = (EAST - WEST) / np.linalg.norm(EAST - WEST)
NORMAL = AXIS[::-1] * [-1, 1]
SEA = -4.37
# Distances below are on the *raw* OSM ways. Top surfaces are read from
# the horizontal faces by following the outgoing ramp through stacks of
# 2-4 viaducts. Adjacent deck models disagree over the suspension span:
# use a shared, symmetric crown and a constant girder depth over water.
# Blend ground links down to the local datum at the signalised turns.
TOP = [
    (0, 11.4),
    (200, 11.7),
    (320, 12.35),
    (405, 14.3),
    (600, 21.8),
    (800, 29.7),
    (1000, 38.1),
    (1200, 45.8),
    (1395, 53.4),
    (1818, 64),
    (2225, 55),
    (2430, 46.4),
    (2630, 38.5),
    (2800, 37.6),
    (3000, 36.6),
    (3200, 34.5),
    (3400, 32.9),
    (3600, 30.0),
    (3790, 23),
    (3980, 21.3),
    (4180, 16.6),
    (4390, 9.3),
    (4510, 5.6),
    (4590, 4.92),
    (4950, 4.92),
    (5185, 15.3),
    (5390, 21.55),
    (5560, 21.7),
    (5660, 20.25),
    (5880, 13.85),
    (6050, 9.4),
    (6150, 11.05),
    (6250, 9.2),
    (6460, 4.89),
    (6780, 4.89),
    (7030, 11),
    (7080, 11.3),
    (7200, 9.4),
    (7310, 15.2),
    (7480, 20.35),
    (7615, 25.4),
    (7810, 26.4),
    (7970, 26.6),
    (8040, 24.05),
    (8190, 15.25),
    (8335, 6.7),
    (8400, 4.99),
    (8730, 4.95),
    (9020, 12.8),
    (9200, 22.3),
    (9340, 27.5),
    (9540, 28.4),
    (9670, 29.1),
    (9870, 31.6),
    (10200, 34.8),
    (10370, 38.2),
    (10590, 37.9),
    (10710, 38.6),
    (10810, 42.5),
    (10970, 49.8),
    (11120, 55),
    (11524, 64),
    (11910, 54.7),
    (12095, 49.1),
    (12200, 44.9),
    (12400, 37),
    (12600, 33.4),
    (12770, 32.3),
    (13010, 22.3),
    (13190, 12.4),
    (13290, 11.4),
    (13590, 10.0),
    (13850, 10.45),
    (13990, 12.0),
    (14300, 10.0),
    (14560, 9.0),
    (14610, 8.86),
    (14885, 4.93),
    (17088, 4.93),
    (17210, 11.2),
    (17310, 13.65),
    (17420, 12.8),
    (17700, 13.9),
    (17800, 15.5),
    (17930, 19.8),
    (18015, 19.1),
    (18150, 14.6),
    (18227, 11.62),
    (18250, 11.4),
]
BOTTOM = [
    (0, 4.94),
    (116, 4.94),
    (205, 7.8),
    (400, 13),
    (620, 17.35),
    (800, 21.5),
    (1000, 26.2),
    (1215, 32.9),
    (1400, 37.5),
    (1565, 45.25),
    (1979, 53.7),
    (2400, 45.8),
    (2600, 36.9),
    (2800, 26.9),
    (3000, 19.5),
    (3200, 14.9),
    (3400, 10.5),
    (3600, 6.3),
    (3680, 5.45),
    (3820, 5.85),
    (3900, 5.45),
    (3980, 5.36),
    (4280, 6.35),
    (4500, 11.1),
    (4600, 15.4),
    (4780, 18.8),
    (4970, 24.25),
    (5200, 35.55),
    (5445, 45.05),
    (5874, 53.7),
    (6280, 45.8),
    (6410, 39.1),
    (6600, 33),
    (6800, 26.9),
    (7000, 20.9),
    (7200, 15.7),
    (7420, 8.92),
    (7510, 5.25),
    (7550, 4.94),
    (7772, 4.94),
]
RAIL = [
    (-3510, 14),
    (-3220, 15),
    (-2870, 15.7),
    (-2580, 15.8),
    (-2360, 12.6),
    (-2215, 12.0),
    (-1990, 18.5),
    (-1780, 20.7),
    (-1600, 25.8),
    (-1410, 27.0),
    (-1280, 28.2),
    (-950, 30.25),
    (-810, 31.9),
    (-615, 36.25),
    (-415, 45.5),
    (0, 53.7),
    (410, 46.1),
    (650, 36.0),
    (820, 27.5),
    (1020, 20.45),
    (1190, 20.6),
    (1430, 15.95),
    (1610, 13.5),
    (1800, 14.1),
    (2000, 19.7),
    (2190, 19.25),
    (2440, 15.4),
    (2610, 16.95),
    (2830, 20.3),
    (2935, 20.2),
    (3190, 14.9),
    (3750, 13.95),
    (4200, 16),
]


def ramp(q):
    x = np.clip(q, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def elevation(u, knots, stations, train=False):
    top = knots is TOP
    s, h = np.array(knots).T
    if not train:
        # Keep the periodic seam flat. Smooth short noisy knots vertically.
        s[-1] = u[-1] + (u[1] - u[0])
        s, h = np.r_[s[-4:-1] - s[-1], s, s[1:5] + s[-1]], np.r_[h[-4:-1], h, h[1:5]]
    profile = PchipInterpolator(s, h)(u)
    for c in stations:
        w = u - c
        # Parabola easing out to the rising ramps at each anchor.
        crown = 62.58 - w * w * 0.0000417 - (0 if top else 9.37)
        profile += (crown - profile) * ramp((493 - np.abs(w)) / 110)
    return gaussian_filter1d(profile, 28 / (u[1] - u[0]), mode="nearest" if train else "wrap") + SEA


def gaussian(points, radius, spacing, periodic):
    return gaussian_filter1d(points, radius / spacing, mode="wrap" if periodic else "nearest", axis=0)


def regular(g, spacing):
    u = np.linspace(0, g.length, int(g.length / spacing) + 1, endpoint=False)
    return u, G.get_coordinates(G.line_interpolate_point(g, u))


def rail(W):
    west = G.LineString([p for k in [749205422, *track0[::-1], 4848751] for p in W[str(k)][1][::-1]])
    east = G.LineString([p for k in [749205423, *track1, 820112777] for p in W[str(k)][1]])
    u = np.arange(-3380, 3670, 0.5)
    points = G.line_interpolate_point(west, west.project(G.Point(CENTRE)) + u)
    pts = G.get_coordinates(points)
    match = G.line_interpolate_point(east, G.line_locate_point(east, points))
    mid = G.get_coordinates(match)
    join = ramp((9 - np.linalg.norm(mid - pts, axis=1)) / 4)[:, None]
    tangent = np.gradient(gaussian(pts, 5, 0.5, False), axis=0)
    normal = tangent[:, ::-1] * [-1, 1] / np.linalg.norm(tangent, axis=1)[:, None]
    p = pts + (mid - pts) * (0.5 * join) - 1.73 * normal * (1 - join)
    p = gaussian(p, 10, 0.5, False)
    p += (CENTRE + u[:, None] * AXIS - p) * ramp((487 - np.abs(u)) / 69)[:, None]
    return u, p, elevation(u, RAIL, [0], True)


def racing(W, first, track):
    seq = upper if first else lower
    g = joined(W, seq)
    t, p = regular(g, 0.4)
    start = 1818 if first else 1979
    back = 11524 if first else 5875
    tc = []
    for a in [start, back]:
        k = np.searchsorted(t, a)
        c = (p[k] - CENTRE) @ AXIS
        tc.append(t[k] - c * (1 if a == start else -1))
    # Round sampled vertices on ordinary bends. Round junctions on a shorter
    # baseline so the turn stays inside the actual paved intersection.
    spread = np.ones_like(t)
    for u in [6610, 14947, 15404, 15855, 16206, 17064] if first else [3929, 7760, 0]:
        spread = np.minimum(spread, ramp((np.abs(t - u) - 48) / 85))
    narrow = 10.35 if first else 7.15
    p = (
        gaussian(p, 14, 0.4, True) * spread[:, None]
        + gaussian(p, narrow, 0.4, True) * (1 - spread)[:, None]
    )
    # Register both race ribbons to the cabling survey in the main span,
    # and the lower roads to the centre of the rails around the spiral.
    ru, rp, _ = track
    direction = np.gradient(rp, axis=0)
    side = direction[:, ::-1] * [-1, 1] / np.linalg.norm(direction, axis=1)[:, None]
    for c, sign in zip(tc, [1, -1]):
        s = (t - c) * sign
        if first:
            d = (p - CENTRE) @ AXIS
            target = CENTRE + d[:, None] * AXIS - sign * 5.42 * NORMAL
            q = ramp((459 - np.abs(s)) / 57)
        else:
            match = np.where((s > -1700) & (s < 1500))[0]
            r = rp - 9.55 * sign * side
            idx = cKDTree(np.column_stack([r, 0.182 * ru])).query(
                np.column_stack([p[match], 0.182 * s[match]])
            )[1]
            u = ru[idx]
            u = gaussian_filter1d(u, 15)
            target = p.copy()
            for j in (0, 1):
                target[match, j] = np.interp(u, ru, r[:, j])
            q = ramp(np.minimum((s + 1340) / 165, (1450 - s) / 116))
        p += (target - p) * q[:, None]
    if not first:
        # At the terminii the OSM ways have two orthogonal junctions
        # only fourteen metres apart. Inscribe a continuous turnaround
        # with its apex on the connector and ease onto the two straights.
        for c, point, angle, radius in [
            (3930, (1583, 551), 1.018, 13.22),
            (7764.4, (-475, -763.2), -1.58, 9.82),
        ]:
            d = (t - c + g.length * 0.5) % g.length - g.length * 0.5
            v = np.array([math.cos(angle), math.sin(angle)])
            n = v[::-1] * [-1, 1]
            w = np.maximum(0, np.abs(d) - radius * math.pi * 0.5)
            theta = np.clip(d / radius, -math.pi * 0.5, math.pi * 0.5)
            target = (
                point + (radius * np.cos(theta) - w)[:, None] * v + (radius * np.sin(theta))[:, None] * n
            )
            target = gaussian(target, 1.96, 0.4, True)
            p += (target - p) * ramp((77 - np.abs(d)) / 44)[:, None]
    # Give each inside hairpin space for two rivals; narrow at the toll exits.
    width = np.full_like(t, 8.14 if first else 7.4)
    for a, b, w, k in (
        [
            (3040, 4700, 7.42, 98),
            (5050, 6180, 6.23, 109),
            (6250, 6370, 6.12, 65),
            (6490, 6750, 8.46, 64),
            (6850, 8180, 6.32, 94),
            (14550, 14980, 5.76, 100),
            (15140, 16890, 8.65, 65),
            (17040, 17355, 5.97, 86),
        ]
        if first
        else [(0, 175, 5.91, 72), (3690, 4125, 6.49, 75), (7510, 7775, 5.91, 82)]
    ):
        width += (w - width) * ramp(np.minimum(t - a, b - t) / k + 1)
    return t, p, elevation(t, TOP if first else BOTTOM, tc), width, tc


def routes(cache):
    W = streets(cache)
    track = rail(W)
    top = racing(W, True, track)
    bottom = racing(W, False, track)
    u, x, y = track
    return [top[:4], bottom[:4], (u, x, y, np.full_like(u, 7.6))]


def clearances(groups):
    """Exhaustive 40/50 cm sample check of both streets and the guideway.
    The same hairpin's adjacent strips count as one road, even at u = 0."""
    for i, j in ((0, 0), (1, 1), (0, 1), (1, 2), (0, 2)):
        _, p, h, w = groups[i]
        _, q, g, b = groups[j]
        a, d = G.STRtree(G.points(q)).query(G.points(p), predicate="dwithin", distance=10)
        if i == j:
            ok = (a < d) & (np.minimum(abs(a - d), len(p) - abs(a - d)) > 55)
            a, d = a[ok], d[ok]
        distance = np.linalg.norm(p[a] - q[d], axis=1)
        gap = distance - (w[a] + b[d]) * 0.5
        intersects = (gap < 0.52) & (abs(h[a] - g[d]) < 6.55)
        if np.any(intersects):
            l = np.flatnonzero(intersects)[0]
            raise ValueError(("Road clearance", i, j, a[l], d[l]))


def compress(s, p, y, w, period):
    """Distance-adaptive chords with a 2.5 cm horizontal error bound."""
    n = len(s)
    keep = [0]
    while keep[-1] < n - 1:
        i = keep[-1]
        if period:
            j = min(i + 12, n - 1)
        else:
            j = min(i + 11, n - 1)
        while j > i + 1:
            f = (s[i + 1 : j] - s[i]) / (s[j] - s[i])
            v = p[i + 1 : j] - p[i] - f[:, None] * (p[j] - p[i])
            if (
                np.max(np.sum(v * v, axis=1)) < 0.025**2
                and np.max(np.abs(y[i + 1 : j] - y[i] - f * (y[j] - y[i]))) < 0.007
            ):
                break
            j -= 1
        keep.append(j)
    return np.array(keep)


def encode(groups, number, spawn=0):
    u, p, y, w = groups[number]
    loop = number != 2
    length = u[-1] + u[1] - u[0]
    if loop:
        edge = np.diff(np.r_[p, p[:1]], axis=0)
        speed = np.linalg.norm(edge, axis=1)
        grade = np.diff(np.r_[y, y[:1]]) / speed
        turn = np.diff(np.unwrap(np.arctan2(edge[:, 1], edge[:, 0]))) / speed[1:]
        assert max(abs(turn)) < 0.123 and max(abs(grade)) < 0.072
        si = np.argmin(abs(u - spawn))
        geo = PROJECT.transform(
            ORIGIN[0] + p[si, 0] / SCALE, ORIGIN[1] - p[si, 1] / SCALE, direction="INVERSE"
        )
        heading = math.atan2(edge[si, 0], -edge[si, 1])
        print(
            number,
            "length",
            speed.sum().round(2),
            "peak",
            round(y.max(), 2),
            "grid",
            geo,
            heading,
            "station",
            u[si],
        )
    # Store ordered survey stations so independently baked steel, road
    # paint and lineside equipment can refer to the very same cross section.
    keep = compress(u, p, y, w, loop)
    if loop:
        # Avoid a tiny final chord across the periodic seam.
        if length - u[keep[-2]] < 4.8:
            keep = keep[:-1]
        keep = np.unique(np.r_[keep, si])
    height = np.round(y[keep] * 512).astype(int)
    coords = np.round(p[keep] * 1024).astype(int)
    delta = np.diff(coords, axis=0, prepend=coords[:1])
    assert np.abs(delta).max() < 32767 and max(height) < 32767
    flags = np.zeros(len(keep), np.uint8)
    for i, (k, q, h, width) in enumerate(groups):
        if i == number:
            # A spiral crosses its own road. Find all candidates,
            # including the overhead branch at the same X/Z.
            a, j = G.STRtree(G.points(q)).query(G.points(p[keep]), predicate="dwithin", distance=18)
            above = h[j] - y[keep[a]]
            inside = np.linalg.norm(q[j] - p[keep[a]], axis=1) - width[j] * 0.5
            flags[a[(above > 5) & (inside < 13)]] |= 2
            flags[a[(above > 5) & (inside < 1.2)]] |= 1
            continue
        # Clearance for camera and shelter. A low chase rig below a
        # crossing must settle before the player reaches the first beam.
        near, j = cKDTree(q).query(p[keep])
        above = h[j] - y[keep]
        flags |= np.where((above > 5) & (near < width[j] * 0.5 + 1.2), 1, 0).astype(np.uint8)
        flags |= np.where((above > 5) & (near < width[j] * 0.5 + 13), 2, 0).astype(np.uint8)
    k = int(np.where(keep == si)[0][0]) if loop else 0
    header = struct.pack("<HHiiif", len(keep), k, *coords[0], round(u[0] * 3), length)
    record = np.empty((len(keep), 5), "<i2")
    record[:, :2] = delta
    record[:, 2] = height
    # The train survey has half-metre samples. Its shorter, open line
    # fits integral eighths, keeping the tower and platform stations exact.
    record[:, 3] = np.rint((u[keep] - u[0]) * (3 if loop else 8)).astype(np.uint16).view(np.int16)
    record[:, 4] = np.rint(w[keep] * 20).astype(int) + 256 * flags.astype(int)
    print(len(keep), "samples", len(header) + record.nbytes, "bytes")
    return header + record.tobytes()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("cache", type=Path)
    parser.add_argument("--trace", action="store_true")
    args = parser.parse_args()
    cache = args.cache
    if args.trace:
        trace(cache)
        return
    DATA.mkdir(parents=True, exist_ok=True)
    roads = routes(cache)
    clearances(roads)
    (DATA / "routes.bin").write_bytes(encode(roads, 0, 11055) + encode(roads, 1, 723))
    (DATA / "rail.bin").write_bytes(encode(roads, 2))


if __name__ == "__main__":
    main()
