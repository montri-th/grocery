/**
 * The outlets one level under the open district (js/sublevel.js says who stands where): how many, in the page's own colours
 * (js/scales.js), and what the panel of a local unit reads for one subdistrict (js/panel.js#renderUnit).
 * Pure: no DOM, no map. People are not read here: the page knows them for local units and districts, not for subdistricts,
 * so a subdistrict has no figure per person, and the page says none.
 */
import {buildScale, classify} from './scales.js?v=20261226-r1';
import {brandCount} from './model.js?v=20261226-r1';
import {typeMix, brandMix, venueRanking} from './profile-model.js?v=20261226-r1';

/** Outlets per area with their colour: the model js/sublevel.js, the map and its key read. */
export function buildOutletModel(rows, index, {metric = 'count'} = {}) {
  const n = new Map(index.areas.map(a => [a.id, 0]));
  for (const r of rows) if (n.has(r.area)) n.set(r.area, n.get(r.area) + 1);
  const classes = buildScale([...n.values()], {metric});
  return {classes, zeroCount: 0, noDataCount: 0, areas: index.areas.map(a => { const x = classify(n.get(a.id), classes); return {id: a.id, name: a.name, value: n.get(a.id), fill: x.fill, state: x.state}; })};
}

/** The key of the map while a level is open: the scale of the subdistricts; a zero is named only where one is known (js/sublevel.js). */
export const levelClasses = level => ({...level.model.classes, zeroCount: level.model.zeroCount, noDataCount: 0});

/** One subdistrict in the shape of js/profile-model.js#buildUnitProfile. `rows`: the filtered outlets that stand in it. */
export function buildSubProfile(model, level, code, rows) {
  const a = level.index.byId.get(code), district = model.districtByCode.get(level.district);
  return {unit: {kind: 'S', key: code}, district, province: model.provinces[district.p], name: a.name, kind: '', nameEn: a.nameEn || '', rows, count: rows.length, brands: brandCount(rows), pop: null, perCapita: null,
    areaKm2: a.km2, insight: null, typeMix: typeMix(model, rows), brandMix: brandMix(model, rows), venues: venueRanking(model, rows), production: '', apiCount: null};
}
