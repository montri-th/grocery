/**
 * The building of an outlet the page has no outline for (js/app.js#loneOutlets, #loneFact), found by the shared finder
 * (js/shell/venue-campus.js#installPlaceBuildings). The page's own functions are read from js/app.js and run here.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildingWords} from '../js/shell/venue-campus.js';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8'), page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const part = head => { const i = app.indexOf(`\n${head}`); assert.ok(i >= 0, `${head} stands in js/app.js`); const end = app.indexOf('\n}\n', i), line = app.indexOf('\n', i + 1); return head.startsWith('const') || app.slice(i, line).trimEnd().endsWith('}') ? app.slice(i, line) : app.slice(i, end + 3); };
/** The page's functions over a state of our own: an outlet without a place in its name, two of one place, one without a point. */
function world({summary = {matched: 0}, loading = false, campus = [], answer = undefined, features = []} = {}, id = 'a', mode = 'store') {
  const rows = {a: {key: 'a', v: -1, lat: 13.7, lon: 100.5}, b: {key: 'b', v: 3, lat: 13.7, lon: 100.5}, d: {key: 'd', v: 3, lat: 13.8, lon: 100.5}, c: {key: 'c', v: -1, lat: null, lon: null}};
  const state = {panel: {mode, id}, filtered: Object.values(rows), spatial: {loading, summary}, campus: {features: () => campus}, placeBuildings: {features: () => features, stateOf: k => (typeof answer === 'function' ? answer(k) : answer)}};
  const text = ['const ASKED_MAX =', 'function loneOutlets()', 'function loneBuildings()', 'function loneStates()', 'function loneFact()'].map(part).join('\n');
  return new Function('state', 'rowByKey', 'hasPoint', 'buildingWords', 'LANG', `${text}\nreturn {loneOutlets, loneBuildings, loneStates, loneFact};`)(state, k => rows[k], r => Number.isFinite(r.lat), buildingWords, 'th');
}
const keys = w => w.loneOutlets().map(r => r.key);

test('every open outlet with a point is asked for, in a place or not, unless the page has a building for it', () => {
  assert.deepEqual(keys(world()), ['a']);
  assert.deepEqual(keys(world({}, 'b')), ['b'], 'a store at a filling station or in a hospital stands in a building too');
  for (const [more, id] of [[{}, 'c'], [{summary: {matched: 1}}, 'a'], [{summary: {matched: 0, referenceCount: 2}}, 'b'], [{loading: true}, 'a'], [{summary: null}, 'a'], [{campus: [{}]}, 'a']]) {
    const w = world(more, id); assert.deepEqual(keys(w), []); assert.equal(w.loneFact(), null, 'the page keeps its own line'); assert.deepEqual(w.loneBuildings(), []);
  }
  assert.deepEqual(keys(world({}, 0, 'overview')), []);
});

test('an open place asks for each of its outlets', () => {
  assert.deepEqual(keys(world({}, 3, 'venue')), ['b', 'd']);
  assert.match(app, /renderVenue\(v, \{building: loneFact\(\) \|\| buildingFact\(/);
});

test('a point near the edge of a building, or in two of them, is asked for like the others: every store stands in a building or beside one', () => {
  for (const summary of [{boundary: 1}, {ambiguous: 1}, {noBuilding: 1}]) assert.deepEqual(keys(world({summary})), ['a']);
});

test('the panel says how the building was found, in the words of every CityMETER demo', () => {
  assert.deepEqual(world({answer: {how: 'nearest', distanceM: 7.6}}).loneFact(), {label: buildingWords({how: 'nearest', distanceM: 7.6}), state: 'nearest'});
  assert.match(world({answer: {how: 'nearest', distanceM: 7.6}}).loneFact().label, /ห่าง 8 ม\. · ยังไม่ยืนยัน/);
  assert.equal(world({answer: {how: 'none'}}).loneFact().label, buildingWords({how: 'none'}));
  assert.match(world().loneFact().label, /^กำลังอ่าน/, 'never “none” while the map is read');
  assert.match(world({answer: k => (k === 'b' ? {how: 'inside'} : undefined)}, 3, 'venue').loneFact().label, /^กำลังอ่าน/, 'nor while one of several is read');
  assert.match(world({answer: k => ({how: k === 'b' ? 'inside' : 'none'})}, 3, 'venue').loneFact().label, /1 จาก 2 สาขา/);
  assert.equal(world({answer: {how: 'none'}}, 3, 'venue').loneFact().label, buildingWords({how: 'none'}));
  assert.match(app, /building: loneFact\(\) \|\| buildingFact\(/);
});

test('the building is drawn once, by the page, with its own height and the outlets it stands for; the key names it', () => {
  const ring = [[100.5, 13.7], [100.5001, 13.7], [100.5001, 13.7001], [100.5, 13.7]], f = {type: 'Feature', id: 'place:a:0', geometry: {type: 'Polygon', coordinates: [ring.map(([x, y]) => [x + 1e-6, y])]}, properties: {render_as: 'extrusion', display_height_m: 9.5, display_base_m: 0, outlet_ids: ['a']}, _ring: ring};
  const [own] = world({answer: {how: 'nearest', distanceM: 5}, features: [f]}).loneBuildings();
  assert.deepEqual([own.geometry.coordinates[0], own.properties.height, own.properties.storeKeys, own.properties.venueIndexes], [ring, 9.5, ['a'], []]);
  assert.deepEqual(world({answer: {how: 'inside'}, features: [f]}, 3, 'venue').loneBuildings(), [], 'a building of the view before is not this one’s');
  assert.match(app, /installPlaceBuildings\(map, \{fetchJSON, layer: false,/, 'the finder draws nothing itself');
  assert.match(page, /id="legend-nearest" hidden/);
});
