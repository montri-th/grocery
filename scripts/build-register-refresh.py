#!/usr/bin/env python3
"""Build data/register-refresh.json: what the research register holds beyond the source snapshot of the page.

  python3 -I scripts/build-register-refresh.py --sheet <xlsx> [--sheet <xlsx> …] --read-on YYYY-MM-DD --subdistricts <folder>

The workbooks are exports of the register (internal inputs, never committed). A tab with the columns outlet_id, brand_id
and latitude is read as stores, a tab with brand_id and store_types as brands, a tab with the successor columns as the
MaxValu transition. Stores are compared with data/grocery.json (key = the first eight characters of the outlet id) and
data/retail-refresh.json:

  rows      stores the page did not have. A store with a point stands in the district and the local unit whose published
            outline holds it (data/geo/p/<code>.json); the build stops when a point leaves the stated province. A store
            without a point has no pin: it counts in the district its register row or its address names, and STATED below
            holds the few addresses that name none.
  moved     stores whose accepted point is more than 25 m from the snapshot's
  rebanner  stores that trade under another banner now
  retired   stores of a banner that is gone and whose site nobody has matched to a successor

  closed    (0.5.23) stores that closed, with the day and the pages that say so: they are in `retired` too, so every reader drops them
  closing   stores still open with the day their closing was announced for

The last two and the corrected points of big stores come from scripts/checked-stores.json, a list of its own: what was checked
after the register was read. `--checked` lays that list on the file that is there, without a workbook.

No researcher's note, telephone number or contact link leaves the workbook: an address keeps the address alone, a source
link passes scripts/contact_rule.py. A second run over the same workbooks writes the same bytes.
"""
import argparse
import collections
import json
import math
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import openpyxl
from shapely.geometry import Point, shape

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contact_rule import link_contact, public_url  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = 'citymeter-grocery-register-refresh/1'
MOVED_M = 25
DEPARTMENT = {'id': 'DEPARTMENT_STORE', 'th': 'ห้างสรรพสินค้า', 'en': 'Department store'}
# Stores without a point whose address names no district.
STATED = {
    'GLO-c7ab149c05': ('9401', 'postcode'),             # Diana, Pattani: 94000
    'GRC3-TURTLE-NANA': ('1033', 'station'),            # in BTS Nana: the station's district in CityMETER · Transit
}
# Sites that belong to the retailer: a store named there stands in the retailer's own list, and the page may send a reader there.
OWN_SITE = re.compile(r'(^|\.)(7eleven\.co\.th|cjmore\.co\.th|tops\.co\.th|centralretail\.com|rimping\.com|villa-marketjp\.com|lopia\.(jp|co\.th)|superturtle\.co\.th|lemonfarm\.com'
                      r'|hokkee\.co\.th|goldenplace\.co\.th|mothermarket\.co\.th|sunshinemarket\.co\.th|bestpattaya\.co\.th|wishco\.com|dianashoppingonline\.com|sereelampang\.com|vitheethep\.com'
                      r'|sermthai\.com|fairyplaza\.co\.th|kalasinplaza\.com|oceanchumphon\.com|ampornayutthaya\.com|chalermthaishoppingmall\.com|friendshipmart\.com|dear-tummy\.com|wan-rayong\.com)$')
BANNER = {'TOPS': ('ท็อปส์', 'TOPS', 'Tops'), 'LOCAL_JAMPHA': ('แจ่มฟ้าเซฟมาร์ท',), 'LOCAL_GOLDEN_PLACE': ('โกลเด้น เพลซ',), 'LOCAL_HOKKEE': ('ฮกกี่',),
          'LOCAL_PHUKET_GROCERY': ('Phuket Grocery',), 'LOCAL_DIANA_DEPARTMENT_STORE': ('Diana Department Store',), 'LOCAL_SAHATHAI_NAKHON': ('สหไทย',),
          'LOCAL_LEMON_FARM': ('Lemon Farm',), 'LOCAL_SENTOSA': ('เซ็นโทซ่า',), 'RIMPING': ('ริมปิง',), 'LOCAL_SUPER_CHEAP': ('ซุปเปอร์ชีป',)}
NOTE = re.compile(r'\s*\((?:[^()]*(?:DOE|VAT|TCC|directory|government|Wongnai|ตรวจ|ทำเนียบ|ขัดกับ)[^()]*)\)')


def text(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return re.sub(r'\s+', ' ', str(v)).strip()


def metres(a, b):
    la, lb = math.radians(a[0]), math.radians(b[0])
    h = math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def read_books(paths):
    stores, brands, transition = {}, {}, []
    for p in paths:
        book = openpyxl.load_workbook(p, read_only=True, data_only=True)
        for sheet in book.worksheets:
            rows = (r for r in sheet.iter_rows(values_only=True) if any(v is not None for v in r))
            head = [text(h) for h in next(rows, ())]
            table = [dict(zip(head, r)) for r in rows]
            if {'outlet_id', 'brand_id', 'latitude', 'store_format'} <= set(head):
                stores.update((text(r['outlet_id']), r) for r in table if text(r['outlet_id']))
            elif {'brand_id', 'store_types', 'logo_sha256'} <= set(head):
                brands.update((text(r['brand_id']), r) for r in table if text(r['brand_id']))
            elif 'ผลจับคู่ผู้สืบต่อ' in head:
                transition = table
    return stores, brands, transition


def evidence(row):
    """What the register rests on for this store: brand (the brand's own list), news, public, map, other."""
    status, kind = text(row['evidence_status']), text(row['source_type'])
    if status == 'osm_named_shop_source_listed':
        return 'map'
    if status == 'retailer_opening_announcement':
        return 'news'
    if 'government' in kind:
        return 'public'
    if OWN_SITE.search(urlparse(source_of(row)).hostname or ''):
        return 'brand'
    if status.startswith('official') or kind.startswith('official_') or kind == 'official_retailer_website':
        return 'brand'
    return 'other'


def point_kind(row):
    """Whose point it is: brand (the brand's page or the link it gives), map (OpenStreetMap), host (its building), other."""
    role = text(row['geometry_role'])
    if role.startswith('osm_'):
        return 'map'
    if role == 'shared_host_reference':
        return 'host'
    return 'brand' if re.match(r'(official_retailer_locator|retailer_locator|retailer_line_oa|official_locator_link)', role) else 'other'


def address_of(row):
    if evidence(row) != 'brand':
        return ''                                       # only an address the brand publishes itself goes on the page; the map names none
    return NOTE.sub('', text(row['address']).split(';')[0]).strip(' ·,-')


def name_of(row, brand_name, district):
    if evidence(row) == 'map':
        return district                                 # a named shop on the map without a branch name
    s = text(row['store_name'])
    for b in (brand_name, *BANNER.get(text(row['brand_id']), ())):
        if s.lower().startswith(b.lower()):
            rest = re.sub(r'^\s*[–—-]?\s*(?:สาขา\s*)?', '', s[len(b):]).strip()
            if rest:
                return rest
    return s


def source_of(row):
    url = public_url(text(row['source_url']))
    return url if url and not link_contact(url) else ''


def lay_checked(out):
    """scripts/checked-stores.json on the register: a store that closed leaves, one about to close says so, a corrected point moves. Safe to repeat."""
    J = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8'))
    checked, areas = J('scripts/checked-stores.json'), J('data/areas.json')
    fields = lambda block: [dict(zip(block['fields'], r)) for r in block['rows']]
    provinces, districts, base = fields(areas['provinces']), fields(areas['districts']), {r[0]: r for r in J('data/grocery.json')['rows']}
    was = {c['key'] for c in out.pop('closed', [])}
    out.pop('closing', None)
    out['retired'] = sorted((set(out['retired']) - was) | {c['key'] for c in checked['closed']})
    moved, outlines = {m['key']: m for m in out['moved'] if 'osm' not in m}, {}
    for c in checked['moved']:
        row = base[c['key']]
        if c['key'] in moved and metres(moved[c['key']]['to'], c['to']) <= 60:
            continue                                    # the register has it by now
        code, hit = provinces[districts[row[7]]['p']]['code'], []
        for at in [code] + sorted(p['code'] for p in provinces if p['code'] != code and p['bbox'][0] <= c['to'][1] <= p['bbox'][2] and p['bbox'][1] <= c['to'][0] <= p['bbox'][3]):
            if at not in outlines:
                outlines[at] = [(f['properties'], shape(f['geometry']).buffer(0)) for f in J(f'data/geo/p/{at}.json')['features']]
            hit = [p for p, g in outlines[at] if g.covers(Point(c['to'][1], c['to'][0]))]
            if hit:
                break
        d, u = [p['k'] for p in hit if p['l'] == 'd'], [p['k'] for p in hit if p['l'] == 'u']
        if len(d) != 1:
            raise SystemExit(f"STOP: {c['key']}: the corrected point stands in {len(d)} districts of province {code}")
        moved[c['key']] = {'key': c['key'], 'from': [row[6], row[5]], 'to': c['to'], 'district': d[0], 'units': u, 'point': 'map', 'name': '', 'checkedOn': checked['on'], 'osm': c['osm']}
    out['moved'] = [moved[k] for k in sorted(moved)]
    out['checkedOn'] = checked['on']
    for what in ('closed', 'closing'):
        out[what] = [{k: c[k] for k in ('key', 'on', 'basis', 'sources')} for c in checked[what]]
    missing = [c['key'] for what in ('closed', 'closing', 'moved') for c in checked[what] if c['key'] not in base]
    if missing:
        raise SystemExit(f'STOP: not on the page: {missing}')
    return out


def write(out):
    (ROOT / 'data/register-refresh.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


def main():
    if sys.argv[1:] == ['--checked']:
        out = lay_checked(json.loads((ROOT / 'data/register-refresh.json').read_text(encoding='utf-8')))
        write(out)
        return print(f"{len(out['closed'])} stores closed, {len(out['closing'])} about to, {sum('osm' in m for m in out['moved'])} points corrected")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--sheet', action='append', required=True)
    ap.add_argument('--read-on', required=True)
    ap.add_argument('--subdistricts', required=True, help='data/subdistricts of CityMETER · Administrative Area (English district names)')
    a = ap.parse_args()
    J = lambda p: json.loads((ROOT / p).read_text(encoding='utf-8'))
    grocery, areas, earlier = J('data/grocery.json'), J('data/areas.json'), J('data/retail-refresh.json')
    stores, registry, transition = read_books(a.sheet)
    fields = lambda block: [dict(zip(block['fields'], r)) for r in block['rows']]
    provinces, districts, units = fields(areas['provinces']), fields(areas['districts']), fields(areas['units'])
    province_code = {p['name']: p['code'] for p in provinces}
    in_province = collections.defaultdict(dict)
    for d in districts:
        in_province[provinces[d['p']]['code']][d['name']] = d['code']
    base = {r[0]: r for r in grocery['rows']}
    brand_index = {b['id']: i for i, b in enumerate(grocery['brands'])}
    known_type = {t['id'] for t in grocery['types']}
    outlines, english = {}, {}

    def outline(code):
        if code not in outlines:
            outlines[code] = [(f['properties'], shape(f['geometry']).buffer(0)) for f in J(f'data/geo/p/{code}.json')['features']]
        return outlines[code]

    def stands_in(lon, lat, code, label):
        hit = [p for p, g in outline(code) if g.covers(Point(lon, lat))]
        d, u = [p['k'] for p in hit if p['l'] == 'd'], [p['k'] for p in hit if p['l'] == 'u']
        if len(d) != 1:
            raise SystemExit(f'STOP: {label}: its point stands in {len(d)} districts of province {code}')
        return d[0], u

    def plain(s):
        return re.sub(r'[^a-z]', '', s.lower())

    def named_district(row, code, oid):
        """The district of a store without a point: its code in the register, else the one its address names."""
        own = text(row['district_code'])
        if own:
            return own, 'register'
        for prefix, (d, basis) in STATED.items():
            if oid.startswith(prefix):
                return d, basis
        s, names = text(row['address']), in_province[code]
        for m in re.finditer(r'(?:อ\.|อำเภอ|เขต)\s*([ก-๙]+)', s):
            n = m[1] if m[1] != 'เมือง' else 'เมือง' + text(row['province'])
            if n in names:
                return names[n], 'address'
        if code == '10':                                # an address in English: the last district it names
            if not english:
                doc = json.loads((Path(a.subdistricts) / 'BKK.json').read_text(encoding='utf-8'))
                english.update({plain(d[2]): d[0] for d in doc['districts']})
                english.update({'sathorn': english['sathon'], 'yannawa': english['yannawa']})
            found = [(plain(s).rfind(n), c) for n, c in english.items() if n in plain(s)]
            if found:
                return max(found)[1], 'address'
        raise SystemExit(f'STOP: {oid}: no point and no district in “{s}”')

    rows, moved, rebanner, retired, sources, new_brands = [], [], [], [], [], {}
    source_index = {}

    def source_ref(row):
        key = (source_of(row), text(row['checked_on'])[:10])
        if key not in source_index:
            source_index[key] = len(sources)
            sources.append(list(key))
        return source_index[key]

    for oid, row in sorted(stores.items()):
        key, bid = oid.split('-')[0], text(row['brand_id'])
        there = base.get(key) if re.match(r'^[0-9a-f]{8}-', oid) else None
        code = province_code.get(text(row['province']))
        if not code:
            raise SystemExit(f"STOP: {oid}: unknown province {row['province']}")
        lat, lon = (round(float(row[k]), 6) if text(row[k]) else None for k in ('latitude', 'longitude'))
        gone = text(row['release_status']).startswith('excluded')
        if there is not None:
            if gone:
                retired.append(key)
                continue
            if lat is not None and text(row['geometry_role']) != 'mvt_geometry_tile_quantized_not_source_exact' and metres((there[6], there[5]), (lat, lon)) > MOVED_M:
                d, u = stands_in(lon, lat, code, oid)
                moved.append({'key': key, 'from': [there[6], there[5]], 'to': [lat, lon], 'district': d, 'units': u, 'point': point_kind(row),
                              'name': name_of(row, grocery['brands'][there[1]]['name'], ''), 'checkedOn': text(row['checked_on'])[:10]})
            if brand_index.get(bid) != there[1]:
                rebanner.append({'key': key, 'from': grocery['brands'][there[1]]['id'], 'to': bid, 'name': name_of(row, grocery['brands'][brand_index[bid]]['name'], ''),
                                 'format': text(row['store_format']), 'source': source_ref(row)})
            continue
        if gone:
            continue
        if bid not in brand_index and bid not in new_brands:
            new_brands[bid] = registry[bid]
        kind = text(row['store_format'])
        kind, fmt = ('SUPERMARKET', kind) if kind not in known_type | {DEPARTMENT['id']} else (kind, None)
        if lat is None:
            d, basis = named_district(row, code, oid)
            u, at = [], basis
        else:
            d, u = stands_in(lon, lat, code, oid)
            at = point_kind(row)
        if not d.startswith(code):
            raise SystemExit(f'STOP: {oid}: district {d} is not in {code}')
        brand = grocery['brands'][brand_index[bid]]['name'] if bid in brand_index else text(new_brands[bid]['brand_name'])
        rows.append([oid, bid, kind, fmt, name_of(row, brand, next(x['name'] for x in districts if x['code'] == d)), lon, lat, d, u, address_of(row), evidence(row), at, source_ref(row)])

    count = collections.Counter(r[1] for r in rows)
    brands = []
    for bid in sorted(new_brands, key=lambda b: (-count[b], b)):
        r, own = new_brands[bid], [x for x in rows if x[1] == bid]
        site = next((u for u in (public_url(x) for x in re.split(r'[\s|]+', text(r['official_locator_urls']))) if u and not link_contact(u) and OWN_SITE.search(urlparse(u).hostname or '')), '')
        brands.append({'id': bid, 'name': text(r['brand_name']), 'types': sorted({x[2] for x in own}), 'locatorURL': site,
                       'partial': any(x[10] == 'map' for x in own)})
    when = sorted({text(t['วันที่ธุรกรรม'])[:10] for t in transition})
    out = {'schema': SCHEMA, 'readOn': a.read_on,
           'baseline': {'pointRows': len(base), 'supplementalRows': len(earlier['supplemental'])},
           'types': [DEPARTMENT] if any(r[2] == DEPARTMENT['id'] for r in rows) else [],
           'brands': brands, 'sources': sources, 'moved': moved, 'rebanner': rebanner, 'retired': sorted(retired),
           'transition': {'from': 'MAXVALU', 'to': 'TOPS', 'on': when[0] if len(when) == 1 else '', 'source': next((public_url(text(t['แหล่งยืนยันธุรกรรม'])) for t in transition), '')},
           'fields': ['key', 'brand', 'type', 'format', 'name', 'lon', 'lat', 'district', 'units', 'address', 'evidence', 'point', 'source'], 'rows': rows}
    write(lay_checked(out))
    print(f"{len(rows)} new stores of {len(count)} brands ({len(brands)} new), {sum(r[5] is None for r in rows)} without a point · {len(moved)} moved · {len(rebanner)} rebannered · {len(retired)} retired · {len(sources)} sources")
    print('  evidence', dict(collections.Counter(r[10] for r in rows)), '· points', dict(collections.Counter(r[11] for r in rows)))


if __name__ == '__main__':
    main()
