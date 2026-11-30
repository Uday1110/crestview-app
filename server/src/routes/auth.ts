import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { verifyPassword } from '../auth/password.js';
import {
  requireAuth,
  SESSION_COOKIE_NAME,
  toSafeUser,
  writeAuditEvent,
  type AppContext,
} from '../auth/session.js';
import type { UserRecord } from '../domain/types.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export function registerAuthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Valid email and password are required' });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const user = ctx.db
      .prepare('SELECT * FROM users WHERE lower(email) = ?')
      .get(email) as UserRecord | undefined;

    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      return reply.status(401).send({ error: 'Invalid email or password' });
    }

    const sessionId = crypto.randomUUID();
    const nowIso = ctx.now().toISOString();

    ctx.db
      .prepare('INSERT INTO sessions (id, user_id, last_activity_at, created_at) VALUES (?, ?, ?, ?)')
      .run(sessionId, user.id, nowIso, nowIso);

    writeAuditEvent(ctx.db, {
      actorId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      payload: { role: user.role, hub: user.channel_hub },
      createdAt: nowIso,
    });

    reply.setCookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.protocol === 'https',
      path: '/',
    });

    return reply.send({ user: toSafeUser(user) });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const sid = request.cookies[SESSION_COOKIE_NAME];
    if (sid) {
      ctx.db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    }
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', { preHandler: requireAuth(ctx) }, async (request) => {
    return { user: request.currentUser! };
  });
}
