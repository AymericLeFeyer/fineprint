import { config } from './config.ts';
import type { StudioCompany, StudioSponsorship } from './domain.ts';
import { upstream } from './errors.ts';

/**
 * Lecture des sponsos du Creator Studio. L'API du studio est ouverte (pas de clé), et
 * Fine Print n'y écrit jamais rien : le lien vit ici, dans `contract_sponsorships`, avec
 * un instantané du libellé pour rester lisible si le studio est injoignable.
 */
export const fetchStudioSponsorships = async (): Promise<StudioSponsorship[]> => {
  let response: Response;
  try {
    response = await fetch(`${config.studioUrl}/api/sponsorships`, {
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw upstream(
      `Creator Studio injoignable (${config.studioUrl}) : ${error instanceof Error ? error.message : error}`,
    );
  }
  if (!response.ok) throw upstream(`Creator Studio a répondu ${response.status}.`);
  if (!String(response.headers.get('content-type')).includes('json')) {
    throw upstream('Creator Studio a répondu une page au lieu de son API (authentification ?).');
  }
  const rows = (await response.json()) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    label: String(row.label ?? ''),
    brandName: row.brandName == null ? null : String(row.brandName),
    status: String(row.status ?? ''),
    deadline: row.deadline == null ? null : String(row.deadline),
    productionTitle:
      row.productionTitle != null
        ? String(row.productionTitle)
        : row.videoTitle != null
          ? String(row.videoTitle)
          : null,
    amountCents: Number(row.amountCents ?? 0),
  }));
};

const COMPANY_TTL_MS = 10 * 60 * 1000;
let companyCache: { at: number; value: StudioCompany } | null = null;

/**
 * La fiche société du studio (Paramètres → Société, écran Légal). Gardée dix minutes en
 * mémoire : l'agent la relit à chaque appel, et elle ne change presque jamais. Le bouton
 * « Actualiser » de l'écran passe `fresh`.
 */
export const fetchStudioCompany = async (fresh = false): Promise<StudioCompany> => {
  if (!fresh && companyCache && Date.now() - companyCache.at < COMPANY_TTL_MS) {
    return companyCache.value;
  }
  let response: Response;
  try {
    response = await fetch(`${config.studioUrl}/api/legal/company`, {
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    throw upstream(
      `Creator Studio injoignable (${config.studioUrl}) : ${error instanceof Error ? error.message : error}`,
    );
  }
  if (!response.ok) throw upstream(`Creator Studio a répondu ${response.status}.`);
  if (!String(response.headers.get('content-type')).includes('json')) {
    throw upstream('Creator Studio a répondu une page au lieu de son API (authentification ?).');
  }
  const row = (await response.json()) as Record<string, unknown>;
  const text = (value: unknown) => (value == null ? '' : String(value).trim());
  const value: StudioCompany = {
    name: text(row.name),
    legalForm: text(row.legalForm),
    siret: text(row.siret),
    vatNumber: text(row.vatNumber),
    address: text(row.address),
  };
  companyCache = { at: Date.now(), value };
  return value;
};
