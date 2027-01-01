/**
 * CityMETER · Grocery — application orchestration.
 *
 * One committed selection drives everything:
 *   filters  — search · brand · store type · format (js/model.js filterRows)
 *   sel      — {province, district, unit}: ประเทศไทย › จังหวัด › อำเภอ/เขต › อปท./ย่าน; sub, the open ตำบล/แขวง of a district (js/sublevel.js)
 *   panel    — overview (country/province/district) | sub | unit | venue | store, with a back stack
 *   metric   — count | capita (stores per 10,000 registered residents)
 *   focus    — auto (top-k children of the Aha), explicit (?areas=a,b,c) or none (?areas=all)
 *
 * Row scopes, named consistently:
 *   filtered  — all rows after the filters (the stores layer draws them all; non-focus = quiet)
 *   scopeRows — filtered rows inside the selected area (unit = source members)
 *   rows      — the focused part: scopeRows narrowed by the focus (pins, table, counters)
 *
 * The first Aha (owner choice 2026-10-22, "สาขากระจุกเทียบคน") is recomputed
 * at every level: the share of the area's stores held by its top children
 * against their share of residents (js/hierarchy.js buildAha).
 *
 * Map: generated paper basemap (map-style.js) on OpenFreeMap tiles; area
 * choropleth (area-layers.js) with the LDS count / density.capita families;
 * every store a WebGL dot (stores-layer.js), HTML pins with logos from zoom 14
 * (pins.js); two-tier city massing in 3D (massing.js); camera presets (camera.js).
 *
 * Venue level (release 0.2, owner instruction 2026-10-22 — "in the same form as
 * Luxury Brands"): สถานที่ is the fifth crumb and a level of its own on the map.
 * At an area level the reference buildings of the venues in focus are drawn as
 * อาคารของสถานที่ and open the venue; at venue level (a venue, or a store whose
 * branch name names one) the two-point camera `eye` (มุมสถาปนิก, pitch 75 /
 * FOV 24) is the default, the surroundings go quiet and see-through (massing
 * SCENE.eye) and the venue's buildings are drawn by the x-ray (venue-xray.js) so
 * they stay visible and clickable. Evidence rules: js/venue-level.js.
 *
 * URL state (own names, inside): search, brand, type, format, province, district, unit, areas, metric, view,
 * store, place, view3d, cam (cam=model turns the two-point view off) — written in the shared grammar
 * d · at · e · m · f.* · focus · view · v3d · cam by citymeter-shell (js/shell/url.js), one browser history entry
 * per level (the back button goes up a level), restored on load. Core data first; the map (MapLibre from a CDN), province geometry,
 * building joins and store details are independent and retryable.
 */
import {buildModel, filterRows, hasPoint, unitName, districtNoun, unitNoun, perCapita, brandCount, withNoun} from './model.js?v=20270101-r1';
import {NO_SELECTION, normalizeSelection, levelOf, parentSelection, areaRows, childrenOf, summarizeChildren, rankChildren, buildAha, levelNouns, areaKey, CHILD_LEVEL} from './hierarchy.js?v=20270101-r1';
import {buildScale, classify, formatMetric, METRICS} from './scales.js?v=20270101-r1';
import {rampHTML} from './ramp-legend.js?v=20270101-r1';
import {renderInsightChart} from './charts.js?v=20270101-r1';
import {loadMapLibrary} from './vendors.js?v=20270101-r1';
import {installStorePins, LOGO_MIN_ZOOM, MAX_PINS} from './pins.js?v=20270101-r1';
import {installStoresLayer, STORE_LAYERS} from './stores-layer.js?v=20270101-r1';
import {installAreaLayers, installAreaLabels, FILL_MAX_ZOOM, LABEL_MAX_ZOOM, bboxOfFeature, firstLineLayerId} from './area-layers.js?v=20270101-r1';
import {configureBrandLogos, brandLogoMarkup} from './brand-logos.js?v=20270101-r1';
import {configureVenueLogos} from './venue-logos.js?v=20270101-r1';
import {typeMix, brandMix, buildUnitProfile, buildVenueProfile, buildStoreDetail} from './profile-model.js?v=20270101-r1';
import {renderOverview, renderUnit, renderVenue, renderStore, renderFilterChips, link, esc, num} from './panel.js?v=20270101-r1';
import {buildMapStyle, basemapPalette, TILEJSON_URL, MASSING_BEFORE} from './map-style.js?v=20270101-r1';
import {installMassing, outerRings} from './massing.js?v=20270101-r1';
import {presetFor, applyPreset, fitPitched, framePoint} from './camera.js?v=20270101-r1';
import {buildBreadcrumb, renderBreadcrumb, breadcrumbText, DATASET} from './breadcrumb.js?v=20270101-r1';
import {createCodec, createNavigator, parseTime} from './shell/url.js';
import {createSubLevel, districtOfCode, provinceOfCode, fitArea} from './sublevel.js';
import {openParts, allParts} from './shell/parts.js';
import {buildOutletModel, buildSubProfile, levelClasses} from './outlet-level.js';
import {trendAt} from './trend-view.js?v=20270101-r1';
import {contextSection, contextFile, contextDoc, validContext, viewFor} from './context-trends.js';
import {LANG} from './shell/i18n.js';
import {guardRetainedTiles, mapBudget, budgetPixelRatio, reloadOnContextLoss, mapTrouble} from './shell/maplibre-guard.js';
import {pageTitle} from './shell/title.js';
import {installFinder} from './shell/finder.js';
import {subjectHead} from './shell/subject.js';
import {zoneOpen, watchZone} from './shell/zones.js';
import {installLitPlaces} from './shell/lit-places.js';
import * as FIND from './find.js';
import {fetchJSON, ensureProvinceGeo, provinceGeoNow, loadProvinceDetail} from './geo-store.js?v=20270101-r1';
import {createSpatialStore, selectSpatialBuildings, buildingFact, referenceBuildingFact} from './spatial-store.js?v=20270101-r1';
import {installSpatialBuildings, BUILDING_LAYERS} from './spatial-layer.js?v=20270101-r1';
import {installVenueXray} from './venue-xray.js?v=20270101-r1';
import {isVenueLevel, areaVenueBuildings, tagVenueFeatures, buildingKinds, venueHostFeatures, venueTargets, xrayFeatures, venueFramePoints, buildingClickTarget, EVIDENCE} from './venue-level.js?v=20270101-r1';
import {installSiteCampus, installPlaceBuildings, buildingWords, CAMPUS_LAYER} from './shell/venue-campus.js';
import {createMarket} from './shell/market.js';
import {pageFreshness} from './shell/fresh-line.js';
import {LOOK} from './look.js';

const freshness = pageFreshness();        // which source waits for its next round (data/freshness.json)
freshness.ready.then(() => { if (state.aha) renderMapAha(); });

const $ = id => document.getElementById(id);
const FIELDS = ['search', 'brand', 'type', 'format'];
/** The brand whose filter is on, as its option names it; '' when none is. */
const brandOn = () => ($('brand').value ? $('brand').selectedOptions[0].textContent.replace(/ \([\d,]+\)$/, '').trim() : '');
const THAILAND = [97.34, 5.61, 105.64, 20.46];
const BANGKOK = [100.33, 13.49, 100.94, 13.96];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobilePortrait = () => matchMedia('(max-width: 760px) and (orientation: portrait)').matches;
const animate = () => !reduced();
const announce = text => { $('announcement').textContent = text; };
const theme = () => document.documentElement.dataset.theme;

const state = {
  model: null, provinceGeo: null,
  filters: {search: '', brand: '', type: '', format: ''}, filtered: [], filterKey: null,
  // The open subdistrict (a code; '' without one) and the subdistricts of the open district (js/sublevel.js).
  sub: '', subLevel: null,
  sel: {...NO_SELECTION}, metric: 'count',
  focusKeys: [], autoFocus: true, focus: {level: 'all', ids: []},
  panel: {mode: 'overview', id: ''}, history: [],
  scopeRows: [], rows: [], aha: null, compare: null,
  view: 'ranking', page: 0, view3d: true, showAreas: true,
  map: null, loaded: false, mapTheme: '', tileTemplate: '', initialCameraDone: false, skipInitialSelectionFit: false, lastPreset: '',
  twoPoint: true, venueHosts: [], framed: null, shaper: null, shapedAt: null,
  pins: null, stores: null, areas: null, labels: null, massing: null, joinedBuildings: null, xray: null, popup: null,
  storeDetail: null,
  spatial: {key: '', loading: false, summary: null},
  // Area trends are loaded once per relative file, as each view is shown.
  context: {docs: new Map(), loading: new Set(), failed: new Set(), view: 'births-deaths', chip: ''},
  t: '', // The period the address names (Christian era).
};
const spatialData = createSpatialStore();
let spatialRequest = 0;

/** A deliberate selection may fit once after its geometry becomes available. */
export function createDeferredSelectionFit({currentKey, canFit, fit}) {
  let pending = '';
  return {
    arm(key) { pending = key || ''; },
    cancel() { pending = ''; },
    reconcile() { if (pending && pending !== currentKey()) pending = ''; },
    run(resolvedKey, options) {
      if (!pending || resolvedKey !== pending) return false;
      if (pending !== currentKey()) { pending = ''; return false; }
      if (!canFit()) return false;
      pending = '';
      fit(options);
      return true;
    },
  };
}

const deferredSelectionFit = createDeferredSelectionFit({
  currentKey: () => spatialSelectionKey(),
  canFit: () => state.loaded && !state.spatial.loading && Boolean(state.spatial.summary?.collection.features.length),
  fit: options => fitCurrent(options),
});
function cancelPendingSelectionFit() { deferredSelectionFit.cancel(); state.pendingFit = false; state.skipInitialSelectionFit = true; }
function armSelectionFit() { state.skipInitialSelectionFit = false; deferredSelectionFit.arm(spatialSelectionKey()); }

/* ---------- small helpers ---------- */
const M = () => state.model;
const level = () => levelOf(state.sel);
const province = () => (state.sel.province >= 0 ? M().provinces[state.sel.province] : null);
const districtLabel = d => `${districtNoun(M().provinces[d.p])}${d.name}`;
const unitLabel = u => unitName(u);
const rowByKey = key => M().rowByKey.get(key) || null;
const venueByIndex = i => (Number.isInteger(i) && i >= 0 ? M().venues[i] : null);
const bottomSpace = () => $('insights').getBoundingClientRect().height + 12;
const sheetOffset = () => (mobilePortrait() ? [0, -Math.round(window.innerHeight * 0.2)] : [0, 0]);
const focusMode = () => (state.focusKeys.length ? 'explicit' : state.autoFocus ? 'auto' : 'none');
const compareSelection = () => (level() === 'unit' ? parentSelection(state.sel) : state.sel);
const placeOf = r => [...r.u.map(i => unitLabel(M().units[i])), districtLabel(M().districts[r.d]), M().provinces[r.p].name].join(' · ');
// While the mobile sheet covers the map the venue view waits (plan); closing the sheet re-frames it (closeMobilePanel → fitCurrent).
const sheetOpen = () => mobilePortrait() && $('panel').classList.contains('is-open');
/** Venue level: a venue panel, or a store whose branch name names a venue (the crumbs end at that venue). */
const venueLevel = () => isVenueLevel(state.panel, currentVenue());
/** The open store, when it has a point. */
const openStore = () => { const r = state.panel.mode === 'store' ? rowByKey(state.panel.id) : null; return r && hasPoint(r) ? r : null; };
/** What the eye-angle camera looks at: a venue, or an open store, in a venue or on its own. */
const placeOpen = () => venueLevel() || Boolean(openStore());
const cameraPreset = () => presetFor({view3d: state.view3d, mode: state.panel.mode === 'overview' ? 'overview' : 'detail', twoPoint: state.twoPoint && placeOpen() && !sheetOpen()});

/* ---------- URL ---------- */
/* ---------- address (citymeter-shell, js/shell/url.js) ---------- */
// The page keeps its own parameter names inside (saveURL / restoreFromURL); the shell writes them in the shared
// grammar d · at · e · m · f.* · focus · view · v3d · cam, and opening an area, a store or a venue adds one browser
// history entry, so the back button goes up a level. `at` is the deepest level only: a province (CBI), a district
// (CBI/D/2001), a local unit (CBI/M/03200701) or a Bangkok locale (BKK/L/<uuid>); the parents come back from the
// model. Old links (?province=&district=&unit=, ?store=, ?place=, ?metric= …) still open and are rewritten. The `e`
// kinds are provisional until the dataset registry declares them: `store` and `venue` (this dataset's venue ids, GV-).
const nav = createNavigator(createCodec({
  dataset: 'grocery', levels: ['P', 'D', 'S', 'M', 'L'], place: {province: 'province', D: 'district', S: 'sub', M: 'unit', L: 'unit'},
  items: {store: 'store', place: 'venue'}, filters: FIELDS,
  rename: {metric: 'm', areas: 'focus', view: 'view', view3d: 'v3d', cam: 'cam'},
  provinceOf: (code, kind) => {
    const m = state.model;
    if (kind === 'S') return provinceOfCode(code);
    if (!m) return '';
    if (kind === 'D') { const d = m.districtByCode.get(code); return d ? m.provinces[d.p].abbr : ''; }
    if (kind === 'M' || kind === 'L') { const u = m.unitByKey.get(code); return u && u.kind === kind ? m.provinces[u.p].abbr : ''; }
    return '';
  },
}), {onPop: restoreFromHistory});
function saveURL() {
  const p = new URLSearchParams(), f = state.filters, m = M();
  for (const k of FIELDS) if (f[k]) p.set(k, f[k]);
  // Only the deepest level goes in the address (`at` is one production path); restoreFromURL rebuilds the parents.
  if (state.sub) p.set('sub', state.sub);
  else if (state.sel.unit >= 0) p.set('unit', m.units[state.sel.unit].key);
  else if (state.sel.district >= 0) p.set('district', m.districts[state.sel.district].code);
  else if (state.sel.province >= 0) p.set('province', m.provinces[state.sel.province].abbr);
  if (state.focusKeys.length) p.set('areas', state.focusKeys.join(','));
  else if (!state.autoFocus) p.set('areas', 'all');
  if (state.metric !== 'count') p.set('metric', state.metric);
  if (state.t) p.set('t', state.t);
  if (state.view !== 'ranking') p.set('view', state.view);
  if (state.panel.mode === 'store') p.set('store', state.panel.id);
  if (state.panel.mode === 'venue') p.set('place', m.venues[state.panel.id]?.id || '');
  if (!state.view3d) p.set('view3d', '0');
  if (!state.twoPoint) p.set('cam', 'model');
  nav.commit(p, {replace: Boolean(state.fell)});
  state.fell = false;
}

function restoreFromURL() {
  const p = nav.read(), m = M();
  for (const k of FIELDS) if (p.has(k)) state.filters[k] = p.get(k) || '';
  if (state.filters.brand && !m.brandById.has(state.filters.brand)) state.filters.brand = '';
  if (state.filters.type && !m.typeById.has(state.filters.type)) state.filters.type = '';
  if (state.filters.format && !m.formatOptionById?.has(state.filters.format)) state.filters.format = '';
  let sel = {...NO_SELECTION};
  const prov = m.provinceByAbbr.get((p.get('province') || '').toUpperCase()) || m.provinceByCode.get(p.get('province') || '');
  if (prov) sel.province = prov.index;
  const dist = m.districtByCode.get(p.get('district') || '');
  if (dist) sel.district = dist.index;
  const unit = m.unitByKey.get(p.get('unit') || '');
  if (unit) sel.unit = unit.index;
  // A subdistrict names its district by its code; whether there is one is known once the outlines are read (openLevel).
  const code = p.get('sub') || '', over = /^\d{6}$/.test(code) ? m.districtByCode.get(districtOfCode(code)) : null;
  if (over) sel = {...NO_SELECTION, district: over.index};
  state.sub = over ? code : '';
  state.sel = normalizeSelection(m, sel);
  state.metric = p.get('metric') === 'capita' ? 'capita' : 'count';
  state.t = p.get('t') && parseTime(p.get('t')) ? p.get('t') : '';
  if (['ranking', 'mix', 'brands'].includes(p.get('view'))) state.view = p.get('view');
  const areas = p.get('areas') || '';
  if (areas === 'all') { state.autoFocus = false; state.focusKeys = []; }
  else state.focusKeys = [...new Set(areas.split(',').filter(Boolean))].slice(0, 3);
  state.view3d = p.get('view3d') !== '0';
  state.twoPoint = p.get('cam') !== 'model'; // the venue-level two-point view is on by default (as in Luxury Brands)
  const store = rowByKey(p.get('store') || '');
  if (store) { state.panel = {mode: 'store', id: store.key}; state.sel = storeSelection(store); state.sub = ''; }
  else if (p.get('place')) {
    const v = m.venues.find(x => x.id === p.get('place'));
    if (v) {
      state.panel = {mode: 'venue', id: v.index};
      const members = filterRows(m.rows, state.filters).filter(r => r.v === v.index);
      const first = members.find(hasPoint) || members[0];
      if (first) { state.sel = storeSelection(first); state.sub = ''; }
    }
  } else if (state.sub) state.panel = {mode: 'sub', id: state.sub};
  else if (state.sel.unit >= 0) state.panel = {mode: 'unit', id: state.sel.unit};
  for (const k of FIELDS) $(k).value = state.filters[k];
}

/* ---------- theme ---------- */
function applyTheme() {
  const value = $('theme').value;
  const next = value === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : value;
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('citymeter-grocery-theme', value); } catch {}
  if (state.map && next !== state.mapTheme) {
    cancelPendingSelectionFit();
    state.loaded = false;
    state.stores?.dispose(); state.stores = null;
    subs.dispose();
    state.areas?.dispose(); state.areas = null;
    state.massing?.dispose(); state.massing = null;
    state.joinedBuildings?.dispose(); state.joinedBuildings = null;
    state.xray?.dispose(); state.xray = null;
    state.campus?.dispose(); state.campus = null;
    state.placeBuildings?.dispose(); state.placeBuildings = null;
    state.mapTheme = next;
    state.map.setStyle(buildMapStyle(next), {diff: false});
  }
  if (state.model) drawChart();
}

/* ---------- อำเภอ/เขต → ตำบล/แขวง (js/sublevel.js, js/outlet-level.js, js/shell/subareas.js) ---------- */
const subs = createSubLevel({
  fetchJSON: outlineJSON, lang: LANG, dataset: DATASET, index: () => ({}), buildModel: buildOutletModel,
  pointOf: r => (hasPoint(r) ? [r.lon, r.lat] : null),
  opens: metric => metric === 'count',
  words: {
    count: {th: 'สาขา', en: ['outlet', 'outlets'], none: ['สาขา', 'outlets']},
  },
  onRead: onOutlines, onFail: (code, error) => { partial('subareas'); console.warn('Subdistrict outlines unavailable', code, error); onOutlines(code); },
});
/** The code of the open district; '' without one, and '' inside a local unit, which divides the province another way. */
const openDistrict = () => (state.sel.district >= 0 && state.sel.unit < 0 ? M().districts[state.sel.district].code : '');
/** The open subdistrict as an area of the level ({name, bbox, feature …}); null without one, or while the outlines are read. */
const openSub = () => (state.sub && state.subLevel?.index.byId.get(state.sub)) || null;
/**
 * A district is divided two ways: by its subdistricts, and by its local units. The map reads the subdistricts first; the
 * local units come when the reader asks for them (the finding's “โฟกัส”, “ดูทุก…”, an address with `focus`, an open unit).
 */
const bySub = () => Boolean(state.subLevel) && focusMode() === 'auto';
/** The names a subdistrict stands under, in both languages: its district and its province. */
const namesAbove = () => { const d = M().districts[state.sel.district], p = province(); return {district: {th: districtLabel(d), en: d.nameEn || d.name}, province: {th: p.name, en: p.nameEn || p.name}}; };
/**
 * The subdistricts of the open district under the filters (state.subLevel; null while the outlines of its province are
 * read). A code the outlines do not hold, outlines that did not arrive, or the figure per person (no people are known for
 * a subdistrict) opens the district instead, and the address is rewritten without a step of its own (state.fell).
 */
function openLevel() {
  const district = openDistrict();
  if (state.sub && districtOfCode(state.sub) !== district) state.sub = '';
  state.subLevel = subs.open(district, state.filtered, state.metric);
  if (state.sub && !subs.holds(state.sub, state.metric)) { state.sub = ''; state.fell = true; }
}
/** The outlines of a province arrived (or did not): the open district is read again; a subdistrict that waited for them is framed. */
function onOutlines(code) {
  if (!state.model || !onOutlines.ready || province()?.abbr !== code) return;
  update({fit: Boolean(state.sub) && !state.subLevel && state.panel.mode === 'sub'});
}
/** Open a subdistrict (a press on the map, a chip, the list, a crumb): a panel like a local unit's, and the district's camera one level down. */
function selectSub(code, opts) {
  const d = M().districtByCode.get(districtOfCode(code));
  if (d) selectArea({district: d.index, sub: code}, opts);
}
/** The subdistricts in the panel of the open district; the way to them under the figure per person, or while the map reads the local units. */
function subareasHTML() {
  const word = subs.wordOf(openDistrict());
  if (state.subLevel) return subs.listHtml(state.subLevel, {names: namesAbove()}) + (bySub() ? '' : `<p class="links"><button type="button" class="btn quiet" data-action="select-area" data-level="district" data-index="${state.sel.district}">ดู${word}บนแผนที่</button></p>`);
  return state.metric === 'capita' && word ? `<section class="panel-section"><p class="links"><button type="button" class="btn quiet" data-action="set-metric" data-value="count">ดูราย${word}ด้วยจำนวนสาขา</button></p></section>` : '';
}

/* ---------- selection ---------- */
/** The finest area of a store: its (first) unit, else its district. */
function storeSelection(r) {
  return normalizeSelection(M(), r.u.length ? {unit: r.u[0]} : {district: r.d});
}

function computeFocus() {
  const lvl = level(), m = M();
  if (state.panel.mode === 'venue') return {level: 'venue', ids: [state.panel.id]};
  if (lvl === 'unit') return {level: 'unit', ids: [state.sel.unit]};
  if (lvl === 'district' && bySub()) return {level: 'district', ids: [state.sel.district]};      // the map reads the subdistricts: every outlet of the district
  const childLevel = CHILD_LEVEL[lvl];
  const children = childrenOf(m, state.sel);
  if (state.focusKeys.length) {
    const ids = children.filter(c => state.focusKeys.includes(areaKey(c))).map(c => c.index);
    if (ids.length) return {level: childLevel, ids, mode: 'explicit'};
  }
  if (state.autoFocus && !zoneOpen() && state.aha?.top.length) return {level: childLevel, ids: state.aha.top.map(t => t.index), mode: 'auto'};
  // No focus: the whole current area carries detail.
  if (lvl === 'country') return {level: 'all', ids: []};
  if (lvl === 'province') return {level: 'province', ids: [state.sel.province]};
  return {level: 'district', ids: [state.sel.district]};
}

function rowInFocus(r, focus) {
  switch (focus.level) {
    case 'province': return focus.ids.includes(r.p);
    case 'district': return focus.ids.includes(r.d);
    case 'unit': return r.u.some(i => focus.ids.includes(i));
    case 'venue': return focus.ids.includes(r.v);
    case 'none': return false;
    default: return true;
  }
}

// ---- the register arrives in parts (js/shell/parts.js): the exact points of a province come when it is looked into ----
/** The provinces of some records, and of what stands round them. */
const partsOf = rows => [...rows.map(r => (r && r.p >= 0 ? M().provinces[r.p].abbr : '')), ...state.parts.near(rows.map(r => [r?.lon, r?.lat]))];
/** A place opens with its exact point, and those round it: their parts are read first. True while they are on their way. */
function waitFor(rows, again) {
  if (!state.parts || state.parts.whole || state.parts.has(partsOf(rows))) return false;
  $('panel').setAttribute('aria-busy', 'true');
  state.parts.need(partsOf(rows)).then(() => { $('panel').removeAttribute('aria-busy'); again(); });
  return true;
}
/** What the view looks into: the open province. The map asks for what it shows by itself (parts.follow). */
const lookInto = () => (!state.parts || state.parts.whole ? null : state.parts.need([province()?.abbr]));
const openRows = () => (state.panel.mode === 'store' ? [rowByKey(state.panel.id)].filter(Boolean) : []);
/** Parts of the snapshot have come: the same stores say their points exactly now; one the register moved keeps its newer place. */
function onParts([rows]) {
  for (const i of rows) {
    const [key, , , , , lon, lat] = state.raw.rows[i], r = M().rowByKey.get(key);
    if (!r) continue;
    if (!r.moved) { r.lon = lon; r.lat = lat; }
    if (r.sourceFacts) r.sourceFacts = Object.freeze({...r.sourceFacts, longitude: lon, latitude: lat});
  }
  drawAgain();
}
/** The same for the stores the register added. */
function onRegisterParts([rows]) {
  for (const i of rows) { const [key, , , , , lon, lat] = state.rawRegister.rows[i], r = M().rowByKey.get(key); if (r) { r.lon = lon; r.lat = lat; } }
  drawAgain();
}
function drawAgain() {
  if (!state.started || !state.loaded) return;
  updatePins();
  updateSpatialLayers();
}
/** The outlines of a province are read after its places are here in full, so its subdistricts are counted once and rightly. */
async function outlineJSON(resource, options) { await state.parts?.need([/([A-Z]{3})\.json$/.exec(resource)?.[1]]); return fetchJSON(resource, options); }
/** The longest the page waits, at its start, for the exact points of what it opens on. */
const PART_WAIT_MS = 2500;
const forParts = asked => Promise.race([asked, new Promise(resolve => setTimeout(resolve, PART_WAIT_MS))]);

function update({fit = false} = {}) {
  const m = M();
  const fkey = JSON.stringify(state.filters);
  if (fkey !== state.filterKey) { cancelPendingSelectionFit(); state.filtered = filterRows(m.rows, state.filters); state.filterKey = fkey; state.storesDirty = true; }
  state.sel = normalizeSelection(m, state.sel);
  // A focus key list only applies at the level it was chosen for.
  const children = childrenOf(m, state.sel);
  if (state.focusKeys.length && !state.focusKeys.every(k => children.some(c => areaKey(c) === k))) state.focusKeys = [];
  openLevel();
  state.scopeRows = areaRows(state.filtered, state.sel);
  if (openSub()) state.scopeRows = state.scopeRows.filter(r => subs.placeOf(r).code === state.sub);
  state.aha = level() === 'unit' ? null : buildAha(m, state.filtered, state.sel);
  state.focus = computeFocus();
  const inFocus = state.focus.level === 'all' ? null : r => rowInFocus(r, state.focus);
  state.rows = state.panel.mode === 'venue' ? state.filtered.filter(r => r.v === state.panel.id)
    : inFocus && level() !== 'unit' ? state.scopeRows.filter(inFocus) : state.scopeRows;
  state.page = 0;
  // Keep the panel honest: a store or venue that left the filtered scope falls back to the area.
  if (state.panel.mode === 'store' && !state.filtered.some(r => r.key === state.panel.id)) { state.panel = areaPanel(); state.history = []; }
  if (state.panel.mode === 'venue' && !state.filtered.some(r => r.v === state.panel.id)) { state.panel = areaPanel(); state.history = []; }
  if (state.panel.mode === 'unit' && state.sel.unit < 0) state.panel = {mode: 'overview', id: ''};
  if (state.panel.mode === 'overview' && state.sel.unit >= 0) state.panel = {mode: 'unit', id: state.sel.unit};
  if (state.panel.mode === 'unit') state.panel.id = state.sel.unit;
  if (state.panel.mode === 'sub' || (state.panel.mode === 'overview' && state.sub)) state.panel = areaPanel();

  $('result-count').textContent = num(state.rows.length);
  const active = FIELDS.filter(k => state.filters[k]).length;
  $('filter-count').textContent = active ? String(active) : '';
  $('filter-chips').innerHTML = renderFilterChips(state.filters, {brand: Object.fromEntries(m.brands.map(b => [b.id, b.name])), type: Object.fromEntries(m.types.map(t => [t.id, t.th])), format: Object.fromEntries(m.formatOptions.map(f => [f.id, f.name]))});
  syncAreaSelects();
  prepareSpatialSelection();
  deferredSelectionFit.reconcile();
  renderPanel();
  renderLegend();
  syncEyeToggle();
  if (state.loaded) {
    updateSpatialLayers();
    if (fit) fitCurrent();
    state.lastPreset = cameraPreset();
  }
  drawChart();
  renderTable();
  lookInto();
  saveURL();
  ensureGeometry();
  announce(`${breadcrumbText(currentCrumbs())}: ${num(state.scopeRows.length)} สาขา`);
}

/** The panel for the current area (used when a store/venue falls out of scope). */
function areaPanel() { return state.sub ? {mode: 'sub', id: state.sub} : state.sel.unit >= 0 ? {mode: 'unit', id: state.sel.unit} : {mode: 'overview', id: ''}; }

/* ---------- geometry on demand ---------- */
function ensureGeometry() {
  const p = province();
  if (!p || provinceGeoNow(p.code)) return;
  ensureProvinceGeo(p.code).then(() => {
    if (state.loaded) updateSpatialLayers();
    if (state.pendingFit) { state.pendingFit = false; fitCurrent(); }
  }).catch(e => { console.warn('Province geometry unavailable', e); $('map-status').textContent = 'โหลดขอบเขตอำเภอ/อปท. ไม่สำเร็จ'; });
}

/* ---------- breadcrumb ---------- */
function currentVenue() {
  if (state.panel.mode === 'venue') return venueByIndex(state.panel.id);
  if (state.panel.mode === 'store') { const r = rowByKey(state.panel.id); return r && r.v >= 0 ? venueByIndex(r.v) : null; }
  return null;
}
function currentCrumbs() { return buildBreadcrumb(M(), state.sel, currentVenue(), subs.crumb(state.sub)); }
function renderCrumbs() {
  const crumbs = currentCrumbs();
  $('crumbs').innerHTML = renderBreadcrumb(crumbs);
  // Tab title: what the view shows, then the product, ≤ 60 characters (LDS FAVICON-01, js/shell/title.js).
  const r = state.panel.mode === 'store' ? rowByKey(state.panel.id) : null;
  const place = crumbs[crumbs.length - 1].label;
  document.title = pageTitle(r ? `${r.brand || ''} ${r.name || ''}`.trim() || place : `${brandOn() || 'สาขา'} ${place}`);
  return crumbs;
}

/* ---------- panel ---------- */
function areaSummary(sel = state.sel) {
  const m = M(), lvl = levelOf(sel);
  const area = lvl === 'unit' ? m.units[sel.unit] : lvl === 'district' ? m.districts[sel.district] : lvl === 'province' ? m.provinces[sel.province] : m.country;
  const rows = areaRows(state.filtered, sel);
  const pop = Number.isFinite(area.pop) && area.pop > 0 ? area.pop : null;
  return {count: rows.length, brands: brandCount(rows), pop, perCapita: perCapita(rows.length, pop),
    areaName: lvl === 'country' ? 'ประเทศไทย' : lvl === 'district' ? districtLabel(area) : lvl === 'unit' ? unitLabel(area) : area.name};
}

/** Children of the compared area with their 41-sample colours and focus flags (map, labels, panel ranking). */
function comparisonModel() {
  const m = M(), cmpSel = compareSelection();
  const summary = summarizeChildren(m, state.filtered, cmpSel);
  const value = c => (state.metric === 'capita' ? c.perCapita : c.count);
  const classes = buildScale(summary.map(value), {metric: state.metric});
  const childLevel = CHILD_LEVEL[levelOf(cmpSel)];
  // A venue or store sits inside one unit: that unit is the area in focus on the map.
  const focusIds = new Set(state.focus.level === childLevel ? state.focus.ids : (childLevel === 'unit' && state.sel.unit >= 0 ? [state.sel.unit] : []));
  const anyFocus = focusIds.size > 0;
  const everyArea = state.focus.mode !== 'explicit' && state.sel.unit < 0;
  const ranked = rankChildren(summary, state.metric);
  const rank = new Map(ranked.map((c, i) => [c.index, i + 1]));
  const items = summary.map(c => {
    const cls = classify(value(c), classes);
    const focused = !anyFocus || focusIds.has(c.index);
    const coloured = focused || everyArea;      // the areas a page picks itself get a strong outline, never the only colour
    return {...c, cls, fill: cls.fill, state: cls.state, rank: rank.get(c.index), focused, coloured, quiet: !focused, selected: c.level === 'unit' && c.index === state.sel.unit};
  });
  const byIndex = new Map(items.map(i => [i.index, i]));
  return {cmpSel, childLevel, classes, items, ranked: ranked.map(c => byIndex.get(c.index)), anyFocus};
}

function contextName(at) {
  if (at === 'TH') return LANG === 'en' ? 'Thailand' : 'ประเทศไทย';
  const [code, , district] = at.split('/');
  if (district) {
    const area = M().districtByCode.get(district);
    return (LANG === 'en' ? area?.nameEn || area?.name : area && districtLabel(area)) || district;
  }
  const province = M().provinceByAbbr.get(code);
  return (LANG === 'en' ? province?.nameEn || province?.name : province?.name) || code;
}

function contextHTML(at) {
  const c = state.context;
  const selected = viewFor(at, c.view);
  loadContext(selected.id, contextFile(selected.id, at));
  return contextSection(c.docs, at, {
    view: c.view, chip: c.chip, t: selected.id === 'population' ? state.t : '', nameOf: contextName, lang: LANG, pending: c.loading, failed: c.failed,
    heading: title => `<div class="section-heading"><h3>${esc(title)}</h3></div>`,
  });
}

function loadContext(view, file) {
  const c = state.context;
  if (c.docs.has(file) || c.loading.has(file) || c.failed.has(file)) return;
  c.loading.add(file);
  fetchJSON(file, {timeout: 90000})
    .then(json => {
      const doc = contextDoc(view, json);
      if (!validContext(view, doc)) throw new Error(`Invalid trend file ${file}`);
      c.docs.set(file, doc);
    })
    .catch(error => {
      c.failed.add(file);
      if (error.status === 404) return;
      if (view === 'population') partial('trend');
      console.warn('Area trend unavailable', error);
    })
    .finally(() => { c.loading.delete(file); if (state.model) renderPanel(); });
}

// Reading the market (shared shell, js/shell/market.js): the area on screen, or the whole country without one, or the store that is open.
const market = createMarket({fetchJSON, dataset: 'grocery'});
/** A municipality or a locale has no pack: the district that holds it is read. The brands are counted over every store there, whatever the filters say. */
function marketView() {
  if (state.panel.mode === 'sub') return {code: `${provinceOfCode(state.sub)}/S/${state.sub}`};
  const {mode, id} = state.panel, m = M(), r = mode === 'store' && rowByKey(id);
  if (r) return hasPoint(r) ? {lon: r.lon, lat: r.lat, province: m.provinces[r.p]?.abbr || '', district: m.districts[r.d]?.code || ''} : {code: trendAt(m, {province: r.p, district: r.d, unit: -1})};
  if (mode === 'venue') return null;
  const sel = {...state.sel, unit: -1};
  return {code: trendAt(m, sel), own: {listed: true, brands: brandMix(m, areaRows(m.rows, sel)).map(b => [b.brand.name, b.count])}};
}

function renderPanel() {
  const view = $('panel-view'), m = M(), mode = state.panel.mode;
  const focusedContext = document.activeElement?.closest('#ctx-trend [data-context-view], #ctx-trend [data-trend-chip]');
  renderCrumbs();
  state.compare = comparisonModel();
  let html = '';
  if (mode === 'unit') {
    const p = buildUnitProfile(m, state.filtered, state.panel.id);
    if (p) { p.districtLabel = districtLabel(p.district); html = renderUnit(p); }
  } else if (mode === 'sub') {
    // A panel like a local unit's over the outlets of one subdistrict (js/sublevel.js#subView says what differs).
    html = openSub() ? renderUnit({...buildSubProfile(m, state.subLevel, state.sub, state.scopeRows), districtLabel: districtLabel(m.districts[state.sel.district]), sub: subs.view(state.subLevel, state.sub, {names: namesAbove()})}) : subs.waitingHtml(openDistrict());
  } else if (mode === 'venue') {
    const v = buildVenueProfile(m, state.filtered, state.panel.id);
    if (v) { v.districtLabel = districtLabel(v.district); v.unitLabel = v.unit ? unitLabel(v.unit) : ''; html = renderVenue(v, {building: loneFact() || buildingFact(state.spatial.summary, state.spatial.loading), buildingReference: referenceBuildingFact(state.spatial.summary)}); }
  } else if (mode === 'store') {
    const r = rowByKey(state.panel.id);
    const d = buildStoreDetail(m, r, state.filtered);
    if (d) {
      const detail = r.localDetail ? {key: r.key, value: r.localDetail} : state.storeDetail?.key === r.key ? state.storeDetail : null;
      html = renderStore(d, {detail: detail?.value, detailError: detail?.error, building: loneFact() || buildingFact(state.spatial.summary, state.spatial.loading), buildingReference: referenceBuildingFact(state.spatial.summary), districtLabel: districtLabel(d.district), unitLabel, placeOf});
      if (!detail) loadStoreDetail(r);
    }
  }
  if (!html) {
    const nouns = levelNouns(m, state.sel);
    const summary = areaSummary();
    const focusRows = state.rows;
    const focusNames = state.focus.mode === 'explicit' ? state.compare.items.filter(i => state.focus.ids.includes(i.index)).map(i => ({area: i.area, name: i.name})) : [];
    html = brandTop() + renderOverview({
      subareas: subareasHTML(), aha: state.aha, focusMode: bySub() ? 'none' : focusMode(), focusNames, metric: state.metric,
      summary: {...summary, focusCount: focusRows.length, focusBrands: brandCount(focusRows)},
      ranking: state.compare.ranked, nouns: {...nouns, childPictogram: {province: 'province', district: 'district', unit: 'area'}[state.compare.childLevel] || 'area'},
      typeMix: typeMix(m, state.scopeRows), brandMix: brandMix(m, state.scopeRows), asOf: m.meta?.asOf || '', apiTotal: m.meta?.apiTotal || m.rows.length,
      refreshCheckedOn: m.meta?.retailRefreshCheckedOn, sourcePointRows: m.meta?.sourcePointRows, supplementalPointRows: m.meta?.supplementalPointRows, register: m.meta?.registerReadOn ? {readOn: m.meta.registerReadOn, rows: m.meta.registerRows, snapshot: m.meta.snapshotRows, closed: m.meta.closedStores, checkedOn: m.meta.checkedOn} : null,
    });
    renderMapAha();
  } else {
    $('map-aha').hidden = true;
  }
  const at = mode === 'overview' ? trendAt(m, state.sel) : '';
  if (at) html += contextHTML(at);
  view.innerHTML = html;
  market.mount(view, marketView());
  // The panel is rebuilt when an optional file arrives. Keep the active trend control focused.
  if (focusedContext) {
    const {contextView, trendChip} = focusedContext.dataset;
    const selector = contextView ? `[data-context-view="${CSS.escape(contextView)}"]` : `[data-trend-chip="${CSS.escape(trendChip)}"]`;
    view.querySelector(`#ctx-trend ${selector}`)?.focus({preventScroll: true});
  }
  view.dataset.mode = mode;
  const key = `${mode}:${state.panel.id}:${state.sel.province}:${state.sel.district}:${state.sel.unit}`;
  if (key !== renderPanel.lastKey) $('panel').scrollTop = 0;
  renderPanel.lastKey = key;
}

function spatialSelectionRows() {
  if (state.panel.mode === 'store') { const r = rowByKey(state.panel.id); return r ? [r] : []; }
  if (state.panel.mode === 'venue') return state.filtered.filter(r => r.v === state.panel.id);
  return [];
}

function spatialSelectionKey(rows = spatialSelectionRows()) {
  return rows.length ? `${state.panel.mode}:${state.panel.id}:${rows.map(r => r.key).join(',')}` : '';
}

/** Province snapshots never change selection, point coordinates or counters. */
function prepareSpatialSelection({retry = false} = {}) {
  const rows = spatialSelectionRows();
  const codes = [...new Set(rows.map(r => M().provinces[r.p].code))];
  const key = spatialSelectionKey(rows);
  if (!retry && key === state.spatial.key) return;
  const request = ++spatialRequest;
  if (!key) { state.spatial = {key, loading: false, summary: null}; return; }
  const ready = codes.every(code => spatialData.peek(code)) && spatialData.peekReferences();
  state.spatial = {key, loading: !ready, summary: selectSpatialBuildings(M(), rows, spatialData.peek, spatialData.peekReferences())};
  if (ready) return;
  Promise.allSettled([...codes.map(code => spatialData.ensure(code)), spatialData.ensureReferences()]).then(() => {
    if (request !== spatialRequest || state.spatial.key !== key) return;
    state.spatial = {key, loading: false, summary: selectSpatialBuildings(M(), rows, spatialData.peek, spatialData.peekReferences())};
    renderPanel();
    if (state.loaded) updateSpatialLayers();
    if (state.spatial.summary.collection.features.length) deferredSelectionFit.run(key);
    else deferredSelectionFit.cancel();
  });
}

function loadStoreDetail(r) {
  if (r.localDetail) {
    state.storeDetail = {key: r.key, value: r.localDetail};
    return;
  }
  const code = M().provinces[r.p].code;
  loadProvinceDetail(code).then(map => {
    state.storeDetail = {key: r.key, value: map.get(r.key) || {address: ''}};
  }).catch(e => { console.warn('Store detail unavailable', e); state.storeDetail = {key: r.key, error: true}; })
    .finally(() => { if (state.panel.mode === 'store' && state.panel.id === r.key) renderPanel(); });
}

/** The brand the filters leave: its name, or ''. */
const brandInView = () => (state.filters.brand && M().brandById.get(state.filters.brand)?.name) || '';
/** The brand a view is about, above its finding (js/shell/subject.js). */
function brandTop() {
  const name = brandInView(), n = state.scopeRows.length;
  return name ? subjectHead({kind: ['แบรนด์', 'Brand'], name, mark: brandLogoMarkup(name, {className: 'head-logo', decorative: false}), line: [`${num(n)} สาขาในพื้นที่นี้`, `${num(n)} branches in this area`]}) : '';
}

function renderMapAha() {
  const el = $('map-aha'), a = state.aha;
  if (!a || !a.top.length) { el.hidden = true; return; }
  const mode = bySub() ? 'none' : focusMode();
  el.hidden = $('panel').classList.contains('is-open');
  const crumb = `<p class="map-aha-crumb${brandInView() ? ' is-subject' : ''}">${brandInView() ? `${esc(brandInView())} · ` : ''}${esc(breadcrumbText(currentCrumbs()))}</p>`;
  const childThis = `${a.nouns.child}${a.nouns.child.endsWith('.') ? ' ' : ''}นี้`;
  const compare = a.popShare == null || !freshness.usable('area-people') ? '' : ` · มีคน${a.comparison === 'less' ? 'แค่' : ''} ${Math.round(a.popShare)}%`;
  el.innerHTML = mode === 'explicit'
    ? `<div>${crumb}<h2>กำลังสำรวจ ${num(state.focus.ids.length)} ${esc(a.nouns.child)}</h2><p>${num(state.rows.length)} สาขา</p></div><button type="button" class="btn" data-action="clear-focus">${esc(withNoun('ดูทุก', a.nouns.child))}</button>`
    : `<div>${crumb}<h2>${num(Math.round(a.share))}% ของสาขาอยู่ใน${a.top.length > 1 ? ` ${num(a.top.length)} ` : ''}${esc(childThis)}</h2><p>${a.top.map(t => esc(t.name)).join(' · ')}${esc(compare)}</p></div>${mode === 'auto'
      ? `<button type="button" class="btn" data-action="clear-focus">${esc(withNoun('ดูทุก', a.nouns.child))}</button>`
      : `<button type="button" class="btn primary" data-action="explore-top">โฟกัส</button>`}`;
}

/* ---------- navigation ---------- */
function pushHistory() { state.history.push({panel: {...state.panel}, sel: {...state.sel}, sub: state.sub, focusKeys: [...state.focusKeys], autoFocus: state.autoFocus}); if (state.history.length > 30) state.history.shift(); }

function goBack() {
  cancelPendingSelectionFit();
  // Every level change is a browser history entry (citymeter-shell): go up the way the browser's button does.
  if (nav.canGoBack()) { nav.back(); return; }
  const previous = state.history.pop();
  if (!previous) { selectArea(state.sub ? state.sel : parentSelection(state.sel), {push: false}); return; }
  state.panel = previous.panel; state.sel = previous.sel; state.sub = previous.sub || ''; state.focusKeys = previous.focusKeys; state.autoFocus = previous.autoFocus;
  state.popup?.remove(); state.popup = null;
  update({fit: true});
}

/** Drill to an area selection (country/province/district/unit). */
function selectArea(sel, {push = true, fromMap = false} = {}) {
  cancelPendingSelectionFit();
  const next = normalizeSelection(M(), sel);
  if (push) pushHistory();
  state.sel = next;
  state.sub = sel.sub || '';
  state.focusKeys = [];
  state.autoFocus = true;
  state.panel = areaPanel();
  state.popup?.remove(); state.popup = null;
  update({fit: true});
  if (!fromMap && (next.unit >= 0 || state.sub)) openMobilePanel();
  const crumbs = currentCrumbs();
  announce(`${breadcrumbText(crumbs)}: ${num(state.scopeRows.length)} สาขา`);
}

function selectAreaByLevel(lvl, index, opts) {
  if (lvl === 'province') selectArea({province: index}, opts);
  else if (lvl === 'district') selectArea({district: index}, opts);
  else if (lvl === 'unit') selectArea({unit: index}, opts);
}

function selectStore(key, {fly = true, showPopup = false, fromPin = false} = {}) {
  const r = rowByKey(key);
  if (!r) return;
  if (waitFor([r], () => selectStore(key, {fly, showPopup, fromPin}))) return;
  cancelPendingSelectionFit();
  if (!(state.panel.mode === 'store' && state.panel.id === key)) pushHistory();
  state.panel = {mode: 'store', id: key};
  state.sel = storeSelection(r);
  state.sub = '';
  state.focusKeys = [];
  update();
  const wantsFit = fly || cameraPreset() !== state.lastPreset;
  if (wantsFit) armSelectionFit();
  if (hasPoint(r) && state.loaded) {
    if (wantsFit && !deferredSelectionFit.run(spatialSelectionKey())) fitCurrent();
    state.lastPreset = cameraPreset();
    state.popup?.remove(); state.popup = null;
    if (showPopup && !mobilePortrait()) {
      const wrap = document.createElement('div'), h = document.createElement('h3'), p = document.createElement('p');
      wrap.innerHTML = brandLogoMarkup(r.brand, {className: 'popup-logo', formatLogoKey: r.formatLogoKey});
      h.textContent = r.brand;
      p.textContent = r.name;
      wrap.append(h, p);
      state.popup = new maplibregl.Popup({maxWidth: '280px', offset: 14, closeButton: true}).setLngLat([r.lon, r.lat]).setDOMContent(wrap).addTo(state.map);
    }
  } else if (state.loaded) {
    state.popup?.remove(); state.popup = null;
    if (wantsFit) fitCurrent();
    state.lastPreset = cameraPreset();
  }
  if (!fromPin || mobilePortrait()) openMobilePanel();
  announce(`เลือก ${r.brand} ${r.name}`);
}

function selectVenue(index) {
  const v = venueByIndex(index);
  if (!v) return;
  const members = state.filtered.filter(r => r.v === index);
  if (!members.length) return;
  cancelPendingSelectionFit();
  pushHistory();
  state.panel = {mode: 'venue', id: index};
  const first = members.find(hasPoint) || members[0];
  state.sel = storeSelection(first);
  state.sub = '';
  update();
  armSelectionFit();
  if (state.loaded && hasPoint(first) && !deferredSelectionFit.run(spatialSelectionKey())) fitCurrent();
  openMobilePanel();
}

/** The finding's “โฟกัส”: in a district it is about the local units, so the map turns to them. */
function exploreTop() { state.focusKeys = level() === 'district' && state.subLevel ? (state.aha?.top || []).map(t => areaKey(t.area)) : []; state.autoFocus = true; update({fit: true}); closeMobilePanel(); }
function clearFocus() { state.autoFocus = false; state.focusKeys = []; update({fit: true}); }

function clearFilter(key) {
  if (key === 'all') { for (const k of FIELDS) { state.filters[k] = ''; $(k).value = ''; } }
  else { state.filters[key] = ''; $(key).value = ''; }
  if (state.panel.mode === 'store' || state.panel.mode === 'venue') state.panel = areaPanel();
  update({fit: false});
}

function setFilter(key, value) {
  state.filters[key] = value;
  $(key).value = value;
  if (state.panel.mode === 'store' || state.panel.mode === 'venue') { state.panel = areaPanel(); state.history = []; }
  update({fit: false});
}

function setMetric(metric) {
  if (!['count', 'capita'].includes(metric) || metric === state.metric) return;
  state.metric = metric;
  update();
  announce(metric === 'capita' ? 'แสดงสาขาต่อประชากร 10,000 คน' : 'แสดงจำนวนสาขา');
}

function onPanelAction(event) {
  const contextControl = event.target.closest('#ctx-trend [data-context-view], #ctx-trend [data-trend-chip]');
  if (contextControl) {
    const {contextView, trendChip} = contextControl.dataset;
    if (contextView) {
      state.context.view = contextView;
      state.context.chip = '';
    } else {
      state.context.chip = trendChip;
    }
    contextControl.focus({preventScroll: true});
    renderPanel();
    return;
  }
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const {action, id, value, level: lvl, index} = target.dataset;
  switch (action) {
    case 'select-area': selectAreaByLevel(lvl, Number(index)); break;
    case 'select-sub': case 'crumb-sub': selectSub(id); break;
    case 'select-store': selectStore(id); break;
    case 'select-venue': selectVenue(Number(id)); break;
    case 'retry-spatial': prepareSpatialSelection({retry: true}); renderPanel(); break;
    case 'filter-brand': setFilter('brand', value); break;
    case 'filter-type': setFilter('type', value); break;
    case 'back': goBack(); break;
    case 'explore-top': exploreTop(); break;
    case 'clear-focus': clearFocus(); break;
    case 'set-metric': setMetric(value); break;
    case 'open-charts': openInsights(true); closeMobilePanel(); break;
    case 'open-table': $('results').hidden = false; closeMobilePanel(); $('toggle-table').focus({preventScroll: true}); break;
    case 'clear-filter': clearFilter(id); break;
    case 'crumb-country': selectArea({...NO_SELECTION}); break;
    case 'crumb-province': { const p = M().provinceByAbbr.get(id); if (p) selectArea({province: p.index}); break; }
    case 'crumb-area': { const d = M().districtByCode.get(id); if (d) selectArea({district: d.index}); break; }
    case 'crumb-unit': { const u = M().unitByKey.get(id); if (u) selectArea({unit: u.index}); break; }
    case 'crumb-site': { const v = M().venues.find(x => x.id === id); if (v) selectVenue(v.index); break; }
    case 'crumb-expand': { const ol = target.closest('.crumbs'); ol.classList.add('is-expanded'); target.setAttribute('aria-expanded', 'true'); ol.querySelector('.crumb:not(.crumb-more)')?.focus({preventScroll: true}); break; }
    default: break;
  }
}

/* ---------- area selects (filter panel) ---------- */
function fillSelect(id, items, placeholder) {
  const s = $(id);
  s.replaceChildren();
  const o = document.createElement('option'); o.value = ''; o.textContent = placeholder; s.append(o);
  for (const [value, label] of items) { const x = document.createElement('option'); x.value = value; x.textContent = label; s.append(x); }
}
function syncAreaSelects() {
  const m = M(), p = province();
  $('province').value = p ? p.abbr : '';
  const dKey = `${state.sel.province}`;
  if ($('district').dataset.for !== dKey) {
    fillSelect('district', p ? m.districtsOf[p.index].map(i => [m.districts[i].code, m.districts[i].name]).sort((a, b) => a[1].localeCompare(b[1], 'th')) : [], p ? `ทุก${districtNoun(p)}` : 'เลือกจังหวัดก่อน');
    $('district').dataset.for = dKey;
  }
  $('district').disabled = !p;
  $('district').value = state.sel.district >= 0 ? m.districts[state.sel.district].code : '';
  const uKey = `${state.sel.district}`;
  if ($('unit').dataset.for !== uKey) {
    fillSelect('unit', state.sel.district >= 0 ? m.unitsOf[state.sel.district].map(i => [m.units[i].key, unitLabel(m.units[i])]).sort((a, b) => a[1].localeCompare(b[1], 'th')) : [], state.sel.district >= 0 ? withNoun('ทุก', unitNoun(p)) : `เลือก${p ? districtNoun(p) : 'อำเภอ'}ก่อน`);
    $('unit').dataset.for = uKey;
  }
  $('unit').disabled = state.sel.district < 0;
  $('unit').value = state.sel.unit >= 0 ? m.units[state.sel.unit].key : '';
  $('unit-label').textContent = p ? unitNoun(p) : 'อปท. / ย่าน';
  $('district-label').textContent = p ? districtNoun(p) : 'อำเภอ / เขต';
}

/* ---------- legend ---------- */
function renderLegend() {
  // The open district is read by its subdistricts: their word, their scale, and the hatch where one is not known.
  const sub = state.showAreas && bySub() ? state.subLevel : null, key = sub && subs.key(sub, METRICS.count.legend, namesAbove());
  const c = sub ? {...state.compare, classes: levelClasses(sub)} : state.compare;
  const steps = $('legend-steps');
  const nounOf = {province: 'จังหวัด', district: districtNoun(province()), unit: unitNoun(province())};
  const noun = sub ? subs.word(sub) : nounOf[c?.childLevel] || 'พื้นที่';
  $('legend-title').textContent = `${noun} · ${METRICS[state.metric].legend}`;
  if (!c || !c.classes.classes.length) steps.innerHTML = `<span class="hint">${esc(withNoun('ไม่มี', noun))}ที่มีสาขาในตัวกรองนี้</span>`;
  else {
    steps.innerHTML = rampHTML(c.classes, {unit: state.metric === 'capita' ? 'สาขาต่อ 1 หมื่นคน' : 'สาขา', what: noun}) +
      (c.classes.zeroCount ? `<span class="legend-step" title="${noun}ที่ไม่พบสาขาในตัวกรองนี้"><i class="legend-zero" aria-hidden="true"></i>0</span>` : '') +
      (c.classes.noDataCount ? `<span class="legend-step" title="${noun}ที่ไม่มีข้อมูลประชากร จึงไม่คิดสาขาต่อคน"><i class="legend-nodata" aria-hidden="true"></i>ไม่มีข้อมูล</span>` : '');
    $('legend-areas').title = `${METRICS[state.metric].legend} · ไล่สี 41 ขั้นของ LDS ตามลำดับค่าของ${noun}ที่เทียบกัน (${c.classes.classCount} ขั้นมี${noun}) · สีเดียวกันทั้งสองธีม`;
  }
  for (const b of document.querySelectorAll('#legend-metric [data-value]')) b.setAttribute('aria-pressed', String(b.dataset.value === state.metric));
  document.querySelector('.map-panel').classList.toggle('is-3d', state.view3d);
  document.querySelector('.map-panel').classList.toggle('metric-capita', state.metric === 'capita');
  if (key) { $('legend-title').textContent = key.name; $('legend-areas').title = key.title; steps.insertAdjacentHTML('beforeend', key.hatch); }
}

/* ---------- charts ---------- */
let chartDispose = null;
function drawChart() {
  if (!state.model) return;
  chartDispose?.(); chartDispose = null;
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-selected', String(b.dataset.view === state.view));
  $('chart').setAttribute('aria-labelledby', 'tab-' + state.view);
  const c = state.compare || comparisonModel();
  const nounOf = {province: 'จังหวัด', district: districtNoun(province()), unit: unitNoun(province())};
  $('insight-title').textContent = withNoun('เปรียบเทียบ', nounOf[c.childLevel] || 'พื้นที่');
  $('chart-scope').textContent = `${num(areaRows(state.filtered, c.cmpSel).length)} สาขาใน${levelNouns(M(), c.cmpSel).areaName}`;
  if ($('insight-content').hidden) return;
  chartDispose = renderInsightChart({elementId: 'chart', view: state.view, theme: theme(), model: M(), rows: state.filtered, compareSel: c.cmpSel, metric: state.metric,
    selectedIndex: state.sel.unit >= 0 ? state.sel.unit : -1, childNoun: nounOf[c.childLevel]}, selection => {
    if (selection.type === 'area') selectAreaByLevel(selection.level, selection.index, {fromMap: true});
  });
}

function openInsights(open) {
  $('insight-content').hidden = !open;
  $('insights').classList.toggle('is-collapsed', !open);
  $('toggle-insights').setAttribute('aria-expanded', String(open));
  $('toggle-insights').textContent = open ? 'ย่อกราฟ' : 'เปิดกราฟ';
  requestAnimationFrame(() => { syncBottomPanel(); drawChart(); });
}

function syncBottomPanel() {
  document.documentElement.style.setProperty('--bottom-panel-height', `${$('insights').getBoundingClientRect().height}px`);
  state.pins?.layout();
  state.labels?.layout();
}

/* ---------- table ---------- */
function renderTable() {
  const m = M(), pageSize = 25, start = state.page * pageSize, rs = state.rows.slice(start, start + pageSize);
  $('result-rows').innerHTML = rs.map(r => {
    const v = r.v >= 0 ? m.venues[r.v] : null;
    const src = r.proof || m.sources[r.s];
    return `<tr><td><button type="button" class="row-name brand-row" data-id="${esc(r.key)}">${brandLogoMarkup(r.brand, {formatLogoKey: r.formatLogoKey})}<span>${esc(r.brand)}</span></button><small>${esc(r.name)}</small></td>
      <td><i class="category-swatch type-${esc(r.type)}" aria-hidden="true"></i> ${esc(m.types[r.t].th)}</td>
      <td>${esc(placeOf(r))}</td>
      <td>${v ? esc(v.name) : '<span class="hint">—</span>'}</td>
      <td><small class="data-number">${hasPoint(r) ? r.lat.toFixed(5) + ', ' + r.lon.toFixed(5) : 'ไม่มีพิกัด'}</small></td>
      <td class="links">${link(src?.url || m.brands[r.b].locatorURL, 'แหล่งข้อมูล')}<small>${esc(src?.date || '')}</small></td></tr>`;
  }).join('') || '<tr><td colspan="6">ไม่พบสาขาตามตัวกรอง</td></tr>';
  $('page-label').textContent = state.rows.length ? `${num(start + 1)}–${num(Math.min(start + pageSize, state.rows.length))} / ${num(state.rows.length)}` : '0 สาขา';
  $('prev-page').disabled = state.page === 0;
  $('next-page').disabled = start + pageSize >= state.rows.length;
  for (const b of $('result-rows').querySelectorAll('[data-id]')) b.onclick = () => { selectStore(b.dataset.id); $('panel').scrollTop = 0; };
}

/* ---------- map ---------- */
function cameraPadding() {
  const height = $('map').clientHeight, panel = $('insights').getBoundingClientRect().height;
  const edge = Math.min(48, Math.max(12, (height - panel) / 6));
  const mapTop = $('map').getBoundingClientRect().top, toolbar = document.querySelector('.map-toolbar').getBoundingClientRect();
  const aha = $('map-aha'), legend = $('map-legend');
  const chromeTop = !aha.hidden && aha.offsetHeight ? aha.getBoundingClientRect().top : legend.offsetHeight ? legend.getBoundingClientRect().top : null;
  let bottom = chromeTop != null ? height - (chromeTop - mapTop) + 12 : panel + edge;
  if (mobilePortrait() && $('panel').classList.contains('is-open')) bottom = Math.max(bottom, Math.round(window.innerHeight * 0.64) - (window.innerHeight - height - mapTop) + 8);
  return {top: Math.max(edge, toolbar.bottom - mapTop + 12), left: edge, right: edge, bottom: Math.min(height * 0.7, bottom)};
}
function pitchedPadding() {
  const mapTop = $('map').getBoundingClientRect().top, toolbar = document.querySelector('.map-toolbar').getBoundingClientRect();
  return {top: Math.round(toolbar.bottom - mapTop + 12), bottom: Math.round($('insights').getBoundingClientRect().height + 40), left: 24, right: 24};
}

/** Bounding box of the current area: unit (from its geometry file), district, province, or the country. */
function currentBBox() {
  const m = M(), lvl = level();
  if (state.panel.mode === 'venue' || placeOpen()) return null;   // a store without a point has the area it is in
  if (openSub()) return openSub().bbox;
  if (lvl === 'unit') {
    const u = m.units[state.sel.unit], g = provinceGeoNow(province().code);
    const f = g?.units.get(u.key);
    return f?.properties?.b || (f ? bboxOfFeature(f) : null) || m.districts[u.d].bbox;
  }
  if (lvl === 'district') return m.districts[state.sel.district].bbox;
  if (lvl === 'province') return m.provinces[state.sel.province].bbox;
  return THAILAND;
}

/** The outline of the open subdistrict, unit or district; null without one. */
function currentFeature() {
  const m = M(), lvl = level(), g = province() ? provinceGeoNow(province().code) : null;
  if (openSub()) return openSub().feature;
  return (!g ? null : lvl === 'unit' ? g.units.get(m.units[state.sel.unit].key) : lvl === 'district' ? g.districts.get(m.districts[state.sel.district].code) : null) || (openDistrict() ? subs.outline(openDistrict()) : null);
}
/** Outline vertices of the open district or unit (thinned to ≤ 400), so a pitched fit frames the shape, not its bounding box. */
function currentOutline() {
  const f = currentFeature();
  if (!f?.geometry) return null;
  const pts = [];
  const walk = v => { if (typeof v[0] === 'number') pts.push([v[0], v[1]]); else v.forEach(walk); };
  walk(f.geometry.coordinates);
  const step = Math.max(1, Math.ceil(pts.length / 400));
  return pts.filter((_, i) => i % step === 0);
}

function fitBBox(bbox, {instant = false, points = null, feature = null} = {}) {
  if (!state.loaded || !bbox) return;
  const wide = bbox[2] - bbox[0] > 0.3 || bbox[3] - bbox[1] > 0.3;
  const preset = wide || mobilePortrait() ? 'plan' : cameraPreset();
  const pitched = preset !== 'plan';
  const b = new maplibregl.LngLatBounds([bbox[0], bbox[1]], [bbox[2], bbox[3]]);
  fitArea(state.map, b, {preset, padding: pitched ? pitchedPadding() : cameraPadding(), key: pitched ? $('map-legend') : null, feature, maxZoom: 16, minZoom: 4, animate: animate() && !instant,
    shift: mobilePortrait() ? -0.08 : null, points: pitched && points?.length ? points : null});
}

function fitCurrent({instant = false} = {}) {
  // An open store: the family's camera. Venue level: the two-point (or model) camera on the venue's buildings and stores.
  if (openStore() && state.loaded) { frameStore(openStore(), {instant}); return; }
  if (venueLevel() && state.loaded) { frameVenue({instant}); return; }
  // An open store without a point: the area it is in, below, so that the map and the card speak of the same place.
  if (state.panel.mode === 'venue') {
    const r = state.rows.find(hasPoint);
    if (r) framePoint(state.map, [r.lon, r.lat], {preset: cameraPreset(), zoom: 16, offset: sheetOffset(), animate: animate() && !instant});
    return;
  }
  if (level() === 'unit' && !provinceGeoNow(province().code)) state.pendingFit = true;
  fitBBox(currentBBox(), {instant, points: currentOutline(), feature: currentFeature()});
}

/** Area features for the three choropleth layers at the current selection. */
function areaLayerModel() {
  const m = M(), lvl = level(), c = state.compare, show = state.showAreas;
  const byChild = new Map(c.items.map(i => [i.index, i]));
  const g = province() ? provinceGeoNow(province().code) : null;
  const provinces = (state.provinceGeo?.features || []).map(f => {
    const p = m.provinceByCode.get(f.id || f.properties.code);
    if (!p) return null;
    const item = c.childLevel === 'province' ? byChild.get(p.index) : null;
    return {feature: f, index: p.index, key: p.code, name: p.name,
      fill: item?.fill, filled: show && item ? item.coloured : false, zero: item?.state === 'measured_zero',
      quiet: item ? item.quiet : true, selected: p.index === state.sel.province, outlined: true};
  }).filter(Boolean);
  const districts = g && lvl !== 'country' ? m.districtsOf[state.sel.province].map(i => {
    const d = m.districts[i], f = g.districts.get(d.code);
    if (!f) return null;
    // The open district gives way to its subdistricts (js/sublevel.js): neither its fill nor its selection stroke is drawn.
    const item = c.childLevel === 'district' ? byChild.get(i) : null, under = bySub() && i === state.sel.district;
    return {feature: f, index: i, key: d.code, name: d.name, fill: item?.fill, filled: show && item ? item.coloured : false, zero: item?.state === 'measured_zero',
      quiet: item ? item.quiet : i !== state.sel.district, selected: i === state.sel.district && !under, outlined: true};
  }).filter(Boolean) : [];
  const units = g && !bySub() && (lvl === 'district' || lvl === 'unit') ? m.unitsOf[state.sel.district].map(i => {
    const u = m.units[i], f = g.units.get(u.key);
    if (!f) return null;
    const item = byChild.get(i);
    return {feature: f, index: i, key: u.key, name: unitLabel(u), fill: item?.fill, filled: show && item ? item.coloured : false, zero: item?.state === 'measured_zero',
      quiet: item ? item.quiet : true, selected: i === state.sel.unit, outlined: true};
  }).filter(Boolean) : [];
  return {province: provinces, district: districts, unit: units};
}

function labelModel() {
  const m = M(), c = state.compare;
  // Inside a district the chips of its subdistricts carry the names and the figures (js/sublevel.js).
  if (bySub()) return [];
  const g = province() ? provinceGeoNow(province().code) : null;
  return c.items.map(i => {
    let center = null;
    if (i.level === 'province' || i.level === 'district') center = i.area.label;
    else center = g?.units.get(i.area.key)?.properties?.c || null;
    const value = state.metric === 'capita' ? (i.perCapita == null ? '—' : formatMetric(i.perCapita, 'capita')) : num(i.count);
    const valueText = state.metric === 'capita' ? (i.perCapita == null ? 'ไม่มีข้อมูลประชากร' : `${formatMetric(i.perCapita, 'capita')} สาขาต่อ 1 หมื่นคน`) : `${num(i.count)} สาขา`;
    return {index: i.index, level: i.level, key: i.key, name: i.name, center, count: i.count, valueLabel: value, aria: `${i.name}: ${valueText} กดเพื่อดูพื้นที่นี้`,
      state: i.state, quiet: i.quiet, selected: i.selected, rank: i.rank};
  });
}

function updatePins() {
  if (!state.pins || !state.map) return;
  const map = state.map;
  if (map.getZoom() < LOGO_MIN_ZOOM) { state.pins.update([]); return; }
  const b = map.getBounds(), padX = (b.getEast() - b.getWest()) * 0.15, padY = (b.getNorth() - b.getSouth()) * 0.15;
  const w = b.getWest() - padX, e = b.getEast() + padX, s = b.getSouth() - padY, n = b.getNorth() + padY;
  const c = map.getCenter();
  const focusRows = state.focus.level === 'all' ? state.filtered : state.filtered.filter(r => rowInFocus(r, state.focus));
  let inView = focusRows.filter(r => r.lon >= w && r.lon <= e && r.lat >= s && r.lat <= n);
  if (inView.length > MAX_PINS) inView = inView.map(r => [r, (r.lon - c.lng) ** 2 + (r.lat - c.lat) ** 2]).sort((a, z) => a[1] - z[1]).slice(0, MAX_PINS).map(x => x[0]);
  const selected = state.panel.mode === 'store' ? rowByKey(state.panel.id) : null;
  if (selected && !inView.includes(selected)) inView.push(selected);
  state.pins.update(inView);
  state.pins.select(selected?.key || '');
}

/** The places whose buildings are coloured: those that pass the filters, while none is open. The grey buildings leave them out. */
const litPlaces = v => (/store|venue/.test(state.panel.mode) ? [] : state.filtered.filter(r => r.lon >= v.west && r.lon <= v.east && r.lat >= v.south && r.lat <= v.north && hasPoint(r)).map(r => ({id: r.key, lon: r.lon, lat: r.lat, province: M().provinces[r.p]?.abbr || ''})));
const litRings = () => state.lit?.rings() || [];
function updateSpatialLayers() {
  if (!state.loaded) return;
  state.lit?.update();
  const m = M();
  if (state.storesDirty) { state.stores?.update(state.filtered); state.storesDirty = false; }
  state.stores?.setFocus(state.focus);
  state.stores?.select(state.panel.mode === 'store' ? state.panel.id : '');
  state.areas?.update(areaLayerModel());
  subs.draw({level: bySub() ? state.subLevel : null, selected: state.sub, visible: state.showAreas, chips: !['store', 'venue'].includes(state.panel.mode)});
  const childLevel = state.compare.childLevel;
  state.labels?.update(state.showAreas ? labelModel() : [], {minZoom: 0, maxZoom: LABEL_MAX_ZOOM[childLevel] ?? 16, detailZoom: FILL_MAX_ZOOM[childLevel] ?? 14.5});
  updatePins();
  // Buildings drawn as data: the venues in focus at an area level, the selection's own buildings at venue/store level.
  state.placeBuildings?.update({places: loneOutlets().map(r => ({id: r.key, lon: r.lon, lat: r.lat, province: M().provinces[r.p]?.abbr || '', rowIds: [r.key], label: ''}))});
  const own = displayedBuildings(), published = own.features.filter(f => f.properties?.evidence === EVIDENCE.reference);
  // In a mall with a checked site the whole site is drawn: beside the mall's published footprint, instead of the one point building.
  state.campus?.update({places: campusPlaces(own), hosts: published.flatMap(outerRings)});
  const site = state.campus?.rings() || [];
  const joined = site.length ? {...own, features: published} : own;
  const kinds = buildingKinds(joined);
  $('legend-venue-building').hidden = !(kinds.venue || site.length);
  const how = new Set((loneStates() || []).map(s => s?.how));
  $('legend-joined').hidden = !kinds.point || (how.size > 0 && !how.has('inside'));
  $('legend-nearest').hidden = !kinds.point || !how.has('nearest');
  state.joinedBuildings?.update(joined, {view3d: state.view3d});
  const drawn = joined.features.flatMap(outerRings), hosts = site.length ? drawn.concat(site) : drawn;
  const boxes = site.length ? drawn.concat([site.flat()]) : drawn; // one box round the whole site
  // Context follows a compact local unit and/or the drawn buildings, in a bounded number of z14 tiles.
  const g = province() ? provinceGeoNow(province().code) : null;
  const unit = state.sel.unit >= 0 ? m.units[state.sel.unit] : null;
  const sub = openSub(), uf = sub ? {...sub.feature, properties: {b: sub.bbox, c: sub.label}} : unit && g ? g.units.get(unit.key) : null;
  const ub = uf?.properties?.b;
  const detail = state.panel.mode === 'store' || state.panel.mode === 'venue';
  // What is open stands among solid neighbours (js/look.js): one ring round its stores' points and its buildings.
  const open = detail ? spatialSelectionRows().filter(hasPoint).map(r => [r.lon, r.lat]) : [], around = detail ? LOOK.around(open.concat(boxes.flat())) : null;
  // A detail host must be inside the bounded context tiles so its twin can be hidden: building tiles come first.
  const compactUnit = (!detail || !around) && uf && ub && ub[2] - ub[0] < 0.08 && ub[3] - ub[1] < 0.08;
  const hostBoxes = around ? [around] : boxes.map(ring => {
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]), d = 0.0012;
    const w = Math.min(...xs) - d, e = Math.max(...xs) + d, s = Math.min(...ys) - d, n = Math.max(...ys) + d;
    return [[w, s], [e, s], [e, n], [w, n], [w, s]];
  });
  const unitRings = compactUnit ? outerRings(uf) : [];
  const regions = hostBoxes.length ? hostBoxes.concat(unitRings) : unitRings;
  const anchors = compactUnit ? [uf.properties.c] : open.length ? open : hosts.length ? boxes.map(ring => {
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }) : [];
  state.massing?.update({regions, hosts: [...hosts, ...litRings()], anchors, enabled: true, city: state.view3d, zoom: state.map.getZoom(), latitude: state.map.getCenter().lat})?.catch(e => console.warn('Massing', e));
  updateVenueScene(joined);
}

/** The open store, or the stores of the open venue, each with the buildings it is joined to: js/shell/venue-campus.js finds the mall site there. */
function campusPlaces(joined) {
  const {mode, id} = state.panel, v = currentVenue();
  const rows = mode === 'venue' ? state.filtered.filter(r => r.v === v?.index) : mode === 'store' ? [rowByKey(id)] : [];
  return rows.filter(r => r && hasPoint(r)).slice(0, 60).map(r => ({id: r.key, label: '', lon: r.lon, lat: r.lat, province: M().provinces[r.p]?.abbr || '', rowIds: [r.key],
    rings: joined.features.filter(f => (f.properties?.storeKeys || []).includes(r.key)).flatMap(outerRings)}));
}
/** The mall's site arrived after the camera did: frame it once it is whole, never after the reader has moved the map. */
function onCampus() {
  updateSpatialLayers();
  clearTimeout(onCampus.timer);
  const id = `${state.panel.mode}|${state.panel.id}`;
  onCampus.timer = setTimeout(() => {
    if (!state.map || !placeOpen() || state.moved || id !== `${state.panel.mode}|${state.panel.id}` || (state.framed?.id === id && state.framed.n >= 4)) return;
    // A store in a mall is seen at its point: the camera has nothing to add when the site arrives.
    if (!openStore()) frameVenue(); else if (state.framed?.lone && !loneTargets().length) fitCurrent();
  }, 450);
}

function installSpatialLayers() {
  const map = state.map;
  state.loaded = true;
  state.parts.follow(state.map);
  state.shaper = LOOK.shaper(map);
  // MapLibre 5.6.2 throws in its tile cover when the pitched building camera zooms out through 13–14 (js/shell/maplibre-guard.js).
  guardRetainedTiles(map, maplibregl.getVersion?.());
  const palette = basemapPalette(theme());
  // Stores first: their click handler must win over the area under a dot.
  state.stores = installStoresLayer(map, {onSelect: key => selectStore(key, {fly: false, showPopup: true, fromPin: true})});
  // While nothing is open, the places of a close view stand in their buildings (js/shell/lit-places.js).
  try { state.lit = installLitPlaces(map, {places: litPlaces, fetchJSON, scene: LOOK, beforeId: MASSING_BEFORE, onChange: () => updateSpatialLayers(), onSelect: ({id}) => selectStore(id, {fly: false, showPopup: true, fromPin: true}), legend: document.querySelector('#map-legend .legend-marks')}); }
  catch (e) { state.lit = null; console.warn('Place buildings unavailable', e); }
  // Draw order is depth order in MapLibre's 3D pass (Luxury Brands 0.5): the buildings drawn as data sit before
  // the first label layer, the massing tiers are inserted BEFORE them, and the venue x-ray comes last.
  state.joinedBuildings = installSpatialBuildings(map, {beforeId: MASSING_BEFORE, onSelect: (keys, info) => onBuildingSelect(keys, info)});
  state.massing = installMassing(map, {
    beforeId: map.getLayer(BUILDING_LAYERS.fill) ? BUILDING_LAYERS.fill : MASSING_BEFORE, colors: {quiet: palette.massingQuiet, focus: palette.massingFocus, ground: palette.ground},
    tileUrl: t => (state.tileTemplate ? state.tileTemplate.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y) : ''),
    onResult: result => { $('map-status').dataset.massing = `${result.features || 0}`; },
  });
  // The whole campus of the mall the open store stands in: every building of its checked site (js/shell/venue-campus.js).
  state.campus = installSiteCampus(map, {fetchJSON, beforeId: MASSING_BEFORE, colors: () => ({fill: getComputedStyle(document.documentElement).getPropertyValue('--map-active-layer').trim()}),
    onChange: () => onCampus(), onError: e => console.warn('Venue sites unavailable', e?.message || e)});
  // The building of an outlet the page has no outline for, found on the map and drawn by the page itself (loneBuildings).
  state.placeBuildings = installPlaceBuildings(map, {fetchJSON, layer: false, locateSites: false, scene: LOOK, beforeId: MASSING_BEFORE, onChange: () => onLoneBuilding(), onError: e => console.warn('Buildings unavailable', e?.message || e)});
  // The venue solid is clickable wherever it is drawn; installed before the areas so it wins over the area under it.
  try {
    state.xray = installVenueXray(map, {beforeId: MASSING_BEFORE, onSelect: () => { const v = currentVenue(); if (v && state.panel.mode !== 'venue') selectVenue(v.index); }});
  } catch (e) { state.xray = null; console.warn('Venue x-ray unavailable', e); }
  // The subdistricts of the open district (js/sublevel.js): under the roads, their outlines under the dots; a press on one
  // wins over the district under it, never over a dot, and a press inside the open one changes nothing.
  try {
    subs.install(map, {container: $('map'), beforeId: firstLineLayerId(map), lineBeforeId: STORE_LAYERS.context, accept: event => !event.originalEvent?.__citymeterHandled,
      onPick: (code, event) => { if (event?.originalEvent) event.originalEvent.__citymeterHandled = true; if (code !== state.sub) selectSub(code, {fromMap: true}); }});
  } catch (e) { console.warn('Subdistricts unavailable', e); }
  state.areas = installAreaLayers(map, {linesBefore: STORE_LAYERS.context, onSelect: (lvl, index) => selectAreaByLevel(lvl, index, {fromMap: true})});
  // Venue reference buildings are small (29 venues) and drawn at district/unit level: load them with the map.
  spatialData.ensureReferences().then(() => { if (state.loaded) updateSpatialLayers(); }).catch(e => console.warn('Venue buildings unavailable', e));
  state.storesDirty = true;
  updateSpatialLayers();
  if (!state.initialCameraDone) {
    state.initialCameraDone = true;
    const fitted = deferredSelectionFit.run(spatialSelectionKey(), {instant: true});
    const detail = state.panel.mode === 'store' || state.panel.mode === 'venue';
    if (!fitted && !(detail && state.skipInitialSelectionFit)) fitCurrent({instant: true});
  } else deferredSelectionFit.run(spatialSelectionKey());
}

/**
 * The map's attribution (OpenStreetMap, OpenMapTiles, CityMETER) must stay readable (owner 2026-11-12 00:36, the look
 * on a phone; the other demos have kept the attribution clear this way before). On a phone:
 * - the live heights of the attribution and of the key are --attrib-height and --legend-height on .map-panel;
 * - where the key would stand over the attribution — open on load until the map is first moved, or folded to its
 *   button on a narrow screen — the key and the finding stand above it (.is-key-lifted);
 * - where the strip of map between the toolbar and the tray cannot hold the finding, the key and the attribution
 *   together (the chart open), the finding gives way (.is-crowded): the panel states it too.
 * Measured once a frame, outside the observer's own callback: hiding the finding changes a size it observes.
 */
function trackAttribution(map) {
  const panel = map.getContainer().closest('.map-panel');
  if (!panel || typeof ResizeObserver !== 'function') return null;
  const attribution = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  const legend = $('map-legend'), aha = $('map-aha'), tray = $('insights'), toolbar = panel.querySelector('.map-toolbar');
  let ahaHeight = 0, frame = 0;
  const set = () => {
    frame = 0;
    const phone = mobilePortrait();
    const a = attribution?.getClientRects().length ? attribution.getBoundingClientRect() : null;
    const k = legend?.getClientRects().length ? legend.getBoundingClientRect() : null;
    const attribHeight = a ? Math.ceil(a.height) : 0, legendHeight = k ? Math.ceil(k.height) : 0;
    panel.style.setProperty('--attrib-height', `${attribHeight}px`);
    panel.style.setProperty('--legend-height', `${legendHeight}px`);
    const lifted = phone && Boolean(a && k) && k.right > a.left - 4;        // side by side they need no lift
    panel.classList.toggle('is-key-lifted', lifted);
    if (!aha || !tray || !toolbar) return;
    if (aha.offsetHeight) ahaHeight = aha.offsetHeight;                      // kept while the finding is out of the way
    const room = tray.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom;
    const need = 8 + ahaHeight + 8 + legendHeight + (lifted ? attribHeight + 14 : 8);
    panel.classList.toggle('is-crowded', phone && ahaHeight > 0 && need > room);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(set); };
  const observer = new ResizeObserver(schedule);
  for (const element of [attribution, legend, aha, tray, toolbar]) if (element) observer.observe(element);
  window.addEventListener('resize', schedule);
  set();
  return observer;
}

function initMap() {
  if (!window.maplibregl) throw new Error('Map library is unavailable');
  try {
    state.mapTheme = theme();
    state.map = new maplibregl.Map({container: 'map', pixelRatio: budgetPixelRatio(mapBudget()), maxTileCacheZoomLevels: mapBudget().cacheZoomLevels, bounds: THAILAND, fitBoundsOptions: {padding: 24}, pitch: 0, maxPitch: 85, attributionControl: {compact: true}, style: buildMapStyle(state.mapTheme)});
    state.map.addControl(new maplibregl.NavigationControl({showCompass: true, visualizePitch: true}), 'top-right');
    state.attribObserver = trackAttribution(state.map);
    state.labels = installAreaLabels(state.map, $('map'), {onSelect: (lvl, index) => selectAreaByLevel(lvl, index, {fromMap: true}), reservedBottom: bottomSpace});
    state.pins = installStorePins(state.map, $('map'), {
      reservedBottom: bottomSpace,
      onSelect: r => selectStore(r.key, {fly: false, showPopup: true, fromPin: true}),
      onLayout: stats => {
        const z = state.map.getZoom();
        $('map-status').textContent = z >= LOGO_MIN_ZOOM ? `${num(stats.visiblePins)} สาขาในจอ · โลโก้ ${num(stats.visibleLogos)}/${num(stats.logoLimit)}` : `${num(state.rows.length)} สาขาในโฟกัส · ${num(state.filtered.length)} สาขาตามตัวกรอง`;
      },
    });
    let pinTimer = 0;
    state.map.on('moveend', () => { clearTimeout(pinTimer); pinTimer = setTimeout(() => { updatePins(); if (state.loaded) updateMassingOnMove(); }, 80); });
    state.map.on('zoomend', () => { if (state.map.getZoom() < LOGO_MIN_ZOOM) $('map-status').textContent = `${num(state.rows.length)} สาขาในโฟกัส · ${num(state.filtered.length)} สาขาตามตัวกรอง`; });
    state.map.on('style.load', installSpatialLayers);
    state.map.on('dragstart', cancelPendingSelectionFit);
    state.map.on('movestart', e => { if (e.originalEvent) state.moved = true; });
    state.map.on('error', e => console.warn('Map resource', e.error?.message || e));
    // A lost WebGL context (a phone under memory pressure): say so and reload once, lean (js/shell/maplibre-guard.js).
    reloadOnContextLoss(state.map);
    // The same TileJSON MapLibre reads gives the tile template for the focus massing decoder.
    fetch(TILEJSON_URL).then(r => r.json()).then(j => { state.tileTemplate = j.tiles?.[0] || ''; if (state.loaded) updateSpatialLayers(); }).catch(e => { partial('basemap'); console.warn('TileJSON', e); });
  } catch (e) {
    state.loaded = false; state.initialCameraDone = false;
    for (const cleanup of [() => state.pins?.dispose(), () => state.labels?.dispose(), () => state.stores?.dispose(), () => state.campus?.dispose(), () => state.placeBuildings?.dispose(), () => state.xray?.dispose(), () => state.joinedBuildings?.dispose(), () => state.areas?.dispose(), () => state.massing?.dispose(), () => state.map?.remove()]) { try { cleanup(); } catch (err) { console.warn('Map cleanup', err); } }
    state.map = null; state.pins = null; state.labels = null; state.stores = null; state.areas = null; state.massing = null; state.joinedBuildings = null; state.xray = null; state.campus = null; state.placeBuildings = null;
    throw e;
  }
}
function updateMassingOnMove() {
  // Another zoom step has another corner: the lit buildings are drawn again with it.
  if (state.shaper && state.shaper.step() !== state.shapedAt) { updateSpatialLayers(); return; }
  state.massing?.update({zoom: state.map.getZoom(), latitude: state.map.getCenter().lat})?.catch(() => {});
}

async function startMap() {
  const el = $('map-failure');
  // The places in view are drawn on their exact points: they come while the map's own code does.
  const near = lookInto();
  try { await loadMapLibrary(); await forParts(near); el.hidden = true; initMap(); }
  catch (e) {
    el.hidden = false;
    el.innerHTML = `<p>โหลดแผนที่ไม่สำเร็จ ข้อมูล ตาราง และกราฟยังใช้งานได้</p><p class="hint">${esc(mapTrouble(e))}</p><button type="button" class="btn">ลองโหลดแผนที่ใหม่</button>`;
    el.querySelector('button').onclick = event => { event.target.disabled = true; startMap(); };
    console.warn(e);
  }
}

function toggle3d() {
  cancelPendingSelectionFit();
  state.view3d = !state.view3d;
  $('toggle-3d').setAttribute('aria-pressed', String(state.view3d));
  syncEyeToggle();
  renderLegend();
  updateSpatialLayers();
  if (state.map) {
    if (state.view3d && placeOpen()) fitCurrent();
    else applyPreset(state.map, state.view3d && state.map.getZoom() >= 11 ? cameraPreset() : 'plan', {animate: animate()});
    state.lastPreset = cameraPreset();
  }
  saveURL();
}

/** มุมสถาปนิก: the venue-level two-point camera, on by default there (?cam=model turns it off). */
function toggleTwoPoint() {
  cancelPendingSelectionFit();
  state.twoPoint = !state.twoPoint;
  syncEyeToggle();
  updateSpatialLayers();
  if (state.map && state.view3d && placeOpen()) fitCurrent();
  state.lastPreset = cameraPreset();
  saveURL();
  announce(state.twoPoint ? 'มุมสถาปนิก: เปอร์สเปกทีฟ 2 จุด' : 'มุมโมเดล');
}
/** The toggle works only at venue level in 3D; elsewhere it shows the setting, disabled. */
function syncEyeToggle() {
  const b = $('toggle-eye');
  if (!b) return;
  b.setAttribute('aria-pressed', String(state.twoPoint));
  b.disabled = !state.view3d || !placeOpen();
}

/* ---------- the building of an outlet the page has no outline for ---------- */
/** How many outlets of one open place are asked for. */
const ASKED_MAX = 24;
/**
 * The outlets the map is asked a building for (js/shell/venue-campus.js#installPlaceBuildings): the open one, or those of
 * the open place, when no published outline surely holds a point (one near the edge of an outline, or in two of them, is
 * asked for too), no checked building stands for the place and no checked mall site stands round it. The map answers with
 * the building a point stands in, else the nearest within 25 m, else none. [] for any other view.
 */
function loneOutlets() {
  const {mode, id} = state.panel, s = state.spatial;
  if ((mode !== 'store' && mode !== 'venue') || s.loading || !s.summary || s.summary.matched || s.summary.referenceCount || (state.campus?.features() || []).length) return [];
  return (mode === 'store' ? [rowByKey(id)] : state.filtered.filter(r => r.v === id)).filter(r => r && hasPoint(r)).slice(0, ASKED_MAX);
}
/** Their buildings as the data the page draws, lights and frames. The nearest one is a likely building: it is said to be that, and nothing is counted by it. */
function loneBuildings() {
  const asked = new Set(loneOutlets().map(r => r.key));
  if (!asked.size) return [];
  return (state.placeBuildings?.features() || []).filter(f => f.properties.render_as === 'extrusion').map(({_ring, ...f}) => ({...f, geometry: {type: 'Polygon', coordinates: [_ring]}, properties: {...f.properties, height: f.properties.display_height_m, base: f.properties.display_base_m, storeKeys: (f.properties.outlet_ids || []).filter(k => asked.has(k)), venueIndexes: [], evidence: 'map'}})).filter(f => f.properties.storeKeys.length);
}
/** How each was found (undefined while the map is read); null where the page has outlines of its own. */
function loneStates() { const rows = loneOutlets(); return rows.length && state.placeBuildings ? rows.map(r => state.placeBuildings.stateOf(r.key)) : null; }
/** The same in the words of every CityMETER demo; several outlets of one place are counted. */
function loneFact() {
  const found = loneStates();
  if (!found) return null;
  if (found.some(s => !s)) return {label: 'กำลังอ่านอาคารในแผนที่', state: 'loading'};
  const held = found.filter(s => s.how !== 'none');
  if (found.length === 1 || !held.length) return {label: buildingWords(found[0], {lang: LANG}), state: found[0].how};
  return {label: `พบอาคารตรงหมุด ${held.length.toLocaleString('th-TH')} จาก ${found.length.toLocaleString('th-TH')} สาขา`, detail: 'อ่านจากแผนที่ฐาน ยังไม่ยืนยันว่าเป็นอาคารของสาขา', state: 'map'};
}
/** A building was found after the camera came: drawn, said and framed, unless the reader has moved the map. */
function onLoneBuilding() {
  if (!state.loaded || !loneOutlets().length) return;
  updateSpatialLayers();
  renderPanel();
  if (state.moved || !state.framed) return;
  if (state.panel.mode === 'venue') { if (state.framed.n < 4 && loneBuildings().length) frameVenue(); }
  else if (!state.framed.lone && loneTargets().length) fitCurrent();
}

/* ---------- venue level (Luxury Brands 0.5 form) ---------- */
/**
 * Buildings drawn as data (js/venue-level.js): at district/unit level the
 * reference buildings of the venues the focused rows name (อาคารของสถานที่ —
 * the next crumb, clickable); at venue/store level the selection's buildings
 * from the spatial join, tagged with their evidence. An outlet without one gets the building the map has at its point,
 * or the nearest one (loneOutlets), and the panel says so.
 */
function displayedBuildings() {
  const m = M(), references = spatialData.peekReferences();
  if (state.panel.mode === 'store' || state.panel.mode === 'venue') {
    const own = tagVenueFeatures(state.spatial.summary?.collection, m, references, spatialSelectionRows());
    return own.features.length ? own : {type: 'FeatureCollection', features: loneBuildings()};
  }
  const lvl = level();
  return lvl === 'district' || lvl === 'unit' ? areaVenueBuildings(m, state.rows, references) : {type: 'FeatureCollection', features: []};
}

/** The open venue's own buildings in the displayed collection (reference first, else its rows' point buildings). */
function currentVenueHosts(joined) {
  const venue = currentVenue();
  if (!venue) return [];
  const rows = state.panel.mode === 'venue' ? state.filtered.filter(r => r.v === venue.index) : [rowByKey(state.panel.id)].filter(Boolean);
  return venueHostFeatures(joined, {venue, references: spatialData.peekReferences(), rowKeys: rows.map(r => r.key)});
}

/** Venue-level scene (Luxury Brands 0.5): quiet, see-through surroundings in the eye view; the venue solid drawn by the x-ray. */
function updateVenueScene(joined) {
  const site = (state.campus?.features() || []).map(({_ring, ...f}) => ({...f, properties: {...f.properties, height: f.properties.display_height_m, base: f.properties.display_base_m}}));
  state.venueHosts = [...(venueLevel() ? currentVenueHosts(joined) : openStore() ? joined.features : []), ...site];
  // The lit buildings get the corner of the buildings round them (js/look.js), on the map as in the x-ray.
  state.shapedAt = state.shaper?.step();
  state.map.getSource(CAMPUS_LAYER)?.setData({type: 'FeatureCollection', features: site.map(f => state.shaper.shaped(f))});
  state.massing?.setScene(cameraPreset() === 'eye' ? 'eye' : 'default', venueTargets(state.venueHosts));
  if (!state.xray) return;
  const css = getComputedStyle(document.documentElement);
  state.xray.update(xrayFeatures(state.venueHosts).map(f => state.shaper.shaped(f)), {colors: {fill: css.getPropertyValue('--map-active-layer').trim(), stroke: css.getPropertyValue('--map-selected-stroke').trim()}});
  state.xray.setEnabled(state.view3d);
}

/**
 * Frame the open store as the family does (js/look.js). One in a mall, and one whose building is not known, is seen at its point with
 * the neighbourhood in view; any other by its building: walls, roof and its own point.
 */
function frameStore(r, {instant = false} = {}) {
  const id = `${state.panel.mode}|${state.panel.id}`, was = state.framed?.id === id ? state.framed : null;
  const preset = cameraPreset(), targets = loneTargets(), lone = targets.length > 0 && preset !== 'plan' && !mobilePortrait(), anim = animate() && !instant;
  if (!was) state.moved = false;
  state.framed = {id, n: (was?.n || 0) + 1, lone, targets: targets.length};
  if (lone) frameSolid(targets, {preset, ...LOOK.frameOnOpen('lone'), points: [[r.lon, r.lat]], animate: anim});
  // A phone does not fit the building above its sheet: it is seen one step closer than a mall.
  else framePoint(state.map, [r.lon, r.lat], {preset, zoom: LOOK.open.zoom + (mobilePortrait() && targets.length ? 1 : 0), exact: !was || was.lone || !state.moved, offset: sheetOffset(), animate: anim});
}
/** Places whose stores are seen at their point with the neighbourhood in view, as in a mall: its whole site may still be on its way. */
const MALL_LIKE = /^(shopping_center|department_store|market|mixed_use|retail_complex)/;
/** The building an open store is framed by: the one its point falls in or the nearest; [] in a mall or a market, at a place with a checked building, or on a checked mall site. */
const loneTargets = () => ((venueLevel() && (state.panel.mode === 'venue' || state.spatial.summary?.referenceCount || MALL_LIKE.test(currentVenue()?.type || ''))) || (state.campus?.features() || []).length ? [] : venueTargets(xrayFeatures(displayedBuildings().features)));

/** The walls and the roof of some buildings (`{ring, height}`) and the ground `points` inside the padded view; `side`: the share of the view kept free on each side of a building of its own, which is framed with its roof however tall it is, because its pin stands there. */
function frameSolid(targets, {preset, maxZoom, points = [], side = 0, animate: anim = animate()} = {}) {
  const map = state.map, ground = [...targets.flatMap(t => t.ring), ...points].map(([lng, lat]) => [lng, lat, 0]);
  const roof = targets.flatMap(t => t.ring.map(([lng, lat]) => [lng, lat, t.height]));
  const bounds = ground.reduce((b, p) => b.extend([p[0], p[1]]), new maplibregl.LngLatBounds([ground[0][0], ground[0][1]], [ground[0][0], ground[0][1]]));
  const {clientHeight: h, clientWidth: w} = map.getContainer(), free = Math.max(48, Math.round(w * side));
  const padding = {top: Math.round(h * Math.max(side, preset === 'eye' ? 0.12 : 0.1)), bottom: Math.max(48, Math.round(h * side)), left: free, right: free};
  const foot = fitPitched(map, bounds, {preset, points: ground, padding, maxZoom, minZoom: 14.5, apply: false});
  fitPitched(map, bounds, {preset, points: [...ground, ...roof], padding, maxZoom, minZoom: side ? 14.5 : Math.max(14.5, (foot?.zoom ?? maxZoom) - 1), animate: anim});
}

/**
 * Frame the venue level. Two-point (`eye`) or model camera: the venue's buildings
 * — footprint and roof (projected with their display height) — and the venue's
 * store points stay inside the padded viewport; a tall tower may push the camera
 * out by at most one zoom level beyond the footprint fit so the pins stay readable
 * (the x-ray keeps the solid visible either way). Without buildings, the store
 * points. Plan (2D, or the strip above the open mobile sheet) uses the area fit.
 */
function frameVenue({instant = false} = {}) {
  const map = state.map;
  if (!map || !state.loaded) return;
  const venue = currentVenue(), id = `${state.panel.mode}|${state.panel.id}`;
  state.framed = {id, n: state.framed?.id === id ? state.framed.n + 1 : 1};
  if (state.framed.n === 1) state.moved = false;
  const rows = (state.panel.mode === 'venue' ? state.filtered.filter(r => r.v === venue?.index) : [rowByKey(state.panel.id)]).filter(r => r && hasPoint(r));
  const points = rows.map(r => [r.lon, r.lat]);
  const targets = venueTargets(state.venueHosts?.length ? state.venueHosts : currentVenueHosts(displayedBuildings()));
  const {ground, roof} = venueFramePoints(targets, points);
  if (!ground.length) return;
  const preset = cameraPreset();
  if (preset === 'plan' || sheetOpen()) {
    const xs = ground.map(p => p[0]), ys = ground.map(p => p[1]);
    fitBBox([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], {instant});
    return;
  }
  const anim = animate() && !instant;
  if (targets.length && !mobilePortrait()) {
    const bounds = ground.reduce((b, p) => b.extend([p[0], p[1]]), new maplibregl.LngLatBounds([ground[0][0], ground[0][1]], [ground[0][0], ground[0][1]]));
    const h = map.getContainer().clientHeight, base = pitchedPadding();
    const padding = {...base, top: Math.max(base.top, Math.round(h * (preset === 'eye' ? 0.12 : 0.1)))};
    const foot = fitPitched(map, bounds, {preset, points: ground, padding, maxZoom: 17.6, minZoom: 14.5, apply: false});
    const minZoom = Math.max(14.5, (foot?.zoom ?? 17.6) - 1);
    fitPitched(map, bounds, {preset, points: [...ground, ...roof], padding, maxZoom: 17.6, minZoom, animate: anim});
    return;
  }
  const center = [ground.reduce((a, p) => a + p[0], 0) / ground.length, ground.reduce((a, p) => a + p[1], 0) / ground.length];
  framePoint(map, center, {preset, zoom: 16, offset: sheetOffset(), animate: anim});
}

/** A click on a drawn building: a venue building opens its venue (the venue crumb); a point building its store. */
function onBuildingSelect(keys, {venueIndexes = []} = {}) {
  const target = buildingClickTarget({mode: state.panel.mode, id: state.panel.id, venueIndexes, storeKeys: keys,
    hasVenue: index => state.filtered.some(r => r.v === index), hasStore: key => state.filtered.some(r => r.key === key)});
  if (target?.type === 'venue') selectVenue(target.index);
  else if (target?.type === 'store') selectStore(target.key, {fly: false, showPopup: true, fromPin: true});
}

/* ---------- mobile sheet ---------- */
function openMobilePanel() {
  if (!mobilePortrait()) return;
  $('panel').classList.add('is-open');
  $('mobile-panel').setAttribute('aria-expanded', 'true');
  $('map-aha').hidden = true;
}
function closeMobilePanel() {
  const wasOpen = $('panel').classList.contains('is-open');
  $('panel').classList.remove('is-open');
  $('mobile-panel').setAttribute('aria-expanded', 'false');
  if (mobilePortrait()) {
    $('mobile-panel').focus({preventScroll: true});
    if (state.panel.mode === 'overview') renderPanel();
    if (wasOpen && state.loaded) fitCurrent();
    updateSpatialLayers();
  }
}

/* ---------- data loading ---------- */
function validProvinceFrames(value) {
  if (value?.type !== 'FeatureCollection' || !Array.isArray(value.features)) return false;
  return value.features.every(f => f?.type === 'Feature' && (f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon') && M().provinceByCode.has(f.id || f.properties?.code));
}

/** Browser back / forward (citymeter-shell): show the level the restored address names. */
function restoreFromHistory() {
  cancelPendingSelectionFit();
  for (const k of FIELDS) state.filters[k] = '';
  Object.assign(state, {sel: {...NO_SELECTION}, sub: '', metric: 'count', view: 'ranking', focusKeys: [], autoFocus: true, panel: {mode: 'overview', id: ''}, history: [], t: ''});
  restoreFromURL();
  if (waitFor(openRows(), restoreFromHistory)) return;
  state.popup?.remove(); state.popup = null;
  $('toggle-3d').setAttribute('aria-pressed', String(state.view3d));
  update({fit: true});
  if (state.panel.mode === 'store' || state.panel.mode === 'venue') armSelectionFit();
}

function wireEvents() {
  for (const type of ['mousedown', 'touchstart', 'wheel']) $('map').addEventListener(type, cancelPendingSelectionFit, {capture: true, passive: true});
  window.addEventListener('pagehide', e => { if (!e.persisted) { spatialRequest++; spatialData.dispose(); } });
  let timer;
  for (const f of FIELDS) $(f).addEventListener(f === 'search' ? 'input' : 'change', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.filters[f] = $(f).value.trim ? $(f).value.trim() : $(f).value;
      if (state.panel.mode === 'store' || state.panel.mode === 'venue') { state.panel = areaPanel(); state.history = []; }
      update({fit: false});
    }, f === 'search' ? 200 : 0);
  });
  $('province').addEventListener('change', () => { const p = M().provinceByAbbr.get($('province').value); selectArea(p ? {province: p.index} : {...NO_SELECTION}); });
  $('district').addEventListener('change', () => { const d = M().districtByCode.get($('district').value); selectArea(d ? {district: d.index} : {province: state.sel.province}); });
  $('unit').addEventListener('change', () => { const u = M().unitByKey.get($('unit').value); selectArea(u ? {unit: u.index} : {district: state.sel.district}); });
  $('filters').addEventListener('reset', () => setTimeout(() => { for (const k of FIELDS) state.filters[k] = ''; selectArea({...NO_SELECTION}); }, 0));
  $('filters').addEventListener('submit', e => e.preventDefault());
  for (const id of ['panel-view', 'filter-chips', 'map-aha', 'crumbs', 'legend-metric']) $(id).addEventListener('click', onPanelAction);

  const tabs = [...document.querySelectorAll('[data-view]')];
  tabs.forEach((b, i) => {
    b.onclick = () => { state.view = b.dataset.view; drawChart(); saveURL(); };
    b.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      tabs[j].focus(); tabs[j].click();
    });
  });

  $('fit-map').onclick = () => fitCurrent();
  $('country-map').onclick = () => selectArea({...NO_SELECTION});
  $('bangkok-map').onclick = () => { const p = M().provinceByCode.get('10'); selectArea({province: p.index}); };
  $('toggle-3d').onclick = toggle3d;
  $('toggle-eye').onclick = toggleTwoPoint;
  $('toggle-areas').onclick = () => { state.showAreas = !state.showAreas; $('toggle-areas').setAttribute('aria-pressed', String(state.showAreas)); updateSpatialLayers(); };
  $('mobile-panel').onclick = () => { $('panel').classList.contains('is-open') ? closeMobilePanel() : openMobilePanel(); };
  $('close-mobile-panel').onclick = closeMobilePanel;
  document.querySelector('.skip').onclick = () => { openMobilePanel(); $('dataset-title').focus(); };
  $('toggle-insights').onclick = () => openInsights($('insight-content').hidden);
  if (typeof ResizeObserver === 'function') new ResizeObserver(syncBottomPanel).observe($('insights')); else window.addEventListener('resize', syncBottomPanel);
  $('open-table').onclick = () => { $('results').hidden = false; closeMobilePanel(); $('toggle-table').focus(); };
  $('toggle-table').onclick = () => { $('results').hidden = true; $('open-table').focus(); };
  $('prev-page').onclick = () => { state.page--; renderTable(); };
  $('next-page').onclick = () => { state.page++; renderTable(); };
  $('theme').onchange = applyTheme;
  const colorMedia = matchMedia('(prefers-color-scheme: dark)');
  const onColorChange = () => { if ($('theme').value === 'auto') applyTheme(); };
  if (colorMedia.addEventListener) colorMedia.addEventListener('change', onColorChange); else colorMedia.addListener(onColorChange);
  matchMedia('(max-width: 760px) and (orientation: portrait)').addEventListener?.('change', () => { if (!mobilePortrait()) $('panel').classList.remove('is-open'); renderPanel(); });
}

/**
 * A part of the data that did not load is said on the page (citymeter-shell 0.6.0, js/shell/launch.js
 * `citymeter:partial`): what is missing and what that does to the result on screen, with a reload that keeps the
 * address. The words live here, by file: [Thai name, Thai effect, English name, English effect].
 */
const PARTIAL = {
  'parts': ['จุดละเอียดของบางจังหวัด', 'จุดของจังหวัดนั้นอาจคลาดได้ราวหนึ่งกิโลเมตร ชื่อและจำนวนยังใช้ได้', 'Exact points of some provinces', 'Points there may be off by about a kilometre; names and counts still hold'],
  'data/geo/provinces.json': ['กรอบจังหวัด', 'แผนที่ไม่แสดงขอบจังหวัด', 'Province outlines', 'The map shows no province outlines'],
  'subareas': ['ขอบเขตแขวง/ตำบล', 'หน้านี้แสดงได้ถึงระดับเขต/อำเภอ ตัวเลขของเขต/อำเภอยังครบ', 'Subdistrict outlines', 'The page goes down to districts only; the figures of a district are complete'],
  'basemap': ['แผนที่ฐาน', 'ถนน แหล่งน้ำ และอาคารพื้นหลังอาจไม่แสดง ข้อมูลในแผงและตารางยังใช้ได้', 'Basemap', 'Roads, water and background buildings may be missing; the panel and the table still work'],
  'data/brand-logos.json': ['โลโก้แบรนด์', 'แสดงชื่อแทนโลโก้', 'Brand logos', 'Names are shown instead of logos'],
  'data/register-refresh.json': ['สาขาจากทะเบียนวิจัย', 'แสดงเฉพาะสาขาจากข้อมูลชุดเดิมของ CityMETER', 'Stores from the research register', 'Only the stores of the earlier CityMETER data are shown'],
  'data/venue-logos.json': ['โลโก้สถานที่', 'แสดงชื่อแทนโลโก้', 'Venue logos', 'Names are shown instead of logos'],
  'trend': ['คนในพื้นที่รายเดือน', 'ไม่แสดงคนรายเดือนของพื้นที่ ตัวเลขสาขาและประชากรในแผงยังครบ', 'People in the area by month', 'The monthly count of people in the area is not shown; the store and population figures in the panel are complete'],
};
function partial(key) {
  const words = PARTIAL[key];
  if (!words || typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('citymeter:partial', {detail: {id: key, label: words[0], effect: words[1], labelEn: words[2], effectEn: words[3]}}));
}

async function init() {
  try {
    const resources = ['data/grocery.json', 'data/areas.json', 'data/geo/provinces.json', 'data/brand-logos.json', 'data/venue-logos.json', 'data/retail-refresh.json', 'data/register-refresh.json'];
    const results = await Promise.allSettled(resources.map(r => fetchJSON(r)));
    for (const i of [0, 1, 5]) if (results[i].status === 'rejected') throw results[i].reason;
    // A file that did not load is said on the page (citymeter-shell 0.6.0).
    resources.forEach((r, i) => { if (results[i].status === 'rejected') partial(r); });
    [state.raw, state.rawRegister] = [results[0].value, results[6].status === 'fulfilled' ? results[6].value : null];
    state.parts = allParts([openParts(state.raw, {fetchJSON, onChange: onParts, onError: e => { partial('parts'); console.warn('Part of the register unavailable', e?.message || e); }})]);
    if (state.rawRegister) state.parts.add(openParts(state.rawRegister, {fetchJSON, onChange: onRegisterParts, onError: e => { partial('parts'); console.warn('Part of the register unavailable', e?.message || e); }}));
    state.model = buildModel(results[0].value, results[1].value, results[5].value, results[6].status === 'fulfilled' ? results[6].value : null);
    if (results[2].status === 'fulfilled' && validProvinceFrames(results[2].value)) state.provinceGeo = results[2].value;
    else { state.provinceGeo = {type: 'FeatureCollection', features: []}; console.warn('Province frames unavailable', results[2].reason || 'invalid'); }
    const coverage = configureBrandLogos(results[3].status === 'fulfilled' ? results[3].value : {brands: []}, state.model.brands.map(b => ({brand: b.name})));
    if (!coverage.complete) console.warn('Brand logo coverage', coverage);
    const venueLogos = configureVenueLogos(results[4].status === 'fulfilled' ? results[4].value : {assets: []});
    if (!venueLogos.complete) console.warn('Venue logo registry', venueLogos);

    const m = state.model;
    fillSelect('brand', m.brands.filter(b => !b.closed).map(b => [b.id, b.name]), 'ทุกแบรนด์');
    fillSelect('type', m.types.map(t => [t.id, t.th]), 'ทุกประเภท');
    fillSelect('format', m.formatOptions.map(f => [f.id, f.name]), 'ทุกรูปแบบ');
    fillSelect('province', [...m.provinces].sort((a, b) => a.name.localeCompare(b.name, 'th')).map(p => [p.abbr, p.name]), 'ทุกจังหวัด');
    $('category-items').innerHTML = m.types.map(t => `<span><i class="category-swatch type-${esc(t.id)}" aria-hidden="true"></i>${esc(t.th)}</span>`).join('');

    restoreFromURL();
    // A link to a place opens on its exact point: its part is waited for a moment, never longer.
    if (openRows().length) await forParts(state.parts.need(partsOf(openRows())));
    $('toggle-3d').setAttribute('aria-pressed', String(state.view3d));
    try { $('theme').value = localStorage.getItem('citymeter-grocery-theme') || 'auto'; } catch {}
    applyTheme();
    wireEvents();
    // A name typed opens what it names (js/shell/finder.js; the names of this page: js/find.js).
    state.finder = installFinder({register: FIND, context: () => state.model});
    // A neighbourhood of this kind lies over the view: every shop it counts is on the map, whatever the page put in focus by itself.
    watchZone(() => { update(); });
    // A link to a district or a subdistrict waits a moment for the outlines of its province, so the page opens on it.
    if (openDistrict()) await Promise.race([subs.ensure(openDistrict()), new Promise(resolve => setTimeout(resolve, 2500))]);
    onOutlines.ready = true;
    update();
    if (state.panel.mode === 'store' || state.panel.mode === 'venue') armSelectionFit();
    if (state.panel.mode !== 'overview') openMobilePanel();
    state.started = true;
    window.dispatchEvent(new CustomEvent('citymeter:ready'));
    startMap();
  } catch (e) {
    window.dispatchEvent(new CustomEvent('citymeter:load-error', {detail: {message: 'โหลดข้อมูลสาขาไม่สำเร็จ กรุณาลองอีกครั้ง', resource: e.resource, status: e.status, phase: e.phase || 'startup', diagnostic: e.message}}));
    console.error(e);
  }
}

// Developer hook for live tuning in a browser console (not an API; may change without notice).
window.__citymeter = {state, get map() { return state.map; }, get xray() { return state.xray; }, update, fitCurrent, frameVenue, toggleTwoPoint, updateSpatialLayers, applyPreset: (name, opts) => state.map && applyPreset(state.map, name, opts), fitPitched: (b, opts) => state.map && fitPitched(state.map, b, opts), cameraPadding, buildMapStyle, selectArea, selectStore, selectVenue};

init();
