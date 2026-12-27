import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { db, nowIso } from './db.js';
import type { AuthUser, Role } from '../shared/types.js';

declare global {
  namespace Express {
    interface Request { auth?: AuthUser & { sessionId: string; csrfToken: string }; }
  }
}

const attempts = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRate(key: string) {
  const current = attempts.get(key);
  if (!current || current.resetAt < Date.now()) {
    attempts.set(key, { count: 1, resetAt: Date.now() + 15 * 60 * 1000 });
    return true;
  }
  current.count += 1;
  return current.count <= 5;
}

export function clearLoginRate(key: string) { attempts.delete(key); }

export function createSession(userId: string) {
  const sessionId = randomUUID();
  const csrfToken = randomUUID();
  const days = Math.min(Math.max(Number(process.env.SESSION_DAYS || 7), 1), 30);
  const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  db.prepare('INSERT INTO sessions (id,user_id,csrf_token,expires_at,created_at) VALUES (?,?,?,?,?)')
    .run(sessionId, userId, csrfToken, expiresAt, nowIso());
  return { sessionId, csrfToken, expiresAt };
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  const sessionId = req.cookies?.hw_session as string | undefined;
  if (!sessionId) return next();
  const row = db.prepare(`SELECT s.id AS session_id,s.csrf_token,s.expires_at,u.id,u.email,u.name,
      m.role,m.school_id,sc.name AS school_name
    FROM sessions s JOIN users u ON u.id=s.user_id JOIN memberships m ON m.user_id=u.id
    JOIN schools sc ON sc.id=m.school_id WHERE s.id=? ORDER BY m.rowid LIMIT 1`).get(sessionId) as {
      session_id: string; csrf_token: string; expires_at: string; id: string; email: string; name: string;
      role: Role; school_id: string; school_name: string;
    } | undefined;
  if (!row || row.expires_at <= nowIso()) {
    if (sessionId) db.prepare('DELETE FROM sessions WHERE id=?').run(sessionId);
    return next();
  }
  req.auth = {
    id: row.id, email: row.email, name: row.name, role: row.role, schoolId: row.school_id,
    schoolName: row.school_name, sessionId: row.session_id, csrfToken: row.csrf_token,
  };
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) return res.status(401).json({ error: '请先登录后再继续操作。', code: 'UNAUTHENTICATED' });
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth) return res.status(401).json({ error: '请先登录后再继续操作。', code: 'UNAUTHENTICATED' });
    if (!roles.includes(req.auth.role)) return res.status(403).json({ error: '当前角色无权执行此操作。', code: 'FORBIDDEN' });
    next();
  };
}

export function isSystemOperator(email: string) {
  const configured = process.env.SYSTEM_OPERATOR_EMAILS?.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)
    || (process.env.NODE_ENV === 'production' ? [] : ['project@huawen.local']);
  return configured.includes(email.toLowerCase());
}

export function requireSystemOperator(req: Request, res: Response, next: NextFunction) {
  if (!req.auth) return res.status(401).json({ error: '请先登录后再继续操作。', code: 'UNAUTHENTICATED' });
  if (!isSystemOperator(req.auth.email)) {
    return res.status(403).json({ error: '整库备份仅限独立系统运维账户，学校成员请使用本校数据导出。', code: 'SYSTEM_OPERATOR_REQUIRED' });
  }
  next();
}

export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path === '/api/auth/login') return next();
  if (!req.auth || req.get('x-csrf-token') !== req.auth.csrfToken) {
    return res.status(403).json({ error: '请求校验失败，请刷新页面后重试。', code: 'CSRF_INVALID' });
  }
  const origin = req.get('origin');
  if (origin) {
    const expected = `${req.protocol}://${req.get('host')}`;
    const configured = (process.env.ALLOWED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean);
    const development = process.env.NODE_ENV === 'production' ? [] : ['http://127.0.0.1:5173', 'http://localhost:5173'];
    const allowed = new Set([expected, ...configured, ...development]);
    if (!allowed.has(origin)) return res.status(403).json({ error: '请求来源不受信任。', code: 'ORIGIN_INVALID' });
  }
  next();
}

export function publicUser(req: Request) {
  if (!req.auth) return null;
  const { sessionId: _sessionId, csrfToken: _csrfToken, ...user } = req.auth;
  return user;
}
