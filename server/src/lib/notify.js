import { uid } from '../db.js';

/** Creates an in-app notification. Never throws into the request path. */
export async function notify(db, { userId, type, title, body = '', link = null }) {
  if (!userId) return;
  try {
    await db.query(
      `INSERT INTO notifications (id, user_id, type, title, body, link)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [uid(), userId, type, title, body, link],
    );
  } catch (err) {
    console.error('[notify] failed', err.message);
  }
}

export async function audit(db, { actor, action, entity, entityId, meta = {} }) {
  try {
    await db.query(
      `INSERT INTO audit_log (id, actor_id, actor_email, action, entity, entity_id, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [uid(), actor?.id || null, actor?.email || null, action, entity, entityId || null, JSON.stringify(meta)],
    );
  } catch (err) {
    console.error('[audit] failed', err.message);
  }
}
