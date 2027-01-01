'use strict';

const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const reminders = require('./reminders');
const topicBank = require('./topic-bank');

const SCHEMA_VERSION = 1;

const PRESET_AVATARS = Array.from({ length: 8 }, (_, i) => `cat${i + 1}.jpg`);

let cache = null;

const defaults = () => ({
  schemaVersion: SCHEMA_VERSION,
  providers: [],
  agents: [],
  chats: [],
  projects: [],
  reminders: [],
  connections: [],
  activeAgentId: null,
  activeChatId: null,
  comradeShip: {
    modelPath: '',
    obscuraPath: '',
    modelLibrary: [],
    contextSize: 4096,
    gpuLayers: process.platform === 'darwin' && process.arch === 'arm64' ? 999 : 0,
    style: 'friendly, conversational, supportive, and direct',
    expertReview: true,
    memoryEnabled: true,
    topicBank: []
  },
  settings: {
    density: 'cozy',
    showThinking: true,
    autoOpenArtifact: true,
    artifactTab: 'preview',
    sidebarWidth: 300
  }
});

function normalize(raw) {
  const d = defaults();
  const data = Object.assign(d, raw && typeof raw === 'object' ? raw : {});
  data.schemaVersion = SCHEMA_VERSION;
  data.providers = Array.isArray(data.providers) ? data.providers : [];
  data.agents = Array.isArray(data.agents) ? data.agents : [];
  data.chats = Array.isArray(data.chats) ? data.chats : [];
  data.projects = Array.isArray(data.projects) ? data.projects.map((project) => ({
    ...project,
    icon: typeof project.icon === 'string' ? project.icon : '',
    banner: typeof project.banner === 'string' ? project.banner : '',
    context: typeof project.context === 'string' ? project.context : '',
    systemPrompt: typeof project.systemPrompt === 'string' ? project.systemPrompt : '',
    files: Array.isArray(project.files) ? project.files : []
  })) : [];
  data.reminders = reminders.normalize(data.reminders);
  data.connections = Array.isArray(data.connections) ? data.connections : [];
  data.comradeShip = Object.assign(defaults().comradeShip, data.comradeShip || {});
  data.comradeShip.obscuraPath = typeof data.comradeShip.obscuraPath === 'string'
    ? data.comradeShip.obscuraPath.trim().slice(0, 4096)
    : '';
  data.comradeShip.topicBank = topicBank.normalizeBank(data.comradeShip.topicBank);
  const modelLibrary = [];
  const addModel = (modelPath, name = '') => {
    if (typeof modelPath !== 'string') return;
    const model = modelPath.trim().slice(0, 4096);
    if (!model || modelLibrary.some((entry) => entry.path === model)) return;
    const filename = model.split(/[\\/]/).pop().replace(/\.gguf$/i, '');
    modelLibrary.push({
      path: model,
      name: (typeof name === 'string' && name.trim() ? name.trim() : filename).slice(0, 160)
    });
  };
  for (const model of Array.isArray(data.comradeShip.modelLibrary) ? data.comradeShip.modelLibrary.slice(-100) : []) {
    if (model && typeof model === 'object') addModel(model.path, model.name);
  }
  addModel(data.comradeShip.modelPath);
  for (const agent of data.agents) addModel(agent?.modelPath);
  data.comradeShip.modelLibrary = modelLibrary.slice(-100);
  data.settings = Object.assign(defaults().settings, data.settings || {});

  // Drop references to entities that no longer exist.
  const agentIds = new Set(data.agents.map((a) => a.id));
  const providerIds = new Set(data.providers.map((p) => p.id));
  const projectIds = new Set(data.projects.map((project) => project.id));
  for (const agent of data.agents) {
    agent.modelPath = typeof agent.modelPath === 'string' ? agent.modelPath.trim().slice(0, 4096) : '';
    if (!providerIds.has(agent.providerId)) {
      const p = data.providers[0];
      agent.providerId = p ? p.id : null;
      agent.modelId = p && p.models && p.models[0] ? p.models[0].id : null;
    }
    agent.connectionIds = Array.isArray(agent.connectionIds)
      ? agent.connectionIds.filter((id) => data.connections.some((c) => c.id === id))
      : [];
  }
  data.chats = data.chats.filter((c) => agentIds.has(c.agentId));
  data.chats.forEach((chat) => {
    chat.contextSummary = typeof chat.contextSummary === 'string' ? chat.contextSummary.slice(0, 8000) : '';
    if (chat.projectId && !projectIds.has(chat.projectId)) chat.projectId = null;
    chat.workingDirectory = typeof chat.workingDirectory === 'string' && chat.workingDirectory.length <= 2000
      ? chat.workingDirectory
      : '';
  });
  data.connections = data.connections.map((c) => ({
    enabled: true,
    tools: [],
    ...c,
    server: c.server || (c.url ? { type: 'http', url: c.url } : { type: 'stdio', command: '', args: [], env: {} })
  }));
  if (!agentIds.has(data.activeAgentId)) data.activeAgentId = data.agents[0]?.id || null;
  if (!data.chats.some((c) => c.id === data.activeChatId)) {
    const first = data.chats.filter((c) => c.agentId === data.activeAgentId)[0];
    data.activeChatId = first ? first.id : null;
  }
  return data;
}

function filePath() {
  return path.join(app.getPath('userData'), 'comrade-agency.json');
}

function backupPath() {
  return path.join(app.getPath('userData'), 'comrade-agency.backup.json');
}

function atomicWrite(target, value) {
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, target);
}

function load() {
  if (cache) return cache;
  const file = filePath();
  let raw = null;
  try {
    if (fs.existsSync(file)) raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error('[store] could not read store, falling back to backup:', err.message);
    try {
      if (fs.existsSync(backupPath())) raw = JSON.parse(fs.readFileSync(backupPath(), 'utf8'));
    } catch { /* ignore */ }
  }
  cache = normalize(raw);
  return cache;
}

function get() {
  return load();
}

function set(value) {
  const next = normalize(value);
  const file = filePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    if (fs.existsSync(file)) fs.copyFileSync(file, backupPath());
  } catch { /* best effort */ }
  atomicWrite(file, next);
  cache = next;
  return { ok: true };
}

module.exports = { get, set, normalize, filePath, PRESET_AVATARS };
