import { useQuery } from '@tanstack/react-query';
import { Brain, FileText, UserRound } from 'lucide-react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeToggle } from './components/ThemeToggle.tsx';
import { cn } from './components/ui.tsx';
import { api } from './lib/api.ts';
import { ContractPage } from './pages/ContractPage.tsx';
import { ContractsPage } from './pages/ContractsPage.tsx';
import { MemoryPage } from './pages/MemoryPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium',
    isActive ? 'bg-ink text-paper' : 'text-muted hover:bg-subtle hover:text-ink',
  );

export const App = () => {
  const suggested = useQuery({
    queryKey: ['memories', 'suggested'],
    queryFn: () => api.memories('suggested'),
  });
  const status = useQuery({ queryKey: ['status'], queryFn: api.status, staleTime: Infinity });
  const pending = suggested.data?.length ?? 0;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="text-xl">📜</span> Fine Print
          </NavLink>
          <nav className="flex gap-1">
            <NavLink to="/" end className={navClass}>
              <FileText className="size-4" /> Contrats
            </NavLink>
            <NavLink to="/memoire" className={navClass}>
              <Brain className="size-4" /> Mémoire
              {pending > 0 ? (
                <span className="rounded-full bg-accent px-1.5 text-xs text-white">{pending}</span>
              ) : null}
            </NavLink>
            <NavLink to="/infos" className={navClass}>
              <UserRound className="size-4" /> Mes infos
            </NavLink>
          </nav>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
      </header>
      {status.data && !status.data.agentConfigured ? (
        <div className="bg-warn/15 px-4 py-2 text-center text-sm">
          L’agent est désactivé : définis <code>ANTHROPIC_API_KEY</code> côté API.
        </div>
      ) : null}
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Routes>
          <Route path="/" element={<ContractsPage />} />
          <Route path="/contrats/:id" element={<ContractPage />} />
          <Route path="/memoire" element={<MemoryPage />} />
          <Route path="/infos" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
};
