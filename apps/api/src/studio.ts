import { config } from './config.ts';
import type { StudioSponsorship } from './domain.ts';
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
