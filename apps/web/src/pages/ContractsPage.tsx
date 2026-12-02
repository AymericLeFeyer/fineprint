import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Link2, Plus, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { VersionUploader, type VersionInput } from '../components/VersionUploader.tsx';
import { Badge, Button, Card, Empty, ErrorText, Input, Label, Modal } from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { STATUS_LABELS, STATUS_TONES, formatDate, formatEuros } from '../lib/labels.ts';

/**
 * Nouveau contrat : titre, marque, puis le document et le même choix qu'à chaque version —
 * Stocker ou Analyser. L'analyse démarre sur la fiche (`?analyser=`), où l'on suit sa
 * progression.
 */
const NewContractDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['status'], queryFn: api.status, staleTime: Infinity });
  const [title, setTitle] = useState('');
  const [brandName, setBrandName] = useState('');
  const [pending, setPending] = useState<'store' | 'analyze' | null>(null);
  const [error, setError] = useState<unknown>(null);

  const create = async (input: VersionInput, action: 'store' | 'analyze') => {
    setPending(action);
    setError(null);
    try {
      const contract = await api.createContract({
        title: title.trim() || input.file?.name.replace(/\.[^.]+$/, '') || 'Contrat',
        brandName: brandName.trim(),
      });
      const { version } = await api.addVersion(contract.id, {
        ...input,
        store: action === 'store',
      });
      await queryClient.invalidateQueries({ queryKey: ['contracts'] });
      onClose();
      navigate(`/contrats/${contract.id}${action === 'analyze' ? `?analyser=${version.id}` : ''}`);
    } catch (e) {
      setError(e);
    } finally {
      setPending(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Nouveau contrat">
      <div className="space-y-3">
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
        <VersionUploader
          pending={pending}
          canAnalyze={status.data?.agentConfigured ?? false}
          notePlaceholder="Première version reçue de la marque…"
          onStore={(input) => void create(input, 'store')}
          onAnalyze={(input) => void create(input, 'analyze')}
        />
        <ErrorText error={error} />
        <div className="flex justify-start border-t border-line pt-3">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
        </div>
      </div>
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
                {contract.versions.length ? (
                  <Badge className="bg-subtle">
                    v{contract.versions[0]!.number}
                    {contract.referenceVersionId
                      ? ` · référence v${contract.versions.find((v) => v.id === contract.referenceVersionId)?.number}`
                      : ' · rien de stocké'}
                  </Badge>
                ) : null}
                {contract.analyzedAt ? (
                  <Badge className="bg-subtle">
                    <Sparkles className="size-3" /> Analysé le {formatDate(contract.analyzedAt)}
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
