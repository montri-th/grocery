import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {buildModel, filterRows, hasPoint, brandCount, TYPE_ORDER} from '../js/model.js';
import {applyRegisterRefresh, REGISTER_SCHEMA} from '../js/register-refresh.js';
import {buildStoreDetail, typeMix} from '../js/profile-model.js';
import {selectSpatialBuildings} from '../js/spatial-store.js';
import {brandRows, renderStore} from '../js/panel.js';

const J = p => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const grocery = J('data/grocery.json'), areas = J('data/areas.json'), retail = J('data/retail-refresh.json'), register = J('data/register-refresh.json');
const before = buildModel(grocery, areas, retail), model = buildModel(grocery, areas, retail, register);
const added = model.rows.filter(r => r.register);

test('the register adds stores to the snapshot and takes none away without saying which', () => {
  assert.equal(register.schema, REGISTER_SCHEMA);
  assert.equal(model.rows.length, before.rows.length + register.rows.length - register.retired.length);
  assert.equal(new Set(model.rows.map(r => r.key)).size, model.rows.length, 'one row per store');
  assert.equal(added.length, register.rows.length);
  for (const key of register.retired) assert.ok(before.rowByKey.has(key) && !model.rowByKey.has(key), key);
  const touched = new Set([...register.moved, ...register.rebanner].map(x => x.key));
  for (const r of before.rows) {
    const now = model.rowByKey.get(r.key);
    if (now && !touched.has(r.key)) assert.deepEqual([now.b, now.t, now.format, now.name, now.lon, now.lat, now.d, now.u, now.s, now.v], [r.b, r.t, r.format, r.name, r.lon, r.lat, r.d, r.u, r.s, r.v], r.key);
  }
  assert.equal(before.rows.some(r => r.register), false, 'the model without the register is the one it was');
  assert.equal(model.meta.snapshotRows + model.meta.registerRows, model.rows.length);
});

test('a store with a point stands in the district and the local unit that hold it; one without a point still counts in its district', () => {
  const inside = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > y) !== (ring[j][1] > y) && x < (ring[j][0] - ring[i][0]) * (y - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; };
  const covers = (g, x, y) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).some(p => inside(x, y, p[0]) && !p.slice(1).some(h => inside(x, y, h)));
  const geo = new Map(), shapes = code => { if (!geo.has(code)) geo.set(code, J(`data/geo/p/${code}.json`).features); return geo.get(code); };
  const placed = [...added.filter(hasPoint), ...model.rows.filter(r => r.moved)];
  for (const r of placed) {
    const hit = shapes(model.provinces[r.p].code).filter(f => covers(f.geometry, r.lon, r.lat)).map(f => f.properties);
    assert.ok(hit.some(p => p.l === 'd' && p.k === model.districts[r.d].code), `${r.key} in its district`);
    for (const u of r.u) assert.ok(hit.some(p => p.l === 'u' && p.k === model.units[u].key), `${r.key} in its unit`);
  }
  const none = added.filter(r => !hasPoint(r));
  assert.equal(none.length + added.filter(hasPoint).length, added.length);
  assert.ok(none.length > 0 && none.every(r => r.lon === null && r.lat === null && !r.u.length && ['address', 'register', 'postcode', 'station'].includes(r.register.point)));
  assert.equal(model.meta.pointRows, model.rows.filter(hasPoint).length);
  const store = none[0], d = buildStoreDetail(model, store, model.rows);
  assert.equal(d.geometry.level, 'none');
  assert.equal(d.coLocated, 0, 'two stores without a point do not share one');
});

test('a store says what it rests on, and its source with the day it was read', () => {
  const kinds = {brand: 'อยู่ในรายการสาขาของแบรนด์', news: 'แบรนด์ประกาศเปิดสาขา', public: 'มีในข้อมูลของหน่วยงานรัฐ', map: 'มีชื่อใน OpenStreetMap', other: 'พบในแหล่งอื่น'};
  for (const [kind, label] of Object.entries(kinds)) {
    const r = added.find(x => x.register.evidence === kind), d = buildStoreDetail(model, r, model.rows);
    assert.equal(d.status.label, label);
    assert.match(d.source.date, /^ตรวจ \d{1,2} (ต\.ค\.|ธ\.ค\.) 2569$/);
    assert.equal(d.production, '', 'not a store of the CityMETER snapshot');
    const html = renderStore(d, {detail: r.localDetail});
    assert.ok(html.includes(label) && !html.includes('กำลังโหลดที่อยู่'));
  }
  const osm = added.filter(r => r.register.point === 'map' && hasPoint(r));
  assert.ok(osm.length > 0 && osm.every(r => buildStoreDetail(model, r, []).geometry.creditURL === 'https://www.openstreetmap.org/copyright'), 'a point of OpenStreetMap links its credit');
  for (const b of model.brands.filter(x => x.partial)) assert.ok(added.some(r => r.brandId === b.id && r.register.evidence === 'map'), `${b.name}: part of its branches`);
  const mix = [{brand: model.brandById.get('LOCAL_MAX_MART'), count: 32, share: 0.001}];
  assert.ok(brandRows(mix).includes('บางส่วน'));
});

test('a banner that changed hands: its stores trade under the new one, are found by the old name, and the old one leaves the lists', () => {
  assert.equal(register.transition.from, 'MAXVALU');
  assert.match(register.transition.on, /^2026-\d{2}-\d{2}$/);
  for (const x of register.rebanner) {
    const r = model.rowByKey.get(x.key);
    assert.deepEqual([before.rowByKey.get(x.key).brandId, r.brandId, r.type, model.formats[r.format]], ['MAXVALU', 'TOPS', 'SUPERMARKET', 'Tops']);
    assert.equal(buildStoreDetail(model, r, model.rows).status.label, 'เดิมคือ MaxValu');
  }
  assert.equal(filterRows(model.rows, {search: 'maxvalu'}).length, register.rebanner.length);
  assert.equal(model.brandById.get('MAXVALU').closed, true);
  assert.equal(model.brands.filter(b => b.closed).length, 1);
  assert.equal(brandCount(model.rows), model.brands.length - 1);
});

test('a corrected point: the store moves with its district, and the building found for the former point is not its building', () => {
  for (const m of register.moved) {
    const r = model.rowByKey.get(m.key), code = model.provinces[r.p].code;
    assert.deepEqual([r.lat, r.lon, model.districts[r.d].code], [...m.to, m.district]);
    const joins = {stores: {[r.key]: {status: 'point_inside', buildingId: 'b'}}, byId: new Map([['b', {type: 'Feature', id: 'b', properties: {buildingId: 'b'}, geometry: {type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]]}}]])};
    assert.equal(selectSpatialBuildings(model, [r], c => (c === code ? joins : null)).matched, 0, r.name);
    assert.equal(buildStoreDetail(model, r, model.rows).geometry.label, m.point === 'map' ? 'จุดกลางอาคารของร้านบน OpenStreetMap' : 'แก้พิกัดแล้ว');
  }
  assert.equal(model.districts[model.rowByKey.get('34f4d2a9').d].name, 'เมืองพัทลุง', 'Makro Phatthalung stood in Bangkok');
});

test('a store that closed leaves the page with its day and its source; one about to close stays and says the day (0.5.23)', () => {
  const checked = J('scripts/checked-stores.json');
  assert.deepEqual(register.closed.map(c => [c.key, c.on]), checked.closed.map(c => [c.key, c.on]));
  assert.ok(register.closed.length >= 16);
  for (const c of checked.closed) {
    const r = before.rowByKey.get(c.key); assert.ok(r && !model.rowByKey.has(c.key), c.name);
    assert.equal(r.name, c.name); assert.ok(['after', 'notice'].includes(c.basis) && c.sources.every(u => /^https:\/\//.test(u)), c.name);
    assert.ok(c.basis === 'after' || c.sources.length > 1, `${c.name}: a notice needs a second page`);
    assert.ok(c.on < checked.on, c.name);
  }
  assert.equal(model.meta.closedStores, register.closed.length);
  for (const c of register.closing) {
    const r = model.rowByKey.get(c.key), day = d => buildStoreDetail(model, {...r, closes: {...r.closes, on: d}}, model.rows).status;
    assert.equal(r.closes.on, c.on);
    assert.equal(day('2000-01-01').label, 'มีข่าวว่าปิดแล้ว รอยืนยัน'); assert.equal(day('2999-01-01').label, 'ประกาศวันปิดแล้ว');
    assert.match(renderStore(buildStoreDetail(model, r, model.rows), {detail: {}}), /วันปิด/);
  }
  assert.throws(() => applyRegisterRefresh(before, {...register, closed: [{key: register.rows[0][0], on: '2026-01-01', sources: ['https://x.example/']}]}), /closed store/);
});

test('a big store whose point stood beside it stands in the middle of its shape on the map (0.5.23)', () => {
  const checked = J('scripts/checked-stores.json').moved, far = (a, b) => Math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 107500);
  assert.ok(checked.length >= 60);
  for (const c of checked) {
    const r = model.rowByKey.get(c.key), was = before.rowByKey.get(c.key);
    assert.match(c.osm, /^[nwa]\d+$/); assert.ok(['step', 'centre', 'building'].includes(c.why), c.name);
    assert.ok(Math.abs(far([r.lat, r.lon], [was.lat, was.lon]) - c.metres) < 25, `${c.name}: ${c.metres} m`);
    if (c.why === 'step') assert.ok(r.lon - was.lon > 0.0016 && r.lon - was.lon < 0.0032 && Math.abs(r.lat - was.lat) < 0.0008, c.name);
    assert.equal(r.source?.url, was.source?.url, 'the store still rests on the chain’s own list');
  }
});

test('six store types, each with its colour, its short name and its place in the lists', () => {
  assert.deepEqual(TYPE_ORDER, ['C_STORE', 'SUPERMARKET', 'HYPERMARKET', 'WHOLESALE', 'PHARMACY', 'DEPARTMENT_STORE']);
  assert.deepEqual(model.types.map(t => t.id), TYPE_ORDER);
  const mix = typeMix(model, model.rows);
  assert.equal(mix.reduce((n, t) => n + t.count, 0), model.rows.length);
  const css = readFileSync(new URL('../logos.css', import.meta.url), 'utf8');
  for (const t of TYPE_ORDER) assert.ok(css.includes(`.type-${t} {`) && css.includes(`.mix-fill.type-${t} {`), t);
  assert.ok(readFileSync(new URL('../js/stores-layer.js', import.meta.url), 'utf8').includes("DEPARTMENT_STORE: '--type-department-store'"));
});

test('the register file carries no note of the research, no telephone number and no link into the workspace', () => {
  const text = readFileSync(new URL('../data/register-refresh.json', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /docs\.google|drive\.google|\/api\//);
  assert.ok(added.every(r => !r.localDetail.address || r.register.evidence === 'brand'), 'only an address the brand publishes itself');
  const words = added.map(r => `${r.name}\n${r.localDetail.address}`).join('\n');
  assert.doesNotMatch(words, /VAT|directory|supplier|employer|รอทวน|ยังไม่ยืนยัน|ขัดกัน|OSM|https?:/);
  assert.doesNotMatch(words, /(?<!\d)0\d{1,2}[- ]\d{3}[- ]\d{3,4}(?!\d)/);
  for (const [url, on] of register.sources) assert.ok((url === '' || url.startsWith('https://')) && /^2026-(10|12)-\d{2}$/.test(on), url);
  assert.ok(!readdirSync(new URL('../scripts/', import.meta.url)).some(f => f.endsWith('.xlsx')), 'the workbooks stay outside');
});

test('a register read against another snapshot is refused instead of drawn', () => {
  assert.throws(() => applyRegisterRefresh(before, {...register, baseline: {...register.baseline, pointRows: 1}}), /another snapshot/);
  assert.throws(() => applyRegisterRefresh(before, {...register, retired: ['nothere0']}), /not on the page/);
  assert.throws(() => applyRegisterRefresh(before, {...register, schema: 'x'}), /invalid schema/);
});
