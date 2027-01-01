'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const obscura = require('../src/main/services/obscura');

test('Obscura accepts public web URLs and rejects local, private, or non-HTTP targets', () => {
  assert.equal(obscura.publicUrl('https://example.com/path'), 'https://example.com/path');
  for (const url of [
    'file:///etc/passwd',
    'http://localhost/',
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://192.168.1.1/',
    'http://172.20.0.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://service.local/',
    'https://user:pass@example.com/'
  ]) {
    assert.throws(() => obscura.publicUrl(url), undefined, url);
  }
});

test('Obscura validates action names, selectors, URL and field text lengths', () => {
  assert.deepEqual(obscura.validateAction('open', { url: 'https://example.com' }), {
    url: 'https://example.com/'
  });
  assert.deepEqual(obscura.validateAction('fill', { selector: 'input[name=q]', text: 'search' }), {
    selector: 'input[name=q]',
    text: 'search'
  });
  assert.throws(() => obscura.validateAction('execute', {}), /Unknown Obscura/);
  assert.throws(() => obscura.validateAction('click', { selector: ' ' }), /CSS selector/);
  assert.throws(() => obscura.validateAction('fill', {
    selector: '#search',
    text: 'x'.repeat(4001)
  }), /4000 characters/);
});

test('Obscura exposes only page navigation, reading, click, and fill tools', () => {
  assert.deepEqual(obscura.TOOLS.map((tool) => tool.function.name), [
    'obscura_open_page',
    'obscura_read_page',
    'obscura_click',
    'obscura_fill'
  ]);
  assert.ok(obscura.TOOLS.find((tool) => tool.function.name === 'obscura_click')
    .function.description.includes('user must approve'));
});

test('Obscura startup cannot inherit stealth, proxy, or private-network overrides', () => {
  assert.deepEqual(obscura.browserEnvironment({
    PATH: '/usr/bin',
    OBSCURA_ALLOW_PRIVATE_NETWORK: '1',
    OBSCURA_STEALTH: '1',
    HTTPS_PROXY: 'http://proxy.invalid',
    no_proxy: 'localhost',
    LANG: 'en_US.UTF-8'
  }), {
    PATH: '/usr/bin',
    LANG: 'en_US.UTF-8'
  });
});

test('Obscura readiness data must advertise its expected loopback CDP endpoint', () => {
  assert.equal(obscura.readinessEndpoint(JSON.stringify({
    pid: 123,
    host: '127.0.0.1',
    port: 9222,
    websocket_path: '/devtools/browser'
  })), 'ws://127.0.0.1:9222/devtools/browser');
  assert.equal(obscura.readinessEndpoint('{'), '');
  assert.throws(() => obscura.readinessEndpoint(JSON.stringify({
    host: '0.0.0.0',
    port: 9222,
    websocket_path: '/devtools/browser'
  })), /non-loopback/);
});

test('Obscura executable selection rejects missing and non-absolute paths', () => {
  assert.equal(obscura.validateExecutablePath(process.execPath), process.execPath);
  assert.throws(() => obscura.validateExecutablePath('obscura'), /absolute/);
  assert.throws(() => obscura.validateExecutablePath('/missing/obscura'), /not found/);
});
