#!/usr/bin/env python3
"""Logos of the brands that come from the research register, one file per brand (Grocery 0.5.16).

  python3 -I scripts/append-register-logos.py --pack <dir with the files and manifest.csv> --measures <measures.json> --checked-on 2026-12-26

manifest.csv names each file: brand_id, brand_name, filename, sha256, logo_status, logo_source_url. measures.json comes
from `node scripts/measure-logos.mjs <dir>`. Every file is checked against its sha256. Only a file the brand itself
publishes is taken (its site or its own account); a file from another site stays out and is listed under issues.

The 17 logos of the first catalogue stay in assets/brand-logos.svg, byte for byte. A register brand gets its own small
file assets/brand-logos/register/<id>.svg with the same symbol form (scripts/build-brand-logos.py: original bytes
embedded unchanged, neutral outer margin trimmed by the viewport, LDS backing), so a visitor loads only the logos of the
brands on screen. data/brand-logos.json and assets/brand-logos-manifest.json gain one record per brand (record.file).
A second run with the same pack changes nothing.
"""
import argparse, base64, csv, hashlib, importlib.util, json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
from publication_filter import clean  # noqa: E402
spec = importlib.util.spec_from_file_location('base', ROOT / 'scripts' / 'build-brand-logos.py')
base = importlib.util.module_from_spec(spec)
spec.loader.exec_module(base)
OWN = {'ได้ไฟล์จากแบรนด์': 'official_brand', 'ใช้โลโก้โครงการ/แบนเนอร์ร่วม': 'official_group'}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--pack', required=True)
    ap.add_argument('--measures', required=True)
    ap.add_argument('--checked-on', required=True)
    a = ap.parse_args()
    pack, measures = Path(a.pack), json.loads(Path(a.measures).read_text(encoding='utf-8'))
    catalog = json.loads((ROOT / 'data/brand-logos.json').read_text(encoding='utf-8'))
    manifest = json.loads((ROOT / 'assets/brand-logos-manifest.json').read_text(encoding='utf-8'))
    register = {b['id']: b['name'] for b in json.loads((ROOT / 'data/register-refresh.json').read_text(encoding='utf-8'))['brands']}
    out = ROOT / 'assets/brand-logos/register'
    out.mkdir(parents=True, exist_ok=True)
    first = [b for b in catalog['brands'] if not b.get('file')]
    records, files, held = [], [], []
    for r in sorted(csv.DictReader(open(pack / 'manifest.csv', encoding='utf-8-sig')), key=lambda r: r['brand_id']):
        if r['brand_id'] not in register: raise SystemExit(f"STOP: {r['brand_id']} is no brand of data/register-refresh.json")
        if r['logo_status'] not in OWN:
            held.append({'brand': r['brand_id'], 'reason': 'the file is not published by the brand itself'}); continue
        data = (pack / r['filename']).read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest != r['sha256'].lower(): raise SystemExit(f"STOP: {r['filename']} is not the file of the manifest")
        source = base.public_url(r['logo_source_url'])
        if not source: raise SystemExit(f"STOP: {r['brand_id']} has no public source page")
        m, name = measures[r['filename']], register[r['brand_id']]
        w, h = float(m['width']), float(m['height'])
        ink = m['ink'] or {'x': 0, 'y': 0, 'width': w, 'height': h}
        if m['transparent'] or m['neutral']:
            pad = max(1.0, 0.02 * max(ink['width'], ink['height']))
            x0, y0 = max(0.0, ink['x'] - pad), max(0.0, ink['y'] - pad)
            x1, y1 = min(w, ink['x'] + ink['width'] + pad), min(h, ink['y'] + ink['height'] + pad)
            crop = {'x': round(x0, 2), 'y': round(y0, 2), 'width': round(x1 - x0, 2), 'height': round(y1 - y0, 2)}
        else:
            crop = {'x': 0, 'y': 0, 'width': round(w, 2), 'height': round(h, 2)}
        back, mime = base.backing(r['filename'], m), base.MIME[r['filename'].rsplit('.', 1)[1].lower()]
        sprite, path = 'logo-' + r['brand_id'].lower(), f"assets/brand-logos/register/{r['brand_id'].lower()}.svg"
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg"><defs><symbol id="{sprite}" viewBox="0 0 320 160"><title>{base.esc(name)}</title><rect width="320" height="160" fill="{back}"/>'
               f'<svg x="12" y="12" width="296" height="136" viewBox="{crop["x"]} {crop["y"]} {crop["width"]} {crop["height"]}" preserveAspectRatio="xMidYMid meet" overflow="hidden">'
               f'<image x="0" y="0" width="{round(w, 2)}" height="{round(h, 2)}" preserveAspectRatio="xMidYMid meet" href="data:{mime};base64,{base64.b64encode(data).decode()}"/></svg></symbol></defs></svg>\n')
        (ROOT / path).write_text(svg, encoding='utf-8')
        records.append({'id': r['brand_id'], 'name': name, 'spriteId': sprite, 'file': path, 'fileRevision': hashlib.sha256(svg.encode('utf-8')).hexdigest()[:12],
                        'sourceURL': source, 'sourceSHA256': digest, 'mime': mime, 'width': round(w, 2), 'height': round(h, 2), 'bytes': len(data), 'background': back,
                        'sourceKind': OWN[r['logo_status']], 'altTh': f'โลโก้ {name}', 'altEn': f'{name} logo', 'viewportCrop': crop})
        files.append({'brand': r['brand_id'], 'name': name, 'file': r['filename'], 'sha256': digest, 'bytes': len(data), 'mime': mime, 'sourcePage': source,
                      'assetURL': None, 'status': r['logo_status'], 'checkedOn': a.checked_on, 'notes': '', 'background': back, 'viewportCrop': crop})
    catalog['brands'] = first + records
    catalog['meta'].update({'count': len(catalog['brands']), 'registerCount': len(records), 'registerAsOf': a.checked_on, 'registerWithout': sorted(set(register) - {r['id'] for r in records}),
                            'registerRule': 'A brand of the research register has its own file (record.file), loaded when the brand is on screen; only a file the brand itself publishes is used; the 17 first records and the sprite are unchanged.'})
    known = {b['id'] for b in first}
    manifest['files'] = [f for f in manifest['files'] if f['brand'] in known] + files
    manifest.update({'count': len(manifest['files']), 'registerCount': len(records), 'registerUpdatedOn': a.checked_on, 'registerHeld': held})
    for name, doc in (('data/brand-logos.json', catalog), ('assets/brand-logos-manifest.json', manifest)):
        (ROOT / name).write_text(json.dumps(clean(doc, name), ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(json.dumps({'added': len(records), 'held': [h['brand'] for h in held], 'without': len(catalog['meta']['registerWithout']), 'kB': round(sum((ROOT / r['file']).stat().st_size for r in records) / 1024)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
