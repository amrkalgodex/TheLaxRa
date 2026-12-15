import express from 'express';
import { one, query, uid, slugify } from '../db.js';
import { requireRole } from '../auth.js';
import { adminProfessional, payment as serializePayment, plan as serializePlan } from '../lib/serialize.js';
import { getSettings, setSettings } from '../lib/settings.js';
import { audit, notify } from '../lib/notify.js';

const router = express.Router();
router.use(requireRole('admin'));

const clean = (value, max = 400) => String(value ?? '').trim().slice(0, max);
const asArray = (value) => (Array.isArray(value) ? value : String(value ?? '').split('\n')).map((v) => String(v).trim()).filter(Boolean);

/* ------------------------------------------------------------------- overview */
router.get('/overview', async (_req, res) => {
  const counts = await one(`
    SELECT
      (SELECT count(*)::int FROM users WHERE role = 'customer') AS customers,
      (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM professionals) AS professionals,
      (SELECT count(*)::int FROM professionals WHERE approval_status = 'approved' AND is_active AND is_published) AS active_professionals,
      (SELECT count(*)::int FROM professionals WHERE approval_status = 'pending') AS pending_approvals,
      (SELECT count(*)::int FROM professionals WHERE approval_status = 'rejected') AS rejected_profiles,
      (SELECT count(*)::int FROM payments WHERE status IN ('pending','submitted')) AS pending_payments,
      (SELECT count(*)::int FROM payments WHERE status = 'verified') AS verified_payments,
      (SELECT COALESCE(sum(amount),0)::int FROM payments WHERE status = 'verified') AS collected,
      (SELECT count(*)::int FROM inquiries) AS inquiries,
      (SELECT count(*)::int FROM reports WHERE status = 'open') AS open_reports`);

  const pendingProfessionals = await query(
    `SELECT p.*, u.email AS owner_email FROM professionals p JOIN users u ON u.id = p.user_id
     WHERE p.approval_status = 'pending' ORDER BY p.created_at ASC LIMIT 8`,
  );
  const pendingPayments = await query(
    `SELECT pay.*, p.business_name, p.full_name FROM payments pay
     LEFT JOIN professionals p ON p.id = pay.professional_id
     WHERE pay.status IN ('pending','submitted') ORDER BY pay.created_at DESC LIMIT 8`,
  );

  res.json({
    ...counts,
    counts,
    pending_professionals: pendingProfessionals.map(adminProfessional),
    pending_payments: pendingPayments.map((row) => ({
      ...serializePayment(row),
      business_name: row.business_name,
      full_name: row.full_name,
    })),
  });
});

/* -------------------------------------------------------------- professionals */
router.get('/professionals', async (req, res) => {
  const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : null;
  const q = clean(req.query.q, 120);
  const params = [];
  let where = '1=1';
  if (status) {
    params.push(status);
    where += ` AND p.approval_status = $${params.length}`;
  }
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (p.full_name ILIKE $${params.length} OR p.business_name ILIKE $${params.length} OR p.city ILIKE $${params.length})`;
  }
  const rows = await query(
    `SELECT p.*, u.email AS owner_email, u.status AS owner_status
     FROM professionals p JOIN users u ON u.id = p.user_id
     WHERE ${where} ORDER BY p.created_at DESC LIMIT 200`,
    params,
  );
  res.json({ professionals: rows.map(adminProfessional) });
});

router.patch('/professionals/:id', async (req, res) => {
  const existing = await one('SELECT * FROM professionals WHERE id = $1', [req.params.id]);
  if (!existing) return res.status(404).json({ error: 'Professional not found.' });

  const approvalStatus = ['pending', 'approved', 'rejected'].includes(req.body.approvalStatus) ? req.body.approvalStatus : null;
  const reason = clean(req.body.reason, 500) || null;
  const isPublished = typeof req.body.isPublished === 'boolean' ? req.body.isPublished : approvalStatus === 'approved' ? true : approvalStatus === 'rejected' ? false : null;
  const isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : null;

  const row = await one(
    `UPDATE professionals SET
       approval_status = COALESCE($2, approval_status),
       rejection_reason = CASE WHEN $2 = 'approved' THEN NULL WHEN $2 = 'rejected' THEN $3 ELSE rejection_reason END,
       is_published = COALESCE($4, is_published),
       is_active = COALESCE($5, is_active),
       is_verified = CASE WHEN $2 = 'approved' AND payment_status = 'paid' THEN true WHEN $2 = 'rejected' THEN false ELSE is_verified END,
       updated_at = now()
     WHERE id = $1 RETURNING *`,
    [existing.id, approvalStatus, reason, isPublished, isActive],
  );

  if (approvalStatus === 'approved') {
    await notify(req.db, {
      userId: existing.user_id,
      type: 'profile_approved',
      title: 'Your profile is approved',
      body: 'Customers across India can now find you in search results.',
      link: '/dashboard',
    });
  } else if (approvalStatus === 'rejected') {
    await notify(req.db, {
      userId: existing.user_id,
      type: 'profile_rejected',
      title: 'Your profile needs changes',
      body: reason || 'Please review your profile details and submit again.',
      link: '/dashboard/profile',
    });
  }

  await audit(req.db, {
    actor: req.user,
    action: approvalStatus ? `profile_${approvalStatus}` : 'profile_updated',
    entity: 'professional',
    entityId: existing.id,
    meta: { isPublished, isActive, reason },
  });
  res.json({ professional: adminProfessional(row) });
});

/* ------------------------------------------------------------------- payments */
router.get('/payments', async (req, res) => {
  const status = ['pending', 'submitted', 'verified', 'rejected'].includes(req.query.status) ? req.query.status : null;
  const params = [];
  let where = '1=1';
  if (status) {
    params.push(status);
    where += ` AND pay.status = $${params.length}`;
  }
  const rows = await query(
    `SELECT pay.*, p.business_name, p.full_name FROM payments pay
     LEFT JOIN professionals p ON p.id = pay.professional_id
     WHERE ${where} ORDER BY pay.created_at DESC LIMIT 300`,
    params,
  );
  const totals = await one(
    `SELECT COALESCE(sum(amount) FILTER (WHERE status='verified'),0)::int AS verified_amount,
            COALESCE(sum(amount) FILTER (WHERE status IN ('pending','submitted')),0)::int AS pending_amount
     FROM payments`,
  );
  res.json({
    payments: rows.map((row) => ({
      ...serializePayment(row),
      business_name: row.business_name,
      full_name: row.full_name,
      professional_id: row.professional_id,
      user_id: row.user_id,
    })),
    totals,
  });
});

router.patch('/payments/:id', async (req, res) => {
  const action = req.body.action === 'approve' ? 'approve' : req.body.action === 'reject' ? 'reject' : null;
  if (!action) return res.status(400).json({ error: 'Unknown action.' });

  const payment = await one('SELECT * FROM payments WHERE id = $1', [req.params.id]);
  if (!payment) return res.status(404).json({ error: 'Payment not found.' });
  if (payment.status === 'verified') return res.status(409).json({ error: 'This payment is already verified.' });

  const note = clean(req.body.note, 500) || null;

  if (action === 'reject') {
    const row = await one(
      `UPDATE payments SET status = 'rejected', note = $2, verified_by = $3, verified_at = now(), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [payment.id, note, req.user.id],
    );
    if (payment.professional_id) {
      await query(`UPDATE professionals SET payment_status = 'unpaid', updated_at = now() WHERE id = $1`, [payment.professional_id]);
    }
    await notify(req.db, {
      userId: payment.user_id,
      type: 'payment_rejected',
      title: 'Payment could not be verified',
      body: note || 'Please check the UTR and submit again, or contact support.',
      link: '/dashboard/payments',
    });
    await audit(req.db, { actor: req.user, action: 'payment_rejected', entity: 'payment', entityId: payment.id, meta: { note } });
    return res.json({ payment: serializePayment(row) });
  }

  const plan = payment.plan_id ? await one('SELECT * FROM plans WHERE id = $1', [payment.plan_id]) : null;
  const row = await one(
    `UPDATE payments SET status = 'verified', verified_by = $2, verified_at = now(), note = $3, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [payment.id, req.user.id, note],
  );

  if (payment.professional_id) {
    await query(
      `UPDATE professionals SET payment_status = 'paid', is_verified = true,
         plan_id = COALESCE($2, plan_id),
         plan_expires_at = now() + ($3 || ' days')::interval,
         updated_at = now()
       WHERE id = $1`,
      [payment.professional_id, plan?.id || null, String(plan?.duration_days || 365)],
    );
    await query(
      `INSERT INTO subscriptions (id, user_id, professional_id, plan_id, payment_id, status, expires_at)
       VALUES ($1,$2,$3,$4,$5,'active', now() + ($6 || ' days')::interval)`,
      [uid(), payment.user_id, payment.professional_id, plan?.id || null, payment.id, String(plan?.duration_days || 365)],
    );
  }

  await notify(req.db, {
    userId: payment.user_id,
    type: 'payment_success',
    title: 'Payment verified',
    body: `${payment.plan_name} is now active on your profile.`,
    link: '/dashboard/payments',
  });
  await audit(req.db, { actor: req.user, action: 'payment_verified', entity: 'payment', entityId: payment.id, meta: { amount: payment.amount } });
  res.json({ payment: serializePayment(row) });
});

/* ----------------------------------------------------------------- categories */
router.get('/categories', async (_req, res) => {
  const rows = await query(`
    SELECT c.*, COALESCE(p.n,0)::int AS professional_count
    FROM categories c LEFT JOIN (
      SELECT service_category, count(*) AS n FROM professionals GROUP BY service_category
    ) p ON p.service_category = c.name
    ORDER BY c.sort_order, c.name`);
  res.json({ categories: rows });
});

router.post('/categories', async (req, res) => {
  const name = clean(req.body.name, 80);
  if (name.length < 2) return res.status(400).json({ error: 'Category name is required.' });
  const exists = await one('SELECT id FROM categories WHERE lower(name) = lower($1)', [name]);
  if (exists) return res.status(409).json({ error: 'That category already exists.' });
  const row = await one(
    `INSERT INTO categories (id, name, slug, icon, description, sort_order)
     VALUES ($1,$2,$3,$4,$5,(SELECT COALESCE(max(sort_order),0)+1 FROM categories)) RETURNING *`,
    [uid(), name, slugify(name), clean(req.body.icon, 8) || '✨', clean(req.body.description, 240)],
  );
  await audit(req.db, { actor: req.user, action: 'category_created', entity: 'category', entityId: row.id, meta: { name } });
  res.status(201).json({ category: row });
});

router.patch('/categories/:id', async (req, res) => {
  const row = await one(
    `UPDATE categories SET
       name = COALESCE(NULLIF($2,''), name),
       icon = COALESCE(NULLIF($3,''), icon),
       description = COALESCE($4, description),
       is_active = COALESCE($5, is_active)
     WHERE id = $1 RETURNING *`,
    [req.params.id, clean(req.body.name, 80), clean(req.body.icon, 8), req.body.description === undefined ? null : clean(req.body.description, 240), typeof req.body.is_active === 'boolean' ? req.body.is_active : null],
  );
  if (!row) return res.status(404).json({ error: 'Category not found.' });
  await audit(req.db, { actor: req.user, action: 'category_updated', entity: 'category', entityId: row.id });
  res.json({ category: row });
});

router.delete('/categories/:id', async (req, res) => {
  const row = await one('DELETE FROM categories WHERE id = $1 RETURNING id, name', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Category not found.' });
  await audit(req.db, { actor: req.user, action: 'category_deleted', entity: 'category', entityId: row.id, meta: { name: row.name } });
  res.json({ ok: true });
});

/* ---------------------------------------------------------------------- plans */
router.get('/plans', async (_req, res) => {
  const rows = await query('SELECT * FROM plans ORDER BY sort_order, price');
  res.json({ plans: rows.map(serializePlan) });
});

router.post('/plans', async (req, res) => {
  const name = clean(req.body.name, 80);
  const code = slugify(clean(req.body.code, 40) || name);
  const price = Math.max(0, Number(req.body.price) || 0);
  const durationDays = Math.max(1, Number(req.body.durationDays) || 365);
  if (!name || !code) return res.status(400).json({ error: 'Plan name is required.' });
  const row = await one(
    `INSERT INTO plans (id, name, code, price, duration_days, benefits, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,(SELECT COALESCE(max(sort_order),0)+1 FROM plans)) RETURNING *`,
    [uid(), name, code, price, durationDays, JSON.stringify(asArray(req.body.benefits))],
  );
  await audit(req.db, { actor: req.user, action: 'plan_created', entity: 'plan', entityId: row.id, meta: { name } });
  res.status(201).json({ plan: serializePlan(row) });
});

router.patch('/plans/:id', async (req, res) => {
  const row = await one(
    `UPDATE plans SET
       name = COALESCE(NULLIF($2,''), name),
       price = COALESCE($3, price),
       duration_days = COALESCE($4, duration_days),
       benefits = COALESCE($5, benefits),
       is_active = COALESCE($6, is_active)
     WHERE id = $1 RETURNING *`,
    [
      req.params.id,
      clean(req.body.name, 80),
      req.body.price === undefined ? null : Math.max(0, Number(req.body.price) || 0),
      req.body.durationDays === undefined ? null : Math.max(1, Number(req.body.durationDays) || 365),
      req.body.benefits === undefined ? null : JSON.stringify(asArray(req.body.benefits)),
      typeof req.body.is_active === 'boolean' ? req.body.is_active : null,
    ],
  );
  if (!row) return res.status(404).json({ error: 'Plan not found.' });
  await audit(req.db, { actor: req.user, action: 'plan_updated', entity: 'plan', entityId: row.id });
  res.json({ plan: serializePlan(row) });
});

/* ---------------------------------------------------------------------- users */
router.get('/users', async (req, res) => {
  const role = ['customer', 'professional', 'admin'].includes(req.query.role) ? req.query.role : null;
  const q = clean(req.query.q, 120);
  const params = [];
  let where = '1=1';
  if (role) {
    params.push(role);
    where += ` AND role = $${params.length}`;
  }
  if (q) {
    params.push(`%${q}%`);
    where += ` AND (full_name ILIKE $${params.length} OR email ILIKE $${params.length})`;
  }
  const rows = await query(
    `SELECT id, role, email, mobile, full_name, status, created_at FROM users WHERE ${where} ORDER BY created_at DESC LIMIT 300`,
    params,
  );
  res.json({ users: rows });
});

router.patch('/users/:id', async (req, res) => {
  const status = ['active', 'suspended'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Unknown status.' });
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'You cannot change your own status.' });
  const row = await one('UPDATE users SET status = $2, updated_at = now() WHERE id = $1 RETURNING id, role, email, mobile, full_name, status, created_at', [
    req.params.id,
    status,
  ]);
  if (!row) return res.status(404).json({ error: 'User not found.' });
  await audit(req.db, { actor: req.user, action: `user_${status}`, entity: 'user', entityId: row.id });
  res.json({ user: row });
});

router.delete('/users/:id', async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account.' });
  const user = await one('SELECT id, role, email FROM users WHERE id = $1', [req.params.id]);
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (user.role === 'admin') {
    const admins = await one(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active'`);
    if (admins.n <= 1) return res.status(400).json({ error: 'At least one administrator must remain.' });
  }
  await query('DELETE FROM users WHERE id = $1', [user.id]);
  await audit(req.db, { actor: req.user, action: 'user_deleted', entity: 'user', entityId: user.id, meta: { email: user.email } });
  res.json({ ok: true });
});

/* -------------------------------------------------------------------- reports */
router.get('/reports', async (_req, res) => {
  const rows = await query(
    `SELECT r.*, p.business_name, p.full_name FROM reports r
     LEFT JOIN professionals p ON p.id = r.professional_id
     ORDER BY r.created_at DESC LIMIT 200`,
  );
  res.json({ reports: rows });
});

router.patch('/reports/:id', async (req, res) => {
  const status = ['open', 'resolved'].includes(req.body.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Unknown status.' });
  const row = await one(
    `UPDATE reports SET status = $2, resolved_at = CASE WHEN $2 = 'resolved' THEN now() ELSE NULL END
     WHERE id = $1 RETURNING *`,
    [req.params.id, status],
  );
  if (!row) return res.status(404).json({ error: 'Report not found.' });
  await audit(req.db, { actor: req.user, action: `report_${status}`, entity: 'report', entityId: row.id });
  res.json({ report: row });
});

/* ------------------------------------------------------------------- settings */
const SETTING_KEYS = [
  'siteName',
  'tagline',
  'upiVpa',
  'upiName',
  'manualUpiEnabled',
  'requireApproval',
  'supportEmail',
  'supportPhone',
  'gatewayEnabled',
];

router.get('/settings', async (_req, res) => {
  res.json({ settings: await getSettings() });
});

router.put('/settings', async (req, res) => {
  const payload = {};
  for (const key of SETTING_KEYS) {
    if (req.body[key] !== undefined) payload[key] = clean(req.body[key], 300);
  }
  await setSettings(payload);
  await audit(req.db, { actor: req.user, action: 'settings_updated', entity: 'settings', entityId: 'global', meta: payload });
  res.json({ settings: await getSettings() });
});

/* ---------------------------------------------------------------------- audit */
router.get('/audit', async (_req, res) => {
  const rows = await query('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100');
  res.json({ audit: rows });
});

export default router;
