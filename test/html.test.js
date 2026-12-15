const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const jsFiles = fs.readdirSync(path.join(root, 'js')).map(f => [f, fs.readFileSync(path.join(root, 'js', f), 'utf8')]);

test('CSP, referrer and noscript', () => {
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html);
  assert.ok(csp, 'meta CSP');
  assert.match(csp[1], /script-src 'self'/);
  assert.match(csp[1], /style-src 'self'/);
  assert.doesNotMatch(csp[1], /unsafe-inline|unsafe-eval|frame-ancestors/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.match(html, /<noscript>/);
});

test('no inline handlers, inline styles or inline scripts', () => {
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  assert.doesNotMatch(html, /\sstyle="/i);
  assert.doesNotMatch(html, /<script>(?!<\/script>)/);
  assert.doesNotMatch(html, /<style/);
});

test('tabs, dialog, labels and links', () => {
  assert.match(html, /role="tablist"/);
  for (const id of ['learn', 'simulate', 'challenge', 'checker', 'headers']) {
    assert.match(html, new RegExp(`role="tab" id="tab-${id}" aria-controls="${id}" aria-selected="(true|false)"`));
    assert.match(html, new RegExp(`id="${id}" class="tab-content[^"]*" role="tabpanel" aria-labelledby="tab-${id}"`));
  }
  assert.match(html, /<dialog id="help-modal"[^>]*aria-labelledby="help-title"/);
  for (const [, id] of html.matchAll(/<label for="([^"]+)"/g)) assert.match(html, new RegExp(`id="${id}"`), id);
  for (const [tag] of html.matchAll(/<button\b[^>]*>/g)) assert.match(tag, /type="button"|type="submit"/, tag);
  for (const [tag] of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) assert.match(tag, /rel="noopener noreferrer"/);
});

test('scripts avoid innerHTML, style writes, alert and inline handlers', () => {
  for (const [name, src] of jsFiles) {
    for (const bad of ['innerHTML', 'insertAdjacentHTML', 'outerHTML', '.style.', 'alert(', 'onclick', 'eval(', 'fetch(', 'XMLHttpRequest']) {
      assert.ok(!src.includes(bad), `${name} contains ${bad}`);
    }
  }
});

test('the core does not use the DOM', () => {
  for (const name of ['mailauth-core.js', 'mailauth-tools.js', 'mailauth-data.js', 'challenge-logic.js']) {
    const src = jsFiles.find(([f]) => f === name)[1];
    assert.ok(!/document\.|window\.|localStorage/.test(src), name);
  }
});

test('script order: dictionary and core before the UI', () => {
  const order = [...html.matchAll(/<script src="js\/([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(order, ['i18n.js', 'mailauth-core.js', 'mailauth-tools.js', 'mailauth-data.js', 'main.js', 'learn.js', 'simulate.js',
    'challenge-logic.js', 'challenge.js', 'checker.js', 'headers.js']);
});

for (const [script, prefix, fields] of [
  ['checker.js', 'lint', ['lint-spf-input', 'lint-dmarc-input']],
  ['headers.js', 'header', ['header-input']]
]) {
  test(script + ' clears old results on edit and waits for another run after language changes', () => {
    const elements = new Map();
    const makeElement = () => ({
      value: '', children: [], append(...nodes) { this.children.push(...nodes); },
      replaceChildren(...nodes) { this.children = nodes; },
      addEventListener(name, fn) { this[name] = fn; }
    });
    const getElementById = id => {
      if (!elements.has(id)) elements.set(id, makeElement());
      return elements.get(id);
    };
    const document = { ...makeElement(), getElementById, createElement: makeElement };
    require('node:vm').runInNewContext(jsFiles.find(([name]) => name === script)[1], {
      document, I18n: { t: key => key }, MailAuthData: { LINT_SAMPLES: {}, HEADER_SAMPLES: {} }, MailAuthTools: { readHeaders: () => [] }
    });
    document.DOMContentLoaded();
    const results = getElementById(prefix + '-results');
    for (const id of fields) {
      getElementById(prefix + '-run').click();
      const previous = results.children[0];
      assert.ok(previous);
      document.languagechange();
      assert.notEqual(results.children[0], previous);
      const input = getElementById(id);
      input.value = 'edited';
      input.input();
      assert.equal(results.children.length, 0);
      document.languagechange();
      assert.equal(results.children.length, 0);
      assert.equal(input.value, 'edited');
      input.value = '';
    }
  });
}
