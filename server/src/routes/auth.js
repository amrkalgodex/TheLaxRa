import express from 'express';
import { one, query, uid } from '../db.js';
import {
  clearSessionCookie,
  hashPassword,
  rateLimit,
  requireAuth,
  setSessionCookie,
  verifyPassword,
} from '../auth.js';
import { publicUser, ownProfessional } from '../lib/serialize.js';

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const MOBILE_RE = /^[6-9]\d{9}$/;

function clean(value, max = 200) {
  return String(value ?? '').trim().slice(0, max);
}

router.post('/register', rateLimit('register', { windowMs: 60_000, max: 10 }), async (req, res) => {
  const role = req.body.role === 'professional' ? 'professional' : 'customer';
  const fullName = clean(req.body.fullName, 120);
  const email = clean(req.body.email, 200).toLowerCase();
  const mobile = clean(req.body.mobile, 15).replace(/\s+/g, '');
  const password = String(req.body.password || '');

  if (fullName.length < 2) return res.status(400).json({ error: 'Please enter your full name.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (mobile && !MOBILE_RE.test(mobile)) return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

  const existing = await one('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });

  const { hash, salt } = hashPassword(password);
  const id = uid();
  const rows = await query(
    `INSERT INTO users (id, role, email, mobile, full_name, password_hash, password_salt)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, role, email, mobile, full_name, status, created_at`,
    [id, role, email, mobile || null, fullName, hash, salt],
  );
  const user = rows[0];
  setSessionCookie(res, user);
  await query(
    `INSERT INTO notifications (id, user_id, type, title, body, link)
     VALUES ($1,$2,'welcome','Welcome to Work FinDoFy',$3,$4)`,
    [
      uid(),
      user.id,
      role === 'professional'
        ? 'Complete your professional profile so customers across India can find you.'
        : 'Search for any service, save your favourite professionals and send inquiries in one tap.',
      role === 'professional' ? '/dashboard/profile' : '/search',
    ],
  );
  res.status(201).json({ user: publicUser(user) });
});

router.post('/login', rateLimit('login', { windowMs: 60_000, max: 12 }), async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  const password = String(req.body.password || '');
  const user = await one('SELECT * FROM users WHERE email = $1', [email]);
  if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  if (user.status !== 'active') {
    return res.status(403).json({ error: 'This account has been suspended. Please contact support.' });
  }
  setSessionCookie(res, user);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null, professional: null, unreadNotifications: 0 });
  const professional = await one('SELECT * FROM professionals WHERE user_id = $1', [req.user.id]);
  const unread = await one(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND is_read = false',
    [req.user.id],
  );
  res.json({
    user: publicUser(req.user),
    professional: ownProfessional(professional),
    unreadNotifications: unread?.n || 0,
  });
});

router.patch('/profile', requireAuth, async (req, res) => {
  const fullName = clean(req.body.fullName, 120);
  const mobile = clean(req.body.mobile, 15).replace(/\s+/g, '');
  if (fullName && fullName.length < 2) return res.status(400).json({ error: 'Please enter your full name.' });
  if (mobile && !MOBILE_RE.test(mobile)) return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });

  const rows = await query(
    `UPDATE users SET
       full_name = COALESCE(NULLIF($2,''), full_name),
       mobile    = COALESCE(NULLIF($3,''), mobile),
       updated_at = now()
     WHERE id = $1
     RETURNING id, role, email, mobile, full_name, status, created_at`,
    [req.user.id, fullName, mobile],
  );
  if (mobile) {
    await query('UPDATE professionals SET mobile_number = $2, updated_at = now() WHERE user_id = $1', [req.user.id, mobile]);
  }
  res.json({ user: publicUser(rows[0]) });
});

router.post('/password', requireAuth, rateLimit('password', { windowMs: 60_000, max: 6 }), async (req, res) => {
  const current = String(req.body.currentPassword || '');
  const next = String(req.body.newPassword || '');
  if (next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  const user = await one('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!verifyPassword(current, user.password_hash, user.password_salt)) {
    return res.status(400).json({ error: 'Your current password is incorrect.' });
  }
  const { hash, salt } = hashPassword(next);
  await query('UPDATE users SET password_hash = $2, password_salt = $3, updated_at = now() WHERE id = $1', [
    user.id,
    hash,
    salt,
  ]);
  res.json({ ok: true });
});

export default router;
