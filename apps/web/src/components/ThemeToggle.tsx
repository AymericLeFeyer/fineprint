import { Monitor, Moon, Sun } from 'lucide-react';
import { setTheme, useTheme, type ThemeChoice } from '../lib/theme.ts';
import { cn } from './ui.tsx';

const CHOICES: { id: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { id: 'system', label: 'Thème du système', icon: Monitor },
  { id: 'light', label: 'Thème clair', icon: Sun },
  { id: 'dark', label: 'Thème sombre', icon: Moon },
];

export const ThemeToggle = () => {
  const current = useTheme();
  return (
    <div className="flex rounded-lg border border-line bg-surface p-0.5" role="radiogroup">
      {CHOICES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={current === id}
          title={label}
          onClick={() => setTheme(id)}
          className={cn(
            'rounded-md p-1.5 transition',
            current === id ? 'bg-subtle text-ink' : 'text-muted hover:text-ink',
          )}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  );
};
