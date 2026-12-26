/**
 * People in the area over time (time-series plan TS-28): Administrative Area's population file read by URL, the line
 * with the shared module's pieces, and the overview that shows it.
 *   file     the address of a selection (country, province, district; none for a local unit) and its URL · a file that
 *            is not the contract or names another measure is refused
 *   numbers  the file's November 2026 is this demo's own ประชากร, for the district, the province and the country
 *   view     the section under its heading, the source in the one foot line, no section without the file
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readJSON, realModel} from './helpers.js';
import {renderOverview} from '../js/panel.js';
import {CONTEXT_BASE, MEASURE, contextDoc, contextFile, trendAt, trendBlocks, trendSource, validTrend} from '../js/trend-view.js?v=20261226-r1';

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
const {doc} = readJSON('tests/fixtures/population-context-CBI.json');
const NAMES = {TH: 'ประเทศไทย', CBI: 'ชลบุรี', 'CBI/D/2001': 'อำเภอเมืองชลบุรี'};
const nameOf = at => NAMES[at] || at;
const newest = at => doc.areas[at].find(p => p[0] === '2026-11');

test('the address of a selection and the URL of its file', () => {
  const m = realModel();
  const p = m.provinceByAbbr.get('CBI'), d = m.districtByCode.get('2001');
  assert.equal(trendAt(m, {province: -1, district: -1, unit: -1}), 'TH');
  assert.equal(trendAt(m, {province: p.index, district: -1, unit: -1}), 'CBI');
  assert.equal(trendAt(m, {province: p.index, district: d.index, unit: -1}), 'CBI/D/2001');
  assert.equal(trendAt(m, {province: p.index, district: d.index, unit: 0}), '', 'a local unit has no series');
  assert.equal(CONTEXT_BASE, '../administrativearea/data/trend/population-pack/');
  assert.equal(contextFile('TH'), '../administrativearea/data/trend/population-pack/TH.json');
  assert.equal(contextFile('CBI/D/2001'), '../administrativearea/data/trend/population-pack/CBI.json');
  assert.equal(contextDoc({schema: 'citymeter-trend-pack/1', area: 'CBI', measures: [MEASURE.id, 'population-age-0-14'], docs: {[MEASURE.id]: doc, 'population-age-0-14': {}}}), doc, 'its measure out of the pack (OD-T33 ข)');
  assert.equal(MEASURE.id, 'population');
  assert.ok(validTrend(doc));
  assert.equal(validTrend({...doc, measure: {...doc.measure, id: 'population-age-0-14'}}), false, 'another measure is refused');
});

test('the file’s November 2026 is this demo’s own ประชากร', () => {
  const m = realModel();
  const d = m.districtByCode.get('2001'), p = m.provinceByAbbr.get('CBI');
  assert.equal(newest('CBI/D/2001')[1], d.pop);
  assert.equal(newest('CBI')[1], p.pop);
  assert.equal(newest('TH')[1], m.country.pop);
  for (const at of ['TH', 'CBI', 'CBI/D/2001']) assert.equal(newest(at)[2], 'measured');
});

test('the block and the overview: the section under its heading, the source in the one foot line', () => {
  const html = trendBlocks(doc, 'CBI/D/2001', {nameOf});
  assert.match(text(html), /อำเภอเมืองชลบุรี · คนในทะเบียน: เฉลี่ย 12 เดือนล่าสุด/);
  assert.doesNotMatch(text(html), /undefined|NaN|null/);
  assert.equal(trendBlocks(doc, '', {nameOf}), '', 'no address, no section');
  assert.equal(trendBlocks(doc, 'KKN', {nameOf}), '', 'a place the file does not hold');
  assert.match(trendSource(doc), /^คนรายเดือน: ทะเบียนราษฎร \(CityMETER production\) ผ่าน CityMETER Administrative Area อ่าน /);
  const m = realModel();
  const ctx = {aha: null, summary: {count: 10, brands: 3}, ranking: [], metric: 'count', nouns: {child: 'อำเภอ'}, typeMix: [], brandMix: [],
    asOf: m.meta.asOf, apiTotal: m.meta.apiTotal};
  const withTrend = renderOverview({...ctx, trend: {html, source: trendSource(doc)}});
  assert.match(text(withTrend), /บริบทพื้นที่: คนรายเดือน/);
  assert.equal((withTrend.match(/class="hint panel-foot"/g) || []).length, 1, 'one foot line');
  assert.match(text(withTrend), /สาขาตามยอดใน CityMETER · คนรายเดือน: ทะเบียนราษฎร/);
  assert.ok(withTrend.indexOf('trend-section') < withTrend.indexOf('panel-foot'));
  const bare = renderOverview(ctx);
  assert.doesNotMatch(bare, /trend-section|คนรายเดือน/);
});
