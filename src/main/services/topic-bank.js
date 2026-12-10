'use strict';

const STOP_WORDS = new Set((
  'это как так что чтобы если тогда или но а и в во на не ни по к ко из за для от до о об при про у с со же ли бы то все этот эта эти тот та те тут там где когда какой какая какие можно нужно быть был была были будет есть нет да уже еще только очень более менее потому поэтому такой такая такие самый сама сами собой друг друга мой моя мои твой твоя ваши наш наша наши меня тебя себя мне тебе ему ей им нас вас них она они оно он вы мы я ты их его ее кто чего чем который которая которые вот зачем почему the and for with from that this have has had are was were will would can could should into onto about then than them they their you your yours our out use using used not all any much more most when what which who how why also just some such very here there each good best better'.split(/\s+/)
));

function tokens(text) {
  return String(text || '').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
}

function normalizeBank(raw) {
  return Array.isArray(raw)
    ? raw.filter((item) => item && typeof item.topic === 'string' && typeof item.content === 'string')
      .slice(-200)
      .map((item) => ({
        topic: item.topic.trim().slice(0, 100),
        content: item.content.trim().slice(0, 2000),
        source: typeof item.source === 'string' ? item.source.slice(0, 120) : '',
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0
      }))
      .filter((item) => item.topic && item.content)
    : [];
}

function search(bank, query, limit = 4) {
  const terms = [...new Set(tokens(query).filter((term) => term.length > 2 && !STOP_WORDS.has(term)))];
  if (!terms.length) return [];
  return normalizeBank(bank).map((item) => {
    const topicTokens = new Set(tokens(item.topic));
    const contentTokens = new Set(tokens(item.content));
    const score = terms.reduce((sum, term) =>
      sum + (topicTokens.has(term) ? 5 : 0) + (contentTokens.has(term) ? 1 : 0), 0);
    return { ...item, score };
  }).filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, limit);
}

function extractTopics(text, limit = 5) {
  const counts = new Map();
  for (const token of tokens(text)) {
    if (token.length < 4 || STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit).map(([term]) => term);
}

function learn(bank, userText, source, now = Date.now()) {
  const content = String(userText || '').trim().slice(0, 2000);
  if (!content) return normalizeBank(bank);
  const entries = normalizeBank(bank);
  const existing = new Set(entries.map((item) => `${item.topic}\0${item.content}`));
  for (const topic of extractTopics(content)) {
    const key = `${topic}\0${content}`;
    if (existing.has(key)) continue;
    entries.push({ topic, content, source: String(source || 'conversation').slice(0, 120), createdAt: now });
    existing.add(key);
  }
  return entries.slice(-200);
}

function context(bank, query, limit = 4) {
  return search(bank, query, limit).map((item) => ({
    topic: item.topic,
    content: item.content,
    source: item.source || 'conversation'
  }));
}

module.exports = { normalizeBank, search, extractTopics, learn, context };
