import { Archive, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import { Button, Input, Label, Textarea, cn } from './ui.tsx';

export interface VersionInput {
  file: File | null;
  text: string;
  note: string;
}

/**
 * Déposer une version : un fichier, ou un texte collé, avec une note. Deux gestes, et c'est
 * tout le parti pris : on dépose pour **stocker** (la version fait référence, copie NAS) ou
 * pour **analyser** (retours de l'agent, comparaison avec la version précédente).
 */
export const VersionUploader = ({
  onStore,
  onAnalyze,
  pending,
  canAnalyze,
  notePlaceholder = 'v2 après mes demandes sur l’exclusivité…',
}: {
  onStore: (input: VersionInput) => void;
  onAnalyze: (input: VersionInput) => void;
  pending: 'store' | 'analyze' | null;
  canAnalyze: boolean;
  notePlaceholder?: string;
}) => {
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const ready = mode === 'file' ? file !== null : text.trim().length > 0;
  const input = (): VersionInput => ({
    file: mode === 'file' ? file : null,
    text: mode === 'text' ? text : '',
    note,
  });

  return (
    <div className="space-y-3">
      <div className="flex gap-1 text-sm">
        {(['file', 'text'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={cn(
              'rounded-md px-2.5 py-1',
              mode === m ? 'bg-subtle font-medium text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {m === 'file' ? 'Fichier' : 'Coller le texte'}
          </button>
        ))}
      </div>
      {mode === 'file' ? (
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line px-3 py-3 text-sm hover:bg-subtle">
          <Upload className="size-4 text-muted" />
          <span className={file ? 'font-medium' : 'text-muted'}>
            {file ? file.name : 'PDF, Word, .txt ou .md — 30 Mo max'}
          </span>
          <input
            type="file"
            accept=".pdf,.docx,.txt,.md"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      ) : (
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder="Colle ici le texte du contrat…"
        />
      )}
      <label className="block">
        <Label hint="(facultatif, lue par l’agent)">Note</Label>
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={notePlaceholder}
        />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          disabled={!ready || pending !== null}
          loading={pending === 'store'}
          onClick={() => onStore(input())}
          title="La version devient la référence et part sur le NAS"
        >
          <Archive className="size-4" /> Stocker
        </Button>
        <Button
          variant="primary"
          disabled={!ready || pending !== null || !canAnalyze}
          loading={pending === 'analyze'}
          onClick={() => onAnalyze(input())}
          title={canAnalyze ? 'L’agent lit la version et te fait ses retours' : 'Agent désactivé'}
        >
          <Sparkles className="size-4" /> Analyser
        </Button>
      </div>
    </div>
  );
};
