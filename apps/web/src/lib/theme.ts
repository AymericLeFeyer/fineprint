import { useEffect, useSyncExternalStore } from 'react';

/** Le choix de l'appareil : suivre le système (défaut), ou forcer clair / sombre. */
export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'fp.theme';
const listeners = new Set<() => void>();
const media = window.matchMedia('(prefers-color-scheme: dark)');

const read = (): ThemeChoice => {
  const value = localStorage.getItem(KEY);
  return value === 'light' || value === 'dark' ? value : 'system';
};

/** Pose la classe `dark` sur <html>. Aussi appelée avant le premier rendu (main.tsx). */
export const applyTheme = (choice: ThemeChoice = read()): void => {
  const dark = choice === 'dark' || (choice === 'system' && media.matches);
  document.documentElement.classList.toggle('dark', dark);
};

export const setTheme = (choice: ThemeChoice): void => {
  if (choice === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, choice);
  applyTheme(choice);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useTheme = (): ThemeChoice => {
  const choice = useSyncExternalStore(subscribe, read);
  // En mode « système », un changement de l'OS (bascule automatique au coucher du soleil)
  // doit suivre sans recharger la page.
  useEffect(() => {
    const onChange = () => applyTheme();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return choice;
};
