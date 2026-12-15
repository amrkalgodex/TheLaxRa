import crypto from 'node:crypto';

const SESSION_COOKIE = 'wf_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14;

const secret = () =>
  process.env.SESSION_SECRET || 'dev-only-insecure-session-secret-change-me';

/* ------------------------------------------------------------------ passwords */
// scrypt with a per-user salt; no password or hash is ever stored in plain text.
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, hash, salt) {
  if (!hash || !salt) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

/* ------------------------------------------------------------------- sessions */
export function signSession(user) {
  const payload = { uid: user.id, role: user.role, exp: Date.now() + SESSION_TTL_MS };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function readSession(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function setSessionCookie(res, user) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${signSession(user)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`,
  );
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim().split('='))
      .filter((pair) => pair.length === 2),
  );
}

/* ---------------------------------------------------------------- middleware */
/** Attaches req.user (fresh row from the database) when the session is valid. */
export function attachUser(query) {
  return async function attachUserMiddleware(req, _res, next) {
    try {
      const token = parseCookies(req.headers.cookie || '')[SESSION_COOKIE];
      const session = readSession(token);
      if (session) {
        const rows = await query(
          'SELECT id, role, email, mobile, full_name, status, created_at FROM users WHERE id = $1',
          [session.uid],
        );
        if (rows[0] && rows[0].status === 'active') req.user = rows[0];
      }
    } catch (err) {
      console.error('[auth] session lookup failed', err.message);
    }
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.', code: 'unauthenticated' });
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.', code: 'unauthenticated' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have access to this area.', code: 'forbidden' });
    }
    next();
  };
}

/* -------------------------------------------------------------- rate limiting */
const buckets = new Map();

/** Simple fixed-window limiter, per IP + bucket name. */
export function rateLimit(name, { windowMs = 60_000, max = 30 } = {}) {
  return (req, res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.reset < now) {
      buckets.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      return res.status(429).json({ error: 'Too many attempts. Please wait a moment and try again.', code: 'rate_limited' });
    }
    next();
  };
}

export { SESSION_COOKIE };
