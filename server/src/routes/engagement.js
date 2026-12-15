import express from 'express';
import { one, query, uid } from '../db.js';
import { rateLimit, requireAuth, requireRole } from '../auth.js';
import { inquiry as serializeInquiry, publicProfessional } from '../lib/serialize.js';
import { notify } from '../lib/notify.js';

const router = express.Router();
const clean = (value, max = 400) => String(value ?? '').trim().slice(0, max);
const MOBILE_RE = /^[6-9]\d{9}$/;

/* -------------------------------------------------------------------- inquiries */
router.post('/inquiries', rateLimit('inquiry', { windowMs: 60_000, max: 8 }), async (req, res) => {
  const professionalId = clean(req.body.professionalId, 60);
  const name = clean(req.body.name, 120);
  const mobile = clean(req.body.mobile, 15).replace(/\s+/g, '');
  const message = clean(req.body.message, 2000);
  const type = req.body.type === 'contact_request' ? 'contact_request' : 'inquiry';

  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (!MOBILE_RE.test(mobile)) return res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
  if (message.length < 10) return res.status(400).json({ error: 'Please describe what you need (at least 10 characters).' });

  const professional = await one('SELECT * FROM professionals WHERE id = $1', [professionalId]);
  if (!professional || !(professional.approval_status === 'approved' && professional.is_published && professional.is_active)) {
    return res.status(404).json({ error: 'This professional is not accepting inquiries right now.' });
  }

  const row = await one(
    `INSERT INTO inquiries (id, professional_id, customer_user_id, type, name, mobile, message)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [uid(), professional.id, req.user?.id || null, type, name, mobile, message],
  );

  if (type === 'contact_request') {
    await query('UPDATE professionals SET contact_requests = contact_requests + 1 WHERE id = $1', [professional.id]);
  } else {
    await query('UPDATE professionals SET inquiries_count = inquiries_count + 1 WHERE id = $1', [professional.id]);
  }
  await notify(req.db, {
    userId: professional.user_id,
    type: 'inquiry',
    title: type === 'contact_request' ? 'New contact request' : 'New customer inquiry',
    body: `${name} — ${message.slice(0, 90)}`,
    link: '/dashboard/inquiries',
  });

  res.status(201).json({ inquiry: serializeInquiry(row) });
});

router.get('/inquiries/sent', requireAuth, async (req, res) => {
  const rows = await query(
    `SELECT i.*, p.business_name, p.full_name AS professional_name
     FROM inquiries i JOIN professionals p ON p.id = i.professional_id
     WHERE i.customer_user_id = $1 ORDER BY i.created_at DESC LIMIT 100`,
    [req.user.id],
  );
  res.json({ inquiries: rows.map(serializeInquiry) });
});

router.get('/inquiries/received', requireRole('professional'), async (req, res) => {
  const professional = await one('SELECT id FROM professionals WHERE user_id = $1', [req.user.id]);
  if (!professional) return res.json({ inquiries: [] });
  const rows = await query(
    'SELECT * FROM inquiries WHERE professional_id = $1 ORDER BY created_at DESC LIMIT 200',
    [professional.id],
  );
  res.json({ inquiries: rows.map(serializeInquiry) });
});

router.patch('/inquiries/:id', requireRole('professional'), async (req, res) => {
  const status = ['new', 'responded', 'closed'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Unknown status.' });
  const row = await one(
    `UPDATE inquiries i SET status = $3
     FROM professionals p
     WHERE i.id = $1 AND p.id = i.professional_id AND p.user_id = $2
     RETURNING i.*`,
    [req.params.id, req.user.id, status],
  );
  if (!row) return res.status(404).json({ error: 'Inquiry not found.' });
  res.json({ inquiry: serializeInquiry(row) });
});

/* -------------------------------------------------------------------- favourites */
router.get('/favorites', requireAuth, async (req, res) => {
  const rows = await query(
    `SELECT p.* FROM favorites f JOIN professionals p ON p.id = f.professional_id
     WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
    [req.user.id],
  );
  res.json({ favorites: rows.map((r) => ({ ...publicProfessional(r), is_favorited: true })) });
});

router.post('/favorites', requireAuth, async (req, res) => {
  const professionalId = clean(req.body.professionalId, 60);
  const professional = await one('SELECT id FROM professionals WHERE id = $1', [professionalId]);
  if (!professional) return res.status(404).json({ error: 'Professional not found.' });
  await query(
    `INSERT INTO favorites (id, user_id, professional_id) VALUES ($1,$2,$3)
     ON CONFLICT (user_id, professional_id) DO NOTHING`,
    [uid(), req.user.id, professionalId],
  );
  res.json({ ok: true });
});

router.delete('/favorites/:professionalId', requireAuth, async (req, res) => {
  await query('DELETE FROM favorites WHERE user_id = $1 AND professional_id = $2', [req.user.id, req.params.professionalId]);
  res.json({ ok: true });
});

/* ----------------------------------------------------------------- notifications */
router.get('/notifications', requireAuth, async (req, res) => {
  const rows = await query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100', [
    req.user.id,
  ]);
  const unread = await one('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND is_read = false', [
    req.user.id,
  ]);
  res.json({ notifications: rows, unread: unread.n });
});

router.post('/notifications/read', requireAuth, async (req, res) => {
  if (req.body?.id) {
    await query('UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2', [req.body.id, req.user.id]);
  } else {
    await query('UPDATE notifications SET is_read = true WHERE user_id = $1 AND is_read = false', [req.user.id]);
  }
  res.json({ ok: true });
});

/* --------------------------------------------------------------------- reports */
router.post('/reports', requireAuth, rateLimit('report', { windowMs: 60_000, max: 5 }), async (req, res) => {
  const professionalId = clean(req.body.professionalId, 60);
  const reason = clean(req.body.reason, 200) || 'Listing reported';
  const details = clean(req.body.details, 1000) || null;
  const professional = await one('SELECT id FROM professionals WHERE id = $1', [professionalId]);
  if (!professional) return res.status(404).json({ error: 'Professional not found.' });
  const row = await one(
    `INSERT INTO reports (id, reporter_user_id, professional_id, reason, details)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [uid(), req.user.id, professionalId, reason, details],
  );
  res.status(201).json({ report: row });
});

/* ----------------------------------------------------------------- search history */
router.get('/search/history', requireAuth, async (req, res) => {
  const rows = await query(
    'SELECT id, query, filters, created_at FROM search_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 40',
    [req.user.id],
  );
  res.json({ history: rows });
});

router.delete('/search/history', requireAuth, async (req, res) => {
  await query('DELETE FROM search_history WHERE user_id = $1', [req.user.id]);
  res.json({ ok: true });
});

export default router;
