// The folder structure as rules on imports (type-only imports included):
// - src/game: the game itself (rules, cards, rooms, bots), with no platform:
//   it runs in Node, in the browser and in training, and imports nothing else.
// - src/server (Node) and src/client (the browser) build on it; neither
//   imports the other (the server serves the client's files, it does not run them).
// - training/ trains the bots from the game code; nothing else imports it.
// - Inside src/client, imports only point down the layers listed in
//   src/client/state.ts, and nothing imports main.ts.
import test from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const DIRS = ['src', 'training', 'scripts', 'test'];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const p = path.posix.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'runs' && e.name !== 'node_modules') out.push(...files(p)); } else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** Every module a file imports: repository paths for relative imports, else the specifier ('node:fs', 'peerjs'). */
function importsOf(file: string): string[] {
  const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const specs = [
    ...code.matchAll(/^\s*(?:import|export)\s[^'";]*?\bfrom\s+'([^']+)'/gm),
    ...code.matchAll(/^\s*import\s+'([^']+)'/gm),
    ...code.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g),
  ].map((m) => m[1]);
  return specs.map((s) => (s.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file), s)) : s));
}

const all = DIRS.flatMap(files);
const edges = all.flatMap((from) => importsOf(from).map((to) => ({ from, to })));
const under = (p: string, dir: string) => p.startsWith(dir + '/');
const broken = (rule: (e: { from: string; to: string }) => boolean) => edges.filter((e) => !rule(e)).map((e) => `${e.from} imports ${e.to}`);

test('the import scan finds the modules and their imports', () => {
  assert.ok(all.includes('src/client/main.ts') && all.includes('src/server/main.ts') && all.includes('training/train.ts'));
  assert.ok(edges.some((e) => e.from === 'src/client/main.ts' && e.to === 'src/client/state.ts'));
  for (const e of edges) if (e.to.startsWith('src/') || e.to.startsWith('training/')) assert.ok(all.includes(e.to), `${e.from}: ${e.to} does not exist`);
});

test('src/game imports nothing outside src/game: no Node, no browser, no packages', () => {
  assert.deepStrictEqual(broken(({ from, to }) => !under(from, 'src/game') || under(to, 'src/game')), []);
});

test('the server and the client build on the game code, never on each other', () => {
  assert.deepStrictEqual(broken(({ from, to }) => !under(from, 'src/server') || under(to, 'src/server') || under(to, 'src/game') || to.startsWith('node:')), []);
  assert.deepStrictEqual(broken(({ from, to }) => !under(from, 'src/client') || under(to, 'src/client') || under(to, 'src/game') || to === 'peerjs'), []);
});

test('bot training uses only the game code, and nothing but its own scripts imports it', () => {
  assert.deepStrictEqual(broken(({ from, to }) => !under(from, 'training') || under(to, 'training') || under(to, 'src/game') || to.startsWith('node:')), []);
  assert.deepStrictEqual(broken(({ from, to }) => under(from, 'training') || !under(to, 'training')), []);
});

// The browser code's layers, lowest first (see src/client/state.ts).
const LAYERS: [number, (p: string) => boolean][] = [
  [0, (p) => under(p, 'src/client/ui') || ['keys', 'places', 'seats'].some((m) => p === `src/client/${m}.ts`)],
  [1, (p) => p === 'src/client/state.ts'],
  [2, (p) => p === 'src/client/nav.ts' || p === 'src/client/pacing.ts'],
  [3, (p) => under(p, 'src/client/play')],
  [4, (p) => under(p, 'src/client/views')],
  [5, (p) => p === 'src/client/keyboard.ts'],
  [6, (p) => p === 'src/client/main.ts'],
];
const layer = (p: string) => {
  const l = LAYERS.find(([, is]) => is(p));
  if (!l) throw new Error(`${p}: in no layer (add it to LAYERS)`);
  return l[0];
};

test('in the browser code, imports only point down the layers', () => {
  const client = edges.filter((e) => under(e.from, 'src/client') && under(e.to, 'src/client'));
  assert.ok(client.length > 100);
  assert.deepStrictEqual(client.filter((e) => layer(e.to) > layer(e.from)).map((e) => `${e.from} (layer ${layer(e.from)}) imports ${e.to} (layer ${layer(e.to)})`), []);
});
