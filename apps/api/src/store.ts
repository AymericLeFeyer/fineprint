import { newId, now, type Db } from './db.ts';
import type {
  Analysis,
  AnalysisResult,
  ChatMessage,
  Contract,
  ContractStatus,
  ContractView,
  Draft,
  LinkedSponsorship,
  Memory,
  MemoryKind,
  MemoryStatus,
  Profile,
} from './domain.ts';
import { PROFILE_FIELDS } from './domain.ts';
import { notFound } from './errors.ts';

type Row = Record<string, unknown>;

const str = (value: unknown): string | null => (value == null ? null : String(value));

const toContract = (row: Row): Contract => ({
  id: String(row.id),
  title: String(row.title),
  brandName: String(row.brand_name),
  status: row.status as ContractStatus,
  amountCents: row.amount_cents == null ? null : Number(row.amount_cents),
  signedAt: str(row.signed_at),
  startDate: str(row.start_date),
  endDate: str(row.end_date),
  notes: String(row.notes),
  text: String(row.text),
  file: row.file_name
    ? {
        name: String(row.file_name),
        mime: String(row.file_mime),
        size: Number(row.file_size ?? 0),
      }
    : null,
  documentVersion: Number(row.file_version),
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
});

const toAnalysis = (row: Row): Analysis => ({
  id: String(row.id),
  contractId: String(row.contract_id),
  model: String(row.model),
  fileVersion: Number(row.file_version),
  result: JSON.parse(String(row.result)) as AnalysisResult,
  createdAt: String(row.created_at),
});

const toMemory = (row: Row): Memory => ({
  id: String(row.id),
  kind: row.kind as MemoryKind,
  text: String(row.text),
  status: row.status as MemoryStatus,
  source: row.source as Memory['source'],
  contractId: str(row.contract_id),
  createdAt: String(row.created_at),
  updatedAt: String(row.updated_at),
});

export interface ContractInput {
  title?: string;
  brandName?: string;
  status?: ContractStatus;
  amountCents?: number | null;
  signedAt?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string;
  text?: string;
}

const PROFILE_COLUMNS: Record<keyof Profile, string> = {
  name: 'name',
  legalForm: 'legal_form',
  siret: 'siret',
  vatNumber: 'vat_number',
  address: 'address',
  contactName: 'contact_name',
  email: 'email',
  phone: 'phone',
  signature: 'signature',
  notes: 'notes',
};

const CONTRACT_COLUMNS: Record<keyof ContractInput, string> = {
  title: 'title',
  brandName: 'brand_name',
  status: 'status',
  amountCents: 'amount_cents',
  signedAt: 'signed_at',
  startDate: 'start_date',
  endDate: 'end_date',
  notes: 'notes',
  text: 'text',
};

/**
 * Tout le SQL de l'outil. Une seule classe : le domaine tient en six tables, et les
 * découper en dépôts n'apporterait que des imports.
 */
export class Store {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  // ── Contrats ──────────────────────────────────────────────────────────────

  listContracts(): ContractView[] {
    const rows = this.db.prepare('SELECT * FROM contracts ORDER BY updated_at DESC').all() as Row[];
    return rows.map((row) => this.toView(toContract(row)));
  }

  findContract(id: string): Contract {
    const row = this.db.prepare('SELECT * FROM contracts WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw notFound('Contrat');
    return toContract(row);
  }

  contractView(id: string): ContractView {
    return this.toView(this.findContract(id));
  }

  createContract(input: ContractInput & { title: string }): ContractView {
    const id = newId();
    const stamp = now();
    this.db
      .prepare(
        `INSERT INTO contracts (id, title, brand_name, status, amount_cents, signed_at, start_date,
           end_date, notes, text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.title,
        input.brandName ?? '',
        input.status ?? 'negotiating',
        input.amountCents ?? null,
        input.signedAt ?? null,
        input.startDate ?? null,
        input.endDate ?? null,
        input.notes ?? '',
        input.text ?? '',
        stamp,
        stamp,
      );
    return this.contractView(id);
  }

  updateContract(id: string, input: ContractInput): ContractView {
    this.findContract(id);
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    for (const [key, column] of Object.entries(CONTRACT_COLUMNS)) {
      const value = input[key as keyof ContractInput];
      if (value === undefined) continue;
      sets.push(`${column} = ?`);
      values.push(value);
    }
    if (input.text !== undefined) sets.push('file_version = file_version + 1');
    sets.push('updated_at = ?');
    values.push(now(), id);
    this.db.prepare(`UPDATE contracts SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.contractView(id);
  }

  /** Un nouveau fichier fait monter la version : l'analyse précédente devient périmée. */
  setFile(id: string, file: { name: string; mime: string; size: number; text: string }): void {
    this.db
      .prepare(
        `UPDATE contracts SET file_name = ?, file_mime = ?, file_size = ?, text = ?,
           file_version = file_version + 1, updated_at = ? WHERE id = ?`,
      )
      .run(file.name, file.mime, file.size, file.text, now(), id);
  }

  clearFile(id: string): void {
    this.db
      .prepare(
        `UPDATE contracts SET file_name = NULL, file_mime = NULL, file_size = NULL,
           file_version = file_version + 1, updated_at = ? WHERE id = ?`,
      )
      .run(now(), id);
  }

  deleteContract(id: string): void {
    this.findContract(id);
    this.db.prepare('DELETE FROM contracts WHERE id = ?').run(id);
  }

  private toView(contract: Contract): ContractView {
    const analysis = this.latestAnalysis(contract.id);
    return {
      ...contract,
      sponsorships: this.sponsorshipsOf(contract.id),
      analyzedAt: analysis?.createdAt ?? null,
      analysisStale: analysis ? analysis.fileVersion !== contract.documentVersion : false,
      tldr: analysis?.result.tldr ?? null,
      redFlagsHigh:
        analysis?.result.redFlags.filter((flag) => flag.severity === 'high').length ?? 0,
    };
  }

  // ── Sponsos du studio ─────────────────────────────────────────────────────

  sponsorshipsOf(contractId: string): LinkedSponsorship[] {
    const rows = this.db
      .prepare('SELECT * FROM contract_sponsorships WHERE contract_id = ? ORDER BY linked_at')
      .all(contractId) as Row[];
    return rows.map((row) => ({
      sponsorshipId: String(row.sponsorship_id),
      label: String(row.label),
      brandName: str(row.brand_name),
      productionTitle: str(row.production_title),
      linkedAt: String(row.linked_at),
    }));
  }

  linkSponsorship(contractId: string, link: Omit<LinkedSponsorship, 'linkedAt'>): void {
    this.findContract(contractId);
    this.db
      .prepare(
        `INSERT INTO contract_sponsorships (contract_id, sponsorship_id, label, brand_name,
           production_title, linked_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (contract_id, sponsorship_id) DO UPDATE SET label = excluded.label,
           brand_name = excluded.brand_name, production_title = excluded.production_title`,
      )
      .run(contractId, link.sponsorshipId, link.label, link.brandName, link.productionTitle, now());
  }

  unlinkSponsorship(contractId: string, sponsorshipId: string): void {
    this.db
      .prepare('DELETE FROM contract_sponsorships WHERE contract_id = ? AND sponsorship_id = ?')
      .run(contractId, sponsorshipId);
  }

  contractsForSponsorship(sponsorshipId: string): Contract[] {
    const rows = this.db
      .prepare(
        `SELECT c.* FROM contracts c
         JOIN contract_sponsorships l ON l.contract_id = c.id
         WHERE l.sponsorship_id = ? ORDER BY c.updated_at DESC`,
      )
      .all(sponsorshipId) as Row[];
    return rows.map(toContract);
  }

  // ── Analyses ──────────────────────────────────────────────────────────────

  latestAnalysis(contractId: string): Analysis | null {
    const row = this.db
      .prepare('SELECT * FROM analyses WHERE contract_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(contractId) as Row | undefined;
    return row ? toAnalysis(row) : null;
  }

  saveAnalysis(contractId: string, model: string, fileVersion: number, result: AnalysisResult) {
    const id = newId();
    this.db
      .prepare(
        'INSERT INTO analyses (id, contract_id, model, file_version, result, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, contractId, model, fileVersion, JSON.stringify(result), now());
    return toAnalysis(this.db.prepare('SELECT * FROM analyses WHERE id = ?').get(id) as Row);
  }

  // ── Brouillons ────────────────────────────────────────────────────────────

  drafts(contractId: string): Draft[] {
    const rows = this.db
      .prepare('SELECT * FROM drafts WHERE contract_id = ? ORDER BY created_at DESC')
      .all(contractId) as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      contractId: String(row.contract_id),
      instruction: String(row.instruction),
      subject: String(row.subject),
      body: String(row.body),
      createdAt: String(row.created_at),
    }));
  }

  saveDraft(contractId: string, draft: { instruction: string; subject: string; body: string }) {
    this.db
      .prepare(
        'INSERT INTO drafts (id, contract_id, instruction, subject, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(newId(), contractId, draft.instruction, draft.subject, draft.body, now());
    return this.drafts(contractId)[0]!;
  }

  deleteDraft(contractId: string, id: string): void {
    this.db.prepare('DELETE FROM drafts WHERE id = ? AND contract_id = ?').run(id, contractId);
  }

  // ── Discussion ────────────────────────────────────────────────────────────

  chat(contractId: string): ChatMessage[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_messages WHERE contract_id = ? ORDER BY created_at, rowid')
      .all(contractId) as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      contractId: String(row.contract_id),
      role: row.role as ChatMessage['role'],
      content: String(row.content),
      createdAt: String(row.created_at),
    }));
  }

  addChatMessage(contractId: string, role: ChatMessage['role'], content: string): void {
    this.db
      .prepare(
        'INSERT INTO chat_messages (id, contract_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(newId(), contractId, role, content, now());
  }

  clearChat(contractId: string): void {
    this.db.prepare('DELETE FROM chat_messages WHERE contract_id = ?').run(contractId);
  }

  // ── Mémoire ───────────────────────────────────────────────────────────────

  memories(status?: MemoryStatus): Memory[] {
    const rows = (
      status
        ? this.db
            .prepare('SELECT * FROM memories WHERE status = ? ORDER BY kind, created_at')
            .all(status)
        : this.db
            .prepare("SELECT * FROM memories WHERE status != 'dismissed' ORDER BY kind, created_at")
            .all()
    ) as Row[];
    return rows.map(toMemory);
  }

  findMemory(id: string): Memory {
    const row = this.db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as Row | undefined;
    if (!row) throw notFound('Souvenir');
    return toMemory(row);
  }

  createMemory(input: {
    kind: MemoryKind;
    text: string;
    status: MemoryStatus;
    source: Memory['source'];
    contractId: string | null;
  }): Memory {
    const id = newId();
    const stamp = now();
    this.db
      .prepare(
        `INSERT INTO memories (id, kind, text, status, source, contract_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.kind, input.text, input.status, input.source, input.contractId, stamp, stamp);
    return this.findMemory(id);
  }

  /**
   * Les suggestions de l'agent. Un texte déjà connu (actif, suggéré ou écarté) n'est pas
   * reproposé : un souvenir écarté doit le rester, sinon chaque analyse le ramènerait.
   */
  suggestMemories(contractId: string, items: { kind: MemoryKind; text: string }[]): Memory[] {
    const known = new Set(
      (this.db.prepare('SELECT text FROM memories').all() as Row[]).map((row) =>
        String(row.text).trim().toLowerCase(),
      ),
    );
    const created: Memory[] = [];
    for (const item of items) {
      const key = item.text.trim().toLowerCase();
      if (!key || known.has(key)) continue;
      known.add(key);
      created.push(
        this.createMemory({ ...item, status: 'suggested', source: 'agent', contractId }),
      );
    }
    return created;
  }

  updateMemory(id: string, input: { kind?: MemoryKind; text?: string; status?: MemoryStatus }) {
    const current = this.findMemory(id);
    this.db
      .prepare('UPDATE memories SET kind = ?, text = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(
        input.kind ?? current.kind,
        input.text ?? current.text,
        input.status ?? current.status,
        now(),
        id,
      );
    return this.findMemory(id);
  }

  deleteMemory(id: string): void {
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  }

  // ── Mes infos ─────────────────────────────────────────────────────────────

  profile(): Profile {
    const row = this.db.prepare("SELECT * FROM profile WHERE id = 'default'").get() as Row;
    return Object.fromEntries(
      PROFILE_FIELDS.map((field) => [field, String(row[PROFILE_COLUMNS[field]] ?? '')]),
    ) as unknown as Profile;
  }

  updateProfile(input: Partial<Profile>): Profile {
    const fields = PROFILE_FIELDS.filter((field) => input[field] !== undefined);
    if (fields.length > 0) {
      const sets = fields.map((field) => `${PROFILE_COLUMNS[field]} = ?`).join(', ');
      this.db
        .prepare(`UPDATE profile SET ${sets}, updated_at = ? WHERE id = 'default'`)
        .run(...fields.map((field) => input[field]!.trim()), now());
    }
    return this.profile();
  }
}
