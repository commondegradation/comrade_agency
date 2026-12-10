'use strict';

const engine = require('./local-engine');
const store = require('./store');
const knowledge = require('./knowledge');
const topicBank = require('./topic-bank');

const REVIEWERS = [
  {
    name: 'Evidence expert',
    instruction: 'Check factual claims against only the supplied reference notes and user-provided evidence. List unsupported claims; never invent citations.'
  },
  {
    name: 'Clarity expert',
    instruction: 'Check whether the draft answers the request clearly, openly, and accessibly. Identify omissions or ambiguous wording.'
  },
  {
    name: 'Logic expert',
    instruction: 'Check assumptions, dependencies, and cause-and-effect reasoning. Point out contradictions and missing prerequisites.'
  }
];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function lastUserText(messages) {
  return [...(Array.isArray(messages) ? messages : [])]
    .reverse().find((message) => message?.role === 'user' && typeof message.content === 'string')?.content || '';
}

function stripThink(text) {
  return String(text || '').replace(/<think\b[^>]*>[\s\S]*?(?:<\/think\s*>|$)/gi, '');
}

function boundedOptions(config, maxTokens) {
  return {
    maxTokens,
    temperature: config.temperature === undefined ? 0.7 : Number(config.temperature),
    seed: 0
  };
}

function toolGuide(tools) {
  if (!tools.length) return '';
  return `\n\nLOCAL TOOL CALLS\nWhen a listed tool is needed, respond with one JSON object and no markdown:
{"tool_calls":[{"name":"tool_name","arguments":{}}]}
Use only these tools and argument schemas:\n${JSON.stringify(tools)}`;
}

function parseToolCalls(text, tools) {
  const content = stripThink(text).trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (!content.startsWith('{')) return null;
  let value;
  try { value = JSON.parse(content); } catch { return null; }
  if (!isObject(value) || !Array.isArray(value.tool_calls)) return null;
  const allowed = new Set(tools.map((tool) => (tool.function || tool).name));
  const calls = value.tool_calls.filter((call) => {
    const fn = call?.function || call;
    return isObject(fn) && typeof fn.name === 'string' && allowed.has(fn.name);
  }).map((call, index) => {
    const fn = call.function || call;
    const args = fn.arguments ?? call.arguments ?? {};
    return {
      id: typeof call.id === 'string' ? call.id.slice(0, 200) : `ship-tool-${Date.now()}-${index}`,
      name: fn.name,
      arguments: typeof args === 'string' ? args : JSON.stringify(args)
    };
  });
  return calls.length ? calls : null;
}

function buildNotes(config, query) {
  const notes = [];
  const reference = knowledge.context(query);
  if (reference) {
    notes.push({
      topic: 'Local reference bank',
      content: reference,
      source: 'Bundled reference articles'
    });
  }
  if (config.memoryEnabled !== false) {
    notes.push(...topicBank.context(config.topicBank, query));
  }
  return notes;
}

async function runStream(cfg, { signal, onEvent = () => {} }) {
  if (!isObject(cfg) || !Array.isArray(cfg.messages)) {
    throw new Error('Invalid Comrade Ship request: messages are required.');
  }
  const data = store.get();
  const settings = isObject(data.comradeShip) ? data.comradeShip : {};
  const agent = Array.isArray(data.agents)
    ? data.agents.find((entry) => entry?.id === cfg.agentId)
    : null;
  const agentModelPath = typeof agent?.modelPath === 'string' ? agent.modelPath.trim() : '';
  const modelPath = agentModelPath || String(settings.modelPath || '').trim();
  if (!modelPath) throw new Error('Select a local GGUF model for this agent or choose a default in Comrade Ship settings.');

  const messages = cfg.messages.filter((message) =>
    isObject(message) && ['user', 'assistant', 'tool'].includes(message.role) && typeof message.content === 'string'
  ).map((message) => ({
    role: message.role,
    content: message.content.slice(0, message.role === 'user' ? 1000000 : 200000)
  }));
  const query = String(cfg.userQuery || '').trim() || lastUserText(messages);
  if (!query.trim()) throw new Error('The conversation must contain a user message.');
  const temperature = cfg.temperature === undefined ? 0.7 : Number(cfg.temperature);
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new Error('Temperature must be a finite number between 0 and 2.');
  }
  const tools = Array.isArray(cfg.tools) ? cfg.tools.filter((tool) => isObject(tool)) : [];
  const basePrompt = [
    String(cfg.systemPrompt || '').trim(),
    'You are running locally in Comrade Ship. Be honest about uncertainty. Do not claim internet access, external verification, or sources you have not actually received.',
    toolGuide(tools)
  ].filter(Boolean).join('\n\n');
  const notes = buildNotes(settings, query);
  const english = data.ui?.locale === 'en';
  const contextSize = settings.contextSize === undefined ? 4096 : Number(settings.contextSize);
  const maxTokens = settings.maxTokens === undefined ? 768 : Number(settings.maxTokens);
  if (!Number.isInteger(contextSize) || contextSize < 256 || contextSize > 131072) {
    throw new Error('Context size must be an integer between 256 and 131072.');
  }
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens >= contextSize) {
    throw new Error(`Maximum output tokens must be between 1 and ${contextSize - 1}.`);
  }
  const gpuLayers = settings.gpuLayers === undefined ? 0 : Number(settings.gpuLayers);
  if (!Number.isInteger(gpuLayers) || gpuLayers < 0 || gpuLayers > 999) {
    throw new Error('GPU layers must be an integer between 0 and 999.');
  }
  const modelConfig = {
    modelPath,
    contextSize,
    gpuLayers
  };
  const style = String(settings.style || 'friendly, conversational, supportive, and direct');
  const generate = async (prompt, history, maxTokens, onToken) => {
    const result = await engine.generate(modelConfig, {
      systemPrompt: prompt,
      style,
      messages: history,
      context: notes,
      ...boundedOptions({ temperature }, maxTokens)
    }, { signal, onEvent: onToken ? (event) => onToken(event.content || '') : undefined });
    return { ...result, content: stripThink(result.content) };
  };

  const review = settings.expertReview !== false;
  let draft;
  if (!review) {
    onEvent({ type: 'phase', phase: english ? 'Generating final answer' : 'Формирую итоговый ответ', step: 1, total: 1 });
    const result = await generate(basePrompt, messages, maxTokens);
    draft = result.content;
  } else {
    onEvent({ type: 'phase', phase: english ? 'Preparing a draft' : 'Готовлю черновик ответа', step: 1, total: 5 });
    const result = await generate(
      `${basePrompt}\n\nPrepare a concise, helpful draft answer. Do not reveal private reasoning; do not claim verification beyond the supplied material.`,
      messages,
      Math.min(maxTokens, 768)
    );
    draft = result.content;
  }

  const toolCalls = parseToolCalls(draft, tools);
  if (toolCalls) return { content: '', reasoning: '', toolCalls, finishReason: 'tool_calls', toolsEnabled: true };
  if (!review && draft) onEvent({ type: 'delta', content: draft });

  let finalText = draft;
  if (review) {
    const expertReports = [];
    for (const [index, expert] of REVIEWERS.entries()) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const labels = english
        ? [
            'Evidence expert — comparing claims with sources',
            'Clarity expert — comparing the draft for clarity',
            'Logic expert — checking assumptions and dependencies'
          ]
        : [
            'Эксперт по источникам — сверяет факты с источниками',
            'Эксперт по ясности — проверяет понятность ответа',
            'Эксперт по логике — проверяет допущения и связи'
          ];
      onEvent({ type: 'phase', phase: labels[index], step: index + 2, total: 5 });
      const report = await generate(
        `${basePrompt}\n\nYou are the ${expert.name}. ${expert.instruction}\nReturn a short list of findings only. Do not write the final answer.`,
        [
          { role: 'user', content: `User request:\n${query}\n\nDraft answer:\n${draft}` }
        ],
        256
      );
      expertReports.push(`${expert.name}:\n${report.content}`);
    }

    onEvent({
      type: 'phase',
      phase: english ? 'Final judge — correcting the draft and checking supported claims' : 'Финальный судья — исправляет черновик и проверяет факты',
      step: 5,
      total: 5
    });
    const judged = await generate(
      `${basePrompt}\n\nYou are the final judge. Make an explicit true/false decision about whether the draft's material factual claims are supported by the supplied evidence. Use the expert findings to correct the draft. Preserve correct useful details, remove unsupported claims, identify uncertainty, and cite only sources present in the supplied notes. Answer the user's request directly; do not reveal private reasoning or mention the review process.`,
      [{
        role: 'user',
        content: `User request:\n${query}\n\nDraft answer:\n${draft}\n\nExpert findings:\n${expertReports.join('\n\n')}`
      }],
      maxTokens,
      (chunk) => onEvent({ type: 'delta', content: chunk })
    );
    finalText = judged.content;
  }

  if (settings.memoryEnabled !== false && String(cfg.userText || '').trim()) {
    const previousBank = topicBank.normalizeBank(settings.topicBank);
    const bank = topicBank.learn(
      previousBank,
      String(cfg.userText),
      cfg.chatTitle || 'conversation'
    );
    const changed = bank.length !== previousBank.length || bank.some((item, index) =>
      item.topic !== previousBank[index]?.topic
      || item.content !== previousBank[index]?.content
      || item.source !== previousBank[index]?.source
      || item.createdAt !== previousBank[index]?.createdAt
    );
    if (changed) {
      store.set({
        ...data,
        comradeShip: { ...settings, topicBank: bank }
      });
    }
  }
  return {
    content: finalText,
    reasoning: '',
    toolCalls: [],
    finishReason: 'stop',
    usage: null,
    toolsEnabled: tools.length > 0
  };
}

module.exports = { runStream, parseToolCalls, buildNotes, REVIEWERS, stripThink };
