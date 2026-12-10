'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { install } = require('./helpers/mock-electron');
const mock = install();
const { createEngineManager } = require('../src/main/services/local-engine');

class FakeChild extends EventEmitter {
  constructor() {
    super();
    this.stdout = new EventEmitter();
    this.stderr = new EventEmitter();
    this.writes = [];
    this.stdin = {
      writable: true,
      write: (line, callback) => {
        this.writes.push(JSON.parse(line));
        if (callback) callback();
        return true;
      }
    };
  }
  kill() {
    this.emit('close', null, 'SIGTERM');
    return true;
  }
  send(value) {
    this.stdout.emit('data', Buffer.from(`${JSON.stringify(value)}\n`));
  }
}

function tick() {
  return new Promise((resolve) => setImmediate(resolve));
}

test('starts one local model process and forwards streamed generation output', async () => {
  let child;
  let launches = 0;
  const manager = createEngineManager({
    spawnProcess: () => { launches++; child = new FakeChild(); return child; },
    existsSync: () => true,
    isPackaged: false
  });
  const events = [];
  const resultPromise = manager.generate({
    modelPath: '/models/local.gguf', contextSize: 4096, gpuLayers: 0
  }, {
    systemPrompt: 'Local only', style: 'friendly',
    messages: [{ role: 'user', content: 'hello' }], context: [],
    maxTokens: 100, temperature: 0.4
  }, { onEvent: (event) => events.push(event) });

  await tick();
  child.send({ type: 'ready' });
  await tick();
  assert.equal(child.writes[0].type, 'generate');
  assert.equal(child.writes[0].system_prompt, 'Local only');
  child.send({ id: child.writes[0].id, type: 'delta', content: 'hi' });
  child.send({ id: child.writes[0].id, type: 'done', text: 'hi', stats: { finishReason: 'EndOfTurn' } });

  const result = await resultPromise;
  assert.equal(result.content, 'hi');
  assert.equal(events[0].content, 'hi');
  assert.equal(launches, 1);
  manager.cancelAll();
});

test('cancellation sends a cancel message to the active local generation', async () => {
  let child;
  const manager = createEngineManager({
    spawnProcess: () => { child = new FakeChild(); return child; },
    existsSync: () => true,
    isPackaged: false
  });
  const controller = new AbortController();
  const result = manager.generate({
    modelPath: '/models/local.gguf', contextSize: 4096, gpuLayers: 0
  }, {
    systemPrompt: '', style: '', messages: [{ role: 'user', content: 'hello' }],
    context: [], maxTokens: 100, temperature: 0.7
  }, { signal: controller.signal });
  await tick();
  child.send({ type: 'ready' });
  await tick();
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  assert.equal(child.writes.at(-1).type, 'cancel');
  manager.cancelAll();
});

test('rejects output limits that cannot fit the model context before spawning', async () => {
  let launches = 0;
  const manager = createEngineManager({
    spawnProcess: () => { launches++; return new FakeChild(); },
    existsSync: () => true,
    isPackaged: false
  });
  await assert.rejects(manager.generate({
    modelPath: '/models/local.gguf', contextSize: 4096, gpuLayers: 0
  }, {
    messages: [{ role: 'user', content: 'hello' }],
    maxTokens: 4096, temperature: 0.7
  }), /Maximum output tokens/);
  assert.equal(launches, 0);
});

mock.restore();
