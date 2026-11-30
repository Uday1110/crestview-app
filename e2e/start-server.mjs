import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve('data');
fs.mkdirSync(dataDir, { recursive: true });
for (const suffix of ['', '-wal', '-shm']) {
  const target = path.join(dataDir, `e2e.db${suffix}`);
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

const child = spawn('npm', ['run', 'dev'], {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    PORT: '3002',
    API_PORT: '3002',
    VITE_PORT: '5174',
    DPIA_STATUS: 'pending',
    PROVIDER_MODE: 'demo',
    CRESTVIEW_DB_PATH: path.join(dataDir, 'e2e.db'),
  },
});

process.on('SIGTERM', () => child.kill('SIGTERM'));
process.on('SIGINT', () => child.kill('SIGINT'));
child.on('exit', (code) => process.exit(code ?? 0));
