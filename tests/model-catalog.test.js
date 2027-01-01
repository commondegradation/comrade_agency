'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('model catalog requests purchases by email without exposing download links', () => {
  const element = { innerHTML: '' };
  const window = {
    U: {
      qs: () => element,
      esc: (value) => String(value).replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[char]))
    },
    S: { data: { ui: { locale: 'ru' } } },
    Views: {}
  };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/views-pages.js', 'utf8'), { window });
  window.Views.renderModelCatalog();

  for (const model of ['comrade_mind_7b', 'comrade_obsidian_7b', 'comrade_ledger_7b', 'comrade_pi_7b']) {
    assert.ok(element.innerHTML.includes(model));
    assert.ok(element.innerHTML.includes(encodeURIComponent(`Model inquiry: ${model}`)));
  }
  assert.equal((element.innerHTML.match(/mailto:comradeai@icloud\.com/g) || []).length, 4);
  assert.match(element.innerHTML, /От 2 000 ₽/);
  assert.match(element.innerHTML, /не принимает оплату и не скачивает файлы/);
  assert.match(element.innerHTML, /адаптеры не продаются/);
  assert.doesNotMatch(element.innerHTML, /https:\/\/huggingface\.co/);
});
