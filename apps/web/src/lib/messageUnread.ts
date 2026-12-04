/**
 * Les messages non lus, pour la pastille : relus chaque minute, et aussitôt
 * quand on lit dans la messagerie. Gardé à part de l'écran de la messagerie,
 * pour que la barre latérale ne le charge pas.
 */
import { useEffect, useState } from 'react';
import { api } from './api';

const counts = new Map<string, number>();
const listeners = new Map<string, Set<(n: number) => void>>();
const timers = new Map<string, number>();
const announce = (base: string, n: number) => {
  counts.set(base, n);
  listeners.get(base)?.forEach((l) => l(n));
};
export const pollUnread = (base: string) =>
  api
    .get<{ count: number }>(`${base}/unread`)
    .then((r) => announce(base, r.count))
    .catch(() => undefined);

/** Les messages non lus, relus chaque minute — et aussitôt quand on lit ici. */
export function useMessageUnread(base: string, enabled = true): number {
  const [n, setN] = useState(counts.get(base) ?? 0);
  useEffect(() => {
    if (!enabled) return;
    const set = listeners.get(base) ?? new Set();
    listeners.set(base, set);
    set.add(setN);
    if (set.size === 1) {
      void pollUnread(base);
      timers.set(base, window.setInterval(() => void pollUnread(base), 60_000));
    }
    return () => {
      set.delete(setN);
      if (!set.size) {
        window.clearInterval(timers.get(base));
        timers.delete(base);
      }
    };
  }, [base, enabled]);
  return n;
}

