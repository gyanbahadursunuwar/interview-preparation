import test from 'node:test';
import assert from 'node:assert/strict';
import { Script, createContext } from 'node:vm';
import { checkPages, pages, readPage, scriptsIn } from '../scripts/site.mjs';

test('every page has matching CSP hashes and syntactically valid scripts', checkPages);

const algorithmCode = scriptsIn(readPage('DSA/algorithms.html'))[0][2];
const context = createContext({ window: { matchMedia: null } });
// Exercise the actual parsers/builders, stopping before browser UI initialization.
new Script(algorithmCode.slice(0, algorithmCode.indexOf('ALGOS.forEach((a, i) =>')) +
  'globalThis.api = { PARSE, ALGOS, Player, esc }; })();').runInContext(context, { timeout: 2000 });
const { PARSE, ALGOS, Player, esc } = context.api;

test('all 28 animations build with defaults and every declared dropdown combination', () => {
  assert.equal(ALGOS.length, 28);
  let combinations = 0;
  for (const spec of ALGOS) {
    let cases = [{}];
    for (const input of spec.inputs || []) {
      const values = input.type === 'select' ? input.opts.map(([v]) => v) : [input.v];
      cases = cases.flatMap(current => values.map(raw => {
        const parsed = PARSE[input.type](raw, input);
        assert.equal(parsed.err, undefined, spec.id);
        return { ...current, [input.k]: parsed.v };
      }));
    }
    for (const vals of cases) {
      context.spec = spec; context.vals = vals;
      const frames = new Script('spec.build(vals)').runInContext(context, { timeout: 2000 });
      assert.ok(frames.length > 0 && frames.length < 10000, spec.id);
      combinations++;
    }
  }
  assert.ok(combinations > 100);
});

test('user input parsers reject script markup, forged dropdowns, and invalid values', () => {
  const payloads = ['<img src=x onerror=alert(1)>', '<svg onload=alert(1)>', '"><script>alert(1)</script>', 'javascript:alert(1)', '__proto__'];
  for (const spec of ALGOS) for (const input of spec.inputs || []) {
    for (const payload of payloads) assert.ok(PARSE[input.type](payload, input).err, `${spec.id}/${input.k}`);
    if (input.type === 'select') assert.ok(PARSE.select('unknown-option', input).err);
  }
  assert.ok(PARSE.int('Infinity', {}).err);
  assert.ok(PARSE.nums('1 2 NaN', {}).err);
  assert.ok(PARSE.grid01('01 1').err);
  assert.ok(PARSE.words('toolongword', {}).err);
  assert.ok(PARSE.intervals('4-2', {}).err);
  assert.ok(Player.prototype.parse.call({ spec: { inputs: [{ k: 's', label: 'text', type: 'str' }] }, form: { elements: { s: { value: 'a'.repeat(2049) } } } }).err);
  assert.equal(esc('<b>"&</b>'), '&lt;b&gt;&quot;&amp;&lt;/b&gt;');
});

test('corrupt, wrong-shaped, and unavailable saved progress do not break guides', () => {
  for (const page of pages.filter(p => /csharp|program\.html|hld|lld|algorithms/.test(p))) {
    const code = scriptsIn(readPage(page))[0][2];
    const start = code.indexOf(page.includes('algorithms') ? 'const KEY =' : 'var KEY =');
    const end = code.indexOf(page.includes('algorithms') ? 'const updateProgress' : 'var cards =', start);
    const load = code.slice(start, end) + '\nglobalThis.result = saved;';
    for (const raw of ['{broken', '{}', 'null', '42', '"abc"', '[null,{},7,"safe-id"]', undefined]) {
      const sandbox = createContext({ document: { body: { dataset: {} } }, localStorage: { getItem() { if (raw === undefined) throw Error('blocked'); return raw; } } });
      new Script(load).runInContext(sandbox, { timeout: 1000 });
      assert.deepEqual([...sandbox.result], raw === '[null,{},7,"safe-id"]' ? ['safe-id'] : [], page);
    }
  }
});

test('tracker validates saved IDs, escapes markup, and restricts practice URLs', () => {
  const code = scriptsIn(readPage('DSA/question-tracker.html'))[0][2];
  const end = code.indexOf('    function priorityBand');
  for (const raw of ['{broken', '{}', 'null', '"two-sum"', '["two-sum","<img onerror=alert(1)>",{}]', undefined]) {
    const sandbox = createContext({ URL, document: { getElementById: () => ({}) }, localStorage: { getItem() { if (raw === undefined) throw Error('blocked'); return raw; } } });
    new Script(code.slice(0, end) + 'globalThis.api = {done, esc, problemUrl}; })();').runInContext(sandbox, { timeout: 1000 });
    assert.deepEqual([...sandbox.api.done], raw?.startsWith('["two-sum"') ? ['two-sum'] : []);
    assert.equal(sandbox.api.esc('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    assert.equal(sandbox.api.problemUrl({ url: 'javascript:alert(1)' }), '#');
    assert.equal(sandbox.api.problemUrl({ url: 'https://untrusted.example/' }), '#');
    assert.equal(sandbox.api.problemUrl({ slug: 'two-sum' }), 'https://leetcode.com/problems/two-sum/');
  }
});

test('local navigation stays within the public pages under /interview/', () => {
  for (const page of pages) {
    const base = new URL(page.split('/').map(encodeURIComponent).join('/'), 'https://example.test/interview/');
    for (const [, href] of readPage(page).matchAll(/href="([^"]*)"/g)) {
      if (href.includes('${') || href.includes("' +") || href.startsWith('https://') || href.startsWith('#')) continue;
      const url = new URL(href, base);
      assert.ok(url.pathname.startsWith('/interview/'), `${page}: ${href}`);
      const target = decodeURIComponent(url.pathname.slice('/interview/'.length)) || 'index.html';
      assert.ok(pages.includes(target), `${page}: ${href}`);
    }
  }
});
