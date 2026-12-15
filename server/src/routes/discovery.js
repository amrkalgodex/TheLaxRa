import express from 'express';
import { one, query, uid } from '../db.js';
import { rateLimit, requireAuth } from '../auth.js';
import { publicProfessional, ownProfessional } from '../lib/serialize.js';
import { notify } from '../lib/notify.js';
import { analyzeQuery, rankProfiles } from '../search/engine.js';

const router = express.Router();
const PUBLIC = `approval_status = 'approved' AND is_published = true AND is_active = true`;

const clean = (value, max = 120) => String(value ?? '').trim().slice(0, max);
const MATCH_LABEL = {
  exact_service: 'Exact service match',
  exact_profession: 'Exact profession match',
  strong_keyword: 'Strong keyword match',
  related_service: 'Related service',
  partial_keyword: 'Partial keyword match',
  other: 'Related professional',
};

/* ------------------------------------------------------------------ categories */
router.get('/categories', async (_req, res) => {
  const rows = await query(`
    SELECT c.id, c.name, c.slug, c.icon, c.description,
           COALESCE(p.n, 0)::int AS professional_count
    FROM categories c
    LEFT JOIN (
      SELECT service_category, count(*) AS n FROM professionals
      WHERE ${PUBLIC} GROUP BY service_category
    ) p ON p.service_category = c.name
    WHERE c.is_active = true
    ORDER BY c.sort_order, c.name`);
  res.json({
    categories: rows.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      icon: r.icon,
      description: r.description,
      professional_count: r.professional_count,
    })),
  });
});

/* ---------------------------------------------------------------------- search */
router.get('/search', rateLimit('search', { windowMs: 60_000, max: 120 }), async (req, res) => {
  const started = Date.now();
  const q = clean(req.query.q, 120);
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(24, Math.max(1, Number.parseInt(req.query.limit, 10) || 12));

  const filters = {
    state: clean(req.query.state, 80),
    district: clean(req.query.district, 80),
    city: clean(req.query.city, 80),
    locality: clean(req.query.locality, 80),
  };

  const params = [];
  let where = PUBLIC;
  for (const key of ['state', 'district', 'city', 'locality']) {
    if (filters[key]) {
      params.push(filters[key]);
      where += ` AND ${key} ILIKE $${params.length}`;
    }
  }

  const analyzed = analyzeQuery(q);
  let candidateWhere = where;

  if (q) {
    // Candidate pre-filter runs in the database (never the whole collection in the browser).
    const terms = analyzed.expanded.slice(0, 12).map((t) => `%${t}%`);
    if (terms.length) {
      params.push(terms);
      candidateWhere += ` AND (search_blob LIKE ANY($${params.length}::text[])`;
      params.push(q.toLowerCase());
      candidateWhere += ` OR similarity(search_blob, $${params.length}) > 0.12)`;
    } else {
      params.push(q.toLowerCase());
      candidateWhere += ` AND similarity(search_blob, $${params.length}) > 0.12`;
    }
  }

  const rows = await query(`SELECT * FROM professionals WHERE ${candidateWhere} ORDER BY created_at DESC LIMIT 600`, params);

  let items;
  let total;
  if (q) {
    const ranked = rankProfiles(rows, analyzed);
    total = ranked.length;
    items = ranked.slice((page - 1) * limit, page * limit).map((entry) => ({
      ...publicProfessional(entry.profile),
      match_type: entry.matchType,
      match_reason: MATCH_LABEL[entry.matchType] || MATCH_LABEL.other,
      score: Math.round(entry.score),
    }));
  } else {
    const sorted = rows.sort(
      (a, b) => Number(b.is_verified) - Number(a.is_verified) || b.views - a.views || String(b.created_at).localeCompare(String(a.created_at)),
    );
    total = sorted.length;
    items = sorted.slice((page - 1) * limit, page * limit).map((row) => publicProfessional(row));
  }

  // Search impressions power the professional's "search appearances" statistic.
  if (items.length) {
    await query('UPDATE professionals SET search_appearances = search_appearances + 1 WHERE id = ANY($1::text[])', [
      items.map((i) => i.id),
    ]);
  }

  let favoritedIds = new Set();
  if (req.user && items.length) {
    const favs = await query('SELECT professional_id FROM favorites WHERE user_id = $1 AND professional_id = ANY($2::text[])', [
      req.user.id,
      items.map((i) => i.id),
    ]);
    favoritedIds = new Set(favs.map((f) => f.professional_id));
  }

  if (q.length >= 2) {
    await query('INSERT INTO search_history (id, user_id, query, filters) VALUES ($1,$2,$3,$4)', [
      uid(),
      req.user?.id || null,
      q,
      JSON.stringify(filters),
    ]);
  }

  res.json({
    query: q,
    filters,
    results: items.map((item) => ({ ...item, is_favorited: favoritedIds.has(item.id) })),
    total,
    page,
    limit,
    took: Date.now() - started,
    matched_terms: analyzed.expanded.slice(0, 6),
  });
});

/* ------------------------------------------------------------------- suggest */
router.get('/search/suggest', async (req, res) => {
  const q = clean(req.query.q, 80);
  if (q.length < 1) {
    const popular = await query(
      `SELECT query, count(*)::int AS n FROM search_history
       WHERE length(query) >= 3 GROUP BY query ORDER BY n DESC, max(created_at) DESC LIMIT 8`,
    );
    const recent = req.user
      ? await query('SELECT query FROM search_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 6', [req.user.id])
      : [];
    return res.json({
      service_suggestions: [],
      category_suggestions: [],
      popular: popular.map((p) => p.query),
      recent: [...new Set(recent.map((r) => r.query))],
    });
  }

  const like = `%${q.toLowerCase()}%`;
  const services = await query(
    `SELECT s, count(*)::int AS n FROM (
       SELECT jsonb_array_elements_text(services) AS s FROM professionals WHERE ${PUBLIC}
     ) t WHERE s ILIKE $1 GROUP BY s ORDER BY n DESC LIMIT 8`,
    [like],
  );
  const categories = await query('SELECT name FROM categories WHERE is_active = true AND name ILIKE $1 ORDER BY sort_order LIMIT 5', [
    like,
  ]);
  const recent = req.user
    ? await query('SELECT query FROM search_history WHERE user_id = $1 AND query ILIKE $2 ORDER BY created_at DESC LIMIT 5', [
        req.user.id,
        like,
      ])
    : [];

  res.json({
    service_suggestions: services.map((s) => ({ text: s.s, type: 'service' })),
    category_suggestions: categories.map((c) => ({ text: c.name, type: 'category' })),
    popular: [],
    recent: [...new Set(recent.map((r) => r.query))],
  });
});

/* ---------------------------------------------------------------------- home */
router.get('/home', async (req, res) => {
  const categories = await query(`
    SELECT c.name, c.slug, c.icon, c.description, COALESCE(p.n,0)::int AS professional_count
    FROM categories c LEFT JOIN (
      SELECT service_category, count(*) AS n FROM professionals WHERE ${PUBLIC} GROUP BY service_category
    ) p ON p.service_category = c.name
    WHERE c.is_active = true ORDER BY professional_count DESC, c.sort_order LIMIT 8`);

  const recent = await query(`SELECT * FROM professionals WHERE ${PUBLIC} ORDER BY created_at DESC LIMIT 8`);
  const popularServices = await query(
    `SELECT s, count(*)::int AS n FROM (
       SELECT jsonb_array_elements_text(services) AS s FROM professionals WHERE ${PUBLIC}
     ) t GROUP BY s ORDER BY n DESC LIMIT 12`,
  );

  let recommended = [];
  const lastSearch = req.user
    ? await one('SELECT query FROM search_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1', [req.user.id])
    : null;
  if (lastSearch?.query) {
    const analyzed = analyzeQuery(lastSearch.query);
    const terms = analyzed.expanded.slice(0, 10).map((t) => `%${t}%`);
    if (terms.length) {
      const rows = await query(
        `SELECT * FROM professionals WHERE ${PUBLIC} AND search_blob LIKE ANY($1::text[]) ORDER BY created_at DESC LIMIT 200`,
        [terms],
      );
      recommended = rankProfiles(rows, analyzed)
        .slice(0, 8)
        .map((entry) => ({ ...publicProfessional(entry.profile), match_reason: `Because you searched “${lastSearch.query}”` }));
    }
  }
  if (!recommended.length) {
    const rows = await query(
      `SELECT * FROM professionals WHERE ${PUBLIC} ORDER BY is_verified DESC, views DESC, created_at DESC LIMIT 8`,
    );
    recommended = rows.map((row) => publicProfessional(row));
  }

  const totals = await one(`
    SELECT
      (SELECT count(*)::int FROM professionals WHERE ${PUBLIC}) AS professionals,
      (SELECT count(DISTINCT state)::int FROM professionals WHERE ${PUBLIC} AND state <> '') AS states,
      (SELECT count(*)::int FROM categories WHERE is_active = true) AS categories`);

  res.json({
    trending_categories: categories,
    recent: recent.map((r) => publicProfessional(r)),
    recommended,
    popular_services: popularServices.map((s) => s.s),
    totals,
  });
});

/* ------------------------------------------------------------------ locations */
router.get('/locations', async (_req, res) => {
  const rows = await query(
    `SELECT state, district, city, count(*)::int AS n FROM professionals
     WHERE ${PUBLIC} AND state <> '' GROUP BY state, district, city ORDER BY state, district, city`,
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.state)) map.set(row.state, new Map());
    const districts = map.get(row.state);
    const key = row.district || '—';
    if (!districts.has(key)) districts.set(key, new Set());
    if (row.city) districts.get(key).add(row.city);
  }
  res.json({
    states: [...map.entries()].map(([state, districts]) => ({
      state,
      districts: [...districts.entries()].map(([district, cities]) => ({ district, cities: [...cities] })),
    })),
  });
});

/* ------------------------------------------------------- public professional */
router.get('/professionals/:id', async (req, res) => {
  const row = await one('SELECT * FROM professionals WHERE id = $1', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'This professional profile could not be found.' });

  const isOwner = req.user && row.user_id === req.user.id;
  const isAdminViewer = req.user?.role === 'admin';
  const isPublic = row.approval_status === 'approved' && row.is_published && row.is_active;
  if (!isPublic && !isOwner && !isAdminViewer) {
    return res.status(404).json({ error: 'This professional profile is not published yet.' });
  }

  if (!isOwner) {
    await query('UPDATE professionals SET views = views + 1 WHERE id = $1', [row.id]);
    row.views += 1;
  }
  let isFavorited = false;
  if (req.user) {
    isFavorited = Boolean(
      await one('SELECT 1 FROM favorites WHERE user_id = $1 AND professional_id = $2', [req.user.id, row.id]),
    );
  }
  res.json({
    professional: isOwner || isAdminViewer ? ownProfessional(row, { is_favorited: isFavorited }) : publicProfessional(row, { is_favorited: isFavorited }),
    is_owner: isOwner,
    can_contact: isPublic,
  });
});

/* ---------------------------------------------------------------- contact */
router.get('/professionals/:id/contact', requireAuth, rateLimit('contact', { windowMs: 60_000, max: 25 }), async (req, res) => {
  const row = await one('SELECT * FROM professionals WHERE id = $1', [req.params.id]);
  if (!row || !(row.approval_status === 'approved' && row.is_published && row.is_active)) {
    return res.status(404).json({ error: 'This professional is not available right now.' });
  }
  const mobile = row.mobile_number || (await one('SELECT mobile FROM users WHERE id = $1', [row.user_id]))?.mobile;
  if (!mobile) return res.status(404).json({ error: 'This professional has not added a contact number yet.' });

  await query('UPDATE professionals SET contact_requests = contact_requests + 1 WHERE id = $1', [row.id]);
  await query(
    `INSERT INTO inquiries (id, professional_id, customer_user_id, type, name, mobile, message)
     VALUES ($1,$2,$3,'contact_request',$4,$5,$6)`,
    [uid(), row.id, req.user.id, req.user.full_name, req.user.mobile || null, 'Customer requested your contact details.'],
  );
  await notify(req.db, {
    userId: row.user_id,
    type: 'contact_request',
    title: 'New contact request',
    body: `${req.user.full_name} requested your contact details.`,
    link: '/dashboard/inquiries',
  });

  res.json({ mobile, whatsapp: mobile });
});

export default router;
