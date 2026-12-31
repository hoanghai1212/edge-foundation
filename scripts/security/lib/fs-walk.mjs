import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';

export const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'target',
  'dist',
  'build',
  '.svelte-kit',
  '.output',
  '.wrangler',
  '.cloudflare',
  '.codegraph',
  '.sec-reports',
  '.pgdata',
  '.pgbackups',
  'coverage'
]);

export function walkRepoFiles(rootDir, { includeDotFiles = true } = {}) {
  if (!existsSync(rootDir)) return [];
  const results = [];

  function walk(currentDir) {
    let entries;
    try {
      entries = readdirSync(currentDir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (IGNORE_DIRS.has(entry)) continue;
      if (!includeDotFiles && entry.startsWith('.')) continue;
      const fullPath = resolve(currentDir, entry);
      let st;
      try {
        st = statSync(fullPath);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        walk(fullPath);
      } else if (st.isFile()) {
        results.push(relative(rootDir, fullPath).replaceAll('\\', '/'));
      }
    }
  }

  walk(rootDir);
  return results.sort();
}

export function safeReadText(fullPath) {
  try {
    return readFileSync(fullPath, 'utf8');
  } catch {
    return null;
  }
}

export function stripJsonComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
}

export function findLineNumber(content, index) {
  if (!content || index < 0) return 1;
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

export function isBinaryLikePath(relPath) {
  return /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip|gz|tar|wasm|lockb)$/i.test(relPath);
}
