import type { ContractStatus, MemoryKind, Severity } from './types.ts';

export const STATUS_LABELS: Record<ContractStatus, string> = {
  draft: 'Brouillon',
  negotiating: 'En négociation',
  signed: 'Signé',
  active: 'En cours',
  ended: 'Terminé',
  cancelled: 'Abandonné',
};

export const STATUS_TONES: Record<ContractStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  negotiating: 'bg-amber-100 text-amber-800',
  signed: 'bg-blue-100 text-blue-800',
  active: 'bg-emerald-100 text-emerald-800',
  ended: 'bg-slate-100 text-slate-500',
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
  low: 'border-line bg-white',
};

export const SEVERITY_DOTS: Record<Severity, string> = {
  high: 'bg-danger',
  medium: 'bg-warn',
  low: 'bg-slate-400',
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
