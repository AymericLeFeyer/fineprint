import type {
  Analysis,
  ChatMessage,
  ContractStatus,
  ContractVersion,
  ContractView,
  Draft,
  Memory,
  MemoryKind,
  MemoryStatus,
  Profile,
  ProfileView,
  StudioSponsorship,
} from './types.ts';

/** Le seul endroit qui parle HTTP. */
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(`/api${path}`, init);
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, body?.error ?? `Erreur ${response.status}`);
  }
  return body as T;
};

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const localToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export interface ContractPayload {
  title?: string;
  brandName?: string;
  status?: ContractStatus;
  amount?: number | null;
  signedAt?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string;
}

/** Ce que l'agent laisse voir pendant une analyse. */
export type AgentEvent =
  | { type: 'phase'; phase: 'reading' | 'thinking' }
  | { type: 'thinking'; text: string }
  | { type: 'section'; section: string; index: number; total: number };

type StreamEvent =
  | AgentEvent
  | { type: 'done'; analysis: Analysis; suggested: Memory[] }
  | { type: 'error'; message: string };

export interface Status {
  agentConfigured: boolean;
  model: string;
  studioUrl: string;
  studioKeyConfigured: boolean;
  archiveConfigured: boolean;
}

export const api = {
  status: () => request<Status>('/status'),

  contracts: () => request<ContractView[]>('/contracts'),
  contract: (id: string) => request<ContractView>(`/contracts/${id}`),
  createContract: (payload: ContractPayload) =>
    request<ContractView>('/contracts', json('POST', payload)),
  updateContract: (id: string, payload: ContractPayload) =>
    request<ContractView>(`/contracts/${id}`, json('PATCH', payload)),
  deleteContract: (id: string) => request<void>(`/contracts/${id}`, { method: 'DELETE' }),
  /** Une nouvelle version : un fichier, ou un texte collé. `store` la stocke d'office. */
  addVersion: (
    id: string,
    input: { file: File | null; text: string; note: string; store: boolean },
  ) =>
    request<{ contract: ContractView; version: ContractVersion }>(`/contracts/${id}/versions`, {
      method: 'POST',
      headers: {
        'Content-Type': input.file ? input.file.type || 'application/octet-stream' : 'text/plain',
        'X-File-Name': encodeURIComponent(input.file ? input.file.name : 'texte.txt'),
        'X-Version-Note': encodeURIComponent(input.note),
        ...(input.file ? {} : { 'X-Pasted': '1' }),
        ...(input.store ? { 'X-Store': '1' } : {}),
      },
      body: input.file ?? input.text,
    }),
  versionFileUrl: (id: string, versionId: string) =>
    `/api/contracts/${id}/versions/${versionId}/file`,
  updateVersionNote: (id: string, versionId: string, note: string) =>
    request<ContractView>(`/contracts/${id}/versions/${versionId}`, json('PATCH', { note })),
  storeVersion: (id: string, versionId: string) =>
    request<ContractView>(`/contracts/${id}/versions/${versionId}/store`, { method: 'POST' }),
  unstoreVersion: (id: string, versionId: string) =>
    request<ContractView>(`/contracts/${id}/versions/${versionId}/store`, { method: 'DELETE' }),
  deleteVersion: (id: string, versionId: string) =>
    request<ContractView>(`/contracts/${id}/versions/${versionId}`, { method: 'DELETE' }),

  /** La dernière analyse de chaque version. */
  analyses: (id: string) => request<Analysis[]>(`/contracts/${id}/analyses`),
  /**
   * Analyse en flux (SSE sur un POST, d'où fetch et non EventSource) : `onEvent` reçoit la
   * phase, la réflexion résumée et la section en cours ; la promesse rend le résultat.
   */
  analyze: async (
    id: string,
    versionId: string,
    onEvent: (event: AgentEvent) => void,
  ): Promise<{ analysis: Analysis; suggested: Memory[] }> => {
    const response = await fetch(
      `/api/contracts/${id}/versions/${versionId}/analysis?today=${localToday()}`,
      { method: 'POST', headers: { Accept: 'text/event-stream' } },
    );
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, body?.error ?? `Erreur ${response.status}`);
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() ?? '';
      for (const chunk of chunks) {
        const data = chunk
          .split('\n')
          .filter((line) => line.startsWith('data: '))
          .map((line) => line.slice(6))
          .join('\n');
        if (!data) continue;
        const event = JSON.parse(data) as StreamEvent;
        if (event.type === 'done') return { analysis: event.analysis, suggested: event.suggested };
        if (event.type === 'error') throw new ApiError(502, event.message);
        onEvent(event);
      }
    }
    throw new ApiError(502, 'La connexion a été coupée avant la fin de l’analyse.');
  },

  drafts: (id: string) => request<Draft[]>(`/contracts/${id}/drafts`),
  createDraft: (
    id: string,
    payload: {
      versionId: string;
      instruction: string;
      points: string[];
      tone: string;
      language: string;
    },
  ) =>
    request<{ draft: Draft; suggested: Memory[] }>(
      `/contracts/${id}/drafts`,
      json('POST', payload),
    ),
  deleteDraft: (id: string, draftId: string) =>
    request<void>(`/contracts/${id}/drafts/${draftId}`, { method: 'DELETE' }),

  chat: (id: string) => request<ChatMessage[]>(`/contracts/${id}/chat`),
  sendChat: (id: string, message: string) =>
    request<{ messages: ChatMessage[]; suggested: Memory[] }>(
      `/contracts/${id}/chat`,
      json('POST', { message }),
    ),
  clearChat: (id: string) => request<void>(`/contracts/${id}/chat`, { method: 'DELETE' }),

  memories: (status?: MemoryStatus) =>
    request<Memory[]>(`/memories${status ? `?status=${status}` : ''}`),
  createMemory: (payload: { kind: MemoryKind; text: string }) =>
    request<Memory>('/memories', json('POST', payload)),
  updateMemory: (
    id: string,
    payload: { kind?: MemoryKind; text?: string; status?: MemoryStatus },
  ) => request<Memory>(`/memories/${id}`, json('PATCH', payload)),
  deleteMemory: (id: string) => request<void>(`/memories/${id}`, { method: 'DELETE' }),

  profile: (fresh = false) => request<ProfileView>(`/profile${fresh ? '?fresh=1' : ''}`),
  updateProfile: (payload: Partial<Profile>) =>
    request<ProfileView>('/profile', json('PATCH', payload)),

  studioSponsorships: () => request<StudioSponsorship[]>('/studio/sponsorships'),
  linkSponsorship: (id: string, s: StudioSponsorship) =>
    request<ContractView>(
      `/contracts/${id}/sponsorships/${s.id}`,
      json('PUT', { label: s.label, brandName: s.brandName, productionTitle: s.productionTitle }),
    ),
  unlinkSponsorship: (id: string, sponsorshipId: string) =>
    request<ContractView>(`/contracts/${id}/sponsorships/${sponsorshipId}`, { method: 'DELETE' }),
};
