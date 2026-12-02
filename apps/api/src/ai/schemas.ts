import { z } from 'zod';
import { MEMORY_KINDS } from '../domain.ts';

/**
 * Les réponses de l'agent sont contraintes par JSON Schema (sorties structurées), puis
 * revalidées par zod : le schéma garantit la forme, zod garantit qu'on ne pose rien de
 * bancal en base si un jour l'API se relâche.
 */

const memorySuggestion = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'text'],
  properties: {
    kind: { type: 'string', enum: MEMORY_KINDS },
    text: { type: 'string' },
  },
} as const;

const stringList = { type: 'array', items: { type: 'string' } } as const;

export const ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'tldr',
    'parties',
    'amount',
    'mustDo',
    'mustNotDo',
    'keyPoints',
    'deadlines',
    'redFlags',
    'negotiationPoints',
    'changes',
    'requests',
    'memorySuggestions',
  ],
  properties: {
    tldr: { type: 'string' },
    parties: { type: 'string' },
    amount: { type: 'string' },
    mustDo: stringList,
    mustNotDo: stringList,
    keyPoints: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'detail'],
        properties: { label: { type: 'string' }, detail: { type: 'string' } },
      },
    },
    deadlines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'label'],
        properties: {
          date: { type: ['string', 'null'] },
          label: { type: 'string' },
        },
      },
    },
    redFlags: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'title', 'detail', 'clause'],
        properties: {
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          title: { type: 'string' },
          detail: { type: 'string' },
          clause: { type: 'string' },
        },
      },
    },
    negotiationPoints: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clause', 'ask', 'why'],
        properties: {
          clause: { type: 'string' },
          ask: { type: 'string' },
          why: { type: 'string' },
        },
      },
    },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clause', 'before', 'after', 'assessment'],
        properties: {
          clause: { type: 'string' },
          before: { type: 'string' },
          after: { type: 'string' },
          assessment: { type: 'string' },
        },
      },
    },
    requests: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['request', 'status', 'detail'],
        properties: {
          request: { type: 'string' },
          status: { type: 'string', enum: ['accepted', 'partial', 'refused', 'not_addressed'] },
          detail: { type: 'string' },
        },
      },
    },
    memorySuggestions: { type: 'array', items: memorySuggestion },
  },
} as const;

const memorySuggestionZ = z.object({ kind: z.enum(MEMORY_KINDS), text: z.string() });

export const analysisZ = z.object({
  tldr: z.string(),
  parties: z.string(),
  amount: z.string(),
  mustDo: z.array(z.string()),
  mustNotDo: z.array(z.string()),
  keyPoints: z.array(z.object({ label: z.string(), detail: z.string() })),
  deadlines: z.array(
    z.object({
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .nullable()
        .catch(null),
      label: z.string(),
    }),
  ),
  redFlags: z.array(
    z.object({
      severity: z.enum(['high', 'medium', 'low']),
      title: z.string(),
      detail: z.string(),
      clause: z.string(),
    }),
  ),
  negotiationPoints: z.array(z.object({ clause: z.string(), ask: z.string(), why: z.string() })),
  changes: z.array(
    z.object({ clause: z.string(), before: z.string(), after: z.string(), assessment: z.string() }),
  ),
  requests: z.array(
    z.object({
      request: z.string(),
      status: z.enum(['accepted', 'partial', 'refused', 'not_addressed']),
      detail: z.string(),
    }),
  ),
  memorySuggestions: z.array(memorySuggestionZ),
});

export const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['subject', 'body', 'memorySuggestions'],
  properties: {
    subject: { type: 'string' },
    body: { type: 'string' },
    memorySuggestions: { type: 'array', items: memorySuggestion },
  },
} as const;

export const draftZ = z.object({
  subject: z.string(),
  body: z.string().min(1),
  memorySuggestions: z.array(memorySuggestionZ),
});

export const CHAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'memorySuggestions'],
  properties: {
    answer: { type: 'string' },
    memorySuggestions: { type: 'array', items: memorySuggestion },
  },
} as const;

export const chatZ = z.object({
  answer: z.string().min(1),
  memorySuggestions: z.array(memorySuggestionZ),
});
