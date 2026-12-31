import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Deliberate allowlist: never crawl the checkout or copy configuration/private files.
export const pages = ['index.html', 'C#/csharp.html', 'DSA/algorithms.html',
  'DSA/question-tracker.html', 'DSA/program.html', 'DSA/interview-questions.html',
  'DSA/revision.html', 'DSA/revision-trees.html', 'DSA/revision-graphs.html',
  'DSA/revision-linked-lists.html', 'DSA/revision-stacks-queues.html',
  'DSA/revision-heaps.html', 'DSA/revision-recursion-backtracking.html',
  'DSA/revision-greedy-intervals.html', 'DSA/revision-dynamic-programming.html',
  'DSA/revision-tries.html', 'DSA/revision-union-find.html',
  'DSA/revision-search-sort-selection.html', 'DSA/revision-bit-manipulation-math.html',
  'DSA/revision-range-queries.html',
  'LLD/lld.html', 'HLD/hld.html'];
export const scriptsIn = html => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
export function readPage(page) {
  if (!pages.includes(page)) throw new Error('Page is not in the public allowlist');
  const path = resolve(root, page);
  if (lstatSync(path).isSymbolicLink() || realpathSync(path) !== path) throw new Error('Symlinked pages are not allowed');
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
}
export function policyFor(html) {
  const hashes = scriptsIn(html).map(([, , code]) => "'sha256-" + createHash('sha256').update(code).digest('base64') + "'");
  return "default-src 'none'; script-src " + (hashes.join(' ') || "'none'") +
    "; script-src-attr 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; object-src 'none'";
}
const meta = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/g;
export function checkPages() {
  for (const page of pages) {
    const html = readPage(page);
    const expected = `<meta http-equiv="Content-Security-Policy" content="${policyFor(html)}">`;
    if ([...html.matchAll(meta)].length !== 1 || !html.includes(expected)) throw new Error(`${page}: run node scripts/site.mjs --update-csp`);
    if (html.indexOf(expected) > html.indexOf('<style>')) throw new Error(`${page}: CSP must precede content`);
    // Include JS-generated markup in the handler check.
    if (/<[a-z][^<>]*\son[a-z]+\s*=/i.test(html) || /(?:href|src)\s*=\s*["']\s*javascript:/i.test(html)) throw new Error(`${page}: inline executable markup`);
    for (const [, attrs, code] of scriptsIn(html)) {
      if (attrs.trim()) throw new Error(`${page}: unexpected script attributes`);
      new Script(code, { filename: page });
    }
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2];
  if (mode === '--update-csp') {
    for (const page of pages) {
      let html = readPage(page);
      const tag = `<meta http-equiv="Content-Security-Policy" content="${policyFor(html)}">`;
      html = html.match(meta) ? html.replace(meta, tag) : html.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n' + tag);
      writeFileSync(resolve(root, page), html);
    }
  }
  checkPages();
  if (mode === '--build') {
    // Require a fresh directory: never delete/copy an arbitrary existing tree.
    mkdirSync(resolve(root, '_site'));
    for (const page of pages) {
      const target = resolve(root, '_site', page);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(resolve(root, page), target);
    }
  }
  console.log(`Validated ${pages.length} public pages${mode === '--build' ? ' and built _site' : ''}.`);
}
