import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hashPassword } from './auth.js';

const { Pool } = pg;
const here = path.dirname(fileURLToPath(import.meta.url));

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://workfindofy:workfindofy@127.0.0.1:5432/workfindofy',
  max: 10,
});

export async function query(sql, params = []) {
  const res = await pool.query(sql, params);
  return res.rows;
}

export async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

export const uid = () => crypto.randomUUID();

/** Waits for Postgres, applies the schema, then seeds configuration data. */
export async function initDb({ retries = 30 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query('SELECT 1');
      break;
    } catch (err) {
      if (attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  await pool.query(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  await seed();
}

const CATEGORIES = [
  ['Home Services', '🏠', 'Cleaning, repairs, painting and everyday home help'],
  ['Construction', '🏗️', 'Masons, contractors, site labour and structural work'],
  ['Plumbing', '🔧', 'Pipe fitting, bathroom fitting, leakage and tank work'],
  ['Electrical', '⚡', 'Wiring, fittings, inverters, repairs and safety checks'],
  ['CCTV and Security', '📹', 'Cameras, access control and alarm installation'],
  ['Interior Design', '🛋️', 'False ceilings, modular kitchens, decor and styling'],
  ['PVC Panels', '🧱', 'PVC wall and ceiling panel supply and installation'],
  ['Tiles and Marble', '◼️', 'Tile laying, marble polishing and stone fitting'],
  ['Granite', '🪨', 'Granite counters, slabs, cutting and installation'],
  ['Doors and Windows', '🚪', 'UPVC, aluminium, wooden doors and window work'],
  ['Wedding and Events', '🎪', 'Tents, catering, decor, lighting and event staff'],
  ['Labour Services', '👷', 'Skilled and unskilled labour supply for any site'],
  ['Agriculture', '🌾', 'Farming equipment, irrigation and crop services'],
  ['Fertilizers', '🌱', 'Seeds, fertilizers and soil advisory'],
  ['Business Services', '💼', 'Accounting, legal, marketing and office support'],
  ['Other Professional Services', '✨', 'Any other legitimate professional service'],
];

const PLANS = [
  ['basic', 'Basic Registration', 499, 365, ['Public professional profile', 'Appear in search results', 'Receive customer inquiries']],
  ['verified', 'Verified Professional', 1499, 365, ['Verified badge on your profile', 'Priority ranking above basic listings', 'Work gallery up to 10 photos', 'Inquiry dashboard and analytics']],
  ['premium', 'Premium Professional', 2999, 365, ['Top placement in category searches', 'Featured on the homepage', 'Unlimited work gallery', 'Priority support']],
];

const DEFAULT_SETTINGS = {
  siteName: 'Work FinDoFy',
  tagline: 'Find Services. Connect Professionals. Get Work Done.',
  upiVpa: 'workfindofy@upi',
  upiName: 'Work FinDoFy',
  manualUpiEnabled: 'true',
  requireApproval: 'false',
  supportEmail: 'support@workfindofy.in',
  supportPhone: '+91 90000 00000',
  gatewayEnabled: 'false',
};

async function seed() {
  for (const [i, [name, icon, description]] of CATEGORIES.entries()) {
    await pool.query(
      `INSERT INTO categories (id, name, slug, icon, description, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (name) DO NOTHING`,
      [uid(), name, slugify(name), icon, description, i],
    );
  }
  for (const [i, [code, name, price, days, benefits]] of PLANS.entries()) {
    await pool.query(
      `INSERT INTO plans (id, code, name, price, duration_days, benefits, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING`,
      [uid(), code, name, price, days, JSON.stringify(benefits), i],
    );
  }
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    await pool.query('INSERT INTO admin_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [key, value]);
  }

  // Administrator account. Credentials come from the environment only — never hardcoded here.
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  if (adminEmail && adminPassword) {
    const existing = await one('SELECT id FROM users WHERE email = $1', [adminEmail]);
    if (!existing) {
      const { hash, salt } = hashPassword(adminPassword);
      await pool.query(
        `INSERT INTO users (id, role, email, full_name, password_hash, password_salt)
         VALUES ($1,'admin',$2,'Platform Administrator',$3,$4)`,
        [uid(), adminEmail, hash, salt],
      );
      console.log('[seed] administrator account created for', adminEmail);
    }
  }
}

export function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
