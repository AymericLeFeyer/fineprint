import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.ts';
import type { Db } from './db.ts';
import type { AnalysisResult, Contract, ContractStatus, ContractVersion } from './domain.ts';
import { readFile } from './documents.ts';
import { badRequest } from './errors.ts';

/**
 * La copie sur le NAS (`ARCHIVE_DIR`, monté depuis `/mnt/nas/Contrats` du homelab).
 *
 * Ce n'est pas le stockage : Fine Print travaille sur son volume, et le NAS reçoit une
 * copie lisible sans l'outil. Rangement voulu :
 *
 *   Contrats/
 *     X-Sense — 2026-12-02 Vidéo dédiée — v2.pdf        ← contrats en cours, à la racine
 *     X-Sense — 2026-12-02 Vidéo dédiée — v2 — TL;DR.md
 *     Archives/
 *       Ecovacs/2026-03-10 … .pdf                      ← terminés ou abandonnés, par marque
 *       _sauvegardes/fineprint-2026-12-02.db          ← la base, une par jour
 *
 * Seules les versions STOCKÉES y vont (le geste « Stocker »), avec leur numéro. Le nom de
 * fichier porte la marque partout, si bien qu'archiver n'est qu'un déplacement.
 * Passer un contrat en « Terminé » ou « Abandonné » le déplace dans les archives, le
 * repasser en cours le ramène. Une copie qui échoue ne fait jamais échouer le dépôt.
 */

export const archiveConfigured = (): boolean => config.archiveDir !== null;

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'text/plain': '.txt',
  'text/markdown': '.md',
};

/** Un nom de fichier lisible partout (SMB refuse `: * ? " < > |`). */
const safe = (value: string, fallback: string): string => {
  const cleaned = value
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 120);
  return cleaned || fallback;
};

const CLOSED: ContractStatus[] = ['ended', 'cancelled'];
const brand = (contract: Contract): string => safe(contract.brandName, 'Sans marque');
const rootDir = (): string => config.archiveDir!;
const archivedDir = (contract: Contract): string =>
  path.join(config.archiveDir!, 'Archives', brand(contract));

/** En cours → racine ; terminé ou abandonné → `Archives/<Marque>/`. */
const contractDir = (contract: Contract): string =>
  CLOSED.includes(contract.status) ? archivedDir(contract) : rootDir();

const baseName = (contract: Contract): string =>
  `${brand(contract)} — ${contract.createdAt.slice(0, 10)} ${safe(contract.title, 'Contrat')}`;

/** Jamais d'écrasement : une nouvelle version s'ajoute à côté, « (2) », « (3) »… */
const freePath = (dir: string, name: string, ext: string): string => {
  let candidate = path.join(dir, `${name}${ext}`);
  for (let n = 2; fs.existsSync(candidate); n += 1) {
    candidate = path.join(dir, `${name} (${n})${ext}`);
  }
  return candidate;
};

/** Copie une version (fichier, sinon texte collé) et rend son chemin. */
export const archiveDocument = (contract: Contract, version: ContractVersion): string => {
  if (!config.archiveDir) throw badRequest('ARCHIVE_DIR n’est pas défini : pas de copie NAS.');
  let data: Buffer | null = null;
  let ext = '.txt';
  if (version.file) {
    data = readFile(version.id);
    ext = EXTENSIONS[version.file.mime] ?? path.extname(version.file.name);
  } else if (version.text.trim()) {
    data = Buffer.from(version.text, 'utf8');
  }
  if (!data) throw badRequest('Aucun document à copier.');
  const dir = contractDir(contract);
  fs.mkdirSync(dir, { recursive: true });
  const target = freePath(dir, `${baseName(contract)} — v${version.number}`, ext);
  // Écrit à côté puis renomme : une coupure réseau ne laisse pas un PDF tronqué au bon nom.
  const partial = `${target}.partiel`;
  fs.writeFileSync(partial, data);
  fs.renameSync(partial, target);
  return target;
};

const bullets = (items: string[]) =>
  items.length ? items.map((i) => `- ${i}`).join('\n') : '_Rien de précisé._';

const REQUEST: Record<string, string> = {
  accepted: 'Acceptée',
  partial: 'En partie',
  refused: 'Refusée',
  not_addressed: 'Ignorée',
};

const SEVERITY: Record<string, string> = {
  high: 'Bloquant',
  medium: 'À négocier',
  low: 'À surveiller',
};

/** Le TL;DR à côté du contrat, réécrit à chaque analyse (c'est la dernière qui fait foi). */
export const archiveSummary = (
  contract: Contract,
  version: ContractVersion,
  result: AnalysisResult,
  analyzedAt: string,
) => {
  if (!config.archiveDir) return;
  const dir = contractDir(contract);
  fs.mkdirSync(dir, { recursive: true });
  const markdown = `# ${contract.title}

${bullets([
  ...(contract.brandName ? [`**Marque :** ${contract.brandName}`] : []),
  `**Version :** v${version.number}${version.note ? ` — ${version.note}` : ''}`,
  `**Analysé le :** ${analyzedAt.slice(0, 10)}`,
  `**Parties :** ${result.parties}`,
  `**Rémunération :** ${result.amount}`,
])}

## TL;DR

${result.tldr}

## À faire pour la vidéo

${bullets(result.mustDo)}

## À ne pas faire

${bullets(result.mustNotDo)}

## Échéances

${bullets(result.deadlines.map((d) => `${d.date ?? 'Date à préciser'} — ${d.label}`))}

## Signaux d'alerte

${bullets(result.redFlags.map((f) => `**${SEVERITY[f.severity]}** · ${f.title} (${f.clause}) : ${f.detail}`))}

## Points clés

${bullets(result.keyPoints.map((p) => `**${p.label}** : ${p.detail}`))}

## À négocier

${bullets(result.negotiationPoints.map((p) => `**${p.clause}** : ${p.ask} — ${p.why}`))}
${
  result.requests.length
    ? `
## Mes demandes sur la version précédente

${bullets(result.requests.map((r) => `**${REQUEST[r.status]}** · ${r.request} : ${r.detail}`))}
`
    : ''
}${
    result.changes.length
      ? `
## Ce qui a changé

${bullets(result.changes.map((c) => `**${c.clause}** : ${c.before} → ${c.after} (${c.assessment})`))}
`
      : ''
  }`;
  const target = path.join(dir, `${baseName(contract)} — v${version.number} — TL;DR.md`);
  fs.writeFileSync(`${target}.partiel`, markdown);
  fs.renameSync(`${target}.partiel`, target);
};

/**
 * Range les fichiers d'un contrat à sa place après un changement de statut : tout ce qui
 * porte son nom (versions, TL;DR) passe de la racine aux archives, ou l'inverse. Rend les
 * déplacements (ancien chemin → nouveau) pour mettre à jour les chemins gardés en base.
 */
export const relocateArchive = (contract: Contract): Map<string, string> => {
  const moves = new Map<string, string>();
  if (!config.archiveDir) return moves;
  const target = contractDir(contract);
  const source = target === rootDir() ? archivedDir(contract) : rootDir();
  if (!fs.existsSync(source)) return moves;
  const prefix = baseName(contract);
  const files = fs
    .readdirSync(source)
    .filter((name) => name.startsWith(prefix) && !name.endsWith('.partiel'));
  if (files.length > 0) fs.mkdirSync(target, { recursive: true });
  for (const name of files) {
    const ext = path.extname(name);
    const destination = freePath(target, name.slice(0, name.length - ext.length), ext);
    fs.renameSync(path.join(source, name), destination);
    moves.set(path.join(source, name), destination);
  }
  return moves;
};

const BACKUP_KEEP = 14;

/**
 * Sauvegarde de la base, une par jour, les 14 dernières gardées. `VACUUM INTO` écrit une
 * copie cohérente même pendant une écriture ; on la fait sur le disque local puis on la
 * copie : SQLite n'aime pas écrire directement sur un partage réseau.
 */
export const backupDatabase = (db: Db): string | null => {
  if (!config.archiveDir) return null;
  const day = new Date().toISOString().slice(0, 10);
  const dir = path.join(config.archiveDir, 'Archives', '_sauvegardes');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `fineprint-${day}.db`);
  const temp = path.join(config.dataDir, `backup-${day}.db`);
  fs.rmSync(temp, { force: true });
  db.exec(`VACUUM INTO '${temp.replace(/'/g, "''")}'`);
  fs.copyFileSync(temp, `${target}.partiel`);
  fs.renameSync(`${target}.partiel`, target);
  fs.rmSync(temp, { force: true });
  const old = fs
    .readdirSync(dir)
    .filter((name) => /^fineprint-\d{4}-\d{2}-\d{2}\.db$/.test(name))
    .sort()
    .slice(0, -BACKUP_KEEP);
  for (const name of old) fs.rmSync(path.join(dir, name), { force: true });
  return target;
};

/** Au démarrage, puis toutes les 24 h. Un échec est journalisé, jamais fatal. */
export const scheduleBackups = (db: Db): void => {
  if (!config.archiveDir) return;
  const run = () => {
    try {
      const target = backupDatabase(db);
      if (target) console.log(`Sauvegarde de la base : ${target}`);
    } catch (error) {
      console.warn('Sauvegarde de la base impossible :', error);
    }
  };
  run();
  setInterval(run, 24 * 60 * 60 * 1000).unref();
};
