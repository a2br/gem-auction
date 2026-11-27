import test from 'node:test';
import assert from 'node:assert';
import { bundle, clientModules } from '../scripts/bundle.ts';

test('the browser code is found by its imports and packs into one script', () => {
  const paths = clientModules().map((m) => m.path);
  assert.strictEqual(paths[paths.length - 1], 'src/client/app.ts'); // modules come before what imports them
  for (const p of ['src/engine.ts', 'src/room.ts', 'src/bots/index.ts', 'src/client/anim.ts']) assert.ok(paths.includes(p), p);
  assert.ok(!paths.includes('src/types.ts')); // imported for its types only
  const js = bundle();
  assert.doesNotThrow(() => new Function(js)); // it parses (running it needs a page)
});
