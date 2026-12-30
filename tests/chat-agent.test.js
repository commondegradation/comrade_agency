'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('agent can reason over multiple tool results before answering', async () => {
  const starts = [];
  let onChunk;
  const toolOutputs = ['first result', 'second result'];
  const agent = { id: 'agent-1', name: 'Researcher', connectionIds: [] };
  const chat = { id: 'chat-1', title: 'New chat', projectId: null, messages: [] };
  let id = 0;
  const S = {
    data: {
      activeChatId: chat.id,
      activeAgentId: agent.id,
      ui: { locale: 'en', autoOpenArtifact: false },
      comradeShip: { modelPath: '/models/test.gguf' },
      chats: [chat],
      agents: [agent]
    },
    streaming: false,
    draftArtifacts: [],
    toolRuns: [],
    agent: (agentId) => agentId === agent.id ? agent : null,
    activeAgent: () => agent,
    chat: (chatId) => chatId === chat.id ? chat : null,
    project: () => null,
    toolsForAgent: () => ({
      tools: [{ type: 'function', function: { name: 'lookup' } }],
      map: { lookup: { connection: { title: 'Research' }, tool: { name: 'Lookup' } } }
    }),
    persist: () => {},
    touchChat: () => {},
    emit: () => {}
  };
  const window = {
    S,
    U: {
      uid: (prefix) => `${prefix}-${++id}`,
      truncate: (text) => text,
      stripThink: (text) => text
    },
    comrade: {
      ai: {
        start: async (payload) => {
          starts.push(payload);
          return { id: `stream-${starts.length}` };
        },
        cancel: async () => {},
        onChunk: (listener) => {
          onChunk = listener;
          return () => {};
        }
      }
    },
    Mcp: {
      callTool: async () => ({ ok: true, output: toolOutputs.shift() })
    },
    Views: { renderChat: () => {}, streamTick: () => {} },
    Artifact: { build: () => null },
    TOAST: () => {}
  };
  vm.runInNewContext(fs.readFileSync('src/renderer/js/chat.js', 'utf8'), {
    window,
    Date,
    JSON,
    String,
    Blob,
    Thoughts: { next: () => 'thinking', forTool: () => 'using tool' }
  });

  const waitForStarts = async (count) => {
    for (let attempt = 0; attempt < 50 && starts.length < count; attempt++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(starts.length, count);
  };
  const respond = (final) => onChunk({ id: `stream-${starts.length}`, type: 'done', final });
  const call = (id) => ({ id, name: 'lookup', arguments: '{}' });

  await window.ChatRT.send('Research this');
  respond({ content: '', toolCalls: [call('call-1')], finishReason: 'tool_calls' });
  await waitForStarts(2);
  assert.ok(starts[1].messages.some((message) => message.role === 'tool' && message.content === 'first result'));

  respond({ content: '', toolCalls: [call('call-2')], finishReason: 'tool_calls' });
  await waitForStarts(3);
  assert.ok(starts[2].messages.some((message) => message.role === 'tool' && message.content === 'first result'));
  assert.ok(starts[2].messages.some((message) => message.role === 'tool' && message.content === 'second result'));

  respond({ content: 'Here is the answer', toolCalls: [], finishReason: 'stop' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(chat.messages.at(-1).text, 'Here is the answer');
  assert.equal(chat.messages.at(-1).status, 'done');
});
