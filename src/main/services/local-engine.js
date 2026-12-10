'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { StringDecoder } = require('node:string_decoder');
const { app } = require('electron');

function createEngineManager({
  spawnProcess = spawn,
  existsSync = fs.existsSync,
  appPath = process.resourcesPath,
  isPackaged = app.isPackaged
} = {}) {
  let child = null;
  let readyPromise = null;
  let signature = '';
  let lineBuffer = '';
  let stdoutDecoder = new StringDecoder('utf8');
  let stderr = '';
  let sequence = 0;
  const pending = new Map();

  function binaryPath() {
    if (isPackaged && appPath) {
      const suffix = process.platform === 'win32' ? '.exe' : '';
      return path.join(appPath, 'comrade-ship', `comrade-ship-${process.platform}-${process.arch}${suffix}`);
    }
    return path.join(__dirname, '../../../comrade-ship/target/debug', process.platform === 'win32' ? 'comrade-ship.exe' : 'comrade-ship');
  }

  function failPending(error, source) {
    for (const [id, request] of pending) {
      if (source && request.child !== source) continue;
      pending.delete(id);
      request.signal?.removeEventListener('abort', request.onAbort);
      request.reject(error);
    }
  }

  function handleLine(source, line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch (error) {
      failPending(new Error(`Comrade Ship returned invalid JSON: ${error.message}`), source);
      return;
    }
    if (message.type === 'ready') return;
    const request = pending.get(message.id);
    if (!request || request.child !== source) return;
    if (message.type === 'delta') {
      request.onEvent({ type: 'delta', content: message.content || '' });
    } else if (message.type === 'error') {
      pending.delete(message.id);
      request.signal?.removeEventListener('abort', request.onAbort);
      request.reject(new Error(message.message || 'Comrade Ship generation failed'));
    } else if (message.type === 'done') {
      pending.delete(message.id);
      request.signal?.removeEventListener('abort', request.onAbort);
      request.resolve({
        content: String(message.text || ''),
        reasoning: '',
        toolCalls: [],
        finishReason: message.stats?.finishReason || 'stop',
        usage: message.stats || null,
        toolsEnabled: false
      });
    }
  }

  async function stopProcess() {
    const old = child;
    child = null;
    readyPromise = null;
    signature = '';
    lineBuffer = '';
    stdoutDecoder = new StringDecoder('utf8');
    stderr = '';
    if (!old) return;
    failPending(new Error('Comrade Ship model process was restarted'), old);
    await new Promise((resolve) => {
      let timer;
      const onClose = () => {
        clearTimeout(timer);
        resolve();
      };
      old.once('close', onClose);
      timer = setTimeout(() => {
        old.removeListener('close', onClose);
        resolve();
      }, 2000);
      timer.unref?.();
      old.kill();
    });
  }

  async function ensureProcess(config) {
    const modelPath = String(config.modelPath || '').trim();
    if (!modelPath) throw new Error('Choose a local GGUF model in Comrade Ship settings first.');
    if (!existsSync(modelPath)) throw new Error(`GGUF model file not found: ${modelPath}`);
    const contextSize = config.contextSize === undefined ? 4096 : Number(config.contextSize);
    const gpuLayers = config.gpuLayers === undefined ? 0 : Number(config.gpuLayers);
    if (!Number.isInteger(contextSize) || contextSize < 256 || contextSize > 131072) {
      throw new Error('Context size must be an integer between 256 and 131072.');
    }
    if (!Number.isInteger(gpuLayers) || gpuLayers < 0 || gpuLayers > 999) {
      throw new Error('GPU layers must be an integer between 0 and 999.');
    }
    const nextSignature = JSON.stringify({ modelPath, contextSize, gpuLayers });
    if (child && signature === nextSignature) return readyPromise;
    if (child) await stopProcess();

    const binary = binaryPath();
    if (!existsSync(binary)) {
      throw new Error(`Comrade Ship engine binary not found: ${binary}. Build it with "npm start" or "npm run dist:mac".`);
    }
    signature = nextSignature;
    stderr = '';
    const args = [modelPath, String(contextSize), String(gpuLayers)];
    child = spawnProcess(binary, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const current = child;
    readyPromise = new Promise((resolve, reject) => {
      const onData = (chunk) => {
        lineBuffer += stdoutDecoder.write(chunk);
        let newline;
        while ((newline = lineBuffer.indexOf('\n')) !== -1) {
          const line = lineBuffer.slice(0, newline).trim();
          lineBuffer = lineBuffer.slice(newline + 1);
          if (!line) continue;
          let message;
          try {
            message = JSON.parse(line);
          } catch (error) {
            reject(new Error(`Comrade Ship returned invalid JSON: ${error.message}`));
            failPending(new Error(`Comrade Ship returned invalid JSON: ${error.message}`), current);
            current.kill();
            return;
          }
          if (message.type === 'ready') resolve();
          else handleLine(current, line);
        }
      };
      current.stdout.on('data', onData);
      current.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-4000);
      });
      current.once('error', (error) => {
        if (child === current) child = null;
        reject(new Error(`Could not start Comrade Ship: ${error.message}`));
        failPending(new Error(`Comrade Ship stopped: ${error.message}`), current);
      });
      current.once('close', (code, signal) => {
        const detail = stderr.trim();
        const error = new Error(`Comrade Ship stopped (${signal || `exit ${code}`})${detail ? `:\n${detail}` : ''}`);
        lineBuffer = '';
        stdoutDecoder = new StringDecoder('utf8');
        if (child === current) {
          child = null;
          readyPromise = null;
          signature = '';
        }
        reject(error);
        failPending(error, current);
      });
    });
    try {
      await readyPromise;
    } catch (error) {
      if (child === current) await stopProcess();
      throw new Error(`Could not load the local GGUF model: ${error.message}`);
    }
    return readyPromise;
  }

  async function generate(config, request, { signal, onEvent = () => {} } = {}) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!Array.isArray(request.messages)) throw new Error('Comrade Ship messages must be an array.');
    const contextSize = config.contextSize === undefined ? 4096 : Number(config.contextSize);
    if (!Number.isInteger(request.maxTokens) || request.maxTokens < 1 || request.maxTokens >= contextSize) {
      throw new Error(`Maximum output tokens must be between 1 and ${contextSize - 1}.`);
    }
    await ensureProcess(config);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const current = child;
    if (!current || !current.stdin.writable) throw new Error('Comrade Ship is not ready to accept requests.');
    const id = `ship-${++sequence}`;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (child === current && current.stdin.writable) {
          current.stdin.write(`${JSON.stringify({ type: 'cancel', id })}\n`);
        }
        pending.delete(id);
        reject(new DOMException('Aborted', 'AbortError'));
      };
      pending.set(id, { child: current, resolve, reject, signal, onAbort, onEvent });
      signal?.addEventListener('abort', onAbort, { once: true });
      const payload = {
        type: 'generate',
        id,
        system_prompt: String(request.systemPrompt || ''),
        style: String(request.style || ''),
        messages: request.messages,
        context: request.context || [],
        max_tokens: request.maxTokens,
        temperature: request.temperature,
        seed: request.seed || 0
      };
      current.stdin.write(`${JSON.stringify(payload)}\n`, (error) => {
        if (!error) return;
        pending.delete(id);
        signal?.removeEventListener('abort', onAbort);
        reject(new Error(`Could not send request to Comrade Ship: ${error.message}`));
      });
    });
  }

  function cancelAll() {
    return stopProcess();
  }

  return { generate, cancelAll, binaryPath };
}

module.exports = createEngineManager();
module.exports.createEngineManager = createEngineManager;
