/**
 * What the search box of CityMETER · Grocery knows by name: the entries js/shell/fuzzy.js matches and
 * js/shell/search.js lists (js/shell/finder.js lists them).
 *
 * The product statement asks one question at every level — “ร้านกระจุกที่ไหน เมื่อเทียบกับคน”. So a name typed here
 * opens the level that asks it again: a province, a เขต/อำเภอ, an อปท. or a Bangkok ย่าน; a brand, a store type or
 * a store format is the same question for that part of the market (its filter); a place that hosts stores, and one
 * store, open their pages. The order below is the order among equal matches: places first, the larger before the
 * smaller.
 *
 * A store is named the way the page lists it: the brand, then the branch (a branch name that already begins with
 * the brand is left as it is).
 *
 * Pure: entries from the model (js/model.js#buildModel); no DOM, no numbers shown (a row names what it is and where).
 */
import {unitName, unitKind, districtNoun, TYPE_SHORT, buildModel} from './model.js?v=20261231-r1';

export const SEARCH_KINDS = Object.freeze([
  {id: 'locale', level: 'locale', auto: true}, {id: 'unit', auto: true},
  {id: 'brand', auto: true}, {id: 'type', auto: true}, {id: 'format', auto: true}, {id: 'venue'}, {id: 'store'},
]);
/**
 * Words a name may begin with, or carry, that people add or leave out; an array is one word and its short forms
 * (an อปท. is listed as “อบต.บ้านเก่า” and typed as “องค์การบริหารส่วนตำบลบ้านเก่า” or “บ้านเก่า”).
 */
export const SEARCH_HEADS = Object.freeze([
  ['องค์การบริหารส่วนตำบล', 'อบต.'], ['เทศบาลตำบล', 'ทต.'], ['เทศบาลเมือง', 'ทม.'], ['เทศบาลนคร', 'ทน.'], 'เทศบาล', 'สาขา', 'the',
]);
/** What to try when nothing is found: the kinds of name this demo knows. */
export const SEARCH_HINT = 'ลองชื่อแบรนด์ สาขา สถานที่ อปท./ย่าน เขต/อำเภอ หรือจังหวัด';

const squash = text => String(text || '').toLocaleLowerCase('th').replace(/[\s'’.\-]+/g, '');
/** A store as the page lists it: the brand, then the branch. */
export const storeTitle = r => (squash(r.name).startsWith(squash(r.brand)) ? r.name : `${r.brand} ${r.name}`.trim());

/** Every entry: the places, the filters, the places that host stores, then the stores. */
export function* searchEntries(model) {
  const {provinces, districts, units, venues, rows} = model;
  const inProvince = provinces.map(p => [p.name, p.nameEn]);
  const inDistrict = districts.map(d => [d.name, ...inProvince[d.p]]);
  // A local unit by its listed name (prefix and all); a Bangkok ย่าน also by its English name.
  for (const u of units) if (unitName(u)) yield {id: u.key, kind: u.kind === 'L' ? 'locale' : 'unit', name: unitName(u), nameEn: u.nameEn, codes: u.kind === 'M' ? [u.key] : undefined, within: inDistrict[u.d], province: provinces[u.p].abbr, unit: u};
  const held = new Set(rows.map(r => r.brandId));                 // a brand of the sheet without one shop here opens nothing
  for (const b of model.brands) if (held.has(b.id)) yield {id: b.id, kind: 'brand', name: b.name};
  for (const t of model.types) yield {id: t.id, kind: 'type', name: t.th, nameEn: t.en, aka: [TYPE_SHORT[t.id]]};
  for (const f of model.formatOptions) yield {id: f.id, kind: 'format', name: f.name};
  // A place that hosts stores stands where its first store with a district stands.
  const first = new Map();
  for (const r of rows) if (r.v >= 0 && !first.has(r.v)) first.set(r.v, r);
  for (const v of venues) {
    const r = first.get(v.index);
    if (r) yield {id: v.id, kind: 'venue', name: v.name, aka: v.aliases, within: inDistrict[r.d], province: provinces[r.p].abbr, venue: v, at: r};
  }
  for (const r of rows) {
    const where = r.u.length ? [...r.u.map(i => unitName(units[i])), ...inDistrict[r.d]] : inDistrict[r.d];
    yield {id: r.key, kind: 'store', name: storeTitle(r), aka: r.aliases?.length ? r.aliases : undefined, within: r.v >= 0 ? [venues[r.v].name, ...where] : where, province: provinces[r.p].abbr, row: r};
  }
}

/** The line under a name in the list: what it is and where. */
export function searchNote(entry, model) {
  const {provinces, districts} = model;
  const place = r => [districts[r.d].name, provinces[r.p].name];
  if (entry.kind === 'district') { const p = provinces.find(x => x.abbr === entry.province); return [districtNoun(p), p?.name].filter(Boolean).join(' · '); }
  if (entry.kind === 'locale' || entry.kind === 'unit') { const u = entry.unit; return [unitKind(u), districts[u.d].name, provinces[u.p].name].join(' · '); }
  if (entry.kind === 'brand') return 'แบรนด์';
  if (entry.kind === 'type') return 'ประเภทร้าน';
  if (entry.kind === 'format') return 'รูปแบบร้าน';
  if (entry.kind === 'venue') return [entry.venue.typeTh || 'สถานที่', ...place(entry.at)].join(' · ');
  const r = entry.row;
  return [model.typeById.get(r.type)?.th, ...place(r)].filter(Boolean).join(' · ');
}

/** The address a name opens, in the shared grammar (js/shell/url.js). */
export function searchAddress(entry) {
  const id = encodeURIComponent(entry.id);
  if (entry.kind === 'unit') return `at=${entry.province}/${entry.unit.kind === 'locale' || /-/.test(entry.id) ? 'L' : 'M'}/${id}`;
  if (entry.kind === 'locale') return `at=${entry.province}/L/${id}`;
  if (entry.kind === 'brand') return `f.brand=${id}`;
  if (entry.kind === 'type') return `f.type=${id}`;
  if (entry.kind === 'format') return `f.format=${id}`;
  if (entry.kind === 'venue') return `e=venue:${id}`;
  if (entry.kind === 'store') return `e=store:${id}`;
  return '';
}

/** The files the names come from, and how they are read, for the pictures and titles of shared links. */
export const SEARCH_FILES = Object.freeze({rows: 'data/grocery.json', areas: 'data/areas.json', refresh: 'data/retail-refresh.json', register: 'data/register-refresh.json'});
export const searchContext = f => buildModel(f.rows, f.areas, f.refresh, f.register);
