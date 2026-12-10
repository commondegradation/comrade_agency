'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const release = process.argv.includes('--release');
const args = ['build', '--manifest-path', path.join(__dirname, '../comrade-ship/Cargo.toml')];
if (release) args.push('--release');
const targetFlagIndex = process.argv.indexOf('--target');
const target = process.argv.find((arg) => arg.startsWith('--target='))?.slice('--target='.length)
  || (targetFlagIndex >= 0 ? process.argv[targetFlagIndex + 1] : null);
const targets = {
  'mac-arm64': { triple: 'aarch64-apple-darwin', binary: 'comrade-ship-darwin-arm64', metal: true },
  'mac-x64': { triple: 'x86_64-apple-darwin', binary: 'comrade-ship-darwin-x64' },
  'win32-x64': { triple: 'x86_64-pc-windows-msvc', binary: 'comrade-ship-win32-x64.exe' }
};
const selected = target ? targets[target] : null;
if (target && !selected) {
  console.error(`Unsupported Comrade Ship target: ${target}`);
  process.exit(1);
}
if (selected) args.push('--target', selected.triple);
if (selected?.metal || (!selected && process.platform === 'darwin' && process.arch === 'arm64')) {
  args.push('--features', 'metal');
}

const result = spawnSync('cargo', args, { stdio: 'inherit' });
if (result.error) {
  console.error(`Could not build Comrade Ship: ${result.error.message}. Install Rust and Cargo to continue.`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);

const profile = release ? 'release' : 'debug';
const executable = path.join(__dirname, '../comrade-ship/target', selected?.triple || '', profile,
  (selected?.binary.endsWith('.exe') || (!selected && process.platform === 'win32')) ? 'comrade-ship.exe' : 'comrade-ship');
const outputName = selected?.binary
  || `comrade-ship-${process.platform}-${process.arch}${process.platform === 'win32' ? '.exe' : ''}`;
const destination = path.join(__dirname, '../comrade-ship/target/bundled', outputName);
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.copyFileSync(executable, destination);
