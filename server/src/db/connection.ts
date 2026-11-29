import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getRepoRoot(): string {
  // server/src/db -> repo root
  return path.resolve(__dirname, '..', '..', '..');
}

export function getDefaultDbPath(): string {
  return path.join(getRepoRoot(), 'data', 'crestview.db');
}

export function openDatabase(dbPath?: string): Database.Database {
  const resolved = dbPath ?? process.env.CRESTVIEW_DB_PATH ?? getDefaultDbPath();
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }
  const db = new Database(resolved);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  return db;
}
