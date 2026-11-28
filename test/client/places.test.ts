// The tab's address names what it shows: paths on the game's server, the page's
// own path plus query and hash in the single-file build and the artifact.
import test from 'node:test';
import assert from 'node:assert';
import * as Places from '../../src/client/places.ts';
import type { Address, Place } from '../../src/client/places.ts';

const at = (url: string): Address => { const u = new URL(url, 'https://gem.example'); return { pathname: u.pathname, search: u.search, hash: u.hash }; };
const room = (code: string): Place => ({ room: code, screen: 'main' });
const home: Place = { room: null, screen: 'main' };
const device: Place = { room: null, screen: 'device' };
const local: Place = { room: null, screen: 'local' };
const watch: Place = { room: null, screen: 'watch' };
const watching: Place = { room: null, screen: 'watching' };

test('places: on the server, each view is a path', () => {
  const cases: [string, Place][] = [
    ['/', home], ['/ABCD', room('ABCD')], ['/device', device], ['/local', local],
    ['/watch', watch], ['/watching', watching],
    ['/abcd', room('ABCD')], ['/ABCD/', room('ABCD')], // typed by hand
    ['/ABCDE', home], ['/AB1D', home], ['/nowhere', home], ['/index.html', home], // unknown: home
    ['/?room=efgh', room('EFGH')], ['/#device', device], ['/index.html?room=EFGH', room('EFGH')], // links from before
    ['/ABCD?room=EFGH', room('ABCD')], ['/device#local', device], // the path wins
  ];
  for (const [url, place] of cases) assert.deepStrictEqual(Places.parse(at(url), true), place, url);
  assert.strictEqual(Places.format(room('ABCD'), at('/'), true), '/ABCD');
  assert.strictEqual(Places.format(home, at('/ABCD'), true), '/');
  assert.strictEqual(Places.format(device, at('/'), true), '/device');
  assert.strictEqual(Places.format(local, at('/device'), true), '/local');
  assert.strictEqual(Places.format(watching, at('/watch'), true), '/watching');
  // no screen name is four letters long: it would be a room code
  for (const screen of ['device', 'local', 'watch', 'watching']) assert.notStrictEqual(screen.length, 4);
  // other parameters stay; the old room parameter and the hash go
  assert.strictEqual(Places.format(room('ABCD'), at('/?peer=localhost:9000&room=EFGH#device'), true), '/ABCD?peer=localhost%3A9000');
  assert.strictEqual(Places.format(home, at('/?room=EFGH'), true), '/');
});

test('places: without a server for every path, the page keeps its path and says the rest after it', () => {
  const page = '/gem/index.html';
  const cases: [string, Place][] = [
    [page, home], [`${page}?room=abcd`, room('ABCD')], [`${page}#device`, device], [`${page}#local`, local],
    [`${page}#watch`, watch], [`${page}#watching`, watching],
    [`${page}#nope`, home], ['/ABCD', home], ['/device', home], // paths mean nothing here
  ];
  for (const [url, place] of cases) assert.deepStrictEqual(Places.parse(at(url), false), place, url);
  assert.strictEqual(Places.format(room('ABCD'), at(page), false), `${page}?room=ABCD`);
  assert.strictEqual(Places.format(device, at(`${page}?room=ABCD`), false), `${page}#device`);
  assert.strictEqual(Places.format(local, at(page), false), `${page}#local`);
  assert.strictEqual(Places.format(home, at(`${page}?peer=x&room=ABCD#local`), false), `${page}?peer=x`);
});

test('places: every place reads back from its own address, in both forms', () => {
  for (const paths of [true, false]) {
    for (const place of [home, device, local, watch, watching, room('ABCD'), room('ZZZZ')]) {
      for (const from of ['/', '/EFGH', '/x/index.html?room=EFGH#device', '/?peer=p']) {
        const url = Places.format(place, at(from), paths);
        assert.deepStrictEqual(Places.parse(at(url), paths), place, `${paths ? 'paths' : 'query'}: ${url}`);
      }
    }
  }
});

test('places: an invite link is the room alone', () => {
  assert.strictEqual(Places.invite('ABCD', 'https://gem.example', '/ABCD', true), 'https://gem.example/ABCD');
  assert.strictEqual(Places.invite('ABCD', 'https://gem.example', '/gem/index.html', false), 'https://gem.example/gem/index.html?room=ABCD');
});
