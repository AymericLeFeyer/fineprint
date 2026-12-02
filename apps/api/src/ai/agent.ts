import Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';
import { config } from '../config.ts';
import type {
  Analysis,
  AnalysisResult,
  ChatMessage,
  Contract,
  ContractVersion,
  Draft,
  Memory,
  MemoryKind,
  Profile,
} from '../domain.ts';
import { readFile } from '../documents.ts';
import { AppError, badRequest, upstream } from '../errors.ts';
import { ANALYSIS_SCHEMA, CHAT_SCHEMA, DRAFT_SCHEMA, analysisZ, chatZ, draftZ } from './schemas.ts';

type ContentBlock = Anthropic.Beta.BetaContentBlockParam;
type MessageParam = Anthropic.Beta.BetaMessageParam;

const MEMORY_LABELS: Record<MemoryKind, string> = {
  expectation: 'Attentes',
  need: 'Besoins',
  red_line: 'Lignes rouges (non négociables)',
  style: 'Ton et façon de négocier',
  fact: 'Faits sur moi et mon activité',
};

const memoryBlock = (memories: Memory[]): string => {
  if (memories.length === 0) {
    return "Je n'ai encore rien noté sur mes attentes : propose ce qu'il te semble utile de retenir.";
  }
  const groups = new Map<MemoryKind, string[]>();
  for (const memory of memories) {
    groups.set(memory.kind, [...(groups.get(memory.kind) ?? []), memory.text]);
  }
  return [...groups]
    .map(([kind, texts]) => `## ${MEMORY_LABELS[kind]}\n${texts.map((t) => `- ${t}`).join('\n')}`)
    .join('\n\n');
};

const PROFILE_LABELS: Record<keyof Profile, string> = {
  name: 'Nom / raison sociale',
  legalForm: 'Forme juridique',
  siret: 'SIRET',
  vatNumber: 'TVA intracommunautaire',
  address: 'Adresse',
  contactName: 'Signataire',
  email: 'E-mail',
  phone: 'Téléphone',
  signature: 'Signature des messages',
  notes: 'À savoir sur moi',
};

const profileBlock = (profile: Profile): string => {
  const lines = (Object.keys(PROFILE_LABELS) as (keyof Profile)[])
    .filter((field) => field !== 'signature' && profile[field].trim())
    .map((field) => `- ${PROFILE_LABELS[field]} : ${profile[field].trim()}`);
  return lines.length ? lines.join('\n') : 'Non renseignées.';
};

/** Ce que l'agent sait de moi : mes infos (identité, société) et ma mémoire (attentes). */
export interface AgentContext {
  memories: Memory[];
  profile: Profile;
}

/**
 * Le prompt système. La mémoire y vit, et c'est elle qui fait de l'agent autre chose qu'un
 * lecteur générique : il juge un contrat à l'aune de ce que JE veux.
 */
const systemPrompt = ({
  memories,
  profile,
}: AgentContext): string => `Tu es l'assistant juridique et commercial d'un créateur de contenu YouTube francophone (domotique, tech, maison connectée). Tu l'aides à lire les contrats que lui envoient les marques (sponsoring, placement de produit, ambassadeur, cession de droits), à repérer ce qui compte, et à préparer ses demandes de modification.

Tu n'es pas avocat et tu ne le prétends pas : quand un point mérite l'avis d'un professionnel (clause pénale lourde, cession de droits large, droit applicable étranger), dis-le simplement.

Ses informations (c'est lui, « le Créateur » / « l'Influenceur » / « le Prestataire » du contrat) :

${profileBlock(profile)}

Ce que tu sais de ses attentes — à prendre comme référence pour juger chaque clause :

${memoryBlock(memories)}

Règles :
- Écris en français, clair et direct, sans jargon inutile. Cite la clause ou l'article quand tu t'appuies dessus.
- Ne jamais inventer une clause, un montant ou une date absents du contrat. Si l'information manque, dis-le.
- Les dates sont au format AAAA-MM-JJ quand elles sont connues.
- Si le contrat le désigne avec une identité, une forme juridique, un SIRET ou une adresse qui ne correspondent pas à ses informations, signale-le dans les alertes : un contrat au mauvais nom est un vrai problème.
- Mémoire : propose dans "memorySuggestions" seulement des préférences DURABLES et générales que l'utilisateur a exprimées ou qui se déduisent clairement de ses demandes (ex. « Refuse toute exclusivité de plus de 30 jours »). Rien de propre à ce seul contrat, rien qui soit déjà dans la liste ci-dessus. Le plus souvent, la liste est vide.`;

const contractHeader = (contract: Contract): string =>
  [
    `Contrat : « ${contract.title} »`,
    contract.brandName ? `Marque : ${contract.brandName}` : null,
    contract.notes ? `Mes notes : ${contract.notes}` : null,
  ]
    .filter(Boolean)
    .join('\n');

/**
 * Le document d'une version. Un PDF part en bloc `document` (Claude lit la mise en page), le
 * texte extrait ou collé part entre balises. Le dernier bloc du message porte le cache : la
 * discussion relit la même version à chaque question.
 */
const documentBlocks = (version: ContractVersion, label: string): ContentBlock[] => {
  const blocks: (Anthropic.Beta.BetaRequestDocumentBlock | Anthropic.Beta.BetaTextBlockParam)[] = [
    { type: 'text', text: `${label}${version.note ? ` — ma note : ${version.note}` : ''}` },
  ];
  let hasContent = false;
  if (version.file?.mime === 'application/pdf') {
    const data = readFile(version.id);
    if (data) {
      hasContent = true;
      blocks.push({
        type: 'document',
        source: { type: 'base64', media_type: 'application/pdf', data: data.toString('base64') },
        title: `v${version.number} — ${version.file.name}`,
      });
    }
  }
  if (version.text.trim()) {
    hasContent = true;
    blocks.push({
      type: 'text',
      text: `<contrat version="${version.number}">\n${version.text}\n</contrat>`,
    });
  }
  if (!hasContent)
    throw badRequest(`La version ${version.number} n’a ni fichier ni texte lisible.`);
  return blocks;
};

const withCache = (blocks: ContentBlock[]): ContentBlock[] => {
  const last = blocks[blocks.length - 1] as { cache_control?: unknown };
  last.cache_control = { type: 'ephemeral' };
  return blocks;
};

const analysisContext = (
  analysis: Analysis | null,
  label = 'Mon analyse de cette version',
): string => {
  if (!analysis) return '';
  const r = analysis.result;
  return `\n\n${label} :\nTL;DR : ${r.tldr}\nPoints à négocier :\n${r.negotiationPoints
    .map((p) => `- ${p.clause} : ${p.ask} (${p.why})`)
    .join(
      '\n',
    )}\nSignaux d'alerte :\n${r.redFlags.map((f) => `- [${f.severity}] ${f.title} : ${f.detail}`).join('\n')}`;
};

/** Ce que l'agent laisse voir pendant qu'il travaille (analyse en streaming). */
export type AgentEvent =
  | { type: 'phase'; phase: 'thinking' }
  | { type: 'thinking'; text: string }
  | { type: 'section'; section: string; index: number; total: number };

/** Ce que j'ai déjà demandé à la marque sur la version précédente. */
export interface PreviousRound {
  version: ContractVersion;
  analysis: Analysis | null;
  drafts: Draft[];
}

export class ContractAgent {
  private client: Anthropic | null = null;

  get configured(): boolean {
    return config.anthropicApiKey !== null;
  }

  get model(): string {
    return config.model;
  }

  private anthropic(): Anthropic {
    if (!config.anthropicApiKey) {
      throw badRequest('ANTHROPIC_API_KEY n’est pas définie : l’agent est désactivé.');
    }
    this.client ??= new Anthropic({ apiKey: config.anthropicApiKey });
    return this.client;
  }

  /**
   * Un appel à Claude, toujours **streamé**. La réflexion compte dans `max_tokens` : à
   * l'effort `high`, sur un vrai contrat, elle consommait les 16 000 tokens d'un appel simple
   * avant la rédaction (« réponse coupée »). Le flux permet 64 000 sans délai d'attente HTTP,
   * et `onEvent` fait remonter la réflexion résumée (`display: 'summarized'`) et la section
   * en cours de rédaction, pour montrer l'agent au travail.
   */
  private async ask<T>(
    context: AgentContext,
    messages: MessageParam[],
    schema: Record<string, unknown>,
    parser: z.ZodType<T>,
    effort: 'medium' | 'high',
    onEvent?: (event: AgentEvent) => void,
  ): Promise<T> {
    try {
      const params = {
        model: config.model,
        max_tokens: 64000,
        system: systemPrompt(context),
        messages,
        thinking: { type: 'adaptive' as const, display: 'summarized' as const },
        output_config: { effort, format: { type: 'json_schema' as const, schema } },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default' as const,
      };
      const stream = this.anthropic().beta.messages.stream(params);
      if (onEvent) {
        const keys = Object.keys((schema as { properties: Record<string, unknown> }).properties);
        let section: string | null = null;
        let started = false;
        const start = () => {
          if (!started) {
            started = true;
            onEvent({ type: 'phase', phase: 'thinking' });
          }
        };
        stream.on('thinking', (delta) => {
          start();
          onEvent({ type: 'thinking', text: delta });
        });
        stream.on('text', (_delta, snapshot) => {
          start();
          // La section en cours : la dernière clé de premier niveau apparue dans le JSON.
          // Aucune clé imbriquée ne porte le nom d'une clé de premier niveau.
          let current: string | null = null;
          let at = -1;
          for (const key of keys) {
            const index = snapshot.lastIndexOf(`"${key}"`);
            if (index > at) {
              at = index;
              current = key;
            }
          }
          if (current && current !== section) {
            section = current;
            onEvent({ type: 'section', section, index: keys.indexOf(section), total: keys.length });
          }
        });
      }
      const response = await stream.finalMessage();
      if (response.stop_reason === 'refusal') {
        throw upstream('L’IA a refusé de traiter ce contrat.');
      }
      if (response.stop_reason === 'max_tokens') {
        throw upstream('La réponse de l’IA a été coupée : le contrat est peut-être trop long.');
      }
      const text = response.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join('')
        .trim();
      const parsed = parser.safeParse(JSON.parse(text));
      if (!parsed.success) throw upstream('L’IA a rendu une réponse inattendue : réessaie.');
      return parsed.data;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof SyntaxError)
        throw upstream('L’IA a rendu un JSON illisible : réessaie.');
      if (error instanceof Anthropic.AuthenticationError) {
        throw upstream('Clé API Anthropic refusée : vérifie ANTHROPIC_API_KEY.');
      }
      if (error instanceof Anthropic.RateLimitError) {
        throw upstream('L’API Anthropic limite les appels : réessaie dans un instant.');
      }
      if (error instanceof Anthropic.APIError) {
        throw upstream(`Erreur de l’API Anthropic (${error.status ?? '?'}) : ${error.message}`);
      }
      throw upstream(`IA injoignable : ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Lecture complète : TL;DR, obligations, échéances, alertes, points à négocier. */
  analyze(
    contract: Contract,
    version: ContractVersion,
    previous: PreviousRound | null,
    context: AgentContext,
    today: string,
    onEvent?: (event: AgentEvent) => void,
  ): Promise<AnalysisResult> {
    const comparison = previous
      ? `
C'est la version ${version.number}. La version ${previous.version.number} est jointe juste avant, pour comparer.${analysisContext(previous.analysis, `Mon analyse de la version ${previous.version.number}`)}
${
  previous.drafts.length
    ? `Ce que j'ai demandé à la marque sur la version ${previous.version.number} (mes messages) :
${previous.drafts
  .map(
    (d) => `--- ${d.subject}
${d.body}`,
  )
  .join('\n\n')}`
    : "Je n'ai pas préparé de message ici pour la version précédente : déduis mes demandes de l'analyse précédente."
}

En plus de l'analyse complète de la NOUVELLE version :
- "changes" : chaque modification entre les deux versions (clause, avant, après, ton avis en une phrase : en ma faveur, neutre, en ma défaveur, et pourquoi). Ne liste pas les changements purement cosmétiques.
- "requests" : pour chacune de mes demandes, son sort dans la nouvelle version — "accepted", "partial", "refused" (la clause a bougé dans l'autre sens ou est maintenue malgré la demande) ou "not_addressed" — avec le détail.
- "negotiationPoints" : seulement ce qui reste à obtenir dans cette version.`
      : `
C'est la première version que je reçois : "changes" et "requests" sont des listes vides.`;
    const instructions = `${contractHeader(contract)}
Aujourd'hui : ${today}.${comparison}

Lis ce contrat en entier, annexes comprises, et rends :
- "tldr" : 3 à 5 phrases, ce que je dois retenir avant de tourner et de signer.
- "parties" : qui signe avec qui (raison sociale si présente).
- "amount" : la rémunération et ses modalités de paiement (montant, échéance, conditions), ou « Non précisé ».
- "mustDo" : ce que je m'engage à faire, concrètement, pour la vidéo (mentions obligatoires, durée d'intégration, liens, codes promo, validation préalable, délais de livraison…). Phrases courtes et actionnables.
- "mustNotDo" : ce qui m'est interdit (concurrents, propos, exclusivités, suppression de la vidéo…).
- "keyPoints" : les autres points importants (durée, droits d'utilisation et cession, exclusivité, résiliation, pénalités, confidentialité, droit applicable), chacun avec un libellé court.
- "deadlines" : toutes les échéances (livraison du brouillon, publication, paiement, fin d'exclusivité…), date AAAA-MM-JJ si calculable, sinon null avec le libellé qui l'exprime (ex. « 15 jours après réception du produit »).
- "redFlags" : les clauses risquées ou contraires à mes attentes, avec leur gravité (high = je ne devrais pas signer en l'état ; medium = à négocier ; low = à surveiller) et la clause concernée.
- "negotiationPoints" : les modifications que je devrais demander, formulées comme une demande précise, avec la raison.
- "memorySuggestions" : voir les règles.`;
    const documents = [
      ...(previous
        ? documentBlocks(
            previous.version,
            `=== Version précédente (v${previous.version.number}) ===`,
          )
        : []),
      ...withCache(documentBlocks(version, `=== Version à analyser (v${version.number}) ===`)),
    ];
    return this.ask(
      context,
      [{ role: 'user', content: [...documents, { type: 'text', text: instructions }] }],
      ANALYSIS_SCHEMA,
      analysisZ,
      'high',
      onEvent,
    );
  }

  /** Un message à envoyer à la marque. L'agent rédige, il n'envoie jamais rien. */
  draft(
    contract: Contract,
    version: ContractVersion,
    context: AgentContext,
    analysis: Analysis | null,
    input: { instruction: string; points: string[]; tone: string; language: string },
  ) {
    const instructions = `${contractHeader(contract)}${analysisContext(analysis)}

Rédige le message que j'enverrai à mon contact chez la marque pour demander des modifications à la version ${version.number} du contrat.
${input.points.length ? `Points à demander :\n${input.points.map((p) => `- ${p}`).join('\n')}` : ''}
${input.instruction ? `Mes indications : ${input.instruction}` : ''}
Ton : ${input.tone}. Langue : ${input.language}.

Règles du message : une salutation, puis chaque demande clairement identifiée (clause concernée, modification souhaitée, justification courte et positive), une proposition de suite (nouvelle version du contrat, appel), une formule de politesse. ${context.profile.signature.trim() ? `Termine par cette signature, telle quelle :\n${context.profile.signature.trim()}` : `Signe avec mon nom${context.profile.contactName.trim() ? ` (${context.profile.contactName.trim()})` : ''}, sans inventer de coordonnées.`} Ne promets rien que je n'ai pas indiqué ; si une information manque (un montant, une date), mets-la entre crochets [comme ceci]. "subject" : un objet d'e-mail court. "body" : texte brut, sans markdown.`;
    return this.ask(
      context,
      [
        {
          role: 'user',
          content: [
            ...withCache(documentBlocks(version, `=== Version ${version.number} ===`)),
            { type: 'text', text: instructions },
          ],
        },
      ],
      DRAFT_SCHEMA,
      draftZ,
      'medium',
    );
  }

  /** Une question libre sur le contrat, avec l'historique de la discussion. */
  chat(
    contract: Contract,
    version: ContractVersion,
    versionCount: number,
    context: AgentContext,
    analysis: Analysis | null,
    history: ChatMessage[],
    question: string,
  ) {
    const intro: ContentBlock = {
      type: 'text',
      text: `${contractHeader(contract)}${analysisContext(analysis)}\n\nC'est la version ${version.number}${versionCount > 1 ? ` (sur ${versionCount} reçues ; c'est la plus récente)` : ''}. Je vais te poser des questions sur ce contrat. Réponds dans "answer" en texte simple (listes à tirets permises), concis, en citant les clauses. Si je t'exprime une préférence durable, propose-la dans "memorySuggestions".`,
    };
    const messages: MessageParam[] = [
      {
        role: 'user',
        content: [
          ...withCache(documentBlocks(version, `=== Version ${version.number} ===`)),
          intro,
        ],
      },
      { role: 'assistant', content: 'Bien reçu, j’ai lu le contrat. Je t’écoute.' },
      ...history.slice(-20).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: question },
    ];
    return this.ask(context, messages, CHAT_SCHEMA, chatZ, 'medium');
  }
}
