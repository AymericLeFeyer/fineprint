import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Link2, Plus, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorText,
  Input,
  Label,
  Modal,
  Textarea,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { STATUS_LABELS, STATUS_TONES, formatDate, formatEuros } from '../lib/labels.ts';

const NewContractDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [brandName, setBrandName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');

  const create = useMutation({
    mutationFn: async () => {
      const contract = await api.createContract({
        title: title.trim() || file?.name.replace(/\.[^.]+$/, '') || 'Contrat',
        brandName: brandName.trim(),
        text: file ? undefined : text,
      });
      return file ? api.uploadFile(contract.id, file) : contract;
    },
    onSuccess: async (contract) => {
      await queryClient.invalidateQueries({ queryKey: ['contracts'] });
      onClose();
      navigate(`/contrats/${contract.id}`);
    },
  });

  return (
    <Modal open={open} onClose={onClose} title="Nouveau contrat">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <label className="block">
          <Label>Titre</Label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contrat X-Sense — vidéo dédiée"
            autoFocus
          />
        </label>
        <label className="block">
          <Label>Marque</Label>
          <Input value={brandName} onChange={(e) => setBrandName(e.target.value)} />
        </label>
        <label className="block">
          <Label hint="PDF, Word, .txt ou .md — 30 Mo max">Document</Label>
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-3 text-sm">
            <Upload className="size-4 text-muted" />
            <input
              type="file"
              accept=".pdf,.docx,.txt,.md"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
          </div>
        </label>
        {!file ? (
          <label className="block">
            <Label>… ou colle le texte du contrat</Label>
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} />
          </label>
        ) : null}
        <ErrorText error={create.error} />
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            Créer
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export const ContractsPage = () => {
  const [creating, setCreating] = useState(false);
  const contracts = useQuery({ queryKey: ['contracts'], queryFn: api.contracts });

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Contrats</h1>
          <p className="text-sm text-muted">
            Tes contrats de marque, lus par l’agent, liés à tes sponsos du Creator Studio.
          </p>
        </div>
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Plus className="size-4" /> Nouveau contrat
        </Button>
      </div>

      <ErrorText error={contracts.error} />
      {contracts.data?.length === 0 ? (
        <Empty>Aucun contrat pour l’instant. Dépose ton premier PDF.</Empty>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {contracts.data?.map((contract) => (
          <Link key={contract.id} to={`/contrats/${contract.id}`} className="block">
            <Card className="h-full transition hover:border-accent/50 hover:shadow-sm">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-medium">{contract.title}</h2>
                  <p className="text-sm text-muted">
                    {contract.brandName || 'Marque non précisée'} ·{' '}
                    {formatEuros(contract.amountCents)}
                  </p>
                </div>
                <Badge className={STATUS_TONES[contract.status]}>
                  {STATUS_LABELS[contract.status]}
                </Badge>
              </div>
              {contract.tldr ? (
                <p className="line-clamp-3 text-sm">{contract.tldr}</p>
              ) : (
                <p className="text-sm text-muted italic">Pas encore analysé.</p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
                {contract.redFlagsHigh > 0 ? (
                  <Badge className="bg-danger/10 text-danger">
                    <AlertTriangle className="size-3" /> {contract.redFlagsHigh} bloquant
                    {contract.redFlagsHigh > 1 ? 's' : ''}
                  </Badge>
                ) : null}
                {contract.analyzedAt ? (
                  <Badge className={contract.analysisStale ? 'bg-warn/15' : 'bg-slate-100'}>
                    <Sparkles className="size-3" />
                    {contract.analysisStale
                      ? 'Analyse périmée'
                      : `Analysé le ${formatDate(contract.analyzedAt)}`}
                  </Badge>
                ) : null}
                {contract.sponsorships.map((s) => (
                  <Badge key={s.sponsorshipId} className="bg-accent/10 text-accent">
                    <Link2 className="size-3" /> {s.label}
                  </Badge>
                ))}
                {contract.endDate ? <span>Fin : {formatDate(contract.endDate)}</span> : null}
              </div>
            </Card>
          </Link>
        ))}
      </div>

      <NewContractDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
};
