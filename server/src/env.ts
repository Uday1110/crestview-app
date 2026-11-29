import fs from 'node:fs';
import path from 'node:path';
import { getRepoRoot } from './db/connection.js';

/**
 * Loads key=value pairs from `<repo_root>/.env` without overriding
 * variables already set in `process.env`.
 */
export function loadEnvFileIfPresent(): void {
  if (process.env.VITEST) return;
  const envPath = path.join(getRepoRoot(), '.env');
  if (!fs.existsSync(envPath)) return;

  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFileIfPresent();
