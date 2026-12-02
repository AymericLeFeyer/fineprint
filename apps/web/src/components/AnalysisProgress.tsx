import { Brain, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from './ui.tsx';

/** Où en est une analyse, alimenté par le flux de l'API. */
export interface AnalysisRun {
  startedAt: number;
  phase: 'reading' | 'thinking' | 'writing';
  section: string | null;
  sectionIndex: number;
  sectionTotal: number;
  thinking: string;
}

export const newRun = (): AnalysisRun => ({
  startedAt: Date.now(),
  phase: 'reading',
  section: null,
  sectionIndex: 0,
  sectionTotal: 1,
  thinking: '',
});

const SECTIONS: Record<string, string> = {
  tldr: 'Le TL;DR',
  parties: 'Les parties',
  amount: 'La rémunération',
  mustDo: 'Ce que tu dois faire',
  mustNotDo: 'Ce qui t’est interdit',
  keyPoints: 'Les points clés',
  deadlines: 'Les échéances',
  redFlags: 'Les signaux d’alerte',
  negotiationPoints: 'Les points à négocier',
  changes: 'Les changements depuis la version précédente',
  requests: 'Le sort de tes demandes',
  memorySuggestions: 'Ce qu’il propose de retenir',
};

/**
 * La progression. On ne connaît pas la durée de la réflexion : la barre y avance vite puis
 * ralentit (approche asymptotique de 40 %), pour ne jamais mentir en restant figée ni en
 * annonçant une fin qui n'arrive pas. La rédaction, elle, se mesure : une section sur douze.
 */
const percentOf = (run: AnalysisRun, now: number): number => {
  const seconds = (now - run.startedAt) / 1000;
  if (run.phase === 'reading') return Math.min(6, 2 + seconds);
  if (run.phase === 'thinking') return 6 + 34 * (1 - Math.exp(-seconds / 45));
  return 40 + (60 * (run.sectionIndex + 0.5)) / run.sectionTotal;
};

const labelOf = (run: AnalysisRun): string => {
  if (run.phase === 'reading') return 'Envoi du contrat à l’agent…';
  if (run.phase === 'thinking') return 'L’agent lit et réfléchit…';
  return `Rédaction : ${(run.section && SECTIONS[run.section]) || 'l’analyse'}…`;
};

const duration = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`;
};

export const AnalysisProgress = ({ run }: { run: AnalysisRun }) => {
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(false);
  const thinkingRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  // La réflexion défile d'elle-même : on lit la dernière ligne, comme un terminal.
  useEffect(() => {
    const el = thinkingRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [run.thinking, open]);

  const percent = percentOf(run, now);
  return (
    <div className="space-y-2 rounded-lg border border-accent/30 bg-accent/5 p-3">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium">{labelOf(run)}</span>
        <span className="shrink-0 text-xs text-muted tabular-nums">
          {duration(now - run.startedAt)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-subtle">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-500 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>
      {run.thinking ? (
        <div>
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
          >
            <Brain className="size-3.5" /> {open ? 'Masquer' : 'Voir'} la réflexion de l’agent
            <ChevronDown className={cn('size-3 transition', open && 'rotate-180')} />
          </button>
          {open ? (
            <pre
              ref={thinkingRef}
              className="mt-2 max-h-56 overflow-y-auto rounded-md bg-surface p-2 font-sans text-xs whitespace-pre-wrap text-muted"
            >
              {run.thinking}
            </pre>
          ) : null}
        </div>
      ) : null}
      <p className="text-xs text-muted">Tu peux changer d’onglet : l’analyse continue.</p>
    </div>
  );
};
