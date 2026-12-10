'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function artifactApi() {
  const window = {
    U: {
      artifactKind: (lang, _code, name) => ({
        ext: lang === 'python' ? 'py' : lang === 'md' ? 'md' : lang,
        mime: lang === 'md' ? 'text/markdown' : 'text/plain',
        label: lang.toUpperCase(),
        name
      })
    }
  };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/artifacts.js', 'utf8'), { window });
  return window.Artifact;
}

function markdownApi() {
  const window = { Artifact: artifactApi() };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/util.js', 'utf8'), { window });
  return window.U;
}

test('does not create artifacts from assistant prose without code blocks', () => {
  const api = artifactApi();
  assert.equal(api.build('# Summary\n\nA useful answer.', { name: 'Research chat' }), null);
});

test('extracts code without surrounding assistant prose', () => {
  const api = artifactApi();
  const artifact = api.build('Here is code:\n```js\nconsole.log("hi");\n```', { name: 'Code chat' });
  assert.equal(artifact.mode, 'plain');
  assert.equal(artifact.code, 'console.log("hi");');
  assert.equal(api.build('  \n ', { name: 'Empty chat' }), null);
});

test('highlights code tokens and escapes markup', () => {
  const html = artifactApi().highlight('const count = 2; // <unsafe>', 'js');
  assert.match(html, /class="tok-keyword">const/);
  assert.match(html, /class="tok-number">2/);
  assert.match(html, /&lt;unsafe&gt;/);
  assert.doesNotMatch(html, /<unsafe>/);
});

test('Markdown code blocks use syntax highlighting while prose HTML stays escaped', () => {
  const html = markdownApi().md('Text <img src=x>\n\n```js\nconst value = 2;\n```');
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /class="tok-keyword">const/);
  assert.match(html, /class="tok-number">2/);
});

test('think blocks are removed while text after the closing tag stays visible', () => {
  const U = markdownApi();
  assert.equal(U.stripThink('Visible <think>private reasoning</think> final.'), 'Visible  final.');
  assert.equal(U.stripThink('<THINK>\nprivate\n</THINK>\nAnswer.'), '\nAnswer.');
  assert.equal(U.stripThink('Visible <think>unfinished reasoning'), 'Visible ');
});
