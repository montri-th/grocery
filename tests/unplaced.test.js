/** An open store without a point of its own: the map shows the area it is in (js/app.js#fitCurrent, #selectStore). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const part = head => { const i = app.indexOf(`\n${head}`); assert.ok(i >= 0, head); return app.slice(i, app.indexOf('\n}\n', i)); };

test('a store without a point shows the area it is in, never where the last view happened to stand', () => {
  assert.doesNotMatch(part('function fitCurrent('), /panel\.mode === 'store'\) return/);
  assert.match(part('function selectStore('), /\} else if \(state\.loaded\) \{[\s\S]*if \(wantsFit\) fitCurrent\(\);/);
});
