import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  FileText,
  GitCommitVertical,
  HardDrive,
  Link2,
  MessageSquare,
  PenLine,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Unlink,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AnalysisProgress, newRun, type AnalysisRun } from '../components/AnalysisProgress.tsx';
import { AnalysisView, ChangesList, RequestsList } from '../components/AnalysisView.tsx';
import { VersionUploader, type VersionInput } from '../components/VersionUploader.tsx';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Empty,
  ErrorText,
  Input,
  Label,
  Select,
  Textarea,
  cn,
} from '../components/ui.tsx';
import { api, type ContractPayload } from '../lib/api.ts';
import { STATUS_LABELS, STATUS_TONES, formatDate, formatEuros } from '../lib/labels.ts';
import {
  CONTRACT_STATUSES,
  type Analysis,
  type ContractStatus,
  type ContractVersion,
  type ContractView,
} from '../lib/types.ts';
import { SuggestedMemories } from './MemoryPage.tsx';

type Tab = 'fil' | 'resume' | 'negocier' | 'discussion' | 'infos';

const TABS: { id: Tab; label: string; icon: typeof FileText }[] = [
  { id: 'fil', label: 'Versions', icon: GitCommitVertical },
  { id: 'resume', label: 'Analyse', icon: Sparkles },
  { id: 'negocier', label: 'Négocier', icon: PenLine },
  { id: 'discussion', label: 'Discussion', icon: MessageSquare },
  { id: 'infos', label: 'Infos & sponsos', icon: Link2 },
];

/** Après un appel à l'agent : il a pu proposer des souvenirs. */
const useInvalidateAgent = (id: string) => {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['memories'] }),
      queryClient.invalidateQueries({ queryKey: ['contracts'] }),
      queryClient.invalidateQueries({ queryKey: ['contract', id] }),
      queryClient.invalidateQueries({ queryKey: ['analyses', id] }),
    ]);
};

const useAnalyses = (id: string) =>
  useQuery({ queryKey: ['analyses', id], queryFn: () => api.analyses(id) });

const byVersion = (analyses: Analysis[] | undefined) =>
  new Map((analyses ?? []).map((a) => [a.versionId, a]));

/**
 * L'analyse d'une version prend une à deux minutes : elle vit au niveau de la page pour
 * survivre à un changement d'onglet, et chaque carte de version lit son propre état.
 */
const useAnalyzer = (contractId: string) => {
  const invalidate = useInvalidateAgent(contractId);
  const [runs, setRuns] = useState<Map<string, AnalysisRun>>(new Map());
  const [errors, setErrors] = useState<Map<string, string>>(new Map());
  const update = (versionId: string, change: (run: AnalysisRun) => AnalysisRun) =>
    setRuns((prev) => {
      const run = prev.get(versionId);
      return run ? new Map(prev).set(versionId, change(run)) : prev;
    });
  const run = async (versionId: string) => {
    setRuns((prev) => new Map(prev).set(versionId, newRun()));
    setErrors((prev) => {
      const next = new Map(prev);
      next.delete(versionId);
      return next;
    });
    try {
      await api.analyze(contractId, versionId, (event) => {
        if (event.type === 'phase') update(versionId, (r) => ({ ...r, phase: event.phase }));
        if (event.type === 'thinking') {
          update(versionId, (r) => ({
            ...r,
            phase: r.phase === 'reading' ? 'thinking' : r.phase,
            thinking: r.thinking + event.text,
          }));
        }
        if (event.type === 'section') {
          update(versionId, (r) => ({
            ...r,
            phase: 'writing',
            section: event.section,
            sectionIndex: event.index,
            sectionTotal: event.total,
          }));
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setErrors((prev) => new Map(prev).set(versionId, message));
    } finally {
      setRuns((prev) => {
        const next = new Map(prev);
        next.delete(versionId);
        return next;
      });
      await invalidate();
    }
  };
  return { run, runs, errors, pending: new Set(runs.keys()) };
};

type Analyzer = ReturnType<typeof useAnalyzer>;

const VersionSelect = ({
  contract,
  value,
  onChange,
}: {
  contract: ContractView;
  value: string;
  onChange: (id: string) => void;
}) => (
  <Select value={value} onChange={(e) => onChange(e.target.value)} className="max-w-xs">
    {contract.versions.map((v) => (
      <option key={v.id} value={v.id}>
        v{v.number} · {formatDate(v.createdAt)}
        {v.id === contract.referenceVersionId ? ' · référence' : ''}
        {v.analyzedAt ? '' : ' · pas analysée'}
      </option>
    ))}
  </Select>
);

// ── Versions (le fil) ─────────────────────────────────────────────────────────

const VersionCard = ({
  contract,
  version,
  analysis,
  analyzer,
  draftsCount,
  agentConfigured,
  archiveConfigured,
  onOpenAnalysis,
}: {
  contract: ContractView;
  version: ContractVersion;
  analysis: Analysis | undefined;
  analyzer: Analyzer;
  draftsCount: number;
  agentConfigured: boolean;
  archiveConfigured: boolean;
  onOpenAnalysis: () => void;
}) => {
  const queryClient = useQueryClient();
  const refresh = (view: ContractView) => {
    queryClient.setQueryData(['contract', contract.id], view);
    return queryClient.invalidateQueries({ queryKey: ['contracts'] });
  };
  const storeIt = useMutation({
    mutationFn: () => api.storeVersion(contract.id, version.id),
    onSuccess: refresh,
  });
  const unstore = useMutation({
    mutationFn: () => api.unstoreVersion(contract.id, version.id),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteVersion(contract.id, version.id),
    onSuccess: async (view) => {
      await refresh(view);
      await queryClient.invalidateQueries({ queryKey: ['analyses', contract.id] });
    },
  });
  const [showText, setShowText] = useState(false);
  const isReference = version.id === contract.referenceVersionId;
  const analyzing = analyzer.pending.has(version.id);
  const result = analysis?.result;
  const refused =
    result?.requests.filter((r) => r.status === 'refused' || r.status === 'not_addressed').length ??
    0;

  return (
    <Card className={cn(isReference && 'border-accent/50')}>
      <div className="flex flex-wrap items-start gap-2">
        <span className="rounded-md bg-ink px-2 py-0.5 text-sm font-semibold text-paper">
          v{version.number}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Reçue le {formatDate(version.createdAt)}</span>
            {isReference ? (
              <Badge className="bg-accent/15 text-accent">Référence</Badge>
            ) : version.storedAt ? (
              <Badge className="bg-subtle">Stockée</Badge>
            ) : null}
            {analysis ? (
              <Badge className="bg-subtle">
                <Sparkles className="size-3" /> Analysée le {formatDate(analysis.createdAt)}
              </Badge>
            ) : null}
            {draftsCount ? (
              <Badge className="bg-subtle">
                <PenLine className="size-3" /> {draftsCount} message{draftsCount > 1 ? 's' : ''}
              </Badge>
            ) : null}
          </div>
          {version.note ? <p className="mt-1 text-sm">{version.note}</p> : null}
          <div className="mt-1 text-sm">
            {version.file ? (
              <a
                href={api.versionFileUrl(contract.id, version.id)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-accent hover:underline"
              >
                <FileText className="size-3.5" /> {version.file.name}
                <ExternalLink className="size-3" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setShowText(!showText)}
                className="inline-flex items-center gap-1 text-accent hover:underline"
              >
                <FileText className="size-3.5" /> Texte collé
                <ChevronDown className={cn('size-3 transition', showText && 'rotate-180')} />
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button
            variant={analysis ? 'ghost' : 'primary'}
            loading={analyzing}
            disabled={!agentConfigured}
            onClick={() => analyzer.run(version.id)}
          >
            {analysis ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />}
            {analyzing ? 'Lecture…' : analysis ? 'Réanalyser' : 'Analyser'}
          </Button>
          {isReference || version.storedAt ? (
            <Button
              variant="ghost"
              title="Ne plus en faire la référence (la copie NAS reste)"
              loading={unstore.isPending}
              onClick={() => unstore.mutate()}
            >
              <ArchiveRestore className="size-4" />
            </Button>
          ) : (
            <Button loading={storeIt.isPending} onClick={() => storeIt.mutate()}>
              <Archive className="size-4" /> Stocker
            </Button>
          )}
          <Button
            variant="danger"
            title="Supprimer cette version"
            loading={remove.isPending}
            onClick={() => {
              if (confirm(`Supprimer la v${version.number}, son fichier, son analyse ?`))
                remove.mutate();
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      {showText ? (
        <pre className="mt-3 max-h-80 overflow-auto rounded-lg bg-subtle p-3 font-mono text-xs whitespace-pre-wrap">
          {version.text}
        </pre>
      ) : null}

      {version.storedAt && archiveConfigured ? (
        <p className="mt-2 flex items-center gap-1.5 text-xs">
          <HardDrive className="size-3.5 text-muted" />
          {version.archive.error ? (
            <>
              <span className="text-danger">Copie NAS impossible : {version.archive.error}</span>
              <button
                type="button"
                className="text-accent hover:underline"
                onClick={() => storeIt.mutate()}
              >
                Réessayer
              </button>
            </>
          ) : version.archive.path ? (
            <span className="truncate text-muted" title={version.archive.path}>
              {version.archive.path.replace(/^\/archive\/?/, 'Contrats/')}
            </span>
          ) : null}
        </p>
      ) : null}

      {analyzer.runs.get(version.id) ? (
        <div className="mt-3">
          <AnalysisProgress run={analyzer.runs.get(version.id)!} />
        </div>
      ) : null}
      <ErrorText error={analyzer.errors.get(version.id) ?? storeIt.error ?? remove.error} />

      {result ? (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <p className="text-sm">{result.tldr}</p>
          {result.requests.length ? (
            <details open={refused > 0}>
              <summary className="cursor-pointer text-sm font-medium">
                Mes demandes : {result.requests.filter((r) => r.status === 'accepted').length}/
                {result.requests.length} acceptées
              </summary>
              <div className="mt-2">
                <RequestsList requests={result.requests} />
              </div>
            </details>
          ) : null}
          {result.changes.length ? (
            <details>
              <summary className="cursor-pointer text-sm font-medium">
                {result.changes.length} changement{result.changes.length > 1 ? 's' : ''} depuis la v
                {version.number - 1}
              </summary>
              <div className="mt-2">
                <ChangesList changes={result.changes} />
              </div>
            </details>
          ) : null}
          <button
            type="button"
            onClick={onOpenAnalysis}
            className="text-sm text-accent hover:underline"
          >
            Voir l’analyse complète →
          </button>
        </div>
      ) : null}
    </Card>
  );
};

const ThreadTab = ({
  contract,
  analyzer,
  onOpenAnalysis,
}: {
  contract: ContractView;
  analyzer: Analyzer;
  onOpenAnalysis: (versionId: string) => void;
}) => {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['status'], queryFn: api.status, staleTime: Infinity });
  const analyses = byVersion(useAnalyses(contract.id).data);
  const drafts = useQuery({
    queryKey: ['drafts', contract.id],
    queryFn: () => api.drafts(contract.id),
  });
  const [adding, setAdding] = useState(contract.versions.length === 0);
  const [pending, setPending] = useState<'store' | 'analyze' | null>(null);
  const [error, setError] = useState<unknown>(null);

  const add = async (input: VersionInput, action: 'store' | 'analyze') => {
    setPending(action);
    setError(null);
    try {
      const { contract: view, version } = await api.addVersion(contract.id, {
        ...input,
        store: action === 'store',
      });
      queryClient.setQueryData(['contract', contract.id], view);
      await queryClient.invalidateQueries({ queryKey: ['contracts'] });
      setAdding(false);
      if (action === 'analyze') void analyzer.run(version.id);
    } catch (e) {
      setError(e);
    } finally {
      setPending(null);
    }
  };

  const next = contract.versions.length + 1;
  return (
    <div className="space-y-3">
      <SuggestedMemories />
      {adding ? (
        <Card>
          <CardTitle
            action={
              contract.versions.length ? (
                <Button variant="ghost" onClick={() => setAdding(false)}>
                  Annuler
                </Button>
              ) : null
            }
          >
            {contract.versions.length ? `Nouvelle version (v${next})` : 'Le document du contrat'}
          </CardTitle>
          <VersionUploader
            pending={pending}
            canAnalyze={status.data?.agentConfigured ?? false}
            notePlaceholder={
              contract.versions.length
                ? `v${next} après mes demandes sur l’exclusivité…`
                : 'Première version reçue de la marque…'
            }
            onStore={(input) => void add(input, 'store')}
            onAnalyze={(input) => void add(input, 'analyze')}
          />
          {next > 1 ? (
            <p className="mt-2 text-xs text-muted">
              Analysée, la v{next} est comparée à la v{next - 1} : l’agent dit ce qui a changé et ce
              que sont devenues tes demandes.
            </p>
          ) : null}
          <ErrorText error={error} />
        </Card>
      ) : (
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> Nouvelle version
        </Button>
      )}

      {contract.versions.map((version) => (
        <VersionCard
          key={version.id}
          contract={contract}
          version={version}
          analysis={analyses.get(version.id)}
          analyzer={analyzer}
          draftsCount={drafts.data?.filter((d) => d.versionId === version.id).length ?? 0}
          agentConfigured={status.data?.agentConfigured ?? false}
          archiveConfigured={status.data?.archiveConfigured ?? false}
          onOpenAnalysis={() => onOpenAnalysis(version.id)}
        />
      ))}
    </div>
  );
};

// ── Analyse ───────────────────────────────────────────────────────────────────

const SummaryTab = ({
  contract,
  analyzer,
  versionId,
  onVersion,
}: {
  contract: ContractView;
  analyzer: Analyzer;
  versionId: string;
  onVersion: (id: string) => void;
}) => {
  const analyses = byVersion(useAnalyses(contract.id).data);
  const status = useQuery({ queryKey: ['status'], queryFn: api.status, staleTime: Infinity });
  if (contract.versions.length === 0) {
    return <Empty>Ajoute d’abord le document dans l’onglet Versions.</Empty>;
  }
  const version = contract.versions.find((v) => v.id === versionId) ?? contract.versions[0]!;
  const analysis = analyses.get(version.id);
  const analyzing = analyzer.pending.has(version.id);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <VersionSelect contract={contract} value={version.id} onChange={onVersion} />
        <Button
          variant={analysis ? 'secondary' : 'primary'}
          onClick={() => analyzer.run(version.id)}
          loading={analyzing}
          disabled={!status.data?.agentConfigured}
        >
          {analysis ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />}
          {analyzing
            ? 'Lecture en cours…'
            : analysis
              ? 'Réanalyser'
              : `Analyser la v${version.number}`}
        </Button>
      </div>
      <ErrorText error={analyzer.errors.get(version.id)} />
      {analyzer.runs.get(version.id) ? (
        <AnalysisProgress run={analyzer.runs.get(version.id)!} />
      ) : null}
      <SuggestedMemories />
      {analysis ? (
        <>
          <p className="text-xs text-muted">
            v{version.number} analysée le {formatDate(analysis.createdAt)} ({analysis.model})
          </p>
          <AnalysisView result={analysis.result} />
        </>
      ) : analyzing ? null : (
        <Empty>La v{version.number} n’a pas encore été analysée.</Empty>
      )}
    </div>
  );
};

// ── Négocier ──────────────────────────────────────────────────────────────────

const CopyButton = ({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="size-4 text-ok" /> : <Copy className="size-4" />}
      {copied ? 'Copié' : 'Copier'}
    </Button>
  );
};

const NegotiateTab = ({
  contract,
  versionId,
  onVersion,
}: {
  contract: ContractView;
  versionId: string;
  onVersion: (id: string) => void;
}) => {
  const analyses = byVersion(useAnalyses(contract.id).data);
  const drafts = useQuery({
    queryKey: ['drafts', contract.id],
    queryFn: () => api.drafts(contract.id),
  });
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAgent(contract.id);
  const version = contract.versions.find((v) => v.id === versionId) ?? contract.versions[0];
  const points = (version && analyses.get(version.id)?.result.negotiationPoints) || [];
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [instruction, setInstruction] = useState('');
  const [tone, setTone] = useState('cordial et professionnel');
  const [language, setLanguage] = useState('français');

  const create = useMutation({
    mutationFn: () =>
      api.createDraft(contract.id, {
        versionId: version!.id,
        instruction,
        tone,
        language,
        points: [...selected].map((i) => `${points[i]!.clause} : ${points[i]!.ask}`),
      }),
    onSuccess: async () => {
      setInstruction('');
      setSelected(new Set());
      await queryClient.invalidateQueries({ queryKey: ['drafts', contract.id] });
      await invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (draftId: string) => api.deleteDraft(contract.id, draftId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['drafts', contract.id] }),
  });

  if (!version) return <Empty>Ajoute d’abord le document dans l’onglet Versions.</Empty>;
  const numberOf = new Map(contract.versions.map((v) => [v.id, v.number]));

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className="self-start">
        <CardTitle>Préparer un message</CardTitle>
        <p className="mb-3 text-xs text-muted">
          L’agent rédige, tu relis, tu envoies toi-même. Rien ne part d’ici. Le message reste
          rattaché à la version : à la suivante, l’agent vérifiera ce qu’il en est advenu.
        </p>
        <label className="mb-3 block">
          <Label>En réponse à</Label>
          <VersionSelect
            contract={contract}
            value={version.id}
            onChange={(id) => {
              setSelected(new Set());
              onVersion(id);
            }}
          />
        </label>
        {points.length ? (
          <div className="mb-3 space-y-1.5">
            <Label>Points tirés de l’analyse de la v{version.number}</Label>
            {points.map((p, index) => (
              <label key={index} className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.has(index)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (next.has(index)) next.delete(index);
                    else next.add(index);
                    setSelected(next);
                  }}
                />
                <span>
                  <span className="font-medium">{p.clause}</span> — {p.ask}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className="mb-3 text-sm text-muted">
            Analyse la v{version.number} pour obtenir des points à cocher, ou décris ta demande.
          </p>
        )}
        <label className="block">
          <Label>Tes indications</Label>
          <Textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="Je veux ramener l’exclusivité à 15 jours et être payé à 30 jours. Reste souple sur le reste."
          />
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label>
            <Label>Ton</Label>
            <Select value={tone} onChange={(e) => setTone(e.target.value)}>
              <option>cordial et professionnel</option>
              <option>chaleureux et détendu</option>
              <option>ferme mais courtois</option>
            </Select>
          </label>
          <label>
            <Label>Langue</Label>
            <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
              <option>français</option>
              <option>anglais</option>
            </Select>
          </label>
        </div>
        <ErrorText error={create.error} />
        <Button
          variant="primary"
          className="mt-3 w-full"
          loading={create.isPending}
          disabled={!instruction.trim() && selected.size === 0}
          onClick={() => create.mutate()}
        >
          <PenLine className="size-4" /> Rédiger le message
        </Button>
      </Card>

      <div className="space-y-3">
        <SuggestedMemories />
        {drafts.data?.length === 0 ? <Empty>Aucun message préparé.</Empty> : null}
        {drafts.data?.map((draft) => (
          <Card key={draft.id}>
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-muted">
                  {formatDate(draft.createdAt)}
                  {draft.versionId && numberOf.has(draft.versionId)
                    ? ` · en réponse à la v${numberOf.get(draft.versionId)}`
                    : ''}
                </p>
                <h3 className="font-medium">{draft.subject}</h3>
              </div>
              <div className="flex shrink-0">
                <CopyButton text={`${draft.subject}\n\n${draft.body}`} />
                <Button variant="danger" onClick={() => remove.mutate(draft.id)} title="Supprimer">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
            <pre className="font-sans text-sm whitespace-pre-wrap">{draft.body}</pre>
            {draft.instruction ? (
              <details className="mt-2 text-xs text-muted">
                <summary className="cursor-pointer">Demande</summary>
                <pre className="mt-1 font-sans whitespace-pre-wrap">{draft.instruction}</pre>
              </details>
            ) : null}
          </Card>
        ))}
      </div>
    </div>
  );
};

// ── Discussion ────────────────────────────────────────────────────────────────

const ChatTab = ({ contract }: { contract: ContractView }) => {
  const chat = useQuery({ queryKey: ['chat', contract.id], queryFn: () => api.chat(contract.id) });
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAgent(contract.id);
  const [message, setMessage] = useState('');
  const send = useMutation({
    mutationFn: (text: string) => api.sendChat(contract.id, text),
    onSuccess: async (result) => {
      setMessage('');
      queryClient.setQueryData(['chat', contract.id], result.messages);
      await invalidate();
    },
  });
  const clear = useMutation({
    mutationFn: () => api.clearChat(contract.id),
    onSuccess: () => queryClient.setQueryData(['chat', contract.id], []),
  });

  return (
    <div className="space-y-3">
      <SuggestedMemories />
      <Card>
        <CardTitle
          action={
            chat.data?.length ? (
              <Button variant="ghost" onClick={() => clear.mutate()}>
                <Trash2 className="size-4" /> Effacer
              </Button>
            ) : null
          }
        >
          Pose tes questions sur le contrat
        </CardTitle>
        <div className="space-y-3">
          {chat.data?.length === 0 ? (
            <p className="text-sm text-muted">
              « Est-ce que je peux réutiliser les images dans un autre short ? », « Que se
              passe-t-il si je publie avec une semaine de retard ? »… Dis-lui aussi ce que tu veux :
              il proposera de le retenir.
            </p>
          ) : null}
          {chat.data?.map((m) => (
            <div
              key={m.id}
              className={cn(
                'max-w-[85%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap',
                m.role === 'user' ? 'ml-auto bg-accent text-white' : 'bg-subtle',
              )}
            >
              {m.content}
            </div>
          ))}
          {send.isPending ? (
            <div className="max-w-[85%] rounded-xl bg-subtle px-3 py-2 text-sm text-muted">
              L’agent relit le contrat…
            </div>
          ) : null}
        </div>
        <ErrorText error={send.error} />
        <form
          className="mt-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (message.trim()) send.mutate(message.trim());
          }}
        >
          <Input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Ta question…"
          />
          <Button type="submit" variant="primary" loading={send.isPending}>
            <Send className="size-4" />
          </Button>
        </form>
      </Card>
    </div>
  );
};

// ── Infos & sponsos ───────────────────────────────────────────────────────────

const InfoTab = ({ contract }: { contract: ContractView }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    title: contract.title,
    brandName: contract.brandName,
    amount: contract.amountCents == null ? '' : String(contract.amountCents / 100),
    signedAt: contract.signedAt ?? '',
    startDate: contract.startDate ?? '',
    endDate: contract.endDate ?? '',
    notes: contract.notes,
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });

  const refresh = (view: ContractView) => {
    queryClient.setQueryData(['contract', contract.id], view);
    return queryClient.invalidateQueries({ queryKey: ['contracts'] });
  };
  const save = useMutation({
    mutationFn: () => {
      const payload: ContractPayload = {
        title: form.title,
        brandName: form.brandName,
        amount: form.amount.trim() ? Number(form.amount.replace(',', '.')) : null,
        signedAt: form.signedAt || null,
        startDate: form.startDate || null,
        endDate: form.endDate || null,
        notes: form.notes,
      };
      return api.updateContract(contract.id, payload);
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteContract(contract.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contracts'] });
      navigate('/');
    },
  });

  const sponsorships = useQuery({
    queryKey: ['studioSponsorships'],
    queryFn: api.studioSponsorships,
    staleTime: 60_000,
  });
  const [picked, setPicked] = useState('');
  const link = useMutation({
    mutationFn: (id: string) => {
      const s = sponsorships.data!.find((item) => item.id === id)!;
      return api.linkSponsorship(contract.id, s);
    },
    onSuccess: async (view) => {
      setPicked('');
      await refresh(view);
    },
  });
  const unlink = useMutation({
    mutationFn: (id: string) => api.unlinkSponsorship(contract.id, id),
    onSuccess: refresh,
  });
  const linked = new Set(contract.sponsorships.map((s) => s.sponsorshipId));
  // La même marque d'abord : c'est presque toujours elle qu'on cherche.
  const brand = contract.brandName.trim().toLowerCase();
  const available = (sponsorships.data ?? [])
    .filter((s) => !linked.has(s.id))
    .sort(
      (a, b) =>
        Number((b.brandName ?? '').toLowerCase() === brand) -
        Number((a.brandName ?? '').toLowerCase() === brand),
    );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardTitle>Infos</CardTitle>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <label className="block">
            <Label>Titre</Label>
            <Input value={form.title} onChange={set('title')} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              <Label>Marque</Label>
              <Input value={form.brandName} onChange={set('brandName')} />
            </label>
            <label>
              <Label>Montant (€ HT)</Label>
              <Input value={form.amount} onChange={set('amount')} inputMode="decimal" />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label>
              <Label>Signé le</Label>
              <Input type="date" value={form.signedAt} onChange={set('signedAt')} />
            </label>
            <label>
              <Label>Début</Label>
              <Input type="date" value={form.startDate} onChange={set('startDate')} />
            </label>
            <label>
              <Label>Fin</Label>
              <Input type="date" value={form.endDate} onChange={set('endDate')} />
            </label>
          </div>
          <label className="block">
            <Label hint="(l’agent les lit)">Notes</Label>
            <Textarea value={form.notes} onChange={set('notes')} />
          </label>
          <ErrorText error={save.error} />
          <div className="flex justify-between">
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => {
                if (confirm('Supprimer ce contrat, son fichier, ses analyses et ses messages ?')) {
                  remove.mutate();
                }
              }}
            >
              <Trash2 className="size-4" /> Supprimer
            </Button>
            <Button type="submit" variant="primary" loading={save.isPending}>
              Enregistrer
            </Button>
          </div>
        </form>
      </Card>

      <Card className="self-start">
        <CardTitle>Sponsos du Creator Studio</CardTitle>
        <p className="mb-3 text-xs text-muted">
          Une sponso liée affiche le TL;DR de ce contrat sur sa fiche de vidéo dans le studio.
        </p>
        <ul className="mb-3 space-y-2">
          {contract.sponsorships.map((s) => (
            <li key={s.sponsorshipId} className="flex items-center gap-2 text-sm">
              <Link2 className="size-4 shrink-0 text-accent" />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{s.label || 'Sponso'}</span>
                {s.productionTitle ? (
                  <span className="block truncate text-xs text-muted">{s.productionTitle}</span>
                ) : null}
              </span>
              <Button variant="ghost" title="Délier" onClick={() => unlink.mutate(s.sponsorshipId)}>
                <Unlink className="size-4" />
              </Button>
            </li>
          ))}
          {contract.sponsorships.length === 0 ? (
            <li className="text-sm text-muted">Aucune sponso liée.</li>
          ) : null}
        </ul>
        <ErrorText error={sponsorships.error ?? link.error} />
        <div className="flex gap-2">
          <Select
            value={picked}
            onChange={(e) => setPicked(e.target.value)}
            disabled={!sponsorships.data}
          >
            <option value="">
              {sponsorships.isLoading ? 'Chargement…' : 'Choisir une sponso…'}
            </option>
            {available.map((s) => (
              <option key={s.id} value={s.id}>
                {s.brandName ? `${s.brandName} — ` : ''}
                {s.label}
                {s.productionTitle ? ` (${s.productionTitle.slice(0, 50)})` : ''}
              </option>
            ))}
          </Select>
          <Button
            variant="primary"
            disabled={!picked}
            loading={link.isPending}
            onClick={() => link.mutate(picked)}
          >
            Lier
          </Button>
        </div>
      </Card>
    </div>
  );
};
// ── Page ──────────────────────────────────────────────────────────────────────

export const ContractPage = () => {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = (
    TABS.some((t) => t.id === params.get('onglet')) ? params.get('onglet') : 'fil'
  ) as Tab;
  const queryClient = useQueryClient();
  const contract = useQuery({ queryKey: ['contract', id], queryFn: () => api.contract(id) });
  const analyzer = useAnalyzer(id);
  const setStatus = useMutation({
    mutationFn: (status: ContractStatus) => api.updateContract(id, { status }),
    onSuccess: (view) => {
      queryClient.setQueryData(['contract', id], view);
      return queryClient.invalidateQueries({ queryKey: ['contracts'] });
    },
  });

  // Arrivée depuis « Nouveau contrat → Analyser » : l'analyse part une fois, au montage.
  const started = useRef(false);
  const toAnalyze = params.get('analyser');
  useEffect(() => {
    if (!toAnalyze || started.current) return;
    started.current = true;
    void analyzer.run(toAnalyze);
    setParams({}, { replace: true });
  }, [toAnalyze, analyzer, setParams]);

  if (contract.error) return <ErrorText error={contract.error} />;
  if (!contract.data) return <p className="text-sm text-muted">Chargement…</p>;
  const c = contract.data;
  const selectedVersion = params.get('version') ?? c.summaryVersionId ?? c.versions[0]?.id ?? '';
  const go = (next: Tab, version?: string) =>
    setParams(
      {
        ...(next === 'fil' ? {} : { onglet: next }),
        ...(version ? { version } : {}),
      },
      { replace: true },
    );

  return (
    <div className="space-y-4">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Contrats
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1>
          <p className="text-sm text-muted">
            {c.brandName || 'Marque non précisée'} · {formatEuros(c.amountCents)}
            {c.versions.length
              ? ` · ${c.versions.length} version${c.versions.length > 1 ? 's' : ''}`
              : ''}
            {c.endDate ? ` · jusqu’au ${formatDate(c.endDate)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className={STATUS_TONES[c.status]}>{STATUS_LABELS[c.status]}</Badge>
          <Select
            value={c.status}
            onChange={(e) => setStatus.mutate(e.target.value as ContractStatus)}
            className="w-auto"
            title="Terminé ou Abandonné : la copie NAS passe dans Archives"
          >
            {CONTRACT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <nav className="flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map(({ id: tabId, label, icon: Icon }) => (
          <button
            key={tabId}
            type="button"
            onClick={() => go(tabId, params.get('version') ?? undefined)}
            className={cn(
              '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
              tab === tabId
                ? 'border-accent text-ink'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            <Icon className="size-4" /> {label}
            {tabId === 'resume' && analyzer.pending.size ? (
              <RefreshCw className="size-3 animate-spin text-accent" />
            ) : null}
          </button>
        ))}
      </nav>

      {tab === 'fil' ? (
        <ThreadTab
          contract={c}
          analyzer={analyzer}
          onOpenAnalysis={(versionId) => go('resume', versionId)}
        />
      ) : null}
      {tab === 'resume' ? (
        <SummaryTab
          contract={c}
          analyzer={analyzer}
          versionId={selectedVersion}
          onVersion={(versionId) => go('resume', versionId)}
        />
      ) : null}
      {tab === 'negocier' ? (
        <NegotiateTab
          contract={c}
          versionId={params.get('version') ?? c.versions[0]?.id ?? ''}
          onVersion={(versionId) => go('negocier', versionId)}
        />
      ) : null}
      {tab === 'discussion' ? <ChatTab contract={c} /> : null}
      {tab === 'infos' ? <InfoTab key={c.updatedAt} contract={c} /> : null}
    </div>
  );
};
