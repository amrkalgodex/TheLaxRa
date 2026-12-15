import { query } from '../db.js';

export async function getSettings() {
  const rows = await query('SELECT key, value FROM admin_settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setSettings(entries) {
  for (const [key, value] of Object.entries(entries)) {
    await query(
      `INSERT INTO admin_settings (key, value) VALUES ($1,$2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [key, String(value ?? '')],
    );
  }
}

export const isTrue = (value) => String(value).toLowerCase() === 'true';
