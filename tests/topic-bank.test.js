'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const bank = require('../src/main/services/topic-bank');

test('learns searchable topics only from user text and returns relevant notes', () => {
  const notes = bank.learn([], 'Я предпочитаю короткие инструкции для Python проектов.', 'My chat', 10);
  assert.ok(notes.some((note) => note.topic === 'python'));
  assert.deepEqual(bank.context(notes, 'Какой формат Python инструкции мне подходит?')[0], {
    topic: 'python',
    content: 'Я предпочитаю короткие инструкции для Python проектов.',
    source: 'My chat'
  });
  assert.deepEqual(bank.context(notes, ''), []);
});

test('deduplicates and caps saved topics', () => {
  const first = bank.learn([], 'Remember my gardening preferences and tomatoes.', 'chat', 1);
  assert.deepEqual(bank.learn(first, 'Remember my gardening preferences and tomatoes.', 'chat', 2), first);
  const full = Array.from({ length: 200 }, (_, index) => ({
    topic: `old-${index}`, content: 'old', createdAt: index
  }));
  const next = bank.learn(full, 'My favorite astronomy telescope uses mirrors.', 'chat', 300);
  assert.equal(next.length, 200);
  assert.ok(!next.some((note) => note.topic === 'old-0'));
});
