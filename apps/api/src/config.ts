import path from 'node:path';

const env = (key: string): string | null => {
  const value = process.env[key]?.trim();
  return value ? value : null;
};

const dataDir = path.resolve(env('DATA_DIR') ?? 'data');

export const config = {
  port: Number(env('PORT') ?? 3002),
  dataDir,
  dbPath: path.join(dataDir, 'fineprint.db'),
  filesDir: path.join(dataDir, 'files'),
  anthropicApiKey: env('ANTHROPIC_API_KEY'),
  model: env('FINEPRINT_MODEL') ?? 'claude-opus-5-5',
  publicUrl: (env('PUBLIC_URL') ?? 'http://localhost:5174').replace(/\/+$/, ''),
  studioUrl: (env('STUDIO_URL') ?? 'https://aylabs-creator-studio.lefeyer.fr').replace(/\/+$/, ''),
  studioApiKey: env('STUDIO_API_KEY'),
  /** Copie NAS des contrats et sauvegarde de la base (voir archive.ts). Absent = désactivée. */
  archiveDir: env('ARCHIVE_DIR') ? path.resolve(env('ARCHIVE_DIR')!) : null,
  /** En production, l'API sert aussi le front construit. */
  webDist: env('WEB_DIST'),
};
