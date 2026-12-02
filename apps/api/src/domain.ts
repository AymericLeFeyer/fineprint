/**
 * Le contrat d'API. Dupliqué à l'identique dans `apps/web/src/lib/types.ts` : toute
 * évolution se répercute des deux côtés.
 */

export type ContractStatus = 'draft' | 'negotiating' | 'signed' | 'active' | 'ended' | 'cancelled';
export const CONTRACT_STATUSES: ContractStatus[] = [
  'draft',
  'negotiating',
  'signed',
  'active',
  'ended',
  'cancelled',
];

export interface LinkedSponsorship {
  sponsorshipId: string;
  label: string;
  brandName: string | null;
  productionTitle: string | null;
  linkedAt: string;
}

export interface Contract {
  id: string;
  title: string;
  brandName: string;
  status: ContractStatus;
  amountCents: number | null;
  signedAt: string | null;
  startDate: string | null;
  endDate: string | null;
  notes: string;
  /** Texte collé ou extrait d'un .docx / .txt. Vide pour un PDF : le PDF part tel quel. */
  text: string;
  file: { name: string; mime: string; size: number } | null;
  /** Monte à chaque changement de fichier ou de texte : c'est ce qui périme une analyse. */
  documentVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface ContractView extends Contract {
  sponsorships: LinkedSponsorship[];
  /** Date de la dernière analyse, `null` si jamais analysé. */
  analyzedAt: string | null;
  /** La dernière analyse porte sur une version antérieure du document. */
  analysisStale: boolean;
  tldr: string | null;
  redFlagsHigh: number;
}

export type Severity = 'high' | 'medium' | 'low';

export interface AnalysisResult {
  tldr: string;
  parties: string;
  amount: string;
  mustDo: string[];
  mustNotDo: string[];
  keyPoints: { label: string; detail: string }[];
  deadlines: { date: string | null; label: string }[];
  redFlags: { severity: Severity; title: string; detail: string; clause: string }[];
  negotiationPoints: { clause: string; ask: string; why: string }[];
  memorySuggestions: { kind: MemoryKind; text: string }[];
}

export interface Analysis {
  id: string;
  contractId: string;
  model: string;
  fileVersion: number;
  result: AnalysisResult;
  createdAt: string;
}

export interface Draft {
  id: string;
  contractId: string;
  instruction: string;
  subject: string;
  body: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  contractId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export type MemoryKind = 'expectation' | 'need' | 'red_line' | 'style' | 'fact';
export const MEMORY_KINDS: MemoryKind[] = ['expectation', 'need', 'red_line', 'style', 'fact'];
export type MemoryStatus = 'active' | 'suggested' | 'dismissed';

export interface Memory {
  id: string;
  kind: MemoryKind;
  text: string;
  status: MemoryStatus;
  source: 'manual' | 'agent';
  contractId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Ce que le Creator Studio lit, par sponso (`GET /api/studio/sponsorships/:id/brief`). */
export interface ContractBrief {
  id: string;
  title: string;
  brandName: string;
  status: ContractStatus;
  startDate: string | null;
  endDate: string | null;
  tldr: string | null;
  mustDo: string[];
  mustNotDo: string[];
  keyPoints: { label: string; detail: string }[];
  deadlines: { date: string | null; label: string }[];
  redFlags: { severity: Severity; title: string; detail: string }[];
  analyzedAt: string | null;
  url: string;
}

/** Une sponso du studio, telle que la liste de rattachement l'affiche. */
export interface StudioSponsorship {
  id: string;
  label: string;
  brandName: string | null;
  status: string;
  deadline: string | null;
  productionTitle: string | null;
  amountCents: number;
}

/** Mes infos, telles que je les saisis ici. Chaque champ est une chaîne, vide = non saisi. */
export interface Profile {
  name: string;
  legalForm: string;
  siret: string;
  vatNumber: string;
  address: string;
  contactName: string;
  email: string;
  phone: string;
  signature: string;
  notes: string;
}

export const PROFILE_FIELDS: (keyof Profile)[] = [
  'name',
  'legalForm',
  'siret',
  'vatNumber',
  'address',
  'contactName',
  'email',
  'phone',
  'signature',
  'notes',
];

/** Les champs que la fiche société du Creator Studio (Légal) sait remplir. */
export type StudioCompany = Pick<Profile, 'name' | 'legalForm' | 'siret' | 'vatNumber' | 'address'>;

export interface ProfileView {
  /** Ce que j'ai saisi ici. */
  local: Profile;
  /** La fiche société du studio, `null` si le studio n'a pas répondu. */
  studio: StudioCompany | null;
  studioError: string | null;
  /** Ce que l'agent utilise : ma saisie, sinon la valeur du studio. */
  effective: Profile;
}
