import cookie from '@fastify/cookie';
import type Database from 'better-sqlite3';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppContext } from './auth/session.js';
import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { GoogleGenAiInvoker, type GeminiInvoker } from './domain/geminiAdapter.js';
import { registerApplicationRoutes } from './routes/applications.js';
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

  const app = Fastify({ logger: false });
  app.register(cookie);

  const registeredRoutes: string[] = [];
  app.addHook('onRoute', (routeOptions) => {
    registeredRoutes.push(`${String(routeOptions.method)} ${routeOptions.url}`);
  });

  app.get('/api/health', async () => ({ status: 'ok' }));

  registerAuthRoutes(app, ctx);
  registerApplicationRoutes(app, ctx);
  registerOperationsAndAdminRoutes(app, ctx);

  return { app, db, registeredRoutes };
}
