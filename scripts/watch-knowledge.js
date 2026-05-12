#!/usr/bin/env node
/**
 * watch-knowledge.js
 *
 * Watches ./knowledge/ for .md file changes and automatically
 * rebuilds knowledge-data.js via build-knowledge.js.
 *
 * No dependencies — uses Node.js built-in fs.watch.
 *
 *   node scripts/watch-knowledge.js
 */

'use strict';

const fs      = require('fs');
const path    = require('path');
const { execSync } = require('child_process');

const KNOWLEDGE_DIR  = path.join(__dirname, '..', 'knowledge');
const BUILD_SCRIPT   = path.join(__dirname, 'build-knowledge.js');
const DEBOUNCE_MS    = 300;   // wait 300 ms after last change before rebuilding

// ── Colours ───────────────────────────────────────────────────────────────────
const GRN = '\x1b[1;32m';
const YLW = '\x1b[1;33m';
const RED = '\x1b[1;31m';
const DIM = '\x1b[2m';
const RST = '\x1b[0m';

function ts() {
  return `${DIM}[${new Date().toLocaleTimeString()}]${RST}`;
}

// ── Build trigger (debounced) ─────────────────────────────────────────────────
let debounceTimer = null;

function scheduleBuild(changedFile) {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    console.log(`\n${ts()} ${YLW}↻ Change detected:${RST} ${changedFile}`);
    try {
      const out = execSync(`node "${BUILD_SCRIPT}"`, { encoding: 'utf8' });
      process.stdout.write(out
        .split('\n')
        .map(l => `  ${l}`)
        .join('\n')
      );
      console.log(`${ts()} ${GRN}✔ knowledge-data.js rebuilt${RST} — wrangler will hot-reload automatically.\n`);
    } catch (err) {
      console.error(`${ts()} ${RED}✘ Build failed:${RST}\n${err.stderr || err.message}`);
    }
  }, DEBOUNCE_MS);
}

// ── Recursive directory watcher ───────────────────────────────────────────────
function watchDir(dir) {
  fs.watch(dir, { recursive: true }, (eventType, filename) => {
    if (!filename || !filename.endsWith('.md')) return;
    scheduleBuild(filename);
  });
}

// ── Startup ───────────────────────────────────────────────────────────────────
if (!fs.existsSync(KNOWLEDGE_DIR)) {
  console.error(`${RED}knowledge/ directory not found at:${RST} ${KNOWLEDGE_DIR}`);
  process.exit(1);
}

// Run an initial build on start
console.log(`${GRN}[watch-knowledge]${RST} Starting watcher on ${KNOWLEDGE_DIR}`);
console.log(`${DIM}  Watching for .md file changes (create, edit, delete)...${RST}\n`);

try {
  execSync(`node "${BUILD_SCRIPT}"`, { stdio: 'inherit' });
} catch {
  console.warn(`${YLW}Initial build failed — fix the issue and save any .md file to retry.${RST}`);
}

watchDir(KNOWLEDGE_DIR);

console.log(`\n${GRN}[watch-knowledge]${RST} Ready. Edit any .md file to trigger a rebuild.`);
console.log(`${DIM}  Press Ctrl+C to stop.${RST}\n`);

// Keep the process alive
process.on('SIGINT', () => {
  console.log(`\n${YLW}[watch-knowledge]${RST} Stopped.`);
  process.exit(0);
});
