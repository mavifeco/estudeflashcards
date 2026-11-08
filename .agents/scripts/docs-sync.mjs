#!/usr/bin/env node
// Verificador de sincronia entre o código e a documentação (docs/SISTEMA.md).
//
// Modos:
//   (sem args, com JSON no stdin)  -> hook "Stop" do agente: bloqueia o fim do turno
//                                     se o código mudou desde a última documentação.
//   --check                        -> imprime o relatório de mudanças (exit 1 se houver).
//   --mark                         -> grava o estado atual como "documentado".
//
// O estado fica em docs/.sistema-sync.json (hash de cada arquivo monitorado).

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const STATE_FILE = join(ROOT, 'docs', '.sistema-sync.json');
const MAX_BLOCKS = 2; // evita loop infinito se o agente não conseguir sincronizar

// O que faz parte do "sistema" e precisa estar documentado.
const WATCH_DIRS = ['src', 'functions', 'public', 'scripts', 'migrations', 'tests'];
const WATCH_FILES = ['package.json', 'index.html', 'vite.config.js', '.env.example', 'wrangler.toml', 'eslint.config.js'];
const TEXT_EXT = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.html', '.json', '.sql', '.toml', '.webmanifest', '.example']);
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.git']);

function walk(dir, out) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (TEXT_EXT.has(name.slice(name.lastIndexOf('.')))) out.push(full);
  }
}

function snapshot() {
  const files = [];
  for (const d of WATCH_DIRS) walk(join(ROOT, d), files);
  for (const f of WATCH_FILES) if (existsSync(join(ROOT, f))) files.push(join(ROOT, f));
  const snap = {};
  for (const f of files) {
    const rel = relative(ROOT, f).split(sep).join('/');
    // Normaliza quebras de linha para o hash não variar entre Windows/Unix.
    const content = readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    snap[rel] = createHash('sha1').update(content).digest('hex');
  }
  return snap;
}

function loadState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { files: {}, blocks: 0, fingerprint: '' };
  }
}

function fingerprint(snap) {
  return createHash('sha1').update(JSON.stringify(snap)).digest('hex');
}

function diff(prev, curr) {
  const added = [], modified = [], removed = [];
  for (const [f, h] of Object.entries(curr)) {
    if (!(f in prev)) added.push(f);
    else if (prev[f] !== h) modified.push(f);
  }
  for (const f of Object.keys(prev)) if (!(f in curr)) removed.push(f);
  return { added, modified, removed, total: added.length + modified.length + removed.length };
}

function report(d) {
  const fmt = (label, list) => (list.length ? `\n${label}:\n${list.map((f) => `  - ${f}`).join('\n')}` : '');
  return fmt('Novos', d.added) + fmt('Modificados', d.modified) + fmt('Removidos', d.removed);
}

const arg = process.argv[2];
const curr = snapshot();
const state = loadState();

if (arg === '--mark') {
  writeFileSync(STATE_FILE, JSON.stringify({ files: curr, blocks: 0, fingerprint: fingerprint(curr), updatedAt: new Date().toISOString() }, null, 2));
  console.log(`Estado de documentação gravado (${Object.keys(curr).length} arquivos monitorados).`);
  process.exit(0);
}

const d = diff(state.files || {}, curr);

if (arg === '--check') {
  if (d.total === 0) {
    console.log('Documentação em dia.');
    process.exit(0);
  }
  console.log(`Documentação DESATUALIZADA (${d.total} arquivo(s)):${report(d)}`);
  process.exit(1);
}

// ---- Modo hook (Stop) ----
let input = {};
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}');
} catch { /* sem stdin válido: segue com defaults */ }

const respond = (obj) => process.stdout.write(JSON.stringify(obj));

if (d.total === 0 || (input.terminationReason && input.terminationReason !== 'NO_TOOL_CALL')) {
  respond({});
  process.exit(0);
}

const fp = fingerprint(curr);
const blocks = state.fingerprint === fp ? (state.blocks || 0) : 0;
if (blocks >= MAX_BLOCKS) {
  respond({}); // já insistimos o suficiente para este estado do código
  process.exit(0);
}
writeFileSync(STATE_FILE, JSON.stringify({ ...state, files: state.files || {}, blocks: blocks + 1, fingerprint: fp }, null, 2));

respond({
  decision: 'continue',
  reason:
    `O código mudou desde a última atualização de docs/SISTEMA.md (${d.total} arquivo(s)).${report(d)}\n\n` +
    'Ative a skill "documentador-sistema" (.agents/skills/documentador-sistema/SKILL.md), leia os arquivos acima, ' +
    'atualize docs/SISTEMA.md (e o histórico) e finalize rodando: node .agents/scripts/docs-sync.mjs --mark',
});
