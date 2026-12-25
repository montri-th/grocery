/**
 * The building of an outlet that stands alone (js/app.js#loneOutlet, #loneFact), found by the shared finder
 * (js/shell/venue-campus.js#installPlaceBuildings). The page's own functions are read from js/app.js and run here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildingWords} from '../js/shell/venue-campus.js';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const part = head => { const i = app.indexOf(`\n${head}`); assert.ok(i >= 0, `${head} stands in js/app.js`); const end = app.indexOf('\n}\n', i), line = app.indexOf('\n', i + 1); return head.startsWith('const') || app.slice(i, line).trimEnd().endsWith('}') ? app.slice(i, line) : app.slice(i, end + 3); };
/** The page's functions over a state of our own: one outlet without a venue, one with. */
function world({summary = {matched: 0}, loading = false, campus = [], answer = undefined, features = []} = {}, id = 'a') {
  const rows = {a: {key: 'a', v: -1, lat: 13.7, lon: 100.5}, b: {key: 'b', v: 3, lat: 13.7, lon: 100.5}, c: {key: 'c', v: -1, lat: null, lon: null}};
  const state = {panel: {mode: 'store', id}, spatial: {loading, summary}, campus: {features: () => campus}, placeBuildings: {features: () => features, stateOf: () => answer}};
  const text = ['function loneOutlet()', 'function loneBuilding()', 'function loneState()', 'const loneFact ='].map(part).join('\n');
  return new Function('state', 'rowByKey', 'hasPoint', 'buildingWords', 'LANG', `${text}\nreturn {loneOutlet, loneBuilding, loneState, loneFact};`)(state, k => rows[k], r => Number.isFinite(r.lat), buildingWords, 'th');
}

test('only an outlet that stands alone is asked for: not one of a venue, of a mall site, without a point, or held by a published outline', () => {
  assert.equal(world().loneOutlet().key, 'a');
  for (const [more, id] of [[{}, 'b'], [{}, 'c'], [{summary: {matched: 1}}, 'a'], [{summary: {boundary: 1}}, 'a'], [{summary: {ambiguous: 1}}, 'a'], [{loading: true}, 'a'], [{summary: null}, 'a'], [{campus: [{}]}, 'a']]) {
    const w = world(more, id); assert.equal(w.loneOutlet(), null); assert.equal(w.loneFact(), null, 'the page keeps its own line'); assert.deepEqual(w.loneBuilding(), []);
  }
});

test('the panel says how the building was found, in the words of every CityMETER demo', () => {
  assert.deepEqual(world({answer: {how: 'nearest', distanceM: 7.6}}).loneFact(), {label: buildingWords({how: 'nearest', distanceM: 7.6}), state: 'nearest'});
  assert.match(world({answer: {how: 'nearest', distanceM: 7.6}}).loneFact().label, /ห่าง 8 ม\. · ยังไม่ยืนยัน/);
  assert.equal(world({answer: {how: 'none'}}).loneFact().label, buildingWords({how: 'none'}));
  assert.match(world().loneFact().label, /^กำลังอ่าน/, 'never “none” while the map is read');
  assert.match(app, /building: loneFact\(\) \|\| buildingFact\(/);
});

test('the building is drawn once, by the page, with its own height and the outlet it stands for; the key names it', () => {
  const ring = [[100.5, 13.7], [100.5001, 13.7], [100.5001, 13.7001], [100.5, 13.7]], f = {type: 'Feature', id: 'place:a:0', geometry: {type: 'Polygon', coordinates: [ring.map(([x, y]) => [x + 1e-6, y])]}, properties: {render_as: 'extrusion', display_height_m: 9.5, display_base_m: 0}, _ring: ring};
  const [own] = world({answer: {how: 'nearest', distanceM: 5}, features: [f]}).loneBuilding();
  assert.deepEqual([own.geometry.coordinates[0], own.properties.height, own.properties.storeKeys, own.properties.venueIndexes], [ring, 9.5, ['a'], []]);
  assert.match(app, /installPlaceBuildings\(map, \{fetchJSON, layer: false,/, 'the finder draws nothing itself');
  assert.match(page, /id="legend-nearest" hidden/);
});
