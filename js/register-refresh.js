/**
 * The research register after the source snapshot (data/register-refresh.json, scripts/build-register-refresh.py).
 *
 * The snapshot (data/grocery.json) and the reviewed formats (js/retail-refresh.js) stay as they are; this layer adds what
 * the register holds since: stores of the chains already on the page, retailers of one region, a sixth store type, points
 * that were checked again, a banner that changed hands. Pure: the model it is given is not changed.
 *   row.register   {evidence, point, checkedOn} of a store the register adds; null for every other row
 *                  evidence: brand (the retailer's own list) · news (the retailer announced it) · public (a government
 *                  office names it) · map (OpenStreetMap names it) · other
 *                  point: brand · map · host · other, or why its district is known without one (address, register, …)
 *   row.moved      {from, checkedOn} of a store whose point was corrected: its building is asked for again
 *   row.rebanner   {from, on} of a store that trades under another banner now
 *   row.closes     {on, basis, url} of a store that is still open with the day its closing was announced for (0.5.23)
 *   row.proof      {label, date, url, limitation}: the source line of such a row, in place of its snapshot source
 */
export const REGISTER_SCHEMA = 'citymeter-grocery-register-refresh/1';
const EVIDENCE = new Set(['brand', 'news', 'public', 'map', 'other']);
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const day = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${Number(m[3])} ${MONTHS[m[2] - 1]} ${Number(m[1]) + 543}` : ''; };
const SITE = {map: 'OpenStreetMap', public: 'หน่วยงานรัฐ', brand: 'รายการสาขาของแบรนด์', news: 'ประกาศของแบรนด์', other: 'แหล่งที่ตรวจพบสาขา'};

function requireValue(ok, message) {
  if (ok) return;
  const error = new Error(`Register refresh: ${message}`);
  error.resource = 'data/register-refresh.json'; error.phase = 'register-refresh';
  throw error;
}

/** The same coordinate: exactly, or rounded to two decimals where the snapshot is read in parts (js/shell/parts.js). */
const isAt = (a, b) => a === b || (a === Math.round(a * 100) / 100 && Math.abs(a - b) < 0.0051);
export function applyRegisterRefresh(model, refresh) {
  requireValue(refresh?.schema === REGISTER_SCHEMA && day(refresh.readOn), 'invalid schema/date');
  const added = model.rows.filter(r => r.supplemental).length;
  requireValue(refresh.baseline?.pointRows === model.rows.length - added && refresh.baseline.supplementalRows === added, 'the page holds another snapshot than the one the register was compared with');
  const types = [...model.types, ...refresh.types.map((t, i) => ({...t, index: model.types.length + i}))];
  const brands = [...model.brands, ...refresh.brands.map((b, i) => ({...b, vintage: `ทะเบียนวิจัย อ่าน ${day(refresh.readOn)}`, scope: 'register', index: model.brands.length + i}))];
  const at = (list, key) => new Map(list.map((x, i) => [x[key], i]));
  const typeAt = at(types, 'id'), brandAt = at(brands, 'id'), districtAt = at(model.districts, 'code'), unitAt = at(model.units, 'key'), rowAt = at(model.rows, 'key');
  requireValue(typeAt.size === types.length && brandAt.size === brands.length, 'a type or a brand stands twice');
  const place = (code, keys, what) => {
    const d = districtAt.get(code), u = keys.map(k => unitAt.get(k));
    requireValue(d !== undefined && u.every(i => i !== undefined && model.units[i].p === model.districts[d].p), `${what}: unknown area`);
    return {d, p: model.districts[d].p, u};
  };
  const proof = (evidence, [url, checkedOn]) => ({label: SITE[evidence], date: `ตรวจ ${day(checkedOn)}`, url, limitation: ''});
  const known = key => { requireValue(rowAt.has(key), `${key} is not on the page`); return key; };
  const gone = new Set(refresh.retired.map(known)), moved = new Map(refresh.moved.map(m => [known(m.key), m])), rebanner = new Map(refresh.rebanner.map(b => [known(b.key), b]));
  // (0.5.23) What was checked after the register was read: stores that closed leave with those the register retired, and say so below.
  const closed = refresh.closed || [], closing = new Map((refresh.closing || []).map(c => [known(c.key), c]));
  requireValue([...closed, ...closing.values()].every(c => /^\d{4}-\d{2}(-\d{2})?$/.test(c.on) && c.sources?.length) && closed.every(c => gone.has(c.key)) && [...closing.keys()].every(k => !gone.has(k)), 'a closed store without its day, its source, or still on the page');
  const plain = {register: null, moved: null, rebanner: null, proof: null, closes: null};
  const rows = model.rows.filter(r => !gone.has(r.key)).map(r => {
    const row = {...r, ...plain}, m = moved.get(r.key), b = rebanner.get(r.key), c = closing.get(r.key);
    if (c) row.closes = {on: c.on, basis: c.basis, url: c.sources[0]};
    if (m) {
      requireValue(isAt(r.lat, m.from[0]) && isAt(r.lon, m.from[1]), `${r.key}: the former point is another one`);
      Object.assign(row, place(m.district, m.units, r.key), {lat: m.to[0], lon: m.to[1], name: m.name || r.name, moved: {from: m.from, checkedOn: m.checkedOn, by: m.point},
        ...(m.point === 'map' ? {} : {proof: {label: 'เว็บไซต์ของแบรนด์ (หน้าสาขา)', date: `ตรวจ ${day(m.checkedOn)}`, url: model.sources[r.s].url, limitation: ''}})});
    }
    if (b) {
      const i = brandAt.get(b.to), format = model.formats.indexOf(b.format);
      requireValue(r.brandId === b.from && i !== undefined && format >= 0, `${r.key}: the banner it had or has is another one`);
      Object.assign(row, {b: i, brand: brands[i].name, brandId: b.to, parentBrandId: b.to, format, name: b.name, rebanner: {from: r.brand, on: refresh.transition.on}, proof: proof('brand', refresh.sources[b.source])});
    }
    return row;
  });
  const seen = new Set(rowAt.keys());
  for (const values of refresh.rows) {
    const x = Object.fromEntries(refresh.fields.map((f, i) => [f, values[i]])), b = brandAt.get(x.brand), t = typeAt.get(x.type), format = x.format === null ? -1 : model.formats.indexOf(x.format);
    requireValue(!seen.has(x.key) && b !== undefined && t !== undefined && (x.format === null || format >= 0) && EVIDENCE.has(x.evidence) && x.name, `${x.key}: a field of the store is not known`);
    requireValue((x.lon === null) === (x.lat === null) && (x.lon === null || (x.lon >= 97 && x.lon <= 106 && x.lat >= 5 && x.lat <= 21)), `${x.key}: no usable point`);
    seen.add(x.key);
    const source = refresh.sources[x.source];
    rows.push({key: x.key, id: x.key, b, t, format, name: x.name, lon: x.lon, lat: x.lat, ...place(x.district, x.units, x.key), s: -1, v: -1, flags: x.address ? 0 : 2,
      brand: brands[b].name, brandId: x.brand, type: x.type, parentBrandId: x.brand, supplemental: false, ...plain,
      register: {evidence: x.evidence, point: x.point, checkedOn: source[1]}, proof: proof(x.evidence, source), localDetail: {address: x.address}});
  }
  // A banner nobody trades under any more leaves the lists; its index stays, so every other link holds.
  const trading = new Set(rows.map(r => r.b));
  return {...model, types, brands: brands.map(b => ({...b, closed: !trading.has(b.index)})), rows,
    meta: {...model.meta, registerReadOn: refresh.readOn, closedStores: closed.length, checkedOn: refresh.checkedOn || '', registerRows: refresh.rows.length + added, snapshotRows: rows.length - refresh.rows.length - added, pointRows: rows.filter(r => r.lat !== null).length}};
}
