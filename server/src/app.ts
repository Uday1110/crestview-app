import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type Database from 'better-sqlite3';
import Fastify, { type FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import type { AppContext } from './auth/session.js';
import { getRepoRoot, openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { GoogleGenAiInvoker, type GeminiInvoker } from './domain/geminiAdapter.js';
import { registerApplicationRoutes } from './routes/applications.js';
import { registerAssistantRoutes } from './routes/assistant.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerOperationsAndAdminRoutes } from './routes/operations.js';

export interface BuildAppOptions {
  db?: Database.Database;
  now?: () => Date;
  dpiaStatus?: () => 'approved' | 'pending';
  providerMode?: () => 'live' | 'demo';
  geminiInvoker?: GeminiInvoker | null;
  autoSeed?: boolean;
}

export function buildApp(options: BuildAppOptions = {}): {
  app: FastifyInstance;
  db: Database.Database;
  registeredRoutes: string[];
} {
  const db = options.db ?? openDatabase();
  runMigrations(db);
  if (options.autoSeed !== false) {
    seedDatabase(db);
  }

  const resolvedInvoker: GeminiInvoker | null =
    options.geminiInvoker !== undefined
      ? options.geminiInvoker
      : process.env.GEMINI_API_KEY
        ? new GoogleGenAiInvoker(process.env.GEMINI_API_KEY)
        : null;

  const ctx: AppContext = {
    db,
    now: options.now ?? (() => new Date()),
    dpiaStatus:
      options.dpiaStatus ??
      (() => (process.env.DPIA_STATUS === 'approved' ? 'approved' : 'pending')),
    providerMode:
      options.providerMode ??
      (() =>
        process.env.PROVIDER_MODE === 'live' ||
        (Boolean(process.env.GEMINI_API_KEY) && process.env.PROVIDER_MODE !== 'demo')
          ? 'live'
          : 'demo'),
    geminiInvoker: resolvedInvoker,
  };

  const app = Fastify({ logger: false, trustProxy: true });
  app.register(cookie);

  const registeredRoutes: string[] = [];
  app.addHook('onRoute', (routeOptions) => {
    registeredRoutes.push(`${String(routeOptions.method)} ${routeOptions.url}`);
  });

  app.get('/api/health', async () => ({ status: 'ok' }));

  registerAuthRoutes(app, ctx);
  registerApplicationRoutes(app, ctx);
  registerAssistantRoutes(app, ctx);
  registerOperationsAndAdminRoutes(app, ctx);

  const webDistDir = path.join(getRepoRoot(), 'web', 'dist');
  const webIndexPath = path.join(webDistDir, 'index.html');
  if (fs.existsSync(webIndexPath)) {
    app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api')) {
        return reply.status(404).send({ error: 'Not found' });
      }
      if (request.method === 'GET' && request.headers.accept?.includes('text/html')) {
        return reply.type('text/html').send(fs.readFileSync(webIndexPath, 'utf8'));
      }
      return reply.status(404).send({ error: 'Not found' });
    });
  }

  return { app, db, registeredRoutes };
}
