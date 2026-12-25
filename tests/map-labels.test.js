/**
 * Map labels: under the current filters, the search included, a province, a district or a local unit gets a label only when
 * it holds a store, or when it is the selected area. An area at zero keeps its zero colour on the map, its swatch in the
 * legend and its line in the lists; it only gets no label. The same rule as in Luxury Brands, Camera Shops and Optical Shops.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {realModel} from './helpers.js';
import {filterRows} from '../js/model.js?v=20261225-r2';
import {summarizeChildren} from '../js/hierarchy.js?v=20261225-r2';
import {buildScale, classify} from '../js/scales.js?v=20261225-r2';
import {labelledAreas} from '../js/area-layers.js?v=20261225-r2';

const text = rel => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const model = realModel(), COUNTRY = {province: -1, district: -1, unit: -1};

test('a filter that leaves a few provinces with stores gives them a label each, and none at zero', () => {
  const brand = model.brands.map(b => ({id: b.id, provinces: new Set(model.rows.filter(r => r.brandId === b.id).map(r => r.p)).size})).filter(b => b.provinces > 1 && b.provinces < 40).sort((a, b) => a.provinces - b.provinces)[0];
  const areas = summarizeChildren(model, filterRows(model.rows, {brand: brand.id}), COUNTRY);
  assert.equal(areas.length, 77, 'every province stays in the model');
  assert.equal(areas.filter(a => a.count === 0).length, 77 - brand.provinces);
  const labels = labelledAreas(areas);
  assert.equal(labels.length, brand.provinces);
  assert.ok(labels.every(a => a.count > 0), 'no label at zero');
  const classes = buildScale(areas.map(a => a.count), {metric: 'count'});
  assert.equal(classes.zeroCount, 77 - brand.provinces, 'the zero provinces keep their class, so the map colours them and the legend shows the swatch');
  assert.equal(classify(0, classes).state, 'measured_zero');
});

test('the selected area keeps its label at zero; nothing on view gives no label; a store without a population figure keeps its label', () => {
  assert.deepEqual(labelledAreas([{count: 0, selected: true}, {count: 0}, {count: 3}]).map(a => a.count), [0, 3]);
  assert.deepEqual(labelledAreas(summarizeChildren(model, [], COUNTRY)), []);
  assert.equal(labelledAreas([{count: 2, perCapita: null, valueLabel: '—'}]).length, 1);
});

test('the label layer draws from this rule, and the page gives it the count', () => {
  assert.match(text('js/area-layers.js'), /const ordered = labelledAreas\(areas\)\.sort\(/);
  assert.match(text('js/app.js'), /return \{index: i\.index, level: i\.level, key: i\.key, name: i\.name, center, count: i\.count,/);
});
