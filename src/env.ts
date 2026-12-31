import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Project-root `.env`, resolved relative to this module so cwd does not matter. */
export const DEFAULT_ENV_FILE = fileURLToPath(new URL('../.env', import.meta.url));

function parseValue(raw: string): string {
  const value = raw.trim();
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    const end = value.indexOf(quote, 1);
    return end > 0 ? value.slice(1, end) : value.slice(1);
  }
  return value.replace(/\s+#.*$/, '').trim();
}

/** Parse `.env` lines (`KEY=value`, optional `export`, quotes, comments). */
export function parseEnvFile(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    result[match[1]] = parseValue(match[2]);
  }
  return result;
}

/**
 * Load variables from a `.env` file into `process.env` without overriding
 * variables already set by the shell, VS Code launch config, or tests.
 */
export function loadEnvFile(filePath = DEFAULT_ENV_FILE): void {
  if (!existsSync(filePath)) return;
  for (const [key, value] of Object.entries(parseEnvFile(readFileSync(filePath, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
