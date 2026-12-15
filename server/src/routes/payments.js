import express from 'express';
import { one, query, uid } from '../db.js';
import { rateLimit, requireAuth, requireRole } from '../auth.js';
import { payment as serializePayment, plan as serializePlan } from '../lib/serialize.js';
import { getSettings, isTrue } from '../lib/settings.js';
import { notify } from '../lib/notify.js';

const router = express.Router();
const clean = (value, max = 120) => String(value ?? '').trim().slice(0, max);

router.get('/plans', async (_req, res) => {
  const rows = await query('SELECT * FROM plans WHERE is_active = true ORDER BY sort_order, price');
  res.json({ plans: rows.map(serializePlan) });
});

/**
 * Creates (or reuses) a pending payment for a plan.
 * The amount always comes from the plan row — never from the request body.
 */
router.post('/payments', requireRole('professional'), rateLimit('payment', { windowMs: 60_000, max: 10 }), async (req, res) => {
  const planId = clean(req.body.planId, 60);
  const method = req.body.method === 'upi' ? 'upi' : 'upi';
  const plan = await one('SELECT * FROM plans WHERE id = $1 AND is_active = true', [planId]);
  if (!plan) return res.status(404).json({ error: 'That plan is not available.' });

  const professional = await one('SELECT * FROM professionals WHERE user_id = $1', [req.user.id]);
  if (!professional) {
    return res.status(400).json({ error: 'Create your professional profile before choosing a plan.' });
  }

  let payment = await one(
    `SELECT * FROM payments WHERE user_id = $1 AND plan_id = $2 AND status IN ('pending','submitted')
     ORDER BY created_at DESC LIMIT 1`,
    [req.user.id, plan.id],
  );
  if (!payment) {
    payment = await one(
      `INSERT INTO payments (id, user_id, professional_id, plan_id, plan_name, amount, method, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending') RETURNING *`,
      [uid(), req.user.id, professional.id, plan.id, plan.name, plan.price, method],
    );
  }

  const settings = await getSettings();
  const vpa = settings.upiVpa || 'workfindofy@upi';
  const payee = settings.upiName || 'Work FinDoFy';
  const link = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payee)}&am=${plan.price}&cu=INR&tn=${encodeURIComponent(
    `Work FinDoFy ${plan.name}`,
  )}`;

  res.status(201).json({
    payment: serializePayment(payment),
    plan: serializePlan(plan),
    upi: {
      vpa,
      name: payee,
      amount: plan.price,
      link,
      qr_payload: link,
      manual_enabled: isTrue(settings.manualUpiEnabled ?? 'true'),
      gateway_enabled: isTrue(settings.gatewayEnabled ?? 'false'),
    },
  });
});

/** Submits a UTR for admin verification. A UTR alone never activates a plan. */
router.post('/payments/:id/utr', requireAuth, rateLimit('utr', { windowMs: 60_000, max: 8 }), async (req, res) => {
  const utr = clean(req.body.utr, 40).toUpperCase().replace(/\s+/g, '');
  if (utr.length < 8 || utr.length > 30) {
    return res.status(400).json({ error: 'Enter the 12-digit UPI reference / UTR number from your payment app.' });
  }

  const payment = await one('SELECT * FROM payments WHERE id = $1', [req.params.id]);
  if (!payment) return res.status(404).json({ error: 'Payment not found.' });
  if (payment.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You do not have access to this payment.' });
  }
  if (payment.status === 'verified') return res.status(409).json({ error: 'This payment is already verified.' });
  if (payment.status === 'submitted' && payment.utr === utr) {
    return res.status(409).json({ error: 'This UTR has already been submitted for this payment.' });
  }

  const duplicate = await one('SELECT id FROM payments WHERE utr = $1 AND id <> $2', [utr, payment.id]);
  if (duplicate) {
    return res.status(409).json({ error: 'This UTR has already been submitted for another payment.' });
  }

  let updated;
  try {
    updated = await one(
      `UPDATE payments SET utr = $2, status = 'submitted', utr_submitted_at = now(), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [payment.id, utr],
    );
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'This UTR has already been submitted.' });
    }
    throw err;
  }

  await query(`UPDATE professionals SET payment_status = 'pending', updated_at = now() WHERE id = $1`, [payment.professional_id]);
  await notify(req.db, {
    userId: req.user.id,
    type: 'payment_pending',
    title: 'Payment submitted for verification',
    body: `We received UTR ${utr} for ${payment.plan_name}. Our team will verify it shortly.`,
    link: '/dashboard/payments',
  });

  res.json({ payment: serializePayment(updated) });
});

router.get('/payments/:id', requireAuth, async (req, res) => {
  const payment = await one('SELECT * FROM payments WHERE id = $1', [req.params.id]);
  if (!payment) return res.status(404).json({ error: 'Payment not found.' });
  if (payment.user_id !== req.user.id && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'You do not have access to this payment.' });
  }
  res.json({ payment: serializePayment(payment) });
});

export default router;
