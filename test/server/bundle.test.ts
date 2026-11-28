import test from 'node:test';
import assert from 'node:assert';
import { bundle, clientModules } from '../../src/server/bundle.ts';

test('the browser code is found by its imports and packs into one script', () => {
  const paths = clientModules().map((m) => m.path);
  assert.strictEqual(paths[paths.length - 1], 'src/client/main.ts'); // modules come before what imports them
  for (const p of ['src/game/engine.ts', 'src/game/room.ts', 'src/game/bots/index.ts', 'src/client/ui/anim.ts', 'src/client/views/table/table.ts']) assert.ok(paths.includes(p), p);
  assert.ok(!paths.includes('src/game/types.ts')); // imported for its types only
  const js = bundle();
  assert.doesNotThrow(() => new Function(js)); // it parses (running it needs a page)
});
