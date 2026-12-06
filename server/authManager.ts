import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { getClaimedAdmin, setClaimedAdminIfUnset } from './pocketbaseClient';

export const SESSION_COOKIE_NAME = 'tug777_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

let volatileSessionSecret: string | null = null;

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (envSecret && envSecret.length > 0) {
    return crypto.createHash('sha256').update(envSecret).digest('hex');
  }
  if (!volatileSessionSecret) {
    volatileSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return volatileSessionSecret;
}

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf-8').digest();
}

function safeEqualText(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(a), sha256Digest(b));
}

export function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

export function needsInitialAdminSetup(): boolean {
  if (isEnvAdminConfigured()) return false;
  return !getClaimedAdmin();
}

export function verifyAdminCredentials(username: string, password: string): boolean {
  const cleanUser = username.trim();
  if (!cleanUser || !password) return false;

  const envPass = process.env.ADMIN_PASSWORD?.trim();
  if (envPass) {
    const envUser = process.env.ADMIN_USER?.trim() || 'admin';
    return safeEqualText(cleanUser, envUser) && safeEqualText(password, envPass);
  }

  const claimed = getClaimedAdmin();
  if (!claimed) return false;
  const derived = crypto.scryptSync(password, claimed.salt, 64).toString('hex');
  return safeEqualText(cleanUser, claimed.username) && safeEqualText(derived, claimed.passwordHash);
}

export function claimInitialAdminCredentials(username: string, password: string): {
  ok: boolean;
  error?: string;
} {
  if (!needsInitialAdminSetup()) {
    return { ok: false, error: 'El acceso administrador ya está configurado.' };
  }
  const cleanUser = username.trim();
  if (cleanUser.length < 3) {
    return { ok: false, error: 'El usuario debe tener al menos 3 caracteres.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
  const saved = setClaimedAdminIfUnset({
    username: cleanUser,
    passwordHash,
    salt,
    claimedAt: new Date().toISOString(),
  });
  if (!saved) {
    return { ok: false, error: 'El acceso administrador ya fue reclamado.' };
  }
  return { ok: true };
}

interface SessionPayload {
  u: string;
  iat: number;
  exp: number;
}

export function createSessionToken(username: string): string {
  const now = Date.now();
  const payload: SessionPayload = {
    u: username,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  if (!safeEqualText(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf-8')) as SessionPayload;
    if (!parsed?.u || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractRequestSession(req: Request): {
  session: SessionPayload | null;
  viaCookie: boolean;
} {
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  const cookieSession = verifySessionToken(cookieToken);
  if (cookieSession) {
    return { session: cookieSession, viaCookie: true };
  }

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const bearerSession = verifySessionToken(authHeader.slice(7).trim());
    if (bearerSession) {
      return { session: bearerSession, viaCookie: false };
    }
  }

  // Fallback for EventSource SSE streams in cross-origin preview frames where SameSite=Lax cookies are withheld
  if (req.path === '/api/logs/stream' && typeof req.query.token === 'string') {
    const sseSession = verifySessionToken(req.query.token);
    if (sseSession) {
      return { session: sseSession, viaCookie: false };
    }
  }

  return { session: null, viaCookie: false };
}

function isSameOriginMutation(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'TUG777-Panel') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const { session, viaCookie } = extractRequestSession(req);
  if (!session) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Sesión administrativa requerida para acceder a TUG777 Platform Apps.',
    });
    return;
  }

  if (
    viaCookie &&
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
    !isSameOriginMutation(req)
  ) {
    res.status(403).json({
      ok: false,
      code: 'CSRF_CHECK_FAILED',
      error: 'Encabezado de origen o X-Requested-With inválido.',
    });
    return;
  }

  (req as Request & { adminUser?: string }).adminUser = session.u;
  next();
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
}
