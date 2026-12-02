import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  Link2,
  MessageSquare,
  PenLine,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Unlink,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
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
import {
  SEVERITY_DOTS,
  SEVERITY_LABELS,
  SEVERITY_TONES,
  STATUS_LABELS,
  STATUS_TONES,
  formatDate,
  formatEuros,
} from '../lib/labels.ts';
import { CONTRACT_STATUSES, type ContractView, type ContractStatus } from '../lib/types.ts';
import { SuggestedMemories } from './MemoryPage.tsx';

type Tab = 'resume' | 'negocier' | 'discussion' | 'document' | 'infos';

const TABS: { id: Tab; label: string; icon: typeof FileText }[] = [
  { id: 'resume', label: 'Résumé', icon: Sparkles },
  { id: 'negocier', label: 'Négocier', icon: PenLine },
  { id: 'discussion', label: 'Discussion', icon: MessageSquare },
  { id: 'document', label: 'Document', icon: FileText },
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
    ]);
};

const List = ({ items, empty }: { items: string[]; empty: string }) =>
  items.length ? (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted">{empty}</p>
  );

// ── Résumé ────────────────────────────────────────────────────────────────────

const SummaryTab = ({ contract }: { contract: ContractView }) => {
  const analysis = useQuery({
    queryKey: ['analysis', contract.id],
    queryFn: () => api.analysis(contract.id),
  });
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAgent(contract.id);
  const analyze = useMutation({
    mutationFn: () => api.analyze(contract.id),
    onSuccess: async ({ analysis: result }) => {
      queryClient.setQueryData(['analysis', contract.id], result);
      await invalidate();
    },
  });

  const result = analysis.data?.result;
  const hasDocument = Boolean(contract.file || contract.text.trim());

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted">
        {analysis.data
          ? `Analysé le ${formatDate(analysis.data.createdAt)} (${analysis.data.model})`
          : 'L’agent lit le contrat en entier, à la lumière de ta mémoire.'}
        {contract.analysisStale ? (
          <span className="ml-2 text-warn">Le document a changé depuis.</span>
        ) : null}
      </p>
      <Button
        variant={analysis.data && !contract.analysisStale ? 'secondary' : 'primary'}
        onClick={() => analyze.mutate()}
        loading={analyze.isPending}
        disabled={!hasDocument}
        title={hasDocument ? undefined : 'Ajoute d’abord le document'}
      >
        {analysis.data ? <RefreshCw className="size-4" /> : <Sparkles className="size-4" />}
        {analyze.isPending
          ? 'Lecture en cours…'
          : analysis.data
            ? 'Réanalyser'
            : 'Analyser le contrat'}
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      {header}
      <ErrorText error={analyze.error} />
      <SuggestedMemories />
      {!result ? (
        <Empty>
          {hasDocument
            ? 'Pas encore d’analyse. Lance l’agent : il faut compter une à deux minutes.'
            : 'Ajoute le PDF ou le texte du contrat dans l’onglet Document.'}
        </Empty>
      ) : (
        <>
          <Card className="border-accent/30">
            <CardTitle>TL;DR</CardTitle>
            <p className="text-[15px] leading-relaxed">{result.tldr}</p>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted">Parties</dt>
                <dd>{result.parties}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Rémunération</dt>
                <dd>{result.amount}</dd>
              </div>
            </dl>
          </Card>

          {result.redFlags.length ? (
            <Card>
              <CardTitle>Signaux d’alerte</CardTitle>
              <ul className="space-y-2">
                {[...result.redFlags]
                  .sort(
                    (a, b) =>
                      ['high', 'medium', 'low'].indexOf(a.severity) -
                      ['high', 'medium', 'low'].indexOf(b.severity),
                  )
                  .map((flag, index) => (
                    <li
                      key={index}
                      className={cn('rounded-lg border p-3', SEVERITY_TONES[flag.severity])}
                    >
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <span className={cn('size-2 rounded-full', SEVERITY_DOTS[flag.severity])} />
                        {flag.title}
                        <span className="ml-auto text-xs font-normal text-muted">
                          {SEVERITY_LABELS[flag.severity]} · {flag.clause}
                        </span>
                      </div>
                      <p className="mt-1 text-sm">{flag.detail}</p>
                    </li>
                  ))}
              </ul>
            </Card>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardTitle>À faire pour la vidéo</CardTitle>
              <List items={result.mustDo} empty="Rien de précisé." />
            </Card>
            <Card>
              <CardTitle>À ne pas faire</CardTitle>
              <List items={result.mustNotDo} empty="Rien de précisé." />
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardTitle>Échéances</CardTitle>
              {result.deadlines.length ? (
                <ul className="space-y-1.5 text-sm">
                  {result.deadlines.map((d, index) => (
                    <li key={index} className="flex gap-3">
                      <span className="w-24 shrink-0 font-medium tabular-nums">
                        {d.date ? formatDate(d.date) : '—'}
                      </span>
                      <span>{d.label}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Aucune échéance trouvée.</p>
              )}
            </Card>
            <Card>
              <CardTitle>Points clés</CardTitle>
              <dl className="space-y-2 text-sm">
                {result.keyPoints.map((p, index) => (
                  <div key={index}>
                    <dt className="font-medium">{p.label}</dt>
                    <dd className="text-muted">{p.detail}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          </div>

          {result.negotiationPoints.length ? (
            <Card>
              <CardTitle>À négocier</CardTitle>
              <ul className="space-y-2 text-sm">
                {result.negotiationPoints.map((p, index) => (
                  <li key={index}>
                    <span className="font-medium">{p.clause}</span> — {p.ask}
                    <span className="block text-muted">{p.why}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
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

const NegotiateTab = ({ contract }: { contract: ContractView }) => {
  const analysis = useQuery({
    queryKey: ['analysis', contract.id],
    queryFn: () => api.analysis(contract.id),
  });
  const drafts = useQuery({
    queryKey: ['drafts', contract.id],
    queryFn: () => api.drafts(contract.id),
  });
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAgent(contract.id);
  const points = analysis.data?.result.negotiationPoints ?? [];
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [instruction, setInstruction] = useState('');
  const [tone, setTone] = useState('cordial et professionnel');
  const [language, setLanguage] = useState('français');

  const create = useMutation({
    mutationFn: () =>
      api.createDraft(contract.id, {
        instruction,
        tone,
        language,
        points: [...selected].map((i) => `${points[i]!.clause} : ${points[i]!.ask}`),
      }),
    onSuccess: async () => {
      setInstruction('');
      await queryClient.invalidateQueries({ queryKey: ['drafts', contract.id] });
      await invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: (draftId: string) => api.deleteDraft(contract.id, draftId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['drafts', contract.id] }),
  });

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className="self-start">
        <CardTitle>Préparer un message</CardTitle>
        <p className="mb-3 text-xs text-muted">
          L’agent rédige, tu relis, tu envoies toi-même. Rien ne part d’ici.
        </p>
        {points.length ? (
          <div className="mb-3 space-y-1.5">
            <Label>Points tirés de l’analyse</Label>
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
            Lance l’analyse pour obtenir des points à cocher, ou décris ta demande ci-dessous.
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
                <p className="text-xs text-muted">{formatDate(draft.createdAt)}</p>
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
                m.role === 'user' ? 'ml-auto bg-accent text-white' : 'bg-slate-100',
              )}
            >
              {m.content}
            </div>
          ))}
          {send.isPending ? (
            <div className="max-w-[85%] rounded-xl bg-slate-100 px-3 py-2 text-sm text-muted">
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

// ── Document ──────────────────────────────────────────────────────────────────

const DocumentTab = ({ contract }: { contract: ContractView }) => {
  const queryClient = useQueryClient();
  const refresh = (view: ContractView) => {
    queryClient.setQueryData(['contract', contract.id], view);
    return queryClient.invalidateQueries({ queryKey: ['contracts'] });
  };
  const upload = useMutation({
    mutationFn: (file: File) => api.uploadFile(contract.id, file),
    onSuccess: refresh,
  });
  const removeFile = useMutation({
    mutationFn: () => api.removeFile(contract.id),
    onSuccess: refresh,
  });
  const saveText = useMutation({
    mutationFn: (text: string) => api.updateContract(contract.id, { text }),
    onSuccess: refresh,
  });
  const [text, setText] = useState(contract.text);
  const isPdf = contract.file?.mime === 'application/pdf';

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle
          action={
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
              <Upload className="size-4" /> {contract.file ? 'Remplacer' : 'Déposer un fichier'}
              <input
                type="file"
                accept=".pdf,.docx,.txt,.md"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) upload.mutate(file);
                  e.target.value = '';
                }}
              />
            </label>
          }
        >
          Fichier
        </CardTitle>
        <ErrorText error={upload.error} />
        {contract.file ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <FileText className="size-4 text-muted" />
            <a
              href={api.fileUrl(contract.id, contract.documentVersion)}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-accent hover:underline"
            >
              {contract.file.name}
            </a>
            <span className="text-muted">{Math.round(contract.file.size / 1024)} Ko</span>
            <Button variant="danger" onClick={() => removeFile.mutate()}>
              <Trash2 className="size-4" /> Retirer
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted">
            Aucun fichier. PDF de préférence : l’agent lit la mise en page.
          </p>
        )}
        {upload.isPending ? <p className="mt-2 text-sm text-muted">Envoi…</p> : null}
      </Card>

      {isPdf ? (
        <iframe
          title="Contrat"
          src={api.fileUrl(contract.id, contract.documentVersion)}
          className="h-[75vh] w-full rounded-xl border border-line bg-white"
        />
      ) : (
        <Card>
          <CardTitle
            action={
              <Button
                variant="primary"
                disabled={text === contract.text}
                loading={saveText.isPending}
                onClick={() => saveText.mutate(text)}
              >
                Enregistrer
              </Button>
            }
          >
            Texte du contrat
          </CardTitle>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-h-[50vh] font-mono text-xs"
            placeholder="Colle ici le texte du contrat (ou dépose un fichier)."
          />
          <ErrorText error={saveText.error} />
        </Card>
      )}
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
    TABS.some((t) => t.id === params.get('onglet')) ? params.get('onglet') : 'resume'
  ) as Tab;
  const queryClient = useQueryClient();
  const contract = useQuery({ queryKey: ['contract', id], queryFn: () => api.contract(id) });
  const setStatus = useMutation({
    mutationFn: (status: ContractStatus) => api.updateContract(id, { status }),
    onSuccess: (view) => {
      queryClient.setQueryData(['contract', id], view);
      return queryClient.invalidateQueries({ queryKey: ['contracts'] });
    },
  });

  if (contract.error) return <ErrorText error={contract.error} />;
  if (!contract.data) return <p className="text-sm text-muted">Chargement…</p>;
  const c = contract.data;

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
            {c.endDate ? ` · jusqu’au ${formatDate(c.endDate)}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className={STATUS_TONES[c.status]}>{STATUS_LABELS[c.status]}</Badge>
          <Select
            value={c.status}
            onChange={(e) => setStatus.mutate(e.target.value as ContractStatus)}
            className="w-auto"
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
            onClick={() =>
              setParams(tabId === 'resume' ? {} : { onglet: tabId }, { replace: true })
            }
            className={cn(
              '-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
              tab === tabId
                ? 'border-accent text-ink'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </nav>

      {tab === 'resume' ? <SummaryTab contract={c} /> : null}
      {tab === 'negocier' ? <NegotiateTab contract={c} /> : null}
      {tab === 'discussion' ? <ChatTab contract={c} /> : null}
      {tab === 'document' ? <DocumentTab key={c.documentVersion} contract={c} /> : null}
      {tab === 'infos' ? <InfoTab key={c.updatedAt} contract={c} /> : null}
    </div>
  );
};
