import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const SESSION_COOKIE_NAME = 'usd_admin_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const SCREEN_LOCK_TTL_MS = 15 * 1000;

let runtimePassword = '';
const activeSessions = new Map<string, number>();

interface RecuentoSnapshot {
  jerseySeq: number[];
  compSeq: number[];
  participants: Record<string, { name: string; department: string }>;
  resultsRevealed: boolean;
  resultsPublic: boolean;
  updatedAt: number;
}

let cachedSnapshot: RecuentoSnapshot = {
  jerseySeq: [],
  compSeq: [],
  participants: {},
  resultsRevealed: false,
  resultsPublic: false,
  updatedAt: 0,
};

let activeRecuentoViewer: {
  screenId: string;
  lastHeartbeat: number;
} | null = null;

const sessionSecret = crypto
  .createHash('sha256')
  .update(process.env.ADMIN_PASSWORD || crypto.randomBytes(32).toString('hex'))
  .digest();

function getConfiguredPassword(): string {
  const envPass = process.env.ADMIN_PASSWORD;
  if (typeof envPass === 'string' && envPass.length > 0) {
    return envPass;
  }
  return runtimePassword;
}

function safeEqualPassword(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signToken(tokenId: string, expiresAt: number): string {
  const payload = `${tokenId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [tokenId, expiresStr, sig] = parts;
  const expiresAt = Number(expiresStr);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    activeSessions.delete(token);
    return false;
  }
  const payload = `${tokenId}.${expiresStr}`;
  const expectedSig = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  const bufA = Buffer.from(sig);
  const bufB = Buffer.from(expectedSig);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return false;
  }
  if (activeSessions.size > 0 && !activeSessions.has(token)) {
    return false;
  }
  return true;
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function extractToken(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME];
}

function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!verifyToken(token)) {
    res.status(401).json({ error: 'Sesión de administrador no válida o caducada.' });
    return;
  }
  next();
}

function issueSession(req: Request, res: Response): string {
  const tokenId = crypto.randomBytes(24).toString('base64url');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const token = signToken(tokenId, expiresAt);
  activeSessions.set(token, expiresAt);

  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: Boolean(isHttps),
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
  return token;
}

function isLockActive(now: number): boolean {
  if (!activeRecuentoViewer) return false;
  if (now - activeRecuentoViewer.lastHeartbeat > SCREEN_LOCK_TTL_MS) {
    activeRecuentoViewer = null;
    return false;
  }
  return true;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/admin/status', (req: Request, res: Response) => {
    const pwd = getConfiguredPassword();
    const token = extractToken(req);
    res.json({
      passwordConfigured: pwd.length > 0,
      envManaged: Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0),
      authenticated: verifyToken(token),
    });
  });

  app.post('/api/admin/setup', (req: Request, res: Response) => {
    if (getConfiguredPassword().length > 0) {
      res.status(403).json({ error: 'La contraseña de administrador ya está configurada.' });
      return;
    }
    const pwd = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (pwd.length < 6 || pwd.length > 128) {
      res.status(400).json({ error: 'La contraseña debe tener entre 6 y 128 caracteres.' });
      return;
    }
    runtimePassword = pwd;
    const token = issueSession(req, res);
    res.json({ ok: true, token });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const configured = getConfiguredPassword();
    if (!configured) {
      res.status(400).json({ error: 'Primero hay que definir una contraseña de administrador.' });
      return;
    }
    const pwd = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!pwd || !safeEqualPassword(pwd, configured)) {
      res.status(401).json({ error: 'Contraseña incorrecta.' });
      return;
    }
    const token = issueSession(req, res);
    res.json({ ok: true, token });
  });

  app.get('/api/admin/session', requireAdminAuth, (_req: Request, res: Response) => {
    res.json({ authenticated: true });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const token = extractToken(req);
    if (token) {
      activeSessions.delete(token);
    }
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: isHttps ? 'none' : 'lax',
      secure: Boolean(isHttps),
      path: '/',
    });
    res.json({ ok: true });
  });

  // Admin pushes live snapshot so projector /recuento can display results with ADMIN_PASSWORD alone
  app.post('/api/admin/recuento-snapshot', requireAdminAuth, (req: Request, res: Response) => {
    const body = req.body;
    if (
      !body ||
      !Array.isArray(body.jerseySeq) ||
      !Array.isArray(body.compSeq) ||
      typeof body.participants !== 'object' ||
      body.participants === null
    ) {
      res.status(400).json({ error: 'Snapshot inválido.' });
      return;
    }
    cachedSnapshot = {
      jerseySeq: body.jerseySeq.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 300),
      compSeq: body.compSeq.map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 300),
      participants: body.participants,
      resultsRevealed: Boolean(body.resultsRevealed),
      resultsPublic: Boolean(body.resultsPublic),
      updatedAt: Date.now(),
    };
    res.json({ ok: true });
  });

  // Single-screen lock for /recuento when not public
  app.post('/api/recuento/claim', requireAdminAuth, (req: Request, res: Response) => {
    const screenId = typeof req.body?.screenId === 'string' ? req.body.screenId.trim() : '';
    const force = Boolean(req.body?.force);
    if (!screenId || screenId.length < 8 || screenId.length > 80) {
      res.status(400).json({ error: 'Identificador de pantalla inválido.' });
      return;
    }
    const now = Date.now();
    if (!force && isLockActive(now) && activeRecuentoViewer?.screenId !== screenId) {
      res.status(409).json({
        granted: false,
        error: 'El recuento ya está abierto en otra pantalla.',
      });
      return;
    }
    activeRecuentoViewer = { screenId, lastHeartbeat: now };
    res.json({ granted: true });
  });

  app.post('/api/recuento/heartbeat', requireAdminAuth, (req: Request, res: Response) => {
    const screenId = typeof req.body?.screenId === 'string' ? req.body.screenId.trim() : '';
    const now = Date.now();
    if (isLockActive(now) && activeRecuentoViewer?.screenId !== screenId) {
      res.status(409).json({ active: false, revoked: true });
      return;
    }
    if (screenId) {
      activeRecuentoViewer = { screenId, lastHeartbeat: now };
    }
    res.json({ active: true });
  });

  app.post('/api/recuento/release', (req: Request, res: Response) => {
    const screenId = typeof req.body?.screenId === 'string' ? req.body.screenId.trim() : '';
    if (activeRecuentoViewer && activeRecuentoViewer.screenId === screenId) {
      activeRecuentoViewer = null;
    }
    res.json({ ok: true });
  });

  app.get('/api/recuento/data', requireAdminAuth, (_req: Request, res: Response) => {
    res.json(cachedSnapshot);
  });

  app.get('/api/recuento/public-data', (_req: Request, res: Response) => {
    if (!cachedSnapshot.resultsPublic) {
      res.status(403).json({ error: 'El recuento aún no es público.' });
      return;
    }
    res.json(cachedSnapshot);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ugly Sweater Day server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
