import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { initDb, query } from './db.js';
import { attachUser } from './auth.js';
import { getSettings } from './lib/settings.js';

import authRoutes from './routes/auth.js';
import discoveryRoutes from './routes/discovery.js';
import engagementRoutes from './routes/engagement.js';
import proRoutes from './routes/pro.js';
import paymentRoutes from './routes/payments.js';
import adminRoutes from './routes/admin.js';
import uploadRoutes, { UPLOAD_DIR } from './routes/uploads.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// `req.db` is what lib/notify.js and lib/audit use inside request handlers.
app.use((req, _res, next) => {
  req.db = { query };
  next();
});
app.use(attachUser(query));

app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true, service: 'workfindofy-api', time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

app.get('/api/settings', async (_req, res) => {
  const settings = await getSettings();
  res.json({
    settings: {
      siteName: settings.siteName,
      tagline: settings.tagline,
      supportEmail: settings.supportEmail,
      supportPhone: settings.supportPhone,
      manualUpiEnabled: settings.manualUpiEnabled,
    },
  });
});

app.use('/api/auth', authRoutes);
app.use('/api', discoveryRoutes);
app.use('/api', engagementRoutes);
app.use('/api/pro', proRoutes);
app.use('/api', paymentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', uploadRoutes);

// Uploaded profile/gallery images are public; filenames are unguessable UUIDs.
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', immutable: true, index: false }));

// When a production build exists, serve it from the same origin (single deployment unit).
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false }));
  app.get(/^\/(?!api|uploads).*/, (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Image is too large — maximum size is 5 MB.' });
  }
  if (err?.name === 'MulterError') {
    return res.status(400).json({ error: err.message });
  }
  if (err?.message?.includes('Only JPG')) {
    return res.status(400).json({ error: err.message });
  }
  console.error('[api] unhandled error', err);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

async function main() {
  await initDb();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[api] Work FinDoFy API listening on http://0.0.0.0:${PORT}`);
  });
}

main().catch((err) => {
  console.error('[api] failed to start', err);
  process.exit(1);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`[api] received ${signal}, shutting down`);
    process.exit(0);
  });
}
