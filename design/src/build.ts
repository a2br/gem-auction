// Packs redesign.src.html, its fonts and its screenshots into one
// self-contained page: design/redesign.html.
//   node design/src/build.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const b64 = (f: string) => readFileSync(join(here, f)).toString('base64');
const img = (f: string) => `data:image/jpeg;base64,${b64(`img/${f}.jpg`)}`;

const out = readFileSync(join(here, 'redesign.src.html'), 'utf8')
  .replace('__FRAUNCES__', b64('fonts/fraunces-latin-opsz-normal.woff2'))
  .replace('__INTER__', b64('fonts/inter-latin-wght-normal.woff2'))
  .replace(/__IMG_([A-Z]+)__/g, (_, name: string) => img(`before-${name.toLowerCase()}`));
writeFileSync(join(here, '..', 'redesign.html'), out);
console.log(`design/redesign.html: ${Math.round(out.length / 1024)} KB`);
