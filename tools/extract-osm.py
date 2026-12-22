"""Cuts the airport / city / landmark extracts out of a Geofabrik .osm.pbf.
Usage: pip install osmium; node -e "import('./tools/places.mjs').then(p=>console.log(JSON.stringify(p)))" > places.json
       python tools/extract-osm.py malaysia.osm.pbf places.json <cacheDir>"""
import sys, json, re, os, collections
import osmium
from osmium.filter import KeyFilter
pbf, places, out = sys.argv[1:4]
P = json.load(open(places)); os.makedirs(out, exist_ok=True)
ap = {**P['AIRPORTS'], **P['NEXT']}; M = 111000
box = lambda a, r: (a['lat'] - r / M, a['lon'] - r / M, a['lat'] + r / M, a['lon'] + r / M)
AP = {k: box(a, a['r']) for k, a in ap.items()}; WT = {k: box(a, a['r'] + 5500) for k, a in ap.items()}; BL = {k: box(a, a['r'] + 1200) for k, a in ap.items()}; CT = {k: box(c, c['r']) for k, c in P['CITIES'].items()}
LM = re.compile(r'^(Penang Bridge|Jambatan Pulau Pinang|Jambatan Sultan Abdul Halim|Langkawi Sky Bridge|Menara Taming Sari|Dataran Lang|Eagle Square|Masjid Muhammadi|Merdeka 118|Menara Kuala Lumpur|Kuala Lumpur Tower|Menara KL|Laluan Kedua|Tuas Second Link|Johor.Singapore Causeway|Tambak Johor|Masjid Negara|KL Tower)', re.I)
hit = lambda B, la, lo: [k for k, b in B.items() if b[0] <= la <= b[2] and b[1] <= lo <= b[3]]
F = collections.defaultdict(list)
def put(files, e):
    for f in files: F[f].append(e)
def route(t, la, lo, typ):
    r = []; aw = 'aeroway' in t; tw = t.get('man_made') == 'tower'
    if aw or tw: r += ['ap_' + k for k in hit(AP, la, lo)]
    if typ != 'node':
        if t.get('natural') in ('coastline', 'water') or t.get('waterway') == 'riverbank': r += ['wt_' + k for k in hit(WT, la, lo)]
        if 'building' in t: r += ['bl_' + k for k in hit(BL, la, lo)] + ['ct_' + k for k in hit(CT, la, lo)]
    if LM.match(t.get('name', '')) or LM.match(t.get('name:en', '')): r.append('landmarks')
    return r
keys = KeyFilter('aeroway', 'man_made', 'natural', 'waterway', 'building', 'name')
rels, need = [], {}
for r in osmium.FileProcessor(pbf, osmium.osm.RELATION).with_filter(KeyFilter('aeroway', 'natural', 'building')):
    t = dict(r.tags)
    if 'aeroway' in t or t.get('natural') == 'water' or 'building' in t:
        ms = [(m.ref, m.role) for m in r.members if m.type == 'w']; rels.append((t, ms))
        for w, _ in ms: need[w] = None
print('relations', len(rels), flush=True)
for o in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations():
    if o.is_node():
        if len(o.tags) == 0: continue
        t = dict(o.tags)
        if 'aeroway' in t or t.get('man_made') == 'tower' or 'name' in t:
            fs = route(t, o.lat, o.lon, 'node')
            if fs: put(fs, {'type': 'node', 'lat': o.lat, 'lon': o.lon, 'tags': t})
        continue
    n = o.id in need
    if not n and len(o.tags) == 0: continue
    t = dict(o.tags)
    if not n and not ('aeroway' in t or 'building' in t or 'natural' in t or 'waterway' in t or 'man_made' in t or 'name' in t): continue
    try: g = [{'lat': round(q.lat, 7), 'lon': round(q.lon, 7)} for q in o.nodes if q.location.valid()]
    except osmium.InvalidLocationError: continue
    if not g: continue
    if n: need[o.id] = g
    pts = g if t.get('natural') in ('coastline', 'water') or t.get('aeroway') else g[:1]
    fs = sorted({f for q in pts[::max(1, len(pts) // 40)] for f in route(t, q['lat'], q['lon'], 'way')})
    if fs: put(fs, {'type': 'way', 'tags': t, 'geometry': g})
for t, ms in rels:
    gs = [(need.get(w), role) for w, role in ms]; mem = [{'type': 'way', 'role': r, 'geometry': g} for g, r in gs if g]
    if not mem: continue
    fs = sorted({f for m in mem for q in m['geometry'][::max(1, len(m['geometry']) // 20)] for f in route(t, q['lat'], q['lon'], 'relation')})
    if fs: put(fs, {'type': 'relation', 'tags': t, 'members': mem})
for f, e in F.items(): json.dump({'elements': e}, open(os.path.join(out, f + '.json'), 'w'))
print(len(F), 'files;', ' '.join(f'{k}:{len(v)}' for k, v in sorted(F.items())))
