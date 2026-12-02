import type { ContractStatus, MemoryKind, RequestStatus, Severity } from './types.ts';

export const STATUS_LABELS: Record<ContractStatus, string> = {
  draft: 'Brouillon',
  negotiating: 'En négociation',
  signed: 'Signé',
  active: 'En cours',
  ended: 'Terminé',
  cancelled: 'Abandonné',
};

export const STATUS_TONES: Record<ContractStatus, string> = {
  draft: 'bg-subtle text-ink',
  negotiating: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  signed: 'bg-blue-100 text-blue-800 dark:bg-blue-400/15 dark:text-blue-300',
  active: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  ended: 'bg-subtle text-muted',
  cancelled: 'border border-line text-muted',
};

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  expectation: 'Attente',
  need: 'Besoin',
  red_line: 'Ligne rouge',
  style: 'Façon de négocier',
  fact: 'Fait sur moi',
};

export const MEMORY_KIND_HINTS: Record<MemoryKind, string> = {
  expectation: 'Ce que j’attends d’un contrat (paiement à 30 jours, validation sous 48 h…)',
  need: 'Ce dont j’ai besoin pour travailler (produit reçu 3 semaines avant…)',
  red_line: 'Ce que je ne signe jamais',
  style: 'Le ton et la manière de négocier',
  fact: 'Mon activité, mon statut, mes tarifs…',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  high: 'Bloquant',
  medium: 'À négocier',
  low: 'À surveiller',
};

export const SEVERITY_TONES: Record<Severity, string> = {
  high: 'border-danger/40 bg-danger/5',
  medium: 'border-warn/50 bg-warn/10',
  low: 'border-line bg-surface',
};

export const SEVERITY_DOTS: Record<Severity, string> = {
  high: 'bg-danger',
  medium: 'bg-warn',
  low: 'bg-muted',
};

export const formatDate = (value: string | null): string => {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const formatEuros = (cents: number | null): string =>
  cents == null
    ? '—'
    : (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

export const REQUEST_LABELS: Record<RequestStatus, string> = {
  accepted: 'Acceptée',
  partial: 'En partie',
  refused: 'Refusée',
  not_addressed: 'Ignorée',
};

export const REQUEST_TONES: Record<RequestStatus, string> = {
  accepted: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300',
  partial: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300',
  refused: 'bg-danger/10 text-danger',
  not_addressed: 'bg-subtle text-muted',
};
