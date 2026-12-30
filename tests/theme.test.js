'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('color scheme preference is preserved and invalid values fall back to classic', async () => {
  const window = {
    U: { debounce: (fn) => fn },
    comrade: { store: { get: async () => ({ chats: [], ui: { palette: 'ocean' } }) } }
  };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/store.js', 'utf8'), { window });

  assert.equal((await window.S.load()).ui.palette, 'ocean');

  window.comrade.store.get = async () => ({ chats: [], ui: { palette: 'not-a-scheme' } });
  assert.equal((await window.S.load()).ui.palette, 'classic');
});

test('app applies only supported color schemes to the document', () => {
  const documentElement = { dataset: {} };
  const window = {
    S: { data: { ui: { theme: 'dark', palette: 'graphite' } } },
    U: { qs: () => null },
    addEventListener: () => {}
  };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/app.js', 'utf8'), {
    window,
    document: { documentElement }
  });

  window.App.applyTheme();
  assert.equal(documentElement.dataset.theme, 'dark');
  assert.equal(documentElement.dataset.palette, 'graphite');

  window.S.data.ui.palette = 'invalid';
  window.App.applyTheme();
  assert.equal(documentElement.dataset.palette, 'classic');
});
