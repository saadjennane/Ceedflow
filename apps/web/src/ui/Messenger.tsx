/**
 * La messagerie, en deux colonnes : les conversations, et celle qu'on lit.
 *
 * Le même écran pour l'équipe (`/api/messages`, en anglais comme l'espace
 * CEED) et pour les membres (`/api/me/messages`, en français ou en anglais).
 * Pas de temps réel : la conversation ouverte se relit toutes les dix
 * secondes, la liste toutes les vingt — assez pour une messagerie de travail,
 * sans serveur de plus.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { pollUnread } from '../lib/messageUnread';
import { Icon } from './Icon';
import { Modal, useToast } from './Overlays';
import { colourOf, initialsOf } from './Showcase';
import './messages.css';

export type Kind = 'team' | 'support' | 'cohort' | 'direct';

export interface Conversation {
  id: string;
  kind: Kind;
  centerId: string;
  centerName: string;
  title: string;
  subtitle: string;
  orgId: string | null;
  editionId: string | null;
  otherId: string | null;
  lastMessage: { body: string; authorName: string; at: string } | null;
  unread: number;
  readOnly: boolean;
  awaitingReply: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorName: string;
  authorOrg: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  hidden: boolean;
  mine: boolean;
}

interface Contact {
  kind: 'direct' | 'support';
  id: string;
  name: string;
  detail: string;
  centerId?: string;
}

/* ---- Les mots ---- */

const WORDS = {
  messages: { fr: 'Messages', en: 'Messages' },
  newMessage: { fr: 'Nouveau message', en: 'New message' },
  all: { fr: 'Tout', en: 'All' },
  team: { fr: 'Équipe', en: 'Team' },
  companies: { fr: 'Entreprises', en: 'Companies' },
  cohorts: { fr: 'Cohortes', en: 'Cohorts' },
  people: { fr: 'Personnes', en: 'People' },
  none: { fr: 'Aucune conversation pour l’instant.', en: 'No conversation yet.' },
  pick: { fr: 'Choisissez une conversation, ou écrivez un nouveau message.', en: 'Pick a conversation, or start a new one.' },
  write: { fr: 'Écrire un message…', en: 'Write a message…' },
  send: { fr: 'Envoyer', en: 'Send' },
  earlier: { fr: 'Messages précédents', en: 'Earlier messages' },
  readOnly: { fr: 'Le programme est terminé : ce canal se lit, on n’y écrit plus.', en: 'This programme is over: the channel can be read, not written to.' },
  removed: { fr: 'Message retiré', en: 'Message removed' },
  hiddenByTeam: { fr: 'Message masqué par l’équipe CEED', en: 'Message hidden by the CEED team' },
  hiddenNote: { fr: 'Masqué — les membres ne le voient plus', en: 'Hidden — members no longer see it' },
  edited: { fr: 'modifié', en: 'edited' },
  edit: { fr: 'Modifier', en: 'Edit' },
  remove: { fr: 'Retirer', en: 'Remove' },
  hide: { fr: 'Masquer', en: 'Hide' },
  unhide: { fr: 'Rétablir', en: 'Show again' },
  save: { fr: 'Enregistrer', en: 'Save' },
  cancel: { fr: 'Annuler', en: 'Cancel' },
  awaiting: { fr: 'Sans réponse', en: 'Awaiting reply' },
  search: { fr: 'Rechercher', en: 'Search' },
  searchCompany: { fr: 'Rechercher une entreprise…', en: 'Search a company…' },
  group: { fr: 'Nouveau groupe', en: 'New group' },
  groupName: { fr: 'Nom du groupe', en: 'Group name' },
  create: { fr: 'Créer', en: 'Create' },
  noContact: { fr: 'Personne à qui écrire pour l’instant.', en: 'Nobody to write to yet.' },
  back: { fr: 'Conversations', en: 'Conversations' },
  today: { fr: 'Aujourd’hui', en: 'Today' },
  yesterday: { fr: 'Hier', en: 'Yesterday' },
  cohortWho: { fr: 'Les startups de la cohorte et l’équipe CEED', en: 'The cohort’s startups and the CEED team' },
  supportWho: { fr: 'Toute l’équipe du centre lit et répond', en: 'The whole centre team reads and answers' },
  enterHint: { fr: 'Entrée pour envoyer, Maj+Entrée pour aller à la ligne', en: 'Enter to send, Shift+Enter for a new line' },
} as const;
type Word = keyof typeof WORDS;

const KIND_ICON: Record<Kind, string> = { team: 'users', support: 'layers', cohort: 'grid', direct: 'mail' };

/* ---- Les dates ---- */

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
function shortWhen(iso: string, lang: 'fr' | 'en'): string {
  const d = new Date(iso);
  const now = new Date();
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  if (sameDay(d, now)) return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
}
function dayLabel(iso: string, lang: 'fr' | 'en', w: (k: Word) => string): string {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return w('today');
  if (sameDay(d, new Date(now.getTime() - 86_400_000))) return w('yesterday');
  return d.toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

/* ------------------------------------------------------------------ */

export function Messenger({ base, side, lang = 'en' }: { base: string; side: 'staff' | 'member'; lang?: 'fr' | 'en' }) {
  const w = useCallback((k: Word) => WORDS[k][lang], [lang]);
  const [params, setParams] = useSearchParams();
  const openId = params.get('c') ?? '';
  const [list, setList] = useState<Conversation[] | null>(null);
  const [filter, setFilter] = useState<'all' | Kind | 'people'>('all');
  const [starting, setStarting] = useState(false);
  const toast = useToast();

  const loadList = useCallback(async () => {
    try {
      setList(await api.get<Conversation[]>(`${base}/conversations`));
    } catch (err) {
      toast((err as Error).message, true);
    }
  }, [base, toast]);

  useEffect(() => {
    void loadList();
    const t = window.setInterval(() => void loadList(), 20_000);
    return () => window.clearInterval(t);
  }, [loadList]);

  const changed = useCallback(() => {
    void loadList();
    void pollUnread(base);
  }, [loadList, base]);

  const select = (id: string) =>
    setParams((p) => {
      const q = new URLSearchParams(p);
      if (id) q.set('c', id);
      else q.delete('c');
      return q;
    });

  const shown = (list ?? []).filter((c) =>
    filter === 'all' ? true : filter === 'people' ? c.kind === 'direct' || c.kind === 'team' : c.kind === filter,
  );
  const FILTERS: { key: typeof filter; label: string }[] =
    side === 'staff'
      ? [
          { key: 'all', label: w('all') },
          { key: 'people', label: w('team') },
          { key: 'support', label: w('companies') },
          { key: 'cohort', label: w('cohorts') },
        ]
      : [];

  return (
    <div className={openId ? 'msg-app has-open' : 'msg-app'}>
      <aside className="msg-list" aria-label={w('messages')}>
        <div className="msg-list-head">
          <h2>{w('messages')}</h2>
          <button className="btn primary sm" onClick={() => setStarting(true)}>
            <Icon name="plus" size={13} /> {w('newMessage')}
          </button>
        </div>
        {FILTERS.length > 0 && (
          <div className="msg-filters" role="tablist">
            {FILTERS.map((f) => (
              <button key={f.key} role="tab" aria-selected={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
                {f.label}
                {(() => {
                  const n = (list ?? [])
                    .filter((c) => (f.key === 'all' ? true : f.key === 'people' ? c.kind === 'direct' || c.kind === 'team' : c.kind === f.key))
                    .reduce((s, c) => s + c.unread, 0);
                  return n > 0 ? <span className="msg-dotcount">{n}</span> : null;
                })()}
              </button>
            ))}
          </div>
        )}
        <div className="msg-items">
          {!list ? (
            <div className="msg-empty">…</div>
          ) : shown.length ? (
            shown.map((c) => (
              <button key={c.id} className={c.id === openId ? 'msg-item on' : 'msg-item'} onClick={() => select(c.id)}>
                <ConvMark c={c} />
                <span className="msg-item-main">
                  <span className="msg-item-top">
                    <b>{c.title}</b>
                    {c.lastMessage && <small>{shortWhen(c.lastMessage.at, lang)}</small>}
                  </span>
                  <span className={c.unread ? 'msg-item-last unread' : 'msg-item-last'}>
                    {c.lastMessage ? (
                      <>
                        {c.lastMessage.authorName && <>{c.lastMessage.authorName.split(' ')[0]} : </>}
                        {c.lastMessage.body || '…'}
                      </>
                    ) : (
                      c.subtitle
                    )}
                  </span>
                </span>
                {c.awaitingReply ? (
                  <span className="msg-await" title={w('awaiting')} />
                ) : c.unread > 0 ? (
                  <span className="msg-unread">{c.unread}</span>
                ) : null}
              </button>
            ))
          ) : (
            <div className="msg-empty">{w('none')}</div>
          )}
        </div>
      </aside>

      <section className="msg-thread-wrap">
        {openId ? (
          <Thread
            key={openId}
            base={base}
            id={openId}
            side={side}
            lang={lang}
            w={w}
            onBack={() => select('')}
            onChanged={changed}
          />
        ) : (
          <div className="msg-pick">
            <Icon name="mail" size={28} />
            <p>{w('pick')}</p>
          </div>
        )}
      </section>

      {starting && (
        <StartModal
          base={base}
          side={side}
          w={w}
          onClose={() => setStarting(false)}
          onOpen={(c) => {
            setStarting(false);
            void loadList();
            select(c.id);
          }}
        />
      )}
    </div>
  );
}

function ConvMark({ c }: { c: Conversation }) {
  if (c.kind === 'direct') {
    return (
      <span className="msg-mark round" style={{ background: colourOf(c.title) }}>
        {initialsOf(c.title)}
      </span>
    );
  }
  return (
    <span className={`msg-mark k-${c.kind}`} style={c.kind === 'support' ? { background: colourOf(c.title) } : undefined}>
      {c.kind === 'support' ? initialsOf(c.title) : <Icon name={KIND_ICON[c.kind]} size={15} />}
    </span>
  );
}

/* ------------------------------------------------------------------ */

function Thread({
  base,
  id,
  side,
  lang,
  w,
  onBack,
  onChanged,
}: {
  base: string;
  id: string;
  side: 'staff' | 'member';
  lang: 'fr' | 'en';
  w: (k: Word) => string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [conv, setConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastSeen = useRef('');
  const toast = useToast();

  /* La page la plus récente ; les messages plus anciens déjà chargés restent. */
  const refresh = useCallback(async () => {
    try {
      const r = await api.get<{ conversation: Conversation; messages: Message[]; more: boolean }>(`${base}/conversations/${id}`);
      setConv(r.conversation);
      setMessages((prev) => {
        const fresh = new Map(r.messages.map((m) => [m.id, m]));
        const older = prev.filter((m) => !fresh.has(m.id) && (!r.messages[0] || m.createdAt < r.messages[0].createdAt));
        if (!prev.length) setMore(r.more);
        return [...older, ...r.messages];
      });
      const newest = r.messages[r.messages.length - 1]?.id ?? '';
      if (newest !== lastSeen.current || r.conversation.unread > 0) {
        lastSeen.current = newest;
        await api.post(`${base}/conversations/${id}/read`).catch(() => undefined);
        onChanged();
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [base, id, onChanged]);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(t);
  }, [refresh]);

  /* Rester en bas quand on y est ; ne pas arracher la lecture d'un ancien message. */
  useEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const earlier = async () => {
    const first = messages[0];
    if (!first) return;
    const el = scroller.current;
    const before = el ? el.scrollHeight - el.scrollTop : 0;
    const r = await api.get<{ messages: Message[]; more: boolean }>(`${base}/conversations/${id}?before=${encodeURIComponent(first.createdAt)}`);
    atBottom.current = false;
    setMessages((prev) => [...r.messages.filter((m) => !prev.some((p) => p.id === m.id)), ...prev]);
    setMore(r.more);
    requestAnimationFrame(() => {
      if (el) el.scrollTop = el.scrollHeight - before;
    });
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const m = await api.post<Message>(`${base}/conversations/${id}/messages`, { body });
      atBottom.current = true;
      setMessages((prev) => [...prev, m]);
      setDraft('');
      lastSeen.current = m.id;
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSending(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      const m = await api.patch<Message>(`${base}/messages/${editing.id}`, { body: editing.body });
      setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
      setEditing(null);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  const remove = async (m: Message) => {
    await api.del(`${base}/messages/${m.id}`).catch((err) => toast((err as Error).message, true));
    void refresh();
  };
  const hide = async (m: Message) => {
    await api.post(`${base}/messages/${m.id}/hide`, { hidden: !m.hidden }).catch((err) => toast((err as Error).message, true));
    void refresh();
  };

  const moderates = side === 'staff' && (conv?.kind === 'cohort' || conv?.kind === 'support');
  const byDay = useMemo(() => {
    const out: { day: string; items: Message[] }[] = [];
    for (const m of messages) {
      const day = new Date(m.createdAt).toDateString();
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [messages]);

  if (error) return <div className="msg-pick">{error}</div>;
  if (!conv) return <div className="msg-pick">…</div>;

  const who = conv.kind === 'cohort' ? w('cohortWho') : conv.kind === 'support' ? (side === 'staff' ? w('supportWho') : conv.subtitle) : conv.subtitle;

  return (
    <div className="msg-thread">
      <header className="msg-thread-head">
        <button className="btn ghost icon sm msg-back" aria-label={w('back')} onClick={onBack}>
          <Icon name="chevronLeft" size={16} />
        </button>
        <ConvMark c={conv} />
        <div className="msg-thread-title">
          <b>{conv.title}</b>
          <span>{who}</span>
        </div>
      </header>

      <div
        className="msg-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {more && (
          <button className="btn ghost sm msg-earlier" onClick={earlier}>
            {w('earlier')}
          </button>
        )}
        {byDay.map((d) => (
          <div key={d.day} className="msg-day">
            <div className="msg-day-label">{dayLabel(d.items[0]!.createdAt, lang, w)}</div>
            {d.items.map((m, i) => {
              const prev = d.items[i - 1];
              const grouped = prev && prev.authorId === m.authorId && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
              const gone = m.deleted || (m.hidden && !m.body);
              return (
                <div key={m.id} className={`msg-row${m.mine ? ' mine' : ''}${grouped ? ' grouped' : ''}`}>
                  {!m.mine && !grouped && (
                    <span className="msg-mark round sm" style={{ background: colourOf(m.authorName) }}>
                      {initialsOf(m.authorName)}
                    </span>
                  )}
                  <div className="msg-bubble-wrap">
                    {!m.mine && !grouped && (
                      <div className="msg-author">
                        <b>{m.authorName}</b>
                        {m.authorOrg && <span className={m.authorOrg === 'CEED' ? 'msg-org ceed' : 'msg-org'}>{m.authorOrg}</span>}
                      </div>
                    )}
                    {editing?.id === m.id ? (
                      <div className="msg-edit">
                        <textarea
                          className="input"
                          value={editing.body}
                          autoFocus
                          onChange={(e) => setEditing({ id: m.id, body: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void saveEdit();
                            }
                            if (e.key === 'Escape') setEditing(null);
                          }}
                        />
                        <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                          <button className="btn ghost sm" onClick={() => setEditing(null)}>{w('cancel')}</button>
                          <button className="btn primary sm" onClick={saveEdit}>{w('save')}</button>
                        </div>
                      </div>
                    ) : (
                      <div className={`msg-bubble${gone ? ' gone' : ''}${m.hidden && m.body ? ' hidden' : ''}`}>
                        {m.deleted ? w('removed') : m.hidden && !m.body ? w('hiddenByTeam') : m.body}
                        <span className="msg-time">
                          {new Date(m.createdAt).toLocaleTimeString(lang === 'fr' ? 'fr-FR' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}
                          {m.editedAt && !m.deleted && ` · ${w('edited')}`}
                        </span>
                        {m.hidden && m.body && <span className="msg-hidden-note">{w('hiddenNote')}</span>}
                      </div>
                    )}
                    {!gone && editing?.id !== m.id && (m.mine || moderates) && (
                      <div className="msg-actions">
                        {m.mine && (
                          <>
                            <button onClick={() => setEditing({ id: m.id, body: m.body })}>{w('edit')}</button>
                            <button onClick={() => remove(m)}>{w('remove')}</button>
                          </>
                        )}
                        {!m.mine && moderates && <button onClick={() => hide(m)}>{m.hidden ? w('unhide') : w('hide')}</button>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {conv.readOnly ? (
        <div className="msg-readonly">
          <Icon name="info" size={14} /> {w('readOnly')}
        </div>
      ) : (
        <div className="msg-composer">
          <textarea
            className="input"
            rows={1}
            placeholder={w('write')}
            value={draft}
            title={w('enterHint')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button className="btn primary" disabled={!draft.trim() || sending} onClick={send} aria-label={w('send')}>
            <Icon name="send" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function StartModal({
  base,
  side,
  w,
  onClose,
  onOpen,
}: {
  base: string;
  side: 'staff' | 'member';
  w: (k: Word) => string;
  onClose: () => void;
  onOpen: (c: Conversation) => void;
}) {
  const [q, setQ] = useState('');
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [group, setGroup] = useState<{ title: string; ids: string[] } | null>(null);
  const toast = useToast();

  useEffect(() => {
    const t = window.setTimeout(() => {
      api
        .get<Contact[]>(`${base}/contacts?q=${encodeURIComponent(q)}`)
        .then(setContacts)
        .catch((err) => toast((err as Error).message, true));
    }, 200);
    return () => window.clearTimeout(t);
  }, [base, q, toast]);

  const start = async (body: Record<string, unknown>) => {
    try {
      onOpen(await api.post<Conversation>(`${base}/conversations`, body));
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const people = (contacts ?? []).filter((c) => c.kind === 'direct');
  const companies = (contacts ?? []).filter((c) => c.kind === 'support');

  if (group) {
    return (
      <Modal
        title={w('group')}
        onClose={onClose}
        onBack={() => setGroup(null)}
        footer={
          <>
            <button className="btn ghost" onClick={onClose}>{w('cancel')}</button>
            <button
              className="btn primary"
              disabled={!group.title.trim() || !group.ids.length}
              onClick={() => start({ kind: 'team', title: group.title, memberIds: group.ids })}
            >
              {w('create')}
            </button>
          </>
        }
      >
        <div className="field">
          <label>{w('groupName')}</label>
          <input className="input" value={group.title} autoFocus onChange={(e) => setGroup({ ...group, title: e.target.value })} />
        </div>
        <div className="msg-picks">
          {people.map((p) => (
            <label key={p.id} className="msg-pick-row">
              <input
                type="checkbox"
                checked={group.ids.includes(p.id)}
                onChange={(e) => setGroup({ ...group, ids: e.target.checked ? [...group.ids, p.id] : group.ids.filter((x) => x !== p.id) })}
              />
              <span className="msg-mark round sm" style={{ background: colourOf(p.name) }}>{initialsOf(p.name)}</span>
              <span className="msg-item-main">
                <b>{p.name}</b>
                <span className="msg-item-last">{p.detail}</span>
              </span>
            </label>
          ))}
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={w('newMessage')} onClose={onClose}>
      <input
        className="input"
        placeholder={side === 'staff' ? `${w('search')} — ${w('searchCompany').toLowerCase()}` : w('search')}
        value={q}
        autoFocus
        onChange={(e) => setQ(e.target.value)}
      />
      {side === 'staff' && (
        <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setGroup({ title: '', ids: [] })}>
          <Icon name="users" size={13} /> {w('group')}
        </button>
      )}
      <div className="msg-picks">
        {!contacts ? (
          <div className="msg-empty">…</div>
        ) : !contacts.length ? (
          <div className="msg-empty">{w('noContact')}</div>
        ) : (
          <>
            {companies.map((c) => (
              <button key={`${c.id}:${c.centerId ?? ''}`} className="msg-pick-row" onClick={() => start({ kind: 'support', orgId: c.id, centerId: c.centerId })}>
                <span className="msg-mark k-support" style={{ background: colourOf(side === 'staff' ? c.name : c.detail) }}>
                  {initialsOf(side === 'staff' ? c.name : c.detail)}
                </span>
                <span className="msg-item-main">
                  <b>{c.name}</b>
                  <span className="msg-item-last">{c.detail}</span>
                </span>
              </button>
            ))}
            {people.map((p) => (
              <button key={p.id} className="msg-pick-row" onClick={() => start({ kind: 'direct', withId: p.id })}>
                <span className="msg-mark round sm" style={{ background: colourOf(p.name) }}>{initialsOf(p.name)}</span>
                <span className="msg-item-main">
                  <b>{p.name}</b>
                  <span className="msg-item-last">{p.detail}</span>
                </span>
              </button>
            ))}
          </>
        )}
      </div>
    </Modal>
  );
}
