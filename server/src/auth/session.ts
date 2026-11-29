import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { GeminiInvoker } from '../domain/geminiAdapter.js';
import type { Role, SafeUser, UserRecord } from '../domain/types.js';

export const SESSION_COOKIE_NAME = 'crestview_session';
export const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export interface AppContext {
  db: Database.Database;
  now: () => Date;
  dpiaStatus: () => 'approved' | 'pending';
  providerMode: () => 'live' | 'demo';
  geminiInvoker: GeminiInvoker | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    currentUser?: SafeUser;
    sessionId?: string;
  }
}

export function toSafeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    channel_hub: user.channel_hub,
  };
}

export function writeAuditEvent(
  db: Database.Database,
  params: {
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    payload: Record<string, unknown>;
    createdAt: string;
  },
): string {
  const id = `aud-${crypto.randomUUID()}`;
  db.prepare(
    `INSERT INTO audit_events (id, actor_id, action, entity_type, entity_id, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    params.actorId,
    params.action,
    params.entityType,
    params.entityId,
    JSON.stringify(params.payload),
    params.createdAt,
  );
  return id;
}

export function authenticateSession(
  ctx: AppContext,
  request: FastifyRequest,
): { user: SafeUser; sessionId: string } | { error: string; statusCode: 401 } {
  const sid = request.cookies[SESSION_COOKIE_NAME];
  if (!sid) {
    return { error: 'Authentication required', statusCode: 401 };
  }

  const row = ctx.db
    .prepare(
      `SELECT s.id AS session_id, s.last_activity_at, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
    )
    .get(sid) as (UserRecord & { session_id: string; last_activity_at: string }) | undefined;

  if (!row) {
    return { error: 'Invalid session', statusCode: 401 };
  }

  const nowMs = ctx.now().getTime();
  const lastActivityMs = new Date(row.last_activity_at).getTime();
  if (nowMs - lastActivityMs > SESSION_IDLE_TIMEOUT_MS) {
    ctx.db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    return { error: 'Session expired after 30 minutes of inactivity', statusCode: 401 };
  }

  ctx.db
    .prepare('UPDATE sessions SET last_activity_at = ? WHERE id = ?')
    .run(ctx.now().toISOString(), sid);

  return { user: toSafeUser(row), sessionId: row.session_id };
}

export function requireAuth(ctx: AppContext) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const res = authenticateSession(ctx, request);
    if ('error' in res) {
      reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      return reply.status(res.statusCode).send({ error: res.error });
    }
    request.currentUser = res.user;
    request.sessionId = res.sessionId;
  };
}

export function requireRoles(ctx: AppContext, allowedRoles: readonly Role[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const authRes = authenticateSession(ctx, request);
    if ('error' in authRes) {
      reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
      return reply.status(authRes.statusCode).send({ error: authRes.error });
    }
    request.currentUser = authRes.user;
    request.sessionId = authRes.sessionId;

    if (!allowedRoles.includes(authRes.user.role)) {
      return reply.status(403).send({ error: 'Not available for your role' });
    }
  };
}
