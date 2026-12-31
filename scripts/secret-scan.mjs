#!/usr/bin/env node
/**
 * Zero-dependency secret scanner for tracked repository files.
 * Never prints the full matched secret value.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const RULES = [
  { name: 'google-api-key', pattern: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'github-pat-classic', pattern: /ghp_[0-9A-Za-z]{36}/ },
  { name: 'github-pat-fine-grained', pattern: /github_pat_[0-9A-Za-z_]{22,}/ },
  { name: 'aws-access-key', pattern: /AKIA[0-9A-Z]{16}/ },
  { name: 'private-key-header', pattern: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/ },
  { name: 'slack-token', pattern: /xox[baprs]-[0-9A-Za-z-]{10,}/ },
  { name: 'generic-sk-token', pattern: /\bsk-[0-9A-Za-z]{20,}\b/ },
];

const SKIP_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ico',
  '.gif',
  '.wasm',
  '.mp4',
  '.woff',
  '.woff2',
  '.ttf',
  '.pdf',
  '.zip',
]);

const SKIP_FILES = new Set(['.env.example', 'pnpm-lock.yaml', 'skills-lock.json']);

function getTrackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return output.split('\0').filter(Boolean);
}

const files = getTrackedFiles();
const findings = [];
let scannedCount = 0;

for (const relPath of files) {
  const base = path.basename(relPath);
  const ext = path.extname(relPath).toLowerCase();
  if (SKIP_FILES.has(base) || SKIP_EXTENSIONS.has(ext)) continue;

  let content;
  try {
    const stat = fs.statSync(relPath);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) continue;
    content = fs.readFileSync(relPath, 'utf8');
  } catch {
    continue;
  }

  scannedCount += 1;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of RULES) {
      if (rule.pattern.test(line)) {
        findings.push({ file: relPath, line: i + 1, rule: rule.name });
      }
    }
  }
}

if (findings.length > 0) {
  process.stderr.write(`Secret scan FAILED (${findings.length} potential match(es)):\n`);
  for (const f of findings) {
    process.stderr.write(`  - ${f.file}:${f.line} [${f.rule}]\n`);
  }
  process.exit(1);
}

process.stdout.write(`Secret scan passed (${scannedCount} tracked text files checked, 0 findings).\n`);
