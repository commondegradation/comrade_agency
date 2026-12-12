'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('chat wallpaper preferences survive loading and invalid values are bounded', async () => {
  const window = {
    U: { debounce: (fn) => fn },
    comrade: {
      store: {
        get: async () => ({
          chats: [],
          ui: {
            chatWallpaper: {
              image: 'data:image/png;base64,SGVsbG8=',
              light: { dim: 90, noise: -4, blur: 3 },
              dark: { dim: 40 }
            }
          }
        })
      }
    }
  };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/store.js', 'utf8'), { window });

  const { chatWallpaper } = await window.S.load().then((data) => data.ui);
  assert.equal(chatWallpaper.image, 'data:image/png;base64,SGVsbG8=');
  assert.deepEqual({ ...chatWallpaper.light }, { dim: 80, noise: 0, blur: 3 });
  assert.deepEqual({ ...chatWallpaper.dark }, { dim: 40, noise: 8, blur: 0 });

  window.comrade.store.get = async () => ({
    chats: [],
    ui: { chatWallpaper: { image: 'javascript:alert(1)', light: { dim: 'invalid' } } }
  });
  const restored = await window.S.load();
  assert.equal(restored.ui.chatWallpaper.image, '');
  assert.equal(restored.ui.chatWallpaper.light.dim, 12);
});

test('chat wallpaper is clipped to the chat pane', () => {
  const css = fs.readFileSync('src/renderer/css/app.css', 'utf8');

  assert.match(
    css,
    /\.chat-pane\s*\{[^}]*overflow:\s*hidden;[^}]*\}/
  );
  assert.doesNotMatch(
    css,
    /\.chat-wallpaper\s*\{[^}]*transform:\s*scale/
  );
});
