import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  Empty,
  ErrorText,
  Input,
  Select,
} from '../components/ui.tsx';
import { api } from '../lib/api.ts';
import { MEMORY_KIND_HINTS, MEMORY_KIND_LABELS } from '../lib/labels.ts';
import { MEMORY_KINDS, type Memory, type MemoryKind } from '../lib/types.ts';

const useMemoryMutations = () => {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['memories'] });
  return {
    update: useMutation({
      mutationFn: ({ id, ...payload }: { id: string } & Parameters<typeof api.updateMemory>[1]) =>
        api.updateMemory(id, payload),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: api.deleteMemory, onSuccess: invalidate }),
    create: useMutation({ mutationFn: api.createMemory, onSuccess: invalidate }),
  };
};

/** Les suggestions de l'agent : rien n'entre en mémoire sans un clic. */
export const SuggestedMemories = () => {
  const suggested = useQuery({
    queryKey: ['memories', 'suggested'],
    queryFn: () => api.memories('suggested'),
  });
  const { update } = useMemoryMutations();
  if (!suggested.data?.length) return null;
  return (
    <Card className="border-accent/40 bg-accent/5">
      <CardTitle>
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="size-4 text-accent" /> L’agent propose de retenir
        </span>
      </CardTitle>
      <ul className="space-y-2">
        {suggested.data.map((memory) => (
          <li key={memory.id} className="flex items-start gap-2 text-sm">
            <Badge className="mt-0.5 bg-surface">{MEMORY_KIND_LABELS[memory.kind]}</Badge>
            <span className="flex-1">{memory.text}</span>
            <Button
              variant="ghost"
              className="text-ok"
              title="Retenir"
              onClick={() => update.mutate({ id: memory.id, status: 'active' })}
            >
              <Check className="size-4" /> Retenir
            </Button>
            <Button
              variant="ghost"
              title="Écarter (ne sera plus proposé)"
              onClick={() => update.mutate({ id: memory.id, status: 'dismissed' })}
            >
              <X className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
};

const MemoryRow = ({ memory }: { memory: Memory }) => {
  const { update, remove } = useMemoryMutations();
  return (
    <li className="flex items-center gap-2">
      <Input
        defaultValue={memory.text}
        // Validé à la sortie du champ : une requête par frappe n'aurait aucun sens.
        onBlur={(e) => {
          const text = e.target.value.trim();
          if (text && text !== memory.text) update.mutate({ id: memory.id, text });
        }}
      />
      {memory.source === 'agent' ? (
        <span title="Proposé par l’agent">
          <Sparkles className="size-4 shrink-0 text-accent" />
        </span>
      ) : null}
      <Button variant="danger" title="Oublier" onClick={() => remove.mutate(memory.id)}>
        <Trash2 className="size-4" />
      </Button>
    </li>
  );
};

export const MemoryPage = () => {
  const memories = useQuery({
    queryKey: ['memories', 'active'],
    queryFn: () => api.memories('active'),
  });
  const { create } = useMemoryMutations();
  const [kind, setKind] = useState<MemoryKind>('expectation');
  const [text, setText] = useState('');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Mémoire de l’agent</h1>
        <p className="text-sm text-muted">
          Ce que l’agent sait de toi. Il s’en sert pour juger chaque clause et rédiger tes messages.
          Il propose d’y ajouter ce qu’il apprend en route ; rien n’y entre sans ton accord.
        </p>
      </div>

      <SuggestedMemories />

      <Card>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!text.trim()) return;
            create.mutate({ kind, text }, { onSuccess: () => setText('') });
          }}
        >
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value as MemoryKind)}
            className="w-auto"
          >
            {MEMORY_KINDS.map((k) => (
              <option key={k} value={k}>
                {MEMORY_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={MEMORY_KIND_HINTS[kind]}
            className="min-w-64 flex-1"
          />
          <Button type="submit" variant="primary" loading={create.isPending}>
            <Plus className="size-4" /> Ajouter
          </Button>
        </form>
        <ErrorText error={create.error} />
      </Card>

      {memories.data?.length === 0 ? (
        <Empty>
          Rien de noté. Commence par tes lignes rouges : exclusivité maximale, délai de paiement,
          droits d’utilisation que tu refuses…
        </Empty>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        {MEMORY_KINDS.map((k) => {
          const items = memories.data?.filter((m) => m.kind === k) ?? [];
          if (items.length === 0) return null;
          return (
            <Card key={k}>
              <CardTitle>{MEMORY_KIND_LABELS[k]}</CardTitle>
              <ul className="space-y-2">
                {items.map((memory) => (
                  <MemoryRow key={memory.id} memory={memory} />
                ))}
              </ul>
            </Card>
          );
        })}
      </div>
    </div>
  );
};
