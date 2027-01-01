'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { after } = require('node:test');
const { install } = require('./helpers/mock-electron');
const mock = install();
const { buildNotes, parseToolCalls, REVIEWERS } = require('../src/main/services/comrade-ship');
const store = require('../src/main/services/store');
const engine = require('../src/main/services/local-engine');
const comradeShip = require('../src/main/services/comrade-ship');

after(() => {
  mock.restore();
  fs.rmSync(mock.tmp, { recursive: true, force: true });
});

test('local tool parsing only accepts tools advertised by the host', () => {
  const tools = [{ name: 'remember', parameters: { type: 'object' } }];
  const calls = parseToolCalls('{"tool_calls":[{"name":"remember","arguments":{"key":"x"}}]}', tools);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'remember');
  assert.equal(calls[0].arguments, '{"key":"x"}');
  assert.equal(
    parseToolCalls('<think>private reasoning</think>\n{"tool_calls":[{"name":"remember"}]}', tools)[0].name,
    'remember'
  );
  assert.equal(parseToolCalls('{"tool_calls":[{"name":"delete_everything"}]}', tools), null);
  assert.equal(parseToolCalls('plain answer', tools), null);
});

test('the review pipeline has separate evidence, clarity, and logic experts', () => {
  assert.equal(REVIEWERS.length, 3);
  assert.match(REVIEWERS[0].instruction, /supplied reference notes/);
  assert.match(REVIEWERS[1].instruction, /clearly/);
  assert.match(REVIEWERS[2].instruction, /dependencies/);
});

test('local notes combine the bundled reference and the private topic bank', () => {
  const notes = buildNotes({
    memoryEnabled: true,
    topicBank: [{ topic: 'python', content: 'User prefers concise Python answers.', source: 'chat' }]
  }, 'Excel Python');
  assert.ok(notes.some((note) => note.topic === 'Local reference bank'));
  assert.ok(notes.some((note) => note.topic === 'python' && note.source === 'chat'));
});

test('expert review uses five local passes and stores only the user message in memory', async () => {
  store.set({
    providers: [],
    agents: [],
    chats: [],
    projects: [],
    connections: [],
    comradeShip: {
      modelPath: '/models/local.gguf',
      contextSize: 4096,
      gpuLayers: 0,
      maxTokens: 512,
      style: 'supportive',
      expertReview: true,
      memoryEnabled: true,
      topicBank: [{ topic: 'python', content: 'I prefer concise Python explanations', source: 'chat' }]
    },
    ui: { locale: 'en' }
  });
  const originalGenerate = engine.generate;
  const calls = [];
  engine.generate = async (_model, request, { onEvent }) => {
    calls.push(request);
    onEvent?.({ content: 'final chunk' });
    return { content: calls.length === 1 ? 'draft' : calls.length === 5 ? 'final answer' : `report ${calls.length}` };
  };
  const events = [];
  try {
    const result = await comradeShip.runStream({
      systemPrompt: 'Agent prompt',
      userText: 'I prefer concise Python explanations',
      userQuery: 'I prefer concise Python explanations',
      chatTitle: 'Preferences',
      messages: [{ role: 'user', content: 'I prefer concise Python explanations' }],
      tools: [],
      temperature: 0.4
    }, { signal: new AbortController().signal, onEvent: (event) => events.push(event) });

    assert.equal(result.content, 'final answer');
    assert.equal(calls.length, 5);
    assert.ok(calls.every((request) => request.context.some((note) => note.topic === 'python')));
    assert.ok(events.some((event) => event.phase.includes('Evidence expert') && event.step === 2 && event.total === 5));
    assert.ok(events.some((event) => event.type === 'delta'));
    const saved = store.get().comradeShip.topicBank;
    assert.ok(saved.length > 0);
    assert.ok(saved.every((note) => note.content === 'I prefer concise Python explanations'));
    assert.ok(saved.every((note) => !note.content.includes('final answer')));
    assert.equal(calls[0].maxTokens, 4095);
    assert.equal(calls[4].maxTokens, 4095);
  } finally {
    engine.generate = originalGenerate;
  }
});

test('an agent-specific GGUF overrides the default model', async () => {
  store.set({
    agents: [{ id: 'a1', modelPath: '/models/agent.gguf', connectionIds: [] }],
    comradeShip: {
      modelPath: '/models/default.gguf',
      contextSize: 4096,
      gpuLayers: 0,
      maxTokens: 512,
      style: 'concise',
      expertReview: false,
      memoryEnabled: true,
      topicBank: [{ topic: 'python', content: 'User prefers concise Python explanations.', source: 'chat' }]
    },
    ui: { locale: 'en' }
  });
  const originalGenerate = engine.generate;
  let selectedPath = '';
  let selectedMaxTokens = 0;
  let selectedContext;
  engine.generate = async (model, request) => {
    selectedPath = model.modelPath;
    selectedMaxTokens = request.maxTokens;
    selectedContext = request.context;
    return { content: 'hello' };
  };
  try {
    const result = await comradeShip.runStream({
      agentId: 'a1',
      messages: [{ role: 'user', content: 'hello Python' }],
      tools: [],
      temperature: 0.4
    }, { signal: new AbortController().signal });
    assert.equal(result.content, 'hello');
    assert.equal(selectedPath, '/models/agent.gguf');
    assert.equal(selectedMaxTokens, 4095);
    assert.ok(selectedContext.some((note) => note.topic === 'python'));
  } finally {
    engine.generate = originalGenerate;
  }
});

test('conversation summaries use the selected agent model and include tool findings', async () => {
  store.set({
    agents: [{ id: 'a1', modelPath: '/models/agent.gguf' }],
    comradeShip: { modelPath: '/models/default.gguf', contextSize: 4096, gpuLayers: 2 },
    ui: { locale: 'en' }
  });
  const originalGenerate = engine.generate;
  let selectedPath;
  let request;
  engine.generate = async (model, value) => {
    selectedPath = model.modelPath;
    request = value;
    return { content: '<think>private</think>Updated, concise context.' };
  };
  try {
    const summary = await comradeShip.summarizeConversation({
      agentId: 'a1',
      previousSummary: 'Earlier decision',
      userText: 'Find the current version',
      assistantText: 'The current version is 2.',
      messages: [{ role: 'tool', content: 'Version 2 found on the official page.' }]
    });
    assert.equal(summary, 'Updated, concise context.');
    assert.equal(selectedPath, '/models/agent.gguf');
    assert.match(request.messages[0].content, /Earlier decision/);
    assert.match(request.messages[0].content, /Version 2 found on the official page/);
    assert.deepEqual(request.context, []);
  } finally {
    engine.generate = originalGenerate;
  }
});
