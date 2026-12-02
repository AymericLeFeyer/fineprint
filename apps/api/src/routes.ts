import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type Request, type Router } from 'express';
import { z } from 'zod';
import { ContractAgent } from './ai/agent.ts';
import { config } from './config.ts';
import {
  CONTRACT_STATUSES,
  MEMORY_KINDS,
  PROFILE_FIELDS,
  type Profile,
  type ProfileView,
  type ContractBrief,
  type MemoryStatus,
} from './domain.ts';
import { MAX_FILE_BYTES, readFile, removeFile, resolveMime, storeFile } from './documents.ts';
import { archiveConfigured, archiveDocument, archiveSummary, relocateArchive } from './archive.ts';
import { AppError, badRequest } from './errors.ts';
import type { ContractVersion } from './domain.ts';
import type { Store } from './store.ts';
import { fetchStudioCompany, fetchStudioSponsorships } from './studio.ts';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ')
  .nullable();

const contractSchema = z.object({
  title: z.string().trim().min(1).max(200),
  brandName: z.string().trim().max(120).optional(),
  status: z.enum(CONTRACT_STATUSES).optional(),
  /** En euros, converti en centimes. */
  amount: z.number().nonnegative().nullable().optional(),
  signedAt: day.optional(),
  startDate: day.optional(),
  endDate: day.optional(),
  notes: z.string().max(10_000).optional(),
});

const memorySchema = z.object({
  kind: z.enum(MEMORY_KINDS),
  text: z.string().trim().min(1).max(1000),
});

const param = (req: Request, key: string): string => String(req.params[key]);

const localToday = (req: Request): string => {
  const value = String(req.query.today ?? '');
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : new Date().toISOString().slice(0, 10);
};

const toInput = (
  body: z.infer<typeof contractSchema> | Partial<z.infer<typeof contractSchema>>,
) => {
  const { amount, ...rest } = body;
  return {
    ...rest,
    ...(amount === undefined
      ? {}
      : { amountCents: amount === null ? null : Math.round(amount * 100) }),
  };
};

/** Comparaison à temps constant : la clé du studio ne se devine pas caractère par caractère. */
const sameKey = (given: string, expected: string): boolean => {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
};

export const createRouter = (store: Store): Router => {
  const router = express.Router();
  const agent = new ContractAgent();

  /**
   * Mes infos : ma saisie, champ par champ, sinon la fiche société du studio. Un studio
   * injoignable ne bloque rien : on garde ce qui a été saisi ici.
   */
  const profileView = async (fresh = false): Promise<ProfileView> => {
    const local = store.profile();
    let studio: ProfileView['studio'] = null;
    let studioError: string | null = null;
    try {
      studio = await fetchStudioCompany(fresh);
    } catch (error) {
      studioError = error instanceof Error ? error.message : String(error);
    }
    const effective = Object.fromEntries(
      PROFILE_FIELDS.map((field) => [
        field,
        local[field] || (studio && field in studio ? studio[field as keyof typeof studio] : ''),
      ]),
    ) as unknown as Profile;
    return { local, studio, studioError, effective };
  };

  /**
   * Stocke une version : elle devient la référence, et sa copie part sur le NAS avec son
   * TL;DR s'il existe. Ne lève jamais pour le NAS : un NAS éteint ne doit pas empêcher de
   * stocker. L'erreur reste sur la version, et « Stocker » la rejoue.
   */
  const storeVersion = (version: ContractVersion): void => {
    store.setStored(version.id, true);
    if (!archiveConfigured()) return;
    const contract = store.findContract(version.contractId);
    try {
      // Déjà copiée et toujours là : on ne duplique pas le fichier, on rafraîchit le TL;DR.
      const already = version.archive.path && fs.existsSync(version.archive.path);
      const target = already ? version.archive.path : archiveDocument(contract, version);
      store.setVersionArchive(version.id, { path: target, error: null });
      const analysis = store.analysisOf(version.id);
      if (analysis) archiveSummary(contract, version, analysis.result, analysis.createdAt);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`Copie NAS impossible (${contract.title} v${version.number}) :`, message);
      store.setVersionArchive(version.id, { path: null, error: message });
    }
  };

  const latestOrThrow = (contractId: string): ContractVersion => {
    const version = store.latestVersion(contractId);
    if (!version) throw badRequest('Ajoute d’abord le document du contrat.');
    return version;
  };

  const agentContext = async () => ({
    memories: store.memories('active'),
    profile: (await profileView()).effective,
  });

  router.get('/status', (_req, res) => {
    res.json({
      agentConfigured: agent.configured,
      model: agent.model,
      studioUrl: config.studioUrl,
      studioKeyConfigured: config.studioApiKey !== null,
      archiveConfigured: archiveConfigured(),
    });
  });

  // ── Contrats ───────────────────────────────────────────────────────────────

  router.get('/contracts', (_req, res) => {
    res.json(store.listContracts());
  });

  router.post('/contracts', (req, res) => {
    const contract = store.createContract(toInput(contractSchema.parse(req.body)) as never);
    res.status(201).json(store.contractView(contract.id));
  });

  router.get('/contracts/:id', (req, res) => {
    res.json(store.contractView(param(req, 'id')));
  });

  router.patch('/contracts/:id', (req, res) => {
    const id = param(req, 'id');
    const input = toInput(contractSchema.partial().parse(req.body));
    const before = store.findContract(id);
    store.updateContract(id, input);
    // Terminé / abandonné ↔ en cours : les fichiers du NAS changent de dossier.
    if (input.status !== undefined && input.status !== before.status && archiveConfigured()) {
      try {
        const moves = relocateArchive(store.findContract(id));
        for (const version of store.versions(id)) {
          const moved = version.archive.path ? moves.get(version.archive.path) : undefined;
          if (moved)
            store.setVersionArchive(version.id, { path: moved, error: version.archive.error });
        }
      } catch (error) {
        console.warn(`Déplacement NAS impossible (${before.title}) :`, error);
      }
    }
    res.json(store.contractView(id));
  });

  router.delete('/contracts/:id', (req, res) => {
    const id = param(req, 'id');
    const versions = store.versions(id);
    store.deleteContract(id);
    for (const version of versions) removeFile(version.id);
    res.status(204).end();
  });

  // ── Versions ───────────────────────────────────────────────────────────────

  /**
   * Une nouvelle version : corps brut (le fichier, ou un texte collé envoyé comme .txt),
   * nom dans `X-File-Name`, note dans `X-Version-Note`, `X-Store: 1` pour la stocker d'office.
   * L'analyse se lance ensuite par sa propre route : elle prend une à deux minutes.
   */
  router.post(
    '/contracts/:id/versions',
    express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
    async (req, res) => {
      const id = param(req, 'id');
      store.findContract(id);
      const name = decodeURIComponent(String(req.header('x-file-name') ?? 'contrat'));
      const note = decodeURIComponent(String(req.header('x-version-note') ?? ''))
        .trim()
        .slice(0, 2000);
      const mime = resolveMime(name, String(req.header('content-type') ?? ''));
      const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      // Un texte collé n'est pas un fichier : il vit dans la colonne texte, sans fichier.
      const pasted = req.header('x-pasted') === '1';
      const draft = store.createVersion(id, {
        file: pasted ? null : { name, mime, size: data.length },
        text: '',
        note,
      });
      try {
        const text = pasted ? data.toString('utf8').trim() : await storeFile(draft.id, data, mime);
        if (pasted && !text) throw badRequest('Le texte est vide.');
        store.setVersionText(draft.id, text);
      } catch (error) {
        store.deleteVersion(id, draft.id);
        removeFile(draft.id);
        throw error;
      }
      const version = store.findVersion(id, draft.id);
      if (req.header('x-store') === '1') storeVersion(version);
      res
        .status(201)
        .json({ contract: store.contractView(id), version: store.findVersion(id, version.id) });
    },
  );

  router.get('/contracts/:id/versions/:versionId/file', (req, res) => {
    const version = store.findVersion(param(req, 'id'), param(req, 'versionId'));
    const data = version.file ? readFile(version.id) : null;
    if (!version.file || !data) throw new AppError(404, 'not_found', 'Aucun fichier.');
    // Le PDF s'affiche dans la page (lecteur du navigateur) ; le reste se télécharge.
    const inline = version.file.mime === 'application/pdf';
    res.setHeader('Content-Type', version.file.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(version.file.name)}`,
    );
    res.send(data);
  });

  router.patch('/contracts/:id/versions/:versionId', (req, res) => {
    const { note } = z.object({ note: z.string().max(2000) }).parse(req.body);
    store.updateVersionNote(param(req, 'id'), param(req, 'versionId'), note.trim());
    res.json(store.contractView(param(req, 'id')));
  });

  router.post('/contracts/:id/versions/:versionId/store', (req, res) => {
    storeVersion(store.findVersion(param(req, 'id'), param(req, 'versionId')));
    res.json(store.contractView(param(req, 'id')));
  });

  /** Retire le statut de référence. La copie déjà faite sur le NAS reste où elle est. */
  router.delete('/contracts/:id/versions/:versionId/store', (req, res) => {
    const version = store.findVersion(param(req, 'id'), param(req, 'versionId'));
    store.setStored(version.id, false);
    res.json(store.contractView(param(req, 'id')));
  });

  router.delete('/contracts/:id/versions/:versionId', (req, res) => {
    const id = param(req, 'id');
    const versionId = param(req, 'versionId');
    store.deleteVersion(id, versionId);
    removeFile(versionId);
    res.json(store.contractView(id));
  });

  // ── Agent ──────────────────────────────────────────────────────────────────

  router.get('/contracts/:id/analyses', (req, res) => {
    const id = param(req, 'id');
    store.findContract(id);
    res.json(store.analyses(id));
  });

  /**
   * Analyser une version. Avec `Accept: text/event-stream`, la réponse est un flux SSE :
   * `phase`, `thinking` (la réflexion résumée, par morceaux), `section` (la partie en cours
   * de rédaction), puis `done` (`{ analysis, suggested }`) ou `error`. Sans, du JSON.
   *
   * L'analyse va au bout même si le navigateur se déconnecte (onglet fermé, réseau) : elle
   * est enregistrée, et la fiche la montre au prochain chargement.
   */
  router.post('/contracts/:id/versions/:versionId/analysis', async (req, res) => {
    const contract = store.findContract(param(req, 'id'));
    const version = store.findVersion(contract.id, param(req, 'versionId'));
    const streaming = String(req.header('accept')).includes('text/event-stream');
    const send = (event: Record<string, unknown>) => {
      if (streaming && !res.writableEnded && !res.destroyed) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };
    let ping: NodeJS.Timeout | undefined;
    if (streaming) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      });
      // Un commentaire toutes les 15 s : un proxy ne coupe pas une connexion silencieuse
      // pendant que l'agent réfléchit.
      ping = setInterval(() => {
        if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n');
      }, 15_000);
      send({ type: 'phase', phase: 'reading' });
    }
    try {
      const before = store.previousVersion(version);
      const previous = before
        ? {
            version: before,
            analysis: store.analysisOf(before.id),
            drafts: store.drafts(contract.id, before.id),
          }
        : null;
      const result = await agent.analyze(
        contract,
        version,
        previous,
        await agentContext(),
        localToday(req),
        streaming ? send : undefined,
      );
      const analysis = store.saveAnalysis(version, agent.model, result);
      const suggested = store.suggestMemories(contract.id, result.memorySuggestions);
      // Une version déjà stockée garde son TL;DR à jour sur le NAS.
      if (version.storedAt && archiveConfigured()) {
        try {
          archiveSummary(contract, version, result, analysis.createdAt);
        } catch (error) {
          console.warn('TL;DR non copié sur le NAS :', error);
        }
      }
      if (!streaming) {
        res.json({ analysis, suggested });
        return;
      }
      send({ type: 'done', analysis, suggested });
    } catch (error) {
      if (!streaming) throw error;
      send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    } finally {
      clearInterval(ping);
      if (streaming && !res.writableEnded) res.end();
    }
  });

  router.get('/contracts/:id/drafts', (req, res) => {
    res.json(store.drafts(param(req, 'id')));
  });

  router.post('/contracts/:id/drafts', async (req, res) => {
    const input = z
      .object({
        versionId: z.string().optional(),
        instruction: z.string().max(4000).default(''),
        points: z.array(z.string().max(1000)).max(30).default([]),
        tone: z.string().max(80).default('cordial et professionnel'),
        language: z.string().max(40).default('français'),
      })
      .parse(req.body);
    if (!input.instruction.trim() && input.points.length === 0) {
      throw badRequest('Choisis au moins un point à négocier ou donne une indication.');
    }
    const contract = store.findContract(param(req, 'id'));
    const version = input.versionId
      ? store.findVersion(contract.id, input.versionId)
      : latestOrThrow(contract.id);
    const result = await agent.draft(
      contract,
      version,
      await agentContext(),
      store.analysisOf(version.id),
      input,
    );
    const instruction = [...input.points.map((p) => `• ${p}`), input.instruction]
      .filter(Boolean)
      .join('\n');
    const draft = store.saveDraft(contract.id, {
      versionId: version.id,
      instruction,
      subject: result.subject,
      body: result.body,
    });
    const suggested = store.suggestMemories(contract.id, result.memorySuggestions);
    res.status(201).json({ draft, suggested });
  });

  router.delete('/contracts/:id/drafts/:draftId', (req, res) => {
    store.deleteDraft(param(req, 'id'), param(req, 'draftId'));
    res.status(204).end();
  });

  router.get('/contracts/:id/chat', (req, res) => {
    res.json(store.chat(param(req, 'id')));
  });

  router.post('/contracts/:id/chat', async (req, res) => {
    const { message } = z.object({ message: z.string().trim().min(1).max(4000) }).parse(req.body);
    const contract = store.findContract(param(req, 'id'));
    const version = latestOrThrow(contract.id);
    const result = await agent.chat(
      contract,
      version,
      store.versions(contract.id).length,
      await agentContext(),
      store.analysisOf(version.id),
      store.chat(contract.id),
      message,
    );
    // La question n'est écrite qu'une fois la réponse obtenue : un échec de l'IA ne laisse
    // pas une question orpheline qui fausserait l'alternance des tours suivants.
    store.addChatMessage(contract.id, 'user', message);
    store.addChatMessage(contract.id, 'assistant', result.answer);
    const suggested = store.suggestMemories(contract.id, result.memorySuggestions);
    res.json({ messages: store.chat(contract.id), suggested });
  });

  router.delete('/contracts/:id/chat', (req, res) => {
    store.clearChat(param(req, 'id'));
    res.status(204).end();
  });

  // ── Mémoire ────────────────────────────────────────────────────────────────

  router.get('/memories', (req, res) => {
    const status = req.query.status as MemoryStatus | undefined;
    res.json(store.memories(status));
  });

  router.post('/memories', (req, res) => {
    const input = memorySchema.parse(req.body);
    res
      .status(201)
      .json(store.createMemory({ ...input, status: 'active', source: 'manual', contractId: null }));
  });

  router.patch('/memories/:id', (req, res) => {
    const input = memorySchema
      .partial()
      .extend({ status: z.enum(['active', 'suggested', 'dismissed']).optional() })
      .parse(req.body);
    res.json(store.updateMemory(param(req, 'id'), input));
  });

  router.delete('/memories/:id', (req, res) => {
    store.deleteMemory(param(req, 'id'));
    res.status(204).end();
  });

  // ── Mes infos ──────────────────────────────────────────────────────────────

  router.get('/profile', async (req, res) => {
    res.json(await profileView(req.query.fresh === '1'));
  });

  router.patch('/profile', async (req, res) => {
    const input = z
      .object(
        Object.fromEntries(
          PROFILE_FIELDS.map((field) => [
            field,
            z
              .string()
              .max(field === 'signature' || field === 'notes' ? 4000 : 400)
              .optional(),
          ]),
        ) as Record<keyof Profile, z.ZodOptional<z.ZodString>>,
      )
      .parse(req.body);
    store.updateProfile(input);
    res.json(await profileView());
  });

  // ── Creator Studio ─────────────────────────────────────────────────────────

  router.get('/studio/sponsorships', async (_req, res) => {
    res.json(await fetchStudioSponsorships());
  });

  router.put('/contracts/:id/sponsorships/:sponsorshipId', (req, res) => {
    const body = z
      .object({
        label: z.string().max(300).default(''),
        brandName: z.string().max(200).nullable().default(null),
        productionTitle: z.string().max(400).nullable().default(null),
      })
      .parse(req.body ?? {});
    const id = param(req, 'id');
    store.linkSponsorship(id, { sponsorshipId: param(req, 'sponsorshipId'), ...body });
    res.json(store.contractView(id));
  });

  router.delete('/contracts/:id/sponsorships/:sponsorshipId', (req, res) => {
    const id = param(req, 'id');
    store.unlinkSponsorship(id, param(req, 'sponsorshipId'));
    res.json(store.contractView(id));
  });

  /**
   * Ce que lit le studio, en face de chaque sponso. Seule route authentifiée : elle porte
   * le contenu des contrats et doit être appelable depuis une autre machine.
   */
  router.get('/studio/sponsorships/:sponsorshipId/brief', (req, res) => {
    if (!config.studioApiKey) {
      throw new AppError(503, 'not_configured', 'STUDIO_API_KEY n’est pas définie.');
    }
    const auth = String(req.header('authorization') ?? '');
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!token || !sameKey(token, config.studioApiKey)) {
      throw new AppError(401, 'unauthorized', 'Clé invalide.');
    }
    const contracts: ContractBrief[] = store
      .contractsForSponsorship(param(req, 'sponsorshipId'))
      .map((contract) => {
        // Le TL;DR qui fait foi : la version stockée, sinon la dernière analysée.
        const analysis = contract.summaryVersionId
          ? store.analysisOf(contract.summaryVersionId)
          : null;
        const result = analysis?.result ?? null;
        return {
          id: contract.id,
          title: contract.title,
          brandName: contract.brandName,
          status: contract.status,
          startDate: contract.startDate,
          endDate: contract.endDate,
          tldr: result?.tldr ?? null,
          mustDo: result?.mustDo ?? [],
          mustNotDo: result?.mustNotDo ?? [],
          keyPoints: result?.keyPoints ?? [],
          deadlines: result?.deadlines ?? [],
          redFlags: (result?.redFlags ?? []).map(({ severity, title, detail }) => ({
            severity,
            title,
            detail,
          })),
          analyzedAt: analysis?.createdAt ?? null,
          url: `${config.publicUrl}/contrats/${contract.id}`,
        };
      });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ contracts });
  });

  return router;
};
