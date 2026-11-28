// The browser code is ES modules written in TypeScript (src/client and the
// game code it imports from src). This finds those modules by following the
// relative imports from the entry point and strips their types with Node's
// own type stripper, which leaves plain JavaScript in the same places (line
// and column numbers are kept). Then:
// - the server serves each module as it is, as a native ES module;
// - bundle() packs them into one classic script for the single-file build.
//
// Only the module syntax our code uses is supported, and anything else is an
// error rather than a silently broken bundle: relative imports of .ts files
// (`import { a, b as c } from './x.ts'`, `import * as X from './x.ts'`,
// `import type ...`) and exported const, function and class declarations
// (`export const`, not `export let`, so no binding ever changes after import).

import * as fs from 'node:fs';
import * as path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const ROOT = path.join(import.meta.dirname, '..', '..');
export const CLIENT_ENTRY = 'src/client/main.ts';

export interface ClientModule {
  /** Path from the repository root, with forward slashes; the server serves it at /<path>. */
  path: string;
  /** JavaScript: the source with its types stripped. */
  code: string;
}

const IMPORT = /^import\s+(\*\s+as\s+[\w$]+|\{[^}]*\})\s+from\s+'([^']+)';?/gm;
const EXPORT_DECL = /^export\s+((?:async\s+)?function\*?|class|const)\s+([\w$]+)/gm;
const EXPORT_LIST = /^export\s*\{([^}]*)\}\s*;?\s*$/gm;
const MODULE_SYNTAX = /^\s*(import|export)\b(?!\s*\()/m;

const resolve = (from: string, spec: string) => {
  if (!/^\.\.?\//.test(spec) || !spec.endsWith('.ts')) throw new Error(`${from}: only relative imports of .ts files are supported ('${spec}')`);
  return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
};

/** The modules the browser needs, each after the modules it imports. */
export function clientModules(entry = CLIENT_ENTRY): ClientModule[] {
  const done = new Map<string, ClientModule>();
  const visiting = new Set<string>();
  const visit = (file: string) => {
    if (done.has(file)) return;
    if (visiting.has(file)) throw new Error(`Import cycle through ${file}`);
    visiting.add(file);
    const code = stripTypeScriptTypes(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    for (const [, , spec] of code.matchAll(IMPORT)) visit(resolve(file, spec));
    const rest = code.replace(IMPORT, '');
    const other = /^\s*import\b(?!\s*\()/m.exec(rest);
    if (other) throw new Error(`${file}: unsupported import near "${rest.slice(other.index, other.index + 60).trim()}"`);
    visiting.delete(file);
    done.set(file, { path: file, code });
  };
  visit(entry);
  return [...done.values()];
}

// One module as a function body: its imports read the exports of modules
// already run, and it returns its own exports.
function wrap(m: ClientModule) {
  if (m.code.includes('__modules')) throw new Error(`${m.path}: the name __modules is used by the bundle`);
  const exported: string[] = [];
  const body = m.code
    .replace(IMPORT, (_, what: string, spec: string) => {
      const from = `__modules[${JSON.stringify(resolve(m.path, spec))}]`;
      if (what.startsWith('*')) return `const ${what.replace(/^\*\s+as\s+/, '')} = ${from};`;
      const names = what.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
      if (!names.length) throw new Error(`${m.path}: '${spec}' is imported for its types only: write \`import type\``);
      return `const { ${names.map((n) => n.replace(/\s+as\s+/, ': ')).join(', ')} } = ${from};`;
    })
    .replace(EXPORT_DECL, (_, kind: string, name: string) => { exported.push(name); return `${kind} ${name}`; })
    .replace(EXPORT_LIST, (_, list: string) => {
      for (const item of list.split(',').map((s) => s.trim()).filter(Boolean)) {
        const [local, as = local] = item.split(/\s+as\s+/);
        exported.push(as === local ? local : `${as}: ${local}`);
      }
      return '';
    });
  const left = MODULE_SYNTAX.exec(body);
  if (left) throw new Error(`${m.path}: unsupported module syntax near "${body.slice(left.index, left.index + 60).trim()}"`);
  return `__modules[${JSON.stringify(m.path)}] = (function () {\n${body}\nreturn { ${exported.join(', ')} };\n})();\n`;
}

/** All the browser code as one classic script (it runs the entry module). */
export function bundle(entry = CLIENT_ENTRY): string {
  return `(function () {\n'use strict';\nconst __modules = {};\n${clientModules(entry).map(wrap).join('')}})();\n`;
}
