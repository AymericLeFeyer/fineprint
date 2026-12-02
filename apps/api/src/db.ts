import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';

/**
 * Migrations : tableau ordonné, suivi par `PRAGMA user_version`. On en ajoute, on ne
 * modifie jamais une migration existante.
 *
 * Attention : le SQL vit dans des template literals, donc aucun backtick dedans.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE contracts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    brand_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'negotiating'
      CHECK (status IN ('draft','negotiating','signed','active','ended','cancelled')),
    amount_cents INTEGER,
    signed_at TEXT,
    start_date TEXT,
    end_date TEXT,
    notes TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    file_name TEXT,
    file_mime TEXT,
    file_size INTEGER,
    file_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE contract_sponsorships (
    contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    sponsorship_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    brand_name TEXT,
    production_title TEXT,
    linked_at TEXT NOT NULL,
    PRIMARY KEY (contract_id, sponsorship_id)
  );
  CREATE INDEX contract_sponsorships_sponsorship ON contract_sponsorships(sponsorship_id);

  CREATE TABLE analyses (
    id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    model TEXT NOT NULL,
    file_version INTEGER NOT NULL,
    result TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX analyses_contract ON analyses(contract_id, created_at);

  CREATE TABLE drafts (
    id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    instruction TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX drafts_contract ON drafts(contract_id, created_at);

  CREATE TABLE chat_messages (
    id TEXT PRIMARY KEY,
    contract_id TEXT NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX chat_messages_contract ON chat_messages(contract_id, created_at);

  CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('expectation','need','red_line','style','fact')),
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suggested','dismissed')),
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','agent')),
    contract_id TEXT REFERENCES contracts(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  // 2 : mes infos. Ligne unique ; un champ vide retombe sur la fiche société du studio.
  `
  CREATE TABLE profile (
    id TEXT PRIMARY KEY CHECK (id = 'default'),
    name TEXT NOT NULL DEFAULT '',
    legal_form TEXT NOT NULL DEFAULT '',
    siret TEXT NOT NULL DEFAULT '',
    vat_number TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    contact_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    signature TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT
  );
  INSERT INTO profile (id) VALUES ('default');
  `,
];

export type Db = DatabaseSync;

export const openDatabase = (): Db => {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.filesDir, { recursive: true });
  const db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let version = row.user_version; version < MIGRATIONS.length; version += 1) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]!);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  return db;
};

export const now = (): string => new Date().toISOString();
export const newId = (): string => crypto.randomUUID();
