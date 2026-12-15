import express from 'express';
import { one, query, uid } from '../db.js';
import { requireRole } from '../auth.js';
import { ownProfessional, payment as serializePayment } from '../lib/serialize.js';
import { buildSearchDoc } from '../search/engine.js';
import { getSettings, isTrue } from '../lib/settings.js';

const router = express.Router();
router.use(requireRole('professional'));

const clean = (value, max = 400) => String(value ?? '').trim().slice(0, max);
const asArray = (value) =>
  (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((v) => String(v).trim())
    .filter(Boolean)
    .slice(0, 30);

function completeness(profile) {
  if (!profile) return 0;
  const checks = [
    Boolean(profile.full_name),
    Boolean(profile.business_name),
    Boolean(profile.profession),
    Boolean(profile.service_category),
    (profile.services || []).length > 0,
    String(profile.description || '').length >= 40,
    Number(profile.experience) > 0,
    Boolean(profile.state),
    Boolean(profile.city),
    Boolean(profile.profile_image),
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function validate(body) {
  const errors = {};
  if (clean(body.full_name, 120).length < 2) errors.full_name = 'Please enter your full name.';
  if (clean(body.business_name, 160).length < 2) errors.business_name = 'Business or display name is required.';
  if (clean(body.profession, 120).length < 2) errors.profession = 'Please enter your profession.';
  if (!clean(body.service_category, 120)) errors.service_category = 'Choose a service category.';
  if (asArray(body.services).length === 0) errors.services = 'Add at least one service you offer.';
  if (clean(body.description, 4000).length < 40) errors.description = 'Please describe your work in at least 40 characters.';
  if (Number.isNaN(Number(body.experience)) || Number(body.experience) < 0) errors.experience = 'Enter your experience in years.';
  if (!clean(body.state, 80)) errors.state = 'State is required.';
  if (!clean(body.city, 80)) errors.city = 'City is required.';
  const mobile = clean(body.mobile_number, 15).replace(/\s+/g, '');
  if (mobile && !/^[6-9]\d{9}$/.test(mobile)) errors.mobile_number = 'Enter a valid 10-digit mobile number.';
  return errors;
}

router.get('/me', async (req, res) => {
  const row = await one('SELECT * FROM professionals WHERE user_id = $1', [req.user.id]);
  res.json({ professional: ownProfessional(row), completeness: completeness(row) });
});

router.put('/me', async (req, res) => {
  const errors = validate(req.body);
  if (Object.keys(errors).length) {
    return res.status(400).json({ error: 'Please fix the highlighted fields.', fields: errors });
  }

  const payload = {
    full_name: clean(req.body.full_name, 120),
    business_name: clean(req.body.business_name, 160),
    mobile_number: clean(req.body.mobile_number, 15).replace(/\s+/g, '') || null,
    email: clean(req.body.email, 200) || req.user.email,
    profession: clean(req.body.profession, 120),
    service_category: clean(req.body.service_category, 120),
    services: asArray(req.body.services),
    skills: asArray(req.body.skills),
    description: clean(req.body.description, 4000),
    experience: Math.max(0, Math.min(70, Number(req.body.experience) || 0)),
    state: clean(req.body.state, 80),
    district: clean(req.body.district, 80),
    city: clean(req.body.city, 80),
    locality: clean(req.body.locality, 120),
    full_address: clean(req.body.full_address, 400),
    service_areas: asArray(req.body.service_areas),
    profile_image: clean(req.body.profile_image, 500) || null,
    gallery_images: (Array.isArray(req.body.gallery_images) ? req.body.gallery_images : []).slice(0, 10).map((u) => clean(u, 500)),
  };

  const { keywords, searchBlob } = buildSearchDoc({ ...payload, service_category: payload.service_category });
  const category = await one('SELECT id FROM categories WHERE name = $1', [payload.service_category]);
  const existing = await one('SELECT * FROM professionals WHERE user_id = $1', [req.user.id]);

  // Unless the admin has switched on "require approval", saving publishes the
  // profile immediately so it is findable in search results.
  const reviewFirst = isTrue((await getSettings()).requireApproval);
  const nextApproval = reviewFirst && existing?.approval_status !== 'approved' ? 'pending' : 'approved';
  const nextPublished = nextApproval === 'approved' ? true : Boolean(existing?.is_published);

  let row;
  if (existing) {
    // Same account = same document. Editing never creates a duplicate profile.
    row = await one(
      `UPDATE professionals SET
         full_name=$2, business_name=$3, mobile_number=$4, email=$5, profession=$6,
         service_category=$7, category_id=$8, services=$9, skills=$10, description=$11,
         experience=$12, state=$13, district=$14, city=$15, locality=$16, full_address=$17,
         service_areas=$18, profile_image=$19, gallery_images=$20, keywords=$21, search_blob=$22,
         approval_status=$23, is_published=$24,
         rejection_reason = CASE WHEN $23 = 'approved' THEN NULL ELSE rejection_reason END,
         updated_at = now()
       WHERE user_id = $1 RETURNING *`,
      [
        req.user.id, payload.full_name, payload.business_name, payload.mobile_number, payload.email,
        payload.profession, payload.service_category, category?.id || null, JSON.stringify(payload.services),
        JSON.stringify(payload.skills), payload.description, payload.experience, payload.state,
        payload.district, payload.city, payload.locality, payload.full_address,
        JSON.stringify(payload.service_areas), payload.profile_image, JSON.stringify(payload.gallery_images),
        keywords.join(' '), searchBlob, nextApproval, nextPublished,
      ],
    );
  } else {
    const professionalId = `WF${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 90 + 10)}`;
    row = await one(
      `INSERT INTO professionals (
         id, user_id, professional_id, full_name, business_name, mobile_number, email, profession,
         service_category, category_id, services, skills, description, experience, state, district,
         city, locality, full_address, service_areas, profile_image, gallery_images, keywords, search_blob,
         approval_status, is_published
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
         $25, $26)
       RETURNING *`,
      [
        uid(), req.user.id, professionalId, payload.full_name, payload.business_name, payload.mobile_number,
        payload.email, payload.profession, payload.service_category, category?.id || null,
        JSON.stringify(payload.services), JSON.stringify(payload.skills), payload.description,
        payload.experience, payload.state, payload.district, payload.city, payload.locality,
        payload.full_address, JSON.stringify(payload.service_areas), payload.profile_image,
        JSON.stringify(payload.gallery_images), keywords.join(' '), searchBlob, nextApproval, nextPublished,
      ],
    );
  }

  await query('UPDATE users SET mobile = COALESCE($2, mobile), updated_at = now() WHERE id = $1', [
    req.user.id,
    payload.mobile_number,
  ]);

  res.json({ professional: ownProfessional(row), completeness: completeness(row) });
});

router.get('/stats', async (req, res) => {
  const row = await one('SELECT * FROM professionals WHERE user_id = $1', [req.user.id]);
  if (!row) {
    return res.json({
      stats: null,
      message: 'Create your professional profile to appear in search results.',
    });
  }
  const plan = row.plan_id ? await one('SELECT name, price FROM plans WHERE id = $1', [row.plan_id]) : null;
  const counts = await one(
    `SELECT
       count(*) FILTER (WHERE type = 'inquiry')::int AS inquiries,
       count(*) FILTER (WHERE type = 'contact_request')::int AS contact_requests
     FROM inquiries WHERE professional_id = $1`,
    [row.id],
  );
  res.json({
    stats: {
      views: row.views,
      inquiries: counts.inquiries,
      contact_requests: counts.contact_requests,
      search_appearances: row.search_appearances,
      approval_status: row.approval_status,
      payment_status: row.payment_status,
      rejection_reason: row.rejection_reason,
      is_published: row.is_published,
      is_active: row.is_active,
      is_verified: row.is_verified,
      plan: plan ? { name: plan.name, price: plan.price, expires_at: row.plan_expires_at } : null,
      completeness: completeness(row),
      professional_id: row.professional_id,
      created_at: row.created_at,
    },
  });
});

router.get('/payments', async (req, res) => {
  const rows = await query('SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
  res.json({ payments: rows.map(serializePayment) });
});

export default router;
