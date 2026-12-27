import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z, ZodError } from 'zod';
import multer from 'multer';
import { db, demoModeEnabled } from './db.js';
import { checkLoginRate, clearLoginRate, createSession, csrfGuard, optionalAuth, publicUser, requireAuth } from './auth.js';
import { resourceRouter } from './routes/resourceRoutes.js';
import { adaptationRouter, taskRouter } from './routes/adaptationRoutes.js';
import { miscRouter } from './routes/miscRoutes.js';

export const app = express();
app.disable('x-powered-by');
const trustProxy = process.env.TRUST_PROXY || 'loopback';
app.set('trust proxy', trustProxy === 'false' ? false : trustProxy === 'true' ? 1 : trustProxy);
app.use(helmet({ crossOriginEmbedderPolicy: false }));
app.use((req, res, next) => {
  const requestId = req.get('x-request-id')?.slice(0, 100) || randomUUID();
  const startedAt = performance.now();
  res.locals.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  res.on('finish', () => {
    if (process.env.NODE_ENV !== 'test') console.info(JSON.stringify({ requestId, method: req.method, path: req.path,
      status: res.statusCode, durationMs: Math.round(performance.now() - startedAt) }));
  });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(optionalAuth);
app.use(csrfGuard);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: '华文智配', time: new Date().toISOString() }));
app.get('/api/auth/config', (_req, res) => res.json({ demoMode: demoModeEnabled() }));

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const input = z.object({ email: z.string().trim().toLowerCase().email().max(200), password: z.string().min(1).max(128) }).parse(req.body);
    const rateKey = `${req.ip}:${input.email}`;
    if (!checkLoginRate(rateKey)) return res.status(429).json({ error: '登录尝试过于频繁，请15分钟后重试。', code: 'LOGIN_RATE_LIMITED' });
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(input.email) as any;
    if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
      return res.status(401).json({ error: '邮箱或密码不正确。', code: 'LOGIN_INVALID' });
    }
    clearLoginRate(rateKey);
    db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(new Date().toISOString());
    const session = createSession(user.id);
    res.cookie('hw_session', session.sessionId, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
      expires: new Date(session.expiresAt), path: '/' });
    req.auth = undefined;
    const membership = db.prepare(`SELECT u.id,u.email,u.name,m.role,m.school_id AS schoolId,s.name AS schoolName FROM users u
      JOIN memberships m ON m.user_id=u.id JOIN schools s ON s.id=m.school_id WHERE u.id=? ORDER BY m.rowid LIMIT 1`).get(user.id);
    res.json({ user: membership, csrfToken: session.csrfToken });
  } catch (error) { next(error); }
});

app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: publicUser(req), csrfToken: req.auth!.csrfToken }));
app.post('/api/auth/logout', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE id=?').run(req.auth!.sessionId);
  res.clearCookie('hw_session', { path: '/' });
  res.json({ ok: true });
});

app.use('/api/resources', resourceRouter);
app.use('/api/adaptations', adaptationRouter);
app.use('/api/tasks', taskRouter);
app.use('/api', miscRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: '接口不存在。', code: 'NOT_FOUND' }));

const distPath = path.resolve(process.cwd(), 'dist');
if (existsSync(distPath)) {
  app.use(express.static(distPath, { index: false }));
  app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
}

app.use((error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof ZodError) return res.status(422).json({ error: '提交内容未通过校验，请检查必填项、类型与长度。', code: 'VALIDATION_ERROR', details: error.issues });
  if (error instanceof multer.MulterError) return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 422).json({ error: error.code === 'LIMIT_FILE_SIZE' ? '单个文件不能超过 10MB。' : '文件上传失败，请重新选择。', code: error.code });
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON 格式不正确。', code: 'JSON_INVALID' });
  if (String(error?.code || '').startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ error: '数据已存在或当前状态发生冲突。', code: 'CONFLICT' });
  const status = Number(error?.status || 500);
  if (status >= 500) console.error(JSON.stringify({ requestId: res.locals.requestId, error: error instanceof Error ? error.message : '未知错误' }));
  res.status(status).json({ error: status >= 500 ? '服务暂时无法完成操作，请稍后重试。' : error.message,
    code: error.code || 'REQUEST_FAILED', requestId: res.locals.requestId });
});
