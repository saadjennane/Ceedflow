/**
 * Les relances, côté équipe : le bouton « Follow up (N) » au-dessus d'une
 * liste de réponses, et l'indicateur posé sur chaque réponse.
 *
 * Une question ajoutée à un formulaire, ou modifiée, après qu'on y a répondu : la réponse a
 * quelque chose à compléter. Le serveur le calcule (voir `followUpFieldIds`) ;
 * ici on l'affiche, et on relance d'un clic.
 */
import { followUpLabel, type FollowUpMark, type FollowUpSummary } from '@ceed/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { ConfirmDialog, useToast } from './Overlays';

/**
 * L'état des réponses d'un formulaire — ou de plusieurs, mis ensemble (les
 * appels à candidatures d'une même édition). `urls` : les adresses de relance,
 * vide pour ne rien demander.
 */
export function useFollowUps(urls: string | readonly string[] | null) {
  const list = urls === null ? [] : typeof urls === 'string' ? [urls] : [...urls];
  const key = list.join('|');
  const [summary, setSummary] = useState<FollowUpSummary | null>(null);
  /* Formulaire par formulaire, pour un bouton chacun (les moments des KPI). */
  const [parts, setParts] = useState<Record<string, FollowUpSummary>>({});
  const reload = useCallback(() => {
    if (!list.length) {
      setSummary(null);
      setParts({});
      return;
    }
    Promise.all(list.map((u) => api.get<FollowUpSummary>(u).catch(() => null))).then((all) => {
      const got = all.filter((s): s is FollowUpSummary => Boolean(s));
      setParts(Object.fromEntries(list.flatMap((u, i) => (all[i] ? [[u, all[i]!]] : []))));
      setSummary(
        got.length
          ? {
              marks: Object.assign({}, ...got.map((s) => s.marks)),
              due: got.reduce((n, s) => n + s.due, 0),
              reachable: got.reduce((n, s) => n + s.reachable, 0),
            }
          : null,
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(reload, [reload]);
  return { summary, reload, urls: list, parts };
}

/** Le bouton : seulement quand quelqu'un a quelque chose à compléter. */
export function FollowUpButton({
  followUps,
  what = 'people',
  label = 'Follow up',
}: {
  followUps: ReturnType<typeof useFollowUps>;
  /** Qui reçoit, au pluriel : « candidates », « experts »… */
  what?: string;
  /** Le mot du bouton, quand deux relances se côtoient (« Follow up startups »). */
  label?: string;
}) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const { summary, reload, urls } = followUps;
  if (!summary || !urls.length || !summary.due) return null;
  const n = summary.due;
  const unreachable = n - summary.reachable;
  const send = async () => {
    setBusy(true);
    try {
      const done = await Promise.all(urls.map((u) => api.post<{ sent: number; skipped: number }>(`${u}/send`)));
      const r = { sent: done.reduce((n, d) => n + d.sent, 0), skipped: done.reduce((n, d) => n + d.skipped, 0) };
      toast(r.skipped ? `Sent to ${r.sent} — ${r.skipped} without an email address.` : `Sent to ${r.sent}.`);
      reload();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        className="btn sm"
        disabled={busy}
        onClick={() => setAsking(true)}
        title="Questions were added or changed after these answers were sent. Ask them to complete."
      >
        {label} ({n})
      </button>
      {asking && (
        <ConfirmDialog
          title={label}
          body={
            <>
              {summary.reachable} {summary.reachable === 1 ? 'person' : what} will get an email with a personal link to the new or changed questions — only those, added to what they already sent.
              {unreachable > 0 && ` ${unreachable} without an email address will be left out.`}
            </>
          }
          confirmLabel={`Send to ${summary.reachable}`}
          onConfirm={() => void send()}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

const day = (iso: string) => formatDate(iso).replace(/ \d{4}$/, '');

/** L'indicateur d'une réponse. Rien quand elle n'a rien à compléter et n'a jamais été relancée. */
export function FollowUpTag({ mark, prefix }: { mark: FollowUpMark | undefined | null; prefix?: string }) {
  if (!mark) return null;
  const tone = !mark.pending ? 'badge ok' : mark.sentAt ? 'badge info' : 'badge warn';
  return (
    <span className={tone} style={{ whiteSpace: 'nowrap' }}>
      {prefix ? `${prefix} · ` : ''}
      {followUpLabel(mark, day)}
    </span>
  );
}
