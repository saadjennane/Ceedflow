/**
 * Les relances, côté équipe : le bouton « Follow up (N) » au-dessus d'une
 * liste de réponses, sa fenêtre (qui relancer, quelles questions), et
 * l'indicateur posé sur chaque réponse.
 *
 * Une question ajoutée à un formulaire, ou modifiée, après qu'on y a répondu : la réponse a
 * quelque chose à compléter. Le serveur le calcule (voir `followUpFieldIds`) ;
 * ici on l'affiche, et on relance d'un clic.
 */
import { followUpLabel, type FollowUpMark, type FollowUpPerson, type FollowUpSummary, type FollowUpWho } from '@ceed/shared';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { Modal, useToast } from './Overlays';
import { SearchBox } from './SearchBox';

/**
 * L'état des réponses d'un formulaire — ou de plusieurs, mis ensemble (les
 * appels à candidatures d'une même édition). `urls` : les adresses de relance,
 * vide pour ne rien demander.
 */
export function useFollowUps(urls: string | readonly string[] | null) {
  const list = urls === null ? [] : typeof urls === 'string' ? [urls] : [...urls];
  const key = list.join('|');
  const [summary, setSummary] = useState<FollowUpSummary | null>(null);
  /* Formulaire par formulaire, pour un bouton chacun (les moments des KPI) — et pour envoyer à chacun les siens. */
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
              people: got.flatMap((s) => s.people ?? []),
              questions: got.flatMap((s) => s.questions ?? []),
              suggested: got.flatMap((s) => s.suggested ?? []),
            }
          : null,
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(reload, [reload]);
  return { summary, reload, urls: list, parts };
}

/**
 * Le bouton, dès que quelqu'un a répondu : on relance ceux qui ont des
 * questions nouvelles ou modifiées, tout le monde, ou des noms choisis — et on
 * peut reposer des questions cochées (une modification d'avant la relance n'a
 * pas de date : rien ne la signale toute seule).
 */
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
  const [open, setOpen] = useState(false);
  const { summary, urls } = followUps;
  if (!summary || !urls.length || !summary.people?.length) return null;
  return (
    <>
      <button className="btn sm" onClick={() => setOpen(true)} title="Ask people who answered to complete or update questions.">
        {label}
        {summary.due > 0 ? ` (${summary.due})` : ''}
      </button>
      {open && <FollowUpDialog followUps={followUps} what={what} label={label} onClose={() => setOpen(false)} />}
    </>
  );
}

function FollowUpDialog({
  followUps,
  what,
  label,
  onClose,
}: {
  followUps: ReturnType<typeof useFollowUps>;
  what: string;
  label: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const { summary, reload, urls, parts } = followUps;
  const s = summary!;
  const [who, setWho] = useState<FollowUpWho>(s.due ? 'pending' : 'all');
  const [ids, setIds] = useState<Set<string>>(new Set());
  /* Quelles questions : les nouvelles ou modifiées de chacun, tout le formulaire, ou celles qu'on coche. */
  const [which, setWhich] = useState<'new' | 'all' | 'some'>('new');
  const [picked, setPicked] = useState<Set<string>>(new Set(s.suggested));
  const questions = which === 'all' ? new Set(s.questions.map((x) => x.id)) : which === 'some' ? picked : new Set<string>();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  /* « See » : qui n'a pas encore mis à jour, et quelles questions sont nouvelles. */
  const [seeWho, setSeeWho] = useState(false);
  const [seeNew, setSeeNew] = useState(false);
  /* L'email tel qu'il partira, pour le premier destinataire. */
  const [preview, setPreview] = useState<{ count: number; to: string | null; subject: string; body: string } | null>(null);

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  /* Qui recevra un email : une adresse, et quelque chose à demander. */
  const chosen = s.people.filter((p) => (who === 'pending' ? p.pending > 0 : who === 'all' ? true : ids.has(p.id)));
  const asks = (p: FollowUpPerson) => p.pending > 0 || questions.size > 0;
  const count = chosen.filter((p) => p.reachable && asks(p)).length;
  const noMail = chosen.filter((p) => !p.reachable && asks(p)).length;
  const shown = q.trim() ? s.people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())) : s.people;
  const labelOf = new Map(s.questions.map((x) => [x.id, x.label]));
  const due = s.people.filter((p) => p.pending > 0);

  /* Ce que chaque formulaire reçoit : ses personnes et ses questions. */
  const bodyFor = (u: string) => {
    const part = parts[u] ?? (urls.length === 1 ? s : null);
    const mine = new Set((part?.people ?? []).map((p) => p.id));
    const theirs = new Set((part?.questions ?? []).map((x) => x.id));
    return {
      who,
      ids: [...ids].filter((id) => mine.has(id)),
      questions: [...questions].filter((id) => theirs.has(id)),
    };
  };
  const previewKey = JSON.stringify([who, [...ids].sort(), [...questions].sort()]);
  useEffect(() => {
    let live = true;
    const u = urls.find((x) => who !== 'some' || bodyFor(x).ids.length > 0);
    if (!u) {
      setPreview(null);
      return;
    }
    const timer = setTimeout(() => {
      api
        .post<{ count: number; to: string | null; subject: string; body: string }>(`${u}/preview`, bodyFor(u))
        .then((p) => live && setPreview(p))
        .catch(() => live && setPreview(null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);

  const send = async () => {
    setBusy(true);
    try {
      /* Chaque formulaire reçoit ses personnes et ses questions. */
      const done = await Promise.all(
        urls.map((u) => {
          const body = bodyFor(u);
          if (who === 'some' && !body.ids.length) return Promise.resolve({ sent: 0, skipped: 0, nothing: 0 });
          return api.post<{ sent: number; skipped: number; nothing: number }>(`${u}/send`, body);
        }),
      );
      const sent = done.reduce((n, d) => n + d.sent, 0);
      const skipped = done.reduce((n, d) => n + d.skipped, 0);
      toast(skipped ? `Sent to ${sent} · ${skipped} without email` : `Sent to ${sent}`);
      reload();
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={label}
      onClose={onClose}
      guard={false}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || count === 0} onClick={() => void send()}>
            {busy ? 'Sending…' : `Send to ${count}`}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 16 }}>
        <div className="stack" style={{ gap: 6 }}>
          <div className="eyebrow">Who</div>
          <div className="row" style={{ gap: 8 }}>
            <label className="check" style={{ flex: 1 }}>
              <input type="radio" name="fu-who" checked={who === 'pending'} disabled={!s.due} onChange={() => setWho('pending')} /> Not updated yet ({s.due})
            </label>
            {due.length > 0 && (
              <button type="button" className="btn sm ghost" onClick={() => setSeeWho((x) => !x)} aria-expanded={seeWho}>
                {seeWho ? 'Hide' : 'See'}
              </button>
            )}
          </div>
          {seeWho && (
            <ul className="stack faint" style={{ gap: 2, margin: '0 0 0 24px', padding: 0, listStyle: 'none', fontSize: 12.5, maxHeight: 200, overflowY: 'auto' }}>
              {due.map((p) => (
                <li key={p.id}>
                  {p.name} — {(p.pendingIds ?? []).map((id) => labelOf.get(id) ?? id).join(', ') || `${p.pending} to update`}
                  {!p.reachable && ' · no email'}
                </li>
              ))}
            </ul>
          )}
          <label className="check">
            <input type="radio" name="fu-who" checked={who === 'all'} onChange={() => setWho('all')} /> Everyone ({s.people.length})
          </label>
          <label className="check">
            <input type="radio" name="fu-who" checked={who === 'some'} onChange={() => setWho('some')} /> Choose {what}
          </label>
          {who === 'some' && (
            <div className="stack" style={{ gap: 4, marginLeft: 24 }}>
              {s.people.length > 8 && <SearchBox value={q} onChange={setQ} placeholder="Search" />}
              <div className="stack" style={{ gap: 2, maxHeight: 220, overflowY: 'auto' }}>
                {shown.map((p) => (
                  <label className="check" key={p.id}>
                    <input type="checkbox" checked={ids.has(p.id)} onChange={() => setIds((x) => toggle(x, p.id))} />
                    {p.name}
                    {p.pending > 0 && <span className="badge warn">{p.pending} to update</span>}
                    {p.manual && <span className="badge">added by hand</span>}
                    {!p.reachable && <span className="faint">no email</span>}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <div className="eyebrow">Questions</div>
          <div className="row" style={{ gap: 8 }}>
            <label className="check" style={{ flex: 1 }}>
              <input type="radio" name="fu-which" checked={which === 'new'} onChange={() => setWhich('new')} /> New questions ({s.suggested.length})
            </label>
            {s.suggested.length > 0 && (
              <button type="button" className="btn sm ghost" onClick={() => setSeeNew((x) => !x)} aria-expanded={seeNew}>
                {seeNew ? 'Hide' : 'See'}
              </button>
            )}
          </div>
          {seeNew && (
            <ul className="stack faint" style={{ gap: 2, margin: '0 0 0 24px', padding: 0, listStyle: 'none', fontSize: 12.5 }}>
              {s.suggested.map((id) => (
                <li key={id}>{labelOf.get(id) ?? id}</li>
              ))}
            </ul>
          )}
          <label className="check">
            <input type="radio" name="fu-which" checked={which === 'all'} onChange={() => setWhich('all')} /> All questions ({s.questions.length})
          </label>
          <label className="check">
            <input type="radio" name="fu-which" checked={which === 'some'} onChange={() => setWhich('some')} /> Select questions
          </label>
          {which === 'some' && (
            <div className="stack" style={{ gap: 2, marginLeft: 24, maxHeight: 240, overflowY: 'auto' }}>
              {s.questions.map((x) => (
                <label className="check" key={x.id}>
                  <input type="checkbox" checked={picked.has(x.id)} onChange={() => setPicked((y) => toggle(y, x.id))} />
                  {x.label}
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="stack" style={{ gap: 6 }}>
          <div className="eyebrow">Email</div>
          {preview ? (
            <div className="card card-pad stack" style={{ gap: 6, fontSize: 13 }}>
              {preview.to && <span className="faint" style={{ fontSize: 12 }}>Example for {preview.to}</span>}
              <strong>{preview.subject}</strong>
              <div style={{ whiteSpace: 'pre-wrap' }}>{preview.body}</div>
            </div>
          ) : (
            <span className="faint" style={{ fontSize: 12.5 }}>Nobody to write to with this choice.</span>
          )}
        </div>

        <div className="faint" style={{ fontSize: 12.5 }}>
          Each gets a link to their questions only, earlier answers filled in.{noMail > 0 && ` ${noMail} without email left out.`}
        </div>
      </div>
    </Modal>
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
