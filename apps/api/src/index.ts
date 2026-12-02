import fs from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { scheduleBackups } from './archive.ts';
import { config } from './config.ts';
import { openDatabase } from './db.ts';
import { AppError } from './errors.ts';
import { createRouter } from './routes.ts';
import { Store } from './store.ts';

const db = openDatabase();
const store = new Store(db);
scheduleBackups(db);
const app = express();

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.use('/api', express.json({ limit: '2mb' }), createRouter(store));

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Route inconnue.', code: 'not_found' });
});

// En production, le même conteneur sert le front construit (une seule image).
if (config.webDist && fs.existsSync(config.webDist)) {
  const dist = path.resolve(config.webDist);
  app.use(express.static(dist, { index: false, maxAge: '1y', immutable: true }));
  app.get(/.*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(422).json({
      error: error.issues[0]?.message ?? 'Données invalides.',
      code: 'validation',
      details: error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }
  if (error instanceof AppError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Fichier trop volumineux (30 Mo max).', code: 'too_large' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Erreur interne.', code: 'internal' });
};
app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`Fine Print API sur http://localhost:${config.port}`);
  if (!config.anthropicApiKey) console.warn('ANTHROPIC_API_KEY absente : agent désactivé.');
});
