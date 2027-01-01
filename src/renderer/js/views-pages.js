/* ------------------------------------------------------------------ *
 * Views: welcome, providers, agent editor, connections, settings
 * ------------------------------------------------------------------ */
(function () {
  'use strict';

  const U = window.U;
  const S = window.S;
  const V = window.Views;

  V.PRESET_AVATARS = Array.from({ length: 8 }, (_, i) => `cat${i + 1}.jpg`);

  V.PROVIDER_PRESETS = [
    { id: 'anthropic', name: 'Anthropic (Claude)', baseUrl: 'https://api.anthropic.com/v1', keyHint: 'sk-ant-…', models: [['claude-sonnet-4-5-20250929', 'Claude Sonnet 4.5'], ['claude-opus-4-1-20250805', 'Claude Opus 4.1'], ['claude-haiku-4-5-20251001', 'Claude Haiku 4.5']], note: 'Use the Anthropic-compatible endpoint (/v1) with a standard API key.' },
    { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', keyHint: 'sk-…', models: [['gpt-4o', 'GPT-4o'], ['gpt-4o-mini', 'GPT-4o mini'], ['o3-mini', 'o3-mini']] },
    { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyHint: 'sk-or-…', models: [['anthropic/claude-sonnet-4.5', 'Claude Sonnet 4.5'], ['openai/gpt-4.1', 'GPT-4.1'], ['x-ai/grok-4', 'Grok 4']] },
    { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyHint: 'gsk_…', models: [['llama-3.3-70b-versatile', 'Llama 3.3 70B'], ['qwen/qwen3-32b', 'Qwen3 32B']] },
    { id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', keyHint: '…', models: [['mistral-large-latest', 'Mistral Large'], ['codestral-latest', 'Codestral']] },
    { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', keyHint: 'sk-…', models: [['deepseek-chat', 'DeepSeek Chat'], ['deepseek-reasoner', 'DeepSeek Reasoner']] },
    { id: 'xai', name: 'xAI (Grok)', baseUrl: 'https://api.x.ai/v1', keyHint: 'xai-…', models: [['grok-4', 'Grok 4'], ['grok-3-mini', 'Grok 3 mini']] },
    { id: 'ollama', name: 'Ollama (local)', apiType: 'ollama', baseUrl: 'http://localhost:11434/v1', keyHint: 'not required', models: [] },
    { id: 'custom', name: 'Custom / self-hosted', baseUrl: '', keyHint: '…', models: [] }
  ];

  V.CONNECTION_CATALOG = [
    {
      id: 'github',
      title: 'GitHub',
      group: 'Code',
      blurb: 'Repos, issues, pull requests, code search.',
      docs: 'https://github.com/github/github-mcp-server',
      remote: 'https://api.githubcopilot.com/mcp/',
      headers: { Authorization: 'Bearer YOUR_GITHUB_TOKEN' },
      tools: [
        ['search_repositories', 'Search GitHub repositories', { query: { type: 'string' }, limit: { type: 'number' } }],
        ['get_file_contents', 'Read a file from a repository', { owner: { type: 'string' }, repo: { type: 'string' }, path: { type: 'string' } }],
        ['create_issue', 'Open an issue', { owner: { type: 'string' }, repo: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' } }],
        ['list_pull_requests', 'List pull requests', { owner: { type: 'string' }, repo: { type: 'string' }, state: { type: 'string' } }]
      ],
      note: 'Official hosted MCP endpoint. Replace the placeholder with a GitHub personal access token in Headers.'
    },
    {
      id: 'gmail',
      title: 'Google Mail',
      group: 'Google',
      blurb: 'Read, search and draft email.',
      docs: 'https://developers.google.com/gmail/api',
      remote: 'https://gmailmcp.googleapis.com/mcp/v1',
      headers: { Authorization: 'Bearer YOUR_GOOGLE_OAUTH_TOKEN' },
      tools: [
        ['search_messages', 'Full-text search in the mailbox', { query: { type: 'string' } }],
        ['get_message', 'Fetch a message by id', { id: { type: 'string' } }],
        ['create_draft', 'Create a draft reply', { to: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } }]
      ],
      note: 'Google Workspace MCP endpoint — install it from Cloud Console, then point this entry at your deployment URL.'
    },
    {
      id: 'gcalendar',
      title: 'Google Calendar',
      group: 'Google',
      blurb: 'Events, availability, scheduling.',
      docs: 'https://developers.google.com/calendar/api',
      remote: 'https://calendarmcp.googleapis.com/mcp/v1',
      headers: { Authorization: 'Bearer YOUR_GOOGLE_OAUTH_TOKEN' },
      tools: [
        ['list_events', 'List events in a range', { calendarId: { type: 'string' }, timeMin: { type: 'string' }, timeMax: { type: 'string' } }],
        ['create_event', 'Create an event', { summary: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' } }]
      ],
      note: 'Requires a Google Workspace deployment with MCP enabled.'
    },
    {
      id: 'gdrive',
      title: 'Google Drive',
      group: 'Google',
      blurb: 'Find and read files in Drive.',
      docs: 'https://developers.google.com/drive/api',
      remote: 'https://drivemcp.googleapis.com/mcp/v1',
      headers: { Authorization: 'Bearer YOUR_GOOGLE_OAUTH_TOKEN' },
      tools: [
        ['search_files', 'Search files', { query: { type: 'string' } }],
        ['read_file', 'Read a file', { fileId: { type: 'string' } }]
      ],
      note: 'Requires a Google Workspace deployment with MCP enabled.'
    },
    {
      id: 'notion',
      title: 'Notion',
      group: 'Docs',
      blurb: 'Pages, databases, blocks.',
      docs: 'https://developers.notion.com',
      remote: 'https://mcp.notion.com/mcp',
      headers: { Authorization: 'Bearer YOUR_NOTION_TOKEN' },
      tools: [
        ['search', 'Search pages and databases', { query: { type: 'string' } }],
        ['fetch', 'Fetch a page as markdown', { id: { type: 'string' } }],
        ['create_page', 'Create a page', { parent: { type: 'string' }, title: { type: 'string' } }]
      ],
      note: 'Notion hosted MCP.'
    },
    {
      id: 'linear',
      title: 'Linear',
      group: 'Work',
      blurb: 'Issues, projects, cycles.',
      docs: 'https://linear.app/docs',
      remote: 'https://mcp.linear.app/mcp',
      headers: { Authorization: 'Bearer YOUR_LINEAR_TOKEN' },
      tools: [
        ['list_issues', 'List issues', { team: { type: 'string' }, state: { type: 'string' } }],
        ['create_issue', 'Create an issue', { team: { type: 'string' }, title: { type: 'string' }, description: { type: 'string' } }]
      ],
      note: 'Linear hosted MCP.'
    },
    {
      id: 'slack',
      title: 'Slack',
      group: 'Work',
      blurb: 'Channels, messages, threads.',
      docs: 'https://api.slack.com',
      remote: 'https://mcp.slack.com/mcp',
      headers: { Authorization: 'Bearer YOUR_SLACK_TOKEN' },
      tools: [
        ['search_messages', 'Search messages', { query: { type: 'string' } }],
        ['post_message', 'Post a message', { channel: { type: 'string' }, text: { type: 'string' } }]
      ],
      note: 'Slack hosted MCP. Configure once, then enable per agent.'
    },
    {
      id: 'filesystem',
      title: 'Local Files',
      group: 'Local',
      blurb: 'Sandboxed folder on this computer (bundled server).',
      docs: '',
      local: true,
      server: { type: 'stdio', command: 'node', args: ['HOME/Comrade-MCP/filesystem-server.js'] },
      script: 'filesystem-server.js',
      tools: [
        ['list_directory', 'List files in the sandbox folder', { path: { type: 'string' } }],
        ['read_file', 'Read a text file', { path: { type: 'string' } }],
        ['write_file', 'Write a text file', { path: { type: 'string' }, content: { type: 'string' } }]
      ],
      note: 'Export the script with “Save script”, then a local process — launched by Comrade Agency — serves it.'
    },
    {
      id: 'memory',
      title: 'Memory',
      group: 'Local',
      blurb: 'Tiny key/value notebook (bundled Python server).',
      docs: '',
      local: true,
      server: { type: 'stdio', command: 'python3', args: ['HOME/Comrade-MCP/memory-server.py'] },
      script: 'memory-server.py',
      tools: [
        ['remember', 'Store a note under a key', { key: { type: 'string' }, value: { type: 'string' } }],
        ['recall', 'Read a note by key', { key: { type: 'string' } }],
        ['list_memories', 'List stored keys', {}]
      ],
      note: 'Stdlib-only Python server launched on demand.'
    }
  ];

  /* ================================================================== *
   * Welcome / first-run
   * ================================================================== */
  V.renderSetup = () => {
    const el = U.qs('#view-setup');
    el.classList.remove('hidden');
    el.innerHTML = `<div class="setup-inner">
      <div class="setup-hero">
        <img class="setup-logo" src="assets/logo.svg" alt="Comrade Agency" />
        <h1>Comrade Agency</h1>
        <p class="tagline">Local-first AI agents powered by Comrade Ship. Your GGUF model and conversations stay on this machine.</p>
      </div>
      <div class="setup-steps">
        <div class="step-card">
          <span class="step-num">01</span>
          <h3>Choose a local model</h3>
          <p>Load a GGUF model. Inference runs locally through Comrade Ship; no cloud model API is used.</p>
          <button class="btn primary" data-action="setup-engine">${S.data.comradeShip?.modelPath ? 'Change model' : 'Choose GGUF model'}</button>
        </div>
        <div class="step-card">
          <span class="step-num">02</span>
          <h3>Create an agent</h3>
          <p>Name, avatar, communication instructions, and optional local tools.</p>
          <button class="btn ghost" data-action="setup-agent">New Agent</button>
        </div>
        <div class="step-card">
          <span class="step-num">03</span>
          <h3>Connect tools</h3>
          <p>MCP connections for GitHub, Gmail, Notion and more — shared by the agents you allow.</p>
          <button class="btn ghost" data-action="setup-connections">Connections</button>
        </div>
      </div>
      <p class="setup-foot">v${U.esc(window.APP_VERSION || '1.0.0')} · ${window.S.data.ui.locale === 'en' ? 'your keys stay on this machine' : 'ключи остаются на этом компьютере'}</p>
    </div>`;
    el.querySelector('[data-action="setup-engine"]').onclick = () => S.openRoute('providers');
    el.querySelector('[data-action="setup-agent"]').onclick = () => window.App.openAgentEditor(null);
    el.querySelector('[data-action="setup-connections"]').onclick = () => window.App.openConnectionsCatalog();
  };

  /* ================================================================== *
   * Comrade Ship engine
   * ================================================================== */
  V.renderProviders = () => {
    const el = U.qs('#chat-view');
    const config = S.data.comradeShip;
    const english = S.data.ui.locale === 'en';
    const memories = [...config.topicBank].reverse();
    el.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <h2>Comrade Ship</h2>
          <p class="page-sub">${english ? 'Local Rust inference engine. The selected GGUF stays on this device.' : 'Локальный Rust-движок. Выбранная GGUF-модель остаётся на этом устройстве.'}</p>
        </div>
      </div>
      <div class="settings-block">
        <h4>Obscura</h4>
        <p class="muted small">${config.obscuraPath
          ? U.esc(config.obscuraPath)
          : (english ? 'Choose the Obscura executable to enable local browser access.' : 'Укажите исполняемый файл Obscura для локального доступа к сайтам.')}</p>
        <p class="field-hint">${english
          ? 'Install Obscura separately. This app starts it on loopback without stealth mode or a proxy.'
          : 'Установите Obscura отдельно. Приложение запускает его только локально, без stealth-режима и прокси.'}</p>
        <div class="row-actions">
          <button class="btn ghost" id="obscura-pick">${english ? 'Choose Obscura executable' : 'Выбрать файл Obscura'}</button>
          ${config.obscuraPath ? `<button class="btn ghost" id="obscura-clear">${english ? 'Remove path' : 'Убрать путь'}</button>` : ''}
        </div>
      </div>
      <div class="settings-block">
        <h4>${english ? 'Local model' : 'Локальная модель'}</h4>
        <p class="muted small">${config.modelPath ? U.esc(config.modelPath) : (english ? 'No model selected. Choose a .gguf file to start.' : 'Модель не выбрана. Выберите файл .gguf.')}</p>
        <div class="row-actions">
          <button class="btn primary" id="engine-pick">${english ? 'Choose GGUF model' : 'Выбрать GGUF-модель'}</button>
          ${config.modelPath ? `<button class="btn ghost" id="engine-clear">${english ? 'Remove model' : 'Убрать модель'}</button>` : ''}
        </div>
        <div class="field-row-2">
          <label class="field"><span class="field-label">${english ? 'Context size' : 'Размер контекста'}</span><input class="input mono" id="engine-context" type="number" min="256" max="131072" step="256" value="${config.contextSize}" /></label>
          <label class="field"><span class="field-label">${english ? 'GPU layers (0 = CPU)' : 'Слои GPU (0 = CPU)'}</span><input class="input mono" id="engine-gpu" type="number" min="0" max="999" value="${config.gpuLayers}" /></label>
        </div>
        <label class="field"><span class="field-label">${english ? 'Communication style' : 'Стиль общения'}</span>
          <textarea class="input" id="engine-style" rows="2" maxlength="500">${U.esc(config.style)}</textarea>
          <span class="field-hint">${english ? 'Friendly, conversational, supportive. Adjust this to your preference.' : 'Дружелюбный, товарищеский, поддерживающий. Настройте под себя.'}</span></label>
        <label class="row-toggle"><span>${english ? 'Long review (draft + 3 experts + judge)' : 'Долгая перепроверка (черновик + 3 эксперта + судья)'}</span>
          <label class="switch"><input type="checkbox" id="engine-review" ${config.expertReview ? 'checked' : ''}/><span></span></label></label>
        <p class="field-hint">${english ? 'Five local generation passes. Turn off for a single-pass, faster answer.' : 'Пять локальных проходов. Отключите, чтобы получать ответ быстрее за один проход.'}</p>
        <label class="row-toggle"><span>${english ? 'Show reasoning blocks' : 'Показывать блоки рассуждений'}</span>
          <label class="switch"><input type="checkbox" id="engine-thinking" ${S.data.ui.showThinking ? 'checked' : ''}/><span></span></label></label>
        <p class="field-hint">${english ? 'Controls whether reasoning is shown in chat; it does not change model generation.' : 'Управляет отображением блоков в чате, но не меняет сам процесс генерации модели.'}</p>
        <label class="row-toggle"><span>${english ? 'Learn a private topic bank from your messages' : 'Вести личный справочник тем по вашим сообщениям'}</span>
          <label class="switch"><input type="checkbox" id="engine-memory" ${config.memoryEnabled ? 'checked' : ''}/><span></span></label></label>
        <p class="field-hint">${english ? 'Only your messages are saved as short, searchable topic notes; assistant claims are not added as facts. Notes are stored locally.' : 'В справочник попадают только короткие заметки по вашим сообщениям, не утверждения ассистента. Хранится локально.'}</p>
      </div>
      <div class="settings-block">
        <div class="modal-section-head"><h4>${english ? 'Topic bank' : 'Справочник тем'} · ${memories.length}</h4>
          ${memories.length ? `<button class="btn ghost small danger-text" id="engine-clear-memory">${english ? 'Clear all' : 'Очистить всё'}</button>` : ''}</div>
        ${memories.length ? `<div class="list">${memories.slice(0, 20).map((item, index) => `
          <div class="list-row"><div class="list-main"><div class="list-title">${U.esc(item.topic)}</div>
            <div class="list-sub">${U.esc(item.content)}</div></div>
            <button class="mini-btn danger-text" data-memory-remove="${config.topicBank.length - index - 1}" type="button">×</button></div>`).join('')}</div>` :
          `<p class="muted small">${english ? 'Relevant topic notes will appear after you chat.' : 'Заметки по темам появятся после общения.'}</p>`}
      </div>
    </div>`;
    const persistEngine = () => S.persist();
    U.qs('#engine-pick').onclick = async () => {
      try {
        const modelPath = await window.comrade.engine.pickModel();
        if (!modelPath) return;
        config.modelPath = modelPath;
        await S.persistNow();
        window.App.refresh();
      } catch (error) {
        window.TOAST(error.message, 'error');
      }
    };
    U.qs('#obscura-pick').onclick = async () => {
      try {
        const obscuraPath = await window.comrade.obscura.pickPath();
        if (!obscuraPath) return;
        config.obscuraPath = obscuraPath;
        await S.persistNow();
        V.renderProviders();
      } catch (error) {
        window.TOAST(error.message, 'error');
      }
    };
    U.qs('#obscura-clear')?.addEventListener('click', async () => {
      config.obscuraPath = '';
      await S.persistNow();
      V.renderProviders();
    });
    U.qs('#engine-clear')?.addEventListener('click', async () => {
      config.modelPath = '';
      await S.persistNow();
      window.App.refresh();
    });
    const numberSetting = (selector, key, min, max, mustBeBelowContext = false) => {
      const input = U.qs(selector);
      input.onchange = (event) => {
        const value = Number(event.target.value);
        const valid = Number.isInteger(value) && value >= min && value <= max
          && (!mustBeBelowContext || value < config.contextSize);
        if (!valid) {
          window.TOAST(english ? 'Enter a valid integer for this engine setting.' : 'Введите допустимое целое число в настройках движка.', 'error');
          event.target.value = config[key];
          return;
        }
        config[key] = value;
        persistEngine();
      };
    };
    numberSetting('#engine-context', 'contextSize', 256, 131072);
    numberSetting('#engine-gpu', 'gpuLayers', 0, 999);
    U.qs('#engine-style').onchange = (event) => {
      config.style = event.target.value.trim();
      persistEngine();
    };
    U.qs('#engine-review').onchange = (event) => {
      config.expertReview = event.target.checked;
      persistEngine();
    };
    U.qs('#engine-thinking').onchange = (event) => {
      S.data.ui.showThinking = event.target.checked;
      persistEngine();
    };
    U.qs('#engine-memory').onchange = (event) => {
      config.memoryEnabled = event.target.checked;
      persistEngine();
    };
    U.qs('#engine-clear-memory')?.addEventListener('click', async () => {
      config.topicBank = [];
      await S.persistNow();
      V.renderProviders();
    });
    U.qsa('[data-memory-remove]').forEach((button) => {
      button.onclick = async () => {
        config.topicBank.splice(Number(button.dataset.memoryRemove), 1);
        await S.persistNow();
        V.renderProviders();
      };
    });
  };

  V.renderArtifactLibrary = () => {
    const el = U.qs('#chat-view');
    const entries = [];
    for (const chat of S.data.chats) {
      for (const message of chat.messages || []) {
        for (const artifact of message.artifacts || []) entries.push({ artifact, chat });
      }
    }
    entries.sort((a, b) => (b.artifact.createdAt || 0) - (a.artifact.createdAt || 0));

    const rows = entries.map(({ artifact, chat }) => {
      const agent = S.agent(artifact.agentId || chat.agentId);
      return `<article class="artifact-library-item">
        <div class="artifact-library-kind">${U.esc((artifact.ext || 'file').toUpperCase())}</div>
        <div class="artifact-library-info">
          <div class="artifact-library-name">${U.esc(artifact.name)}</div>
          <div class="artifact-library-meta">${U.esc(chat.title || 'Untitled')} · ${U.esc(agent?.name || 'Agent')} · v${artifact.version} · ${artifact.sizes?.lines || 0} ${window.I18n.t('lines')} · ${U.bytes(artifact.sizes?.bytes || 0)}</div>
          <div class="artifact-library-date">${U.relTime(artifact.createdAt || chat.updatedAt)}</div>
        </div>
        <div class="artifact-library-actions">
          <button class="btn ghost small" data-library-artifact-open="${U.esc(artifact.id)}" data-chat-id="${U.esc(chat.id)}">${window.I18n.t('Open')}</button>
          <button class="btn primary small" data-library-artifact-download="${U.esc(artifact.id)}" data-chat-id="${U.esc(chat.id)}">${window.I18n.t('Download')}</button>
        </div>
      </article>`;
    }).join('');

    el.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <h2>${window.I18n.t('Artifact library')}</h2>
          <p class="page-sub">${window.I18n.t('Generated code files from all chats.')}</p>
        </div>
      </div>
      ${entries.length ? `<div class="artifact-library-list">${rows}</div>` : `<div class="blank-state">
        <h3>${window.I18n.t('No artifacts yet.')}</h3>
        <p>${window.I18n.t('Only replies containing code are collected here.')}</p>
      </div>`}
    </div>`;
  };

  V.renderModelCatalog = () => {
    const el = U.qs('#chat-view');
    const english = S.data.ui.locale === 'en';
    const models = [
      ['comrade_mind_7b', 'General-purpose assistant'],
      ['comrade_obsidian_7b', 'Reasoning and knowledge work'],
      ['comrade_ledger_7b', 'Finance and ledger workflows'],
      ['comrade_pi_7b', 'Coding and technical workflows']
    ];
    const cards = models.map(([repo, description]) => {
      const subject = encodeURIComponent(`Model inquiry: ${repo}`);
      const body = encodeURIComponent(`Hello,\n\nI would like to ask about ${repo}.\nPlease provide current availability, quantized file options, and final price.\n\n`);
      return `<article class="settings-block">
        <h4>${U.esc(repo)}</h4>
        <p class="muted small">${english ? U.esc(description) : ({
          'General-purpose assistant': 'Универсальная модель',
          'Reasoning and knowledge work': 'Рассуждения и интеллектуальные задачи',
          'Finance and ledger workflows': 'Финансовые задачи и учёт',
          'Coding and technical workflows': 'Программирование и технические задачи'
        }[description])}</p>
        <p class="small">${english ? 'From ₽2,000 · final price depends on current quantized release and is confirmed by email.' : 'От 2 000 ₽ · итоговая цена зависит от актуальной квантованной версии и подтверждается по email.'}</p>
        <div class="row-actions">
          <a class="btn primary" href="mailto:comradeai@icloud.com?subject=${subject}&body=${body}">${english ? 'Ask by email' : 'Запросить по email'}</a>
        </div>
      </article>`;
    }).join('');

    el.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <h2>${english ? 'Model Catalog' : 'Каталог моделей'}</h2>
          <p class="page-sub">${english ? 'Private Hugging Face model repositories. Purchase inquiries are handled by email.' : 'Приватные репозитории моделей Hugging Face. Запросы о покупке принимаются по email.'}</p>
        </div>
      </div>
      <div class="settings-block">
        <p class="small">${english
          ? 'No online payment or downloads are processed in the app. Quantized model files only; adapters are not offered. Availability and exact file details are confirmed by the seller before purchase.'
          : 'Приложение не принимает оплату и не скачивает файлы. Предлагаются только квантованные файлы моделей; адаптеры не продаются. Наличие и точные файлы подтверждаются продавцом до покупки.'}</p>
      </div>
      ${cards}
    </div>`;
  };

  /* ================================================================== *
   * Connections
   * ================================================================== */
  V.renderConnections = () => {
    const el = U.qs('#chat-view');
    const groups = {};
    for (const c of S.data.connections) {
      const key = c.server && c.server.type === 'stdio' ? 'Local' : 'Remote';
      (groups[key] = groups[key] || []).push(c);
    }
    const card = (c) => `
      <div class="conn-card ${c.enabled ? '' : 'off'}">
        <div class="conn-head">
          <div class="conn-title">${U.esc(c.title)} <span class="status-dot ${c.status || 'idle'}"></span></div>
          <label class="switch" title="Enabled for agents">
            <input type="checkbox" data-conn-toggle="${c.id}" ${c.enabled ? 'checked' : ''} />
            <span></span>
          </label>
        </div>
        <div class="conn-url mono">${U.esc(c.server?.type === 'stdio' ? [c.server.command, ...(c.server.args || [])].join(' ') : c.server?.url || '')}</div>
        <div class="conn-meta">${(c.tools || []).length} ${S.data.ui.locale === 'en' ? 'tools' : 'инструментов'}${c.lastSync ? ` · ${S.data.ui.locale === 'en' ? 'synced' : 'обновлено'} ${U.relTime(c.lastSync)}` : ''}${c.lastError ? ` · <span class="danger-text">${U.esc(U.truncate(c.lastError, 80))}</span>` : ''}</div>
        <pre class="conn-tools">${U.esc((c.tools || []).map((t) => t.name).join('\n') || window.I18n.t('— not synced —'))}</pre>
        <div class="conn-actions">
          <button class="btn ghost small" data-conn-sync="${c.id}">Sync tools</button>
          <button class="btn ghost small" data-conn-edit="${c.id}">Edit</button>
          <button class="btn ghost small danger-text" data-conn-delete="${c.id}">Remove</button>
        </div>
      </div>`;

    el.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <h2>Connections <span class="muted">MCP</span></h2>
          <p class="page-sub">Model Context Protocol servers. Each agent picks the connections it may use.</p>
        </div>
        <div class="page-actions">
          <button class="btn ghost" data-action="remote-connection">+ Custom server</button>
          <button class="btn primary" data-action="catalog">Browse catalog</button>
        </div>
      </div>
      ${S.data.connections.length
        ? Object.entries(groups).map(([g, list]) => `<h4 class="group-title">${g}</h4><div class="conn-grid">${list.map(card).join('')}</div>`).join('')
        : `<div class="blank-state">
            <h3>No connections</h3>
            <p>Для облачных сервисов нужен рабочий сервер MCP; для локальных — команда запуска сервера.</p>
            <button class="btn primary" data-action="catalog">Browse catalog</button>
          </div>`}
    </div>`;
  };

  /* ================================================================== *
   * Settings
   * ================================================================== */
  V.renderSettings = () => {
    const el = U.qs('#chat-view');
    const s = S.data.ui;
    const wallpaper = s.chatWallpaper;
    const palettes = [
      ['classic', 'Paper'],
      ['graphite', 'Graphite'],
      ['ocean', 'Ocean'],
      ['forest', 'Forest'],
      ['plum', 'Plum']
    ];
    const filterSettings = (theme, label) => {
      const values = wallpaper[theme];
      return `<div class="wallpaper-theme">
        <div class="wallpaper-theme-head"><h5>${label}</h5><button class="btn ghost small" type="button" data-wallpaper-reset="${theme}">Reset filters</button></div>
        ${[['dim', 'Dim wallpaper', '%', 80], ['noise', 'Grain', '%', 50], ['blur', 'Blur', 'px', 12]].map(([key, title, unit, max]) => `
          <label class="wallpaper-filter">
            <span>${title}<output data-wallpaper-value="${theme}:${key}">${values[key]}${unit}</output></span>
            <input type="range" min="0" max="${max}" step="1" value="${values[key]}" data-wallpaper-filter="${theme}:${key}" aria-label="${title} — ${label}" />
          </label>`).join('')}
      </div>`;
    };
    el.innerHTML = `<div class="page narrow">
      <div class="page-head"><div><h2>Settings</h2><p class="page-sub">Everything is stored locally on this machine.</p></div></div>
      <div class="settings-block">
        <label class="row-toggle"><span>Язык / Language</span><select class="input" id="set-language" style="max-width:180px"><option value="ru" ${s.locale !== 'en' ? 'selected' : ''}>Русский</option><option value="en" ${s.locale === 'en' ? 'selected' : ''}>English</option></select></label>
        <div class="row-actions"><button class="btn ghost small" data-locale="ru">Русский</button><button class="btn ghost small" data-locale="en">English</button></div>
        <label class="row-toggle"><span>Show reasoning blocks</span>
          <label class="switch"><input type="checkbox" id="set-thinking" ${s.showThinking ? 'checked' : ''}/><span></span></label></label>
        <label class="row-toggle"><span>Open the artifact panel automatically</span>
          <label class="switch"><input type="checkbox" id="set-artifact" ${s.autoOpenArtifact ? 'checked' : ''}/><span></span></label></label>
        <label class="row-toggle"><span>Dark theme</span>
          <label class="switch"><input type="checkbox" id="set-theme" ${s.theme === 'dark' ? 'checked' : ''}/><span></span></label></label>
        <div class="theme-picker-label">Color scheme</div>
        <div class="theme-picker" role="radiogroup" aria-label="${window.I18n.t('Color scheme')}">
          ${palettes.map(([value, label]) => `<label class="theme-option">
            <input type="radio" name="set-palette" value="${value}" ${s.palette === value ? 'checked' : ''} />
            <span class="theme-option-card">
              <span class="theme-swatch theme-swatch-${value}" aria-hidden="true"><i></i><i></i><i></i></span>
              <span>${label}</span>
            </span>
          </label>`).join('')}
        </div>
        <label class="row-toggle"><span>Sidebar width</span>
          <input type="range" id="set-sidebar" min="240" max="420" value="${s.sidebarWidth}" /></label>
      </div>
      <div class="settings-block wallpaper-settings">
        <h4>Chat wallpaper</h4>
        <p class="muted small">Choose an image stored on this device. Theme filters are adjusted independently.</p>
        <div class="wallpaper-picker">
          <img id="wallpaper-preview" class="wallpaper-preview${wallpaper.image ? '' : ' hidden'}" src="${wallpaper.image ? U.esc(wallpaper.image) : ''}" alt="Chat wallpaper preview" />
          <span id="wallpaper-empty" class="muted small"${wallpaper.image ? ' hidden' : ''}>No wallpaper selected</span>
          <div class="row-actions">
            <button class="btn ghost small" type="button" id="wallpaper-choose">Choose image</button>
            <button class="btn ghost small" type="button" id="wallpaper-remove"${wallpaper.image ? '' : ' hidden'}>Remove</button>
            <input id="wallpaper-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden />
          </div>
        </div>
        <p class="muted small">PNG, JPEG, WebP or GIF · 5 MB maximum. The image stays on this device.</p>
        ${filterSettings('light', 'Light theme')}
        ${filterSettings('dark', 'Dark theme')}
      </div>
      <div class="settings-block">
        <h4>Data</h4>
        <p class="muted small">Local engine settings, agents, chats, reminders, projects and connections live in a single JSON file.</p>
        <div class="row-actions">
          <button class="btn ghost" data-action="reveal-store">Show data file</button>
          <button class="btn ghost" data-action="export-store">Export JSON</button>
        </div>
        <p class="muted small mono" id="data-dir"></p>
      </div>
      <div class="settings-block">
        <h4>About</h4>
        <p class="muted small">Comrade Agency v${U.esc(window.APP_VERSION || '1.0.0')} · Electron ${U.esc(window.ELECTRON_VERSIONS?.electron || '')} · ${U.esc(window.ELECTRON_VERSIONS?.chrome ? `Chromium ${window.ELECTRON_VERSIONS.chrome}` : '')}</p>
        <p class="muted small">Fonts: LINE Seed JP (UI buttons) · Climate Crisis (text). Bundled locally.</p>
      </div>
      <div class="settings-block danger-zone">
        <h4>Reset</h4>
        <p class="muted small">Deletes the local model settings, topic bank, agents, chats, projects, connections and reminders from this machine.</p>
        <button class="btn danger" data-action="reset-all">Delete all data</button>
      </div>
    </div>`;
    window.comrade.info().then((i) => {
      const p = U.qs('#data-dir');
      if (p) p.textContent = i.dataDir;
    });
    const set = (key, value) => {
      S.data.ui[key] = value;
      S.persist();
    };
    U.qs('#set-language').onchange = async (e) => {
      set('locale', e.target.value);
      await S.persistNow();
      window.I18n.apply();
      window.App.refresh();
    };
    U.qsa('[data-locale]').forEach(b => { b.onclick = async () => { set('locale', b.dataset.locale); await S.persistNow(); window.I18n.apply(); window.App.refresh(); }; });
    U.qs('#set-thinking').onchange = (e) => {
      set('showThinking', e.target.checked);
      V.renderChat();
    };
    U.qs('#set-artifact').onchange = (e) => set('autoOpenArtifact', e.target.checked);
    U.qs('#set-theme').onchange = (e) => {
      set('theme', e.target.checked ? 'dark' : 'light');
      window.App.applyTheme();
    };
    U.qsa('input[name="set-palette"]').forEach((input) => {
      input.onchange = () => {
        if (!input.checked) return;
        set('palette', input.value);
        window.App.applyTheme();
      };
    });
    U.qs('#set-sidebar').oninput = (e) => {
      set('sidebarWidth', Number(e.target.value));
      window.App.applySidebarWidth();
    };

    const updateWallpaperPreview = () => {
      const hasImage = Boolean(wallpaper.image);
      const preview = U.qs('#wallpaper-preview');
      preview.classList.toggle('hidden', !hasImage);
      preview.src = hasImage ? wallpaper.image : '';
      U.qs('#wallpaper-empty').hidden = hasImage;
      U.qs('#wallpaper-remove').hidden = !hasImage;
      window.App.applyChatWallpaper();
    };
    U.qs('#wallpaper-choose').onclick = () => U.qs('#wallpaper-file').click();
    U.qs('#wallpaper-file').onchange = (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      if (!/^image\/(?:png|jpeg|webp|gif)$/.test(file.type) || file.size > 5 * 1024 * 1024) {
        window.TOAST(S.data.ui.locale === 'en'
          ? 'Choose a PNG, JPEG, WebP or GIF image up to 5 MB.'
          : 'Выберите изображение PNG, JPEG, WebP или GIF размером до 5 МБ.', 'error');
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => window.TOAST(S.data.ui.locale === 'en'
        ? 'Could not read the selected image.'
        : 'Не удалось прочитать выбранное изображение.', 'error');
      reader.onload = () => {
        if (typeof reader.result !== 'string'
          || reader.result.length > 7000000
          || !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(reader.result)) {
          window.TOAST(S.data.ui.locale === 'en'
            ? 'The selected file is not a supported image.'
            : 'Выбранный файл не является изображением поддерживаемого типа.', 'error');
          return;
        }
        wallpaper.image = reader.result;
        S.persist();
        updateWallpaperPreview();
      };
      reader.readAsDataURL(file);
    };
    U.qs('#wallpaper-remove').onclick = () => {
      wallpaper.image = '';
      S.persist();
      updateWallpaperPreview();
    };
    U.qsa('[data-wallpaper-filter]').forEach((input) => {
      input.oninput = () => {
        const [theme, key] = input.dataset.wallpaperFilter.split(':');
        const value = Number(input.value);
        wallpaper[theme][key] = value;
        U.qs(`[data-wallpaper-value="${theme}:${key}"]`).textContent = `${value}${key === 'blur' ? 'px' : '%'}`;
        S.persist();
        window.App.applyChatWallpaper();
      };
    });
    U.qsa('[data-wallpaper-reset]').forEach((button) => {
      button.onclick = () => {
        const defaults = button.dataset.wallpaperReset === 'dark'
          ? { dim: 32, noise: 8, blur: 0 }
          : { dim: 12, noise: 8, blur: 0 };
        Object.assign(wallpaper[button.dataset.wallpaperReset], defaults);
        U.qsa(`[data-wallpaper-filter^="${button.dataset.wallpaperReset}:"]`).forEach((input) => {
          const key = input.dataset.wallpaperFilter.split(':')[1];
          input.value = defaults[key];
          U.qs(`[data-wallpaper-value="${button.dataset.wallpaperReset}:${key}"]`).textContent = `${defaults[key]}${key === 'blur' ? 'px' : '%'}`;
        });
        S.persist();
        window.App.applyChatWallpaper();
      };
    });
  };

  window.ViewSetup = V;
})();
