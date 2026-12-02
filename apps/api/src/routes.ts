import crypto from 'node:crypto';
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
import { AppError, badRequest } from './errors.ts';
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
  text: z.string().max(500_000).optional(),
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
    });
  });

  // ── Contrats ───────────────────────────────────────────────────────────────

  router.get('/contracts', (_req, res) => {
    res.json(store.listContracts());
  });

  router.post('/contracts', (req, res) => {
    res.status(201).json(store.createContract(toInput(contractSchema.parse(req.body)) as never));
  });

  router.get('/contracts/:id', (req, res) => {
    res.json(store.contractView(param(req, 'id')));
  });

  router.patch('/contracts/:id', (req, res) => {
    res.json(
      store.updateContract(param(req, 'id'), toInput(contractSchema.partial().parse(req.body))),
    );
  });

  router.delete('/contracts/:id', (req, res) => {
    const id = param(req, 'id');
    store.deleteContract(id);
    removeFile(id);
    res.status(204).end();
  });

  // ── Fichier ────────────────────────────────────────────────────────────────

  router.put(
    '/contracts/:id/file',
    express.raw({ type: () => true, limit: MAX_FILE_BYTES }),
    async (req, res) => {
      const id = param(req, 'id');
      store.findContract(id);
      const name = decodeURIComponent(String(req.header('x-file-name') ?? 'contrat'));
      const mime = resolveMime(name, String(req.header('content-type') ?? ''));
      const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const text = await storeFile(id, data, mime);
      store.setFile(id, { name, mime, size: data.length, text });
      res.json(store.contractView(id));
    },
  );

  router.get('/contracts/:id/file', (req, res) => {
    const contract = store.findContract(param(req, 'id'));
    const data = contract.file ? readFile(contract.id) : null;
    if (!contract.file || !data) throw new AppError(404, 'not_found', 'Aucun fichier.');
    // Le PDF s'affiche dans la page (lecteur du navigateur) ; le reste se télécharge.
    const inline = contract.file.mime === 'application/pdf';
    res.setHeader('Content-Type', contract.file.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(contract.file.name)}`,
    );
    res.send(data);
  });

  router.delete('/contracts/:id/file', (req, res) => {
    const id = param(req, 'id');
    store.findContract(id);
    removeFile(id);
    store.clearFile(id);
    res.json(store.contractView(id));
  });

  // ── Agent ──────────────────────────────────────────────────────────────────

  router.get('/contracts/:id/analysis', (req, res) => {
    const id = param(req, 'id');
    store.findContract(id);
    res.json(store.latestAnalysis(id));
  });

  router.post('/contracts/:id/analysis', async (req, res) => {
    const contract = store.findContract(param(req, 'id'));
    const result = await agent.analyze(contract, await agentContext(), localToday(req));
    const analysis = store.saveAnalysis(contract.id, agent.model, contract.documentVersion, result);
    const suggested = store.suggestMemories(contract.id, result.memorySuggestions);
    res.json({ analysis, suggested });
  });

  router.get('/contracts/:id/drafts', (req, res) => {
    res.json(store.drafts(param(req, 'id')));
  });

  router.post('/contracts/:id/drafts', async (req, res) => {
    const input = z
      .object({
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
    const result = await agent.draft(
      contract,
      await agentContext(),
      store.latestAnalysis(contract.id),
      input,
    );
    const instruction = [...input.points.map((p) => `• ${p}`), input.instruction]
      .filter(Boolean)
      .join('\n');
    const draft = store.saveDraft(contract.id, {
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
    const result = await agent.chat(
      contract,
      await agentContext(),
      store.latestAnalysis(contract.id),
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
        const analysis = store.latestAnalysis(contract.id)?.result ?? null;
        return {
          id: contract.id,
          title: contract.title,
          brandName: contract.brandName,
          status: contract.status,
          startDate: contract.startDate,
          endDate: contract.endDate,
          tldr: analysis?.tldr ?? null,
          mustDo: analysis?.mustDo ?? [],
          mustNotDo: analysis?.mustNotDo ?? [],
          keyPoints: analysis?.keyPoints ?? [],
          deadlines: analysis?.deadlines ?? [],
          redFlags: (analysis?.redFlags ?? []).map(({ severity, title, detail }) => ({
            severity,
            title,
            detail,
          })),
          analyzedAt: store.latestAnalysis(contract.id)?.createdAt ?? null,
          url: `${config.publicUrl}/contrats/${contract.id}`,
        };
      });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ contracts });
  });

  return router;
};
