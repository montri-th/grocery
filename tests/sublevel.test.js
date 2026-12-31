/**
 * Province → district → subdistrict on Grocery (js/sublevel.js, js/outlet-level.js, js/app.js, js/panel.js#renderUnit).
 *
 * The page's own options (createSubLevel) and its own openLevel are read from js/app.js and run here on the published data.
 * tests/fixtures/subdistricts-cut.json holds two districts of the outline files CityMETER · Administrative Area publishes,
 * their rows as published.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as model from '../js/model.js';
import {areaRows, normalizeSelection} from '../js/hierarchy.js';
import {brandMix, typeMix} from '../js/profile-model.js';
import {buildOutletModel, buildSubProfile, levelClasses} from '../js/outlet-level.js';
import {renderUnit} from '../js/panel.js';
import {buildBreadcrumb, DATASET} from '../js/breadcrumb.js';
import {createSubLevel, districtOfCode, provinceOfCode} from '../js/sublevel.js';
import {createCodec, serialize} from '../js/shell/url.js';
import {SUBAREA_BASE, openedBy} from '../js/shell/subareas.js';

const DISTRICTS = ['1039', '2004'];
const read = f => JSON.parse(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const cut = read('tests/fixtures/subdistricts-cut.json');
const m = model.buildModel(read('data/grocery.json'), read('data/areas.json'), read('data/retail-refresh.json'));
const selectionOf = d => normalizeSelection(m, {district: m.districtByCode.get(d).index});
const names = d => { const a = m.districtByCode.get(d), p = m.provinces[a.p]; return {district: {th: `${model.districtNoun(p)}${a.name}`, en: a.nameEn}, province: {th: p.name, en: p.nameEn}}; };
const FILTERS = [{}, {type: m.types[0].id}, {brand: m.brands[0].id}];

function pageLevel({missing = false, lang = 'th'} = {}) {
  const made = /const subs = createSubLevel\((\{[\s\S]*?\n\})\);/.exec(app)?.[1];
  assert.ok(made, 'the page makes its level in js/app.js');
  const fetchJSON = async url => { const code = url.replace(SUBAREA_BASE, '').replace('.json', ''); if (missing || !cut[code]) throw Object.assign(new Error('not found'), {status: 404}); return cut[code]; };
  const scope = {fetchJSON, outlineJSON: fetchJSON, LANG: lang, DATASET, buildOutletModel, hasPoint: model.hasPoint, onOutlines() {}, partial() {}, console: {warn() {}}};
  return createSubLevel(new Function(...Object.keys(scope), `return (${made});`)(...Object.values(scope)));
}
const world = async options => { const subs = pageLevel(options); for (const d of DISTRICTS) await subs.ensure(d); return subs; };

test('the subdistricts and the outlets without one are the figure of the district, under every filter', async () => {
  const subs = await world();
  for (const f of FILTERS) for (const d of DISTRICTS) {
    const rows = model.filterRows(m.rows, f), level = subs.open(d, rows, 'count'), at = level.areas.map(a => level.get(a.id));
    assert.equal(level.total, areaRows(rows, selectionOf(d)).length, `${d} ${JSON.stringify(f)}: the figure the page shows`);
    assert.equal(at.reduce((n, a) => n + a.value, 0) + level.lost.value, level.total);
    assert.ok(at.every(a => a.count === a.value), 'the number of records of each, for its name on the map');
    for (const a of at) { if (a.state === 'zero') assert.equal(level.lost.count, 0); assert.equal(Boolean(a.fill), a.state === 'measured' || a.state === 'zero'); }
    assert.equal(levelClasses(level).zeroCount, at.filter(a => a.state === 'zero').length);
  }
  assert.equal(subs.open(DISTRICTS[0], m.rows, 'capita'), null, 'no people are known for a subdistrict: the page stays at the district');
});

test('an open subdistrict adds up like its district: the outlets, the store types and the brands', async () => {
  const subs = await world();
  for (const d of DISTRICTS) {
    const level = subs.open(d, m.rows, 'count'), own = areaRows(m.rows, selectionOf(d)), lost = own.filter(r => !subs.placeOf(r).code);
    const profiles = level.areas.map(a => buildSubProfile(m, level, a.id, own.filter(r => subs.placeOf(r).code === a.id))), sum = of => profiles.reduce((n, p) => n + of(p), 0);
    assert.equal(sum(p => p.count) + lost.length, own.length);
    for (const [mix, of] of [[typeMix, p => p.typeMix], [brandMix, p => p.brandMix]]) {
      const total = list => list.reduce((n, x) => n + x.count, 0);
      assert.equal(sum(p => total(of(p))) + total(mix(m, lost)), total(mix(m, own)));
    }
    const top = [...profiles].sort((a, b) => b.count - a.count)[0], n = names(d), view = subs.view(level, top.unit.key, {names: n});
    const html = renderUnit({...top, districtLabel: n.district.th, sub: view});
    assert.ok(html.includes(`<h2>${view.word}${top.name}</h2>`));
    assert.ok(html.includes(n.district.th) && html.includes(n.province.th));
    assert.ok(html.includes(`/S/${top.unit.key}`)); assert.ok(html.includes(view.boundary));
    assert.doesNotMatch(html, /undefined|NaN|ต่อ 1 หมื่นคน|ไม่มีข้อมูลประชากร|รหัส อปท\./, 'nothing about people or a local unit is said of a subdistrict');
  }
});

test('the list names every subdistrict once and draws no figure per area', async () => {
  for (const lang of ['th', 'en']) {
    const subs = await world({lang});
    for (const d of DISTRICTS) {
      const level = subs.open(d, m.rows, 'count'), html = subs.listHtml(level, {names: names(d)});
      for (const a of level.areas) assert.equal(html.split(`data-id="${a.id}"`).length - 1, 1);
      assert.equal(/ไม่ระบุ(แขวง|ตำบล)|Subdistrict not known/.test(html), level.lost.count > 0);
      assert.doesNotMatch(html, /ตร\.กม\.|km²|undefined|NaN|null/);
      if (lang === 'en') assert.doesNotMatch(html.replace(/<(\w+)[^>]* lang="th"[^>]*>[^<]*<\/\1>/g, ''), /[ก-๙]/);
    }
  }
});

test('an address with a subdistrict opens it; one with a code no outline holds, or without the outlines, opens its district', async () => {
  const levels = /levels: (\[[^\]]*\]), place: (\{[^}]*\})/.exec(app);
  const codec = createCodec({dataset: 'x', levels: new Function(`return ${levels[1]}`)(), place: new Function(`return ${levels[2]}`)(), provinceOf: (code, kind) => (kind === 'S' ? provinceOfCode(code) : m.provinces[m.districtByCode.get(code)?.p]?.abbr || '')});
  const text = /\nfunction openLevel\(\) \{[\s\S]*?\n\}\n/.exec(app)?.[0], at = /\nconst openDistrict = [^\n]*\n/.exec(app)?.[0];
  assert.ok(text && at, 'openLevel and openDistrict stand in js/app.js');
  const run = (state, subs) => new Function('state', 'subs', 'districtOfCode', 'M', `${at}${text} openLevel(); return state;`)(state, subs, districtOfCode, () => m);
  const subs = await world(), away = await world({missing: true}), totals = m.rows;
  for (const d of DISTRICTS) {
    const province = provinceOfCode(d), code = subs.open(d, totals, 'count').areas[0].id, make = (sub, more = {}) => ({sel: selectionOf(d), sub, filtered: totals, metric: 'count', subLevel: null, ...more});
    assert.equal(codec.decode(`?d=x&at=${province}/S/${code}`).own.get('sub'), code);
    assert.equal(serialize(codec.encode(new URLSearchParams({sub: code}))), `d=x&at=${province}/S/${code}`);
    const open = make(code), unknown = make(`${d}99`), none = make(code), people = make(code, {metric: 'capita'});
    assert.equal(run(open, subs).fell, undefined); assert.deepEqual([open.sub, open.subLevel.district], [code, d]);
    assert.equal(run(unknown, subs).fell, true); assert.equal(unknown.sub, ''); assert.equal(unknown.subLevel.district, d);
    assert.equal(run(people, subs).fell, true, 'the figure per person has no subdistricts'); assert.deepEqual([people.sub, people.subLevel], ['', null]);
    away.open(d, totals, 'count'); await new Promise(resolve => setTimeout(resolve, 0)); run(none, away); assert.deepEqual([none.sub, none.subLevel], ['', null]);
    assert.deepEqual(openedBy({province, kind: 'S', code: `${d}99`}, subs.store), {province, district: d, sub: ''});
    const crumbs = buildBreadcrumb(m, selectionOf(d), null, subs.crumb(code));
    assert.deepEqual(crumbs.map(c => c.level), ['country', 'province', 'area', 'sub']);
    assert.match(crumbs.at(-1).label, province === 'BKK' ? /^แขวง/ : /^ตำบล/);
    assert.equal(buildBreadcrumb(m, selectionOf(d)).at(-1).level, 'area');
  }
  assert.match(app, /^ {2}'subareas': \[/m, 'the page has words for the part that is missing');
});
