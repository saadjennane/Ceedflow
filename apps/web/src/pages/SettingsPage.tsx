import {
  ACCOUNT_STATE_LABEL,
  HOUSE_LETTERS,
  TASK_GIVEN_VARIABLES,
  TASK_LATE_VARIABLES,
  TASKS_GIVEN_VARIABLES,
  TASK_WAITING_VARIABLES,
  type HouseLetter,
  type HouseLetterKey,
  type ProgramWithEditions,
  STAFF_ROLES,
  STAFF_ROLE_HINT,
  STAFF_ROLE_LABEL,
  isWorkspaceAdmin,
  type StaffMember,
  type StaffRole,
} from '@ceed/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAccount } from '../lib/account';
import { ApiError, api } from '../lib/api';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { initials } from './directory/DirectoryPage';
import { Template } from './builder/panels/Template';
import { TestSpace } from './TestSpace';
import { SheetSettings } from './SheetSettings';
import { KnowledgeSettings } from './knowledge/KnowledgeSettings';
import { CenterSettings } from './CenterSettings';
import { AwaySetting } from './AwaySetting';
import { MessageEmailSetting } from '../ui/MessageEmailSetting';
import { Icon } from '../ui/Icon';
import { Modal, useToast } from '../ui/Overlays';
import '../ui/builder.css';
import '../ui/directory.css';

interface Invite {
  email: string;
  password: string;
}

interface Binned {
  batch: string;
  at: string;
  by: string;
  daysLeft: number;
  items: { what: string; label: string }[];
}

/** How a deletion reads back: what went, in the order somebody would say it. */
const WHAT: Record<string, string> = {
  person: 'person',
  organisation: 'page',
  candidacy: 'application',
  programme: 'programme',
  edition: 'edition',
};

/**
 * La corbeille, et ce qu'on en ressort.
 *
 * Here rather than beside each list, because a deletion takes several things
 * at once — a founder leaves with their page and their application — and the
 * only screen where that act can be read back whole is one that holds all of
 * them. Putting it back is one button for the same reason.
 */
function Trash({ mayManage }: { mayManage: boolean }) {
  const bin = useAsync(() => api.get<Binned[]>('/api/trash'), 'trash');
  const [busy, setBusy] = useState('');
  const toast = useToast();

  if (!mayManage) return null;
  const rows = bin.data ?? [];

  const put = async (batch: string) => {
    setBusy(batch);
    try {
      await api.post(`/api/trash/${batch}/restore`, {});
      bin.reload();
      toast('Put back.');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="card card-pad stack" style={{ maxWidth: 880, gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 16, margin: 0 }}>Trash</h2>
        <p className="faint" style={{ margin: '2px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
          Nothing deleted leaves for thirty days. What went together comes back together — a founder returns with the
          page and the application that left with them, and with their way in. A juror's seat on a sitting does not:
          the sitting is not theirs to take away.
        </p>
      </div>

      {!rows.length ? (
        <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>Nothing has been deleted.</p>
      ) : (
        <div className="rows">
          {rows.map((row) => (
            <div className="rowcard row" key={row.batch} style={{ padding: '9px 12px', gap: 10 }}>
              <span style={{ flex: 1, fontSize: 13 }}>
                <strong>{row.items[0]?.label}</strong>
                {row.items.length > 1 && (
                  <span className="faint">
                    {' '}
                    · with {row.items.length - 1} more ({row.items.slice(1).map((i) => WHAT[i.what] ?? i.what).join(', ')})
                  </span>
                )}
              </span>
              <span className="faint" style={{ fontSize: 12.5 }}>
                {formatDate(row.at.slice(0, 10))}
                {row.by ? ` · ${row.by}` : ''}
              </span>
              <span className={row.daysLeft <= 3 ? 'badge warn num' : 'badge num'} title="Days before it is gone for good">
                {row.daysLeft}d
              </span>
              <button className="btn sm" disabled={busy === row.batch} onClick={() => void put(row.batch)}>
                <Icon name="check" size={13} /> Put back
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * Voir ce qu'une startup voit, sans devenir elle.
 *
 * Twenty-four founders are about to read a page CEED has only ever seen from
 * the other side. This opens that page — in its own window, because what is
 * being checked is a whole page: its tabs, where it opens, what is above the
 * fold. Seen through a porthole it would be a different page.
 *
 * Read-only, and that is the point: being able to deposit a document in
 * somebody's file to find out whether their page reads right would be a cure
 * worse than the doubt.
 */
function AsStartup() {
  const programs = useAsync(() => api.get<ProgramWithEditions[]>('/api/programs'), 'programs');
  const [editionId, setEditionId] = useState('');
  const [candidateId, setCandidateId] = useState('');

  const editions = (programs.data ?? []).flatMap((p) =>
    p.editions.map((e) => ({ id: e.id, label: `${p.name} — ${e.name}` })),
  );
  const startups = useAsync(
    async () => (editionId ? api.get<{ id: string; orgName: string }[]>(`/api/editions/${editionId}/candidates`) : []),
    editionId,
  );

  return (
    <section className="card card-pad stack" style={{ maxWidth: 880, gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 16, margin: 0 }}>Open as a startup</h2>
        <p className="faint" style={{ margin: '2px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
          Their own page, in its own window, exactly as they see it — where it opens, what is asked of them, what they
          have already sent. Read-only: nothing there can be filled in on their behalf.
        </p>
      </div>

      <div className="row wrap" style={{ gap: 8 }}>
        <select
          className="input"
          style={{ flex: 1, minWidth: 220 }}
          aria-label="Which edition"
          value={editionId}
          onChange={(e) => {
            setEditionId(e.target.value);
            setCandidateId('');
          }}
        >
          <option value="">Pick an edition…</option>
          {editions.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>

        <select
          className="input"
          style={{ flex: 1, minWidth: 220 }}
          aria-label="Which startup"
          disabled={!editionId}
          value={candidateId}
          onChange={(e) => setCandidateId(e.target.value)}
        >
          <option value="">{editionId ? 'Pick a startup…' : 'An edition first'}</option>
          {(startups.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.orgName}
            </option>
          ))}
        </select>

        {/* Un lien, pas un bouton : on l'ouvre où l'on veut, et le navigateur
            ne le prend pas pour une fenêtre surgie de nulle part. */}
        <a
          className="btn primary"
          href={candidateId ? `/as/${candidateId}` : undefined}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!candidateId}
          style={candidateId ? undefined : { opacity: 0.45, pointerEvents: 'none' }}
        >
          <Icon name="eye" size={14} /> Open their page
        </a>
      </div>
    </section>
  );
}

/**
 * The workspace's own settings. Who is at CEED and what each of them may do,
 * because that is the part that decides everything else on the screens around
 * it.
 */
export function SettingsPage() {
  const { me } = useAccount();
  const navigate = useNavigate();
  const [team, setTeam] = useState<StaffMember[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  const mayManage = isWorkspaceAdmin(me?.account.staffRole ?? 'observer');

  const tabs = [
    { key: 'team', label: 'Team' },
    { key: 'centre', label: 'Centre' },
    { key: 'account', label: 'My account' },
    { key: 'letters', label: 'Letters' },
    { key: 'sheet', label: 'Startup sheet' },
    { key: 'knowledge', label: 'Knowledge Base' },
    ...(mayManage ? [{ key: 'test', label: 'Test space' }] : []),
    { key: 'preview', label: 'Open as a startup' },
    { key: 'trash', label: 'Trash' },
  ];
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') ?? 'team';
  const tab = tabs.some((t) => t.key === asked) ? asked : 'team';

  const load = async () => setTeam(await api.get<StaffMember[]>('/api/staff'));
  useEffect(() => {
    void load();
  }, []);

  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await run();
      await load();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="faint" style={{ margin: '3px 0 0', fontSize: 13 }}>
            The CEED workspace and who holds it.
          </p>
        </div>
      </header>

      {/* Un onglet par sujet plutôt qu'une page qui n'en finit pas ; l'onglet
          ouvert vit dans l'adresse, pour qu'un lien mène là où l'on était. */}
      <nav className="tabbar" role="tablist" aria-label="Settings">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? 'tab on' : 'tab'}
            onClick={() => setParams({ tab: t.key }, { replace: true })}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="page-body stack" style={{ gap: 16 }}>
        {tab === 'team' && (
          <>
        {/* A list of a handful of people, not a table: past a readable width the
            name and its controls drift to opposite edges of the screen. */}
        <section className="card" style={{ maxWidth: 880 }}>
          <div className="rowcard-head" style={{ padding: '13px 16px' }}>
            <div style={{ flex: 1 }}>
              <h2 style={{ fontSize: 16 }}>The CEED team</h2>
              <p className="faint" style={{ margin: '2px 0 0', fontSize: 12.5 }}>
                Everyone who can sign in to this workspace, and on what terms.
              </p>
            </div>
            {mayManage && (
              <button className="btn primary sm" onClick={() => setAdding(true)}>
                <Icon name="plus" size={13} /> Add someone
              </button>
            )}
          </div>

          <div className="rows" style={{ padding: 12 }}>
            {!mayManage && (
              <p className="faint" style={{ margin: '0 0 6px', fontSize: 12.5, lineHeight: 1.5 }}>
                Only an administrator adds colleagues or changes what they may do.
              </p>
            )}

            {team === null ? (
              <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>Loading…</p>
            ) : (
              team.map((m) => {
                const isMe = m.accountId === me?.account.id;
                return (
                  <div className="rowcard team-row" key={m.accountId}>
                    <span className="rec-mark">{initials(m.person.name)}</span>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>
                        {m.person.name}
                        {isMe && <span className="faint" style={{ fontWeight: 400 }}> · you</span>}
                      </div>
                      <div className="faint team-who" title={m.email}>
                        {m.email}
                      </div>
                    </div>

                    {mayManage && !isMe ? (
                      <select
                        className="input"
                        value={m.role}
                        title={STAFF_ROLE_HINT[m.role]}
                        disabled={busy === m.accountId}
                        onChange={(e) =>
                          act(m.accountId, () =>
                            api.patch(`/api/staff/${m.accountId}`, { role: e.target.value as StaffRole }),
                          )
                        }
                      >
                        {STAFF_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {STAFF_ROLE_LABEL[r]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="badge" title={STAFF_ROLE_HINT[m.role]}>
                        {STAFF_ROLE_LABEL[m.role]}
                      </span>
                    )}

                    <span className={m.state === 'claimed' ? 'badge ok' : 'badge'} style={{ flexShrink: 0 }}>
                      {ACCOUNT_STATE_LABEL[m.state]}
                    </span>

                    {mayManage && !isMe && (
                      <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                        {m.state !== 'claimed' && (
                          <button
                            className="btn sm"
                            title="Issue a new provisional password"
                            disabled={busy === m.accountId}
                            onClick={() =>
                              act(m.accountId, async () => {
                                const res = await api.post<{ invite: Invite }>(`/api/staff/${m.accountId}/invite`);
                                setInvite(res.invite);
                              })
                            }
                          >
                            <Icon name="send" size={13} />
                          </button>
                        )}
                        <button
                          className="btn sm"
                          title="Take them off the CEED team"
                          disabled={busy === m.accountId}
                          onClick={() =>
                            act(m.accountId, async () => {
                              await api.del(`/api/staff/${m.accountId}`);
                              toast(`${m.person.name} is off the CEED team.`);
                            })
                          }
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="rowcard-head" style={{ padding: '10px 16px', borderTop: '1px solid var(--line)' }}>
            <p className="faint" style={{ margin: 0, fontSize: 12, lineHeight: 1.6 }}>
              Taking somebody off the team withdraws their way into this workspace. Their record and their account
              stay — they may still be a mentor, sit on a jury, or look after an organisation page.
            </p>
          </div>
        </section>
          </>
        )}

        {tab === 'account' && (
          <>
        {/* Your own account, under the list of everybody else's. Signing out
            lives here because this is where somebody looks for it — the control
            in the sidebar is a shortcut, not the place it is filed. */}
        <section className="card card-pad stack" style={{ maxWidth: 880, gap: 12 }}>
          <div>
            <h2 style={{ fontSize: 16, margin: 0 }}>Your account</h2>
            <p className="faint" style={{ margin: '2px 0 0', fontSize: 12.5 }}>
              {me?.account.email}
              {me?.account.staffRole ? ` · ${STAFF_ROLE_LABEL[me.account.staffRole]}` : ''}
            </p>
          </div>

          <div className="row" style={{ gap: 7 }}>
            <Link className="btn sm" to="/me">
              <Icon name="edit" size={13} /> Your profile and password
            </Link>
            <button
              className="btn sm"
              onClick={async () => {
                await api.post('/api/auth/logout');
                navigate('/login', { replace: true });
              }}
            >
              <Icon name="x" size={13} /> Sign out
            </button>
          </div>

          <p className="faint" style={{ margin: 0, fontSize: 12, lineHeight: 1.6 }}>
            Signing out ends this session on this browser only. Sessions you have open elsewhere stay open — change
            your password to end all of them at once.
          </p>
        </section>
        {me?.account.staffRole && <AwaySetting />}
        <MessageEmailSetting />
          </>
        )}

        {tab === 'centre' && <CenterSettings mayManage={mayManage} />}

        {tab === 'letters' && <HouseLetters mayManage={mayManage} />}

        {tab === 'sheet' && <SheetSettings />}

        {tab === 'knowledge' && <KnowledgeSettings mayManage={mayManage} />}

        {tab === 'test' && <TestSpace />}

        {tab === 'preview' && <AsStartup />}

        {tab === 'trash' && <Trash mayManage={mayManage} />}
      </div>

      {adding && (
        <AddStaffModal
          onClose={() => setAdding(false)}
          onAdded={(issued) => {
            setAdding(false);
            setInvite(issued);
            void load();
          }}
        />
      )}

      {invite && <InviteHandover invite={invite} onClose={() => setInvite(null)} />}
    </>
  );
}

/* ------------------------------------------------------------------ */

function AddStaffModal({
  onClose,
  onAdded,
}: {
  onClose: () => void;
  onAdded: (invite: Invite | null) => void;
}) {
  const [draft, setDraft] = useState({ name: '', email: '', role: 'editor' as StaffRole });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const set = (partial: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...partial }));

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      const res = await api.post<{ invite: Invite | null; promoted: boolean }>('/api/staff', draft);
      toast(
        res.promoted
          ? `${draft.name} already had an account — they are on the CEED team now.`
          : `${draft.name} is on the CEED team.`,
      );
      onAdded(res.invite);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Add someone to the CEED team"
      subtitle="They get a way into this workspace, with a password they replace on arrival."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={saving || !draft.name.trim() || !draft.email.trim()} onClick={save}>
            {saving ? 'One moment…' : 'Add them'}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <div className="field">
          <label>Full name</label>
          <input
            className={errors.name ? 'input bad' : 'input'}
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
          />
          {errors.name && <div style={{ color: 'var(--stop)', fontSize: 12 }}>{errors.name}</div>}
        </div>

        <div className="field">
          <label>Email</label>
          <input
            className={errors.email ? 'input bad' : 'input'}
            type="email"
            value={draft.email}
            onChange={(e) => set({ email: e.target.value })}
          />
          {errors.email ? (
            <div style={{ color: 'var(--stop)', fontSize: 12 }}>{errors.email}</div>
          ) : (
            <div className="hint">This is what they sign in with.</div>
          )}
        </div>

        <div className="field">
          <label>What they may do</label>
          <select className="input" value={draft.role} onChange={(e) => set({ role: e.target.value as StaffRole })}>
            {STAFF_ROLES.map((r) => (
              <option key={r} value={r}>
                {STAFF_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
          <div className="hint">{STAFF_ROLE_HINT[draft.role]}</div>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function InviteHandover({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  const toast = useToast();
  const copy = () => {
    void navigator.clipboard?.writeText(`${invite.email} · ${invite.password}`);
    toast('Email and password copied.');
  };

  return (
    <Modal
      title="They can come in"
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn" onClick={copy}>
            <Icon name="copy" size={13} /> Copy both
          </button>
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <div className="callout warn">
          <Icon name="alert" size={15} />
          <div>
            <strong>Pass this on now.</strong> The password is hashed the moment it is saved — this screen is the only
            place it will ever be readable.
          </div>
        </div>
        <div className="rowcard stack" style={{ gap: 6, padding: 11 }}>
          <div>
            <div className="faint" style={{ fontSize: 11.5 }}>Signs in with</div>
            <div style={{ fontSize: 12.5, overflowWrap: 'anywhere' }}>{invite.email}</div>
          </div>
          <div>
            <div className="faint" style={{ fontSize: 11.5 }}>Password</div>
            <code className="num" style={{ fontSize: 15 }}>{invite.password}</code>
          </div>
        </div>
        <p className="faint" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5 }}>
          They will be asked to replace it the first time they sign in, and nothing in the workspace opens until they
          have.
        </p>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Le courrier de la maison                                            */
/* ------------------------------------------------------------------ */

const LETTER_SAYS: Record<HouseLetterKey, { title: string; what: string; help: string }> = {
  task_given: {
    title: 'When a task is given',
    what: 'Goes out at the moment somebody is given a task — once, and only if the box was ticked.',
    help: 'What the person reads the day the task lands on them.',
  },
  tasks_given: {
    title: 'When several tasks are given at once',
    what: 'One letter per person listing all their tasks from a meeting, when the Meeting Assistant creates them with “Email each person” ticked.',
    help: 'What each person reads about everything a meeting gave them.',
  },
  task_stuck: {
    title: 'When a task is stuck',
    what: 'Goes to the colleague asked to unblock a task, the moment it is marked stuck.',
    help: 'What blocks it, and where to open it.',
  },
  task_to_validate: {
    title: 'When a task is to validate',
    what: 'Goes to the colleague asked to validate a task, the moment it is sent for validation.',
    help: 'The note left for them, and where to validate it.',
  },
  task_late: {
    title: 'When a task is late',
    what: 'One letter per person rather than one per task, the morning after the date passes, and again a week later if it is still open.',
    help: 'Everything of theirs past its date, in one message.',
  },
};

const VARIABLES: Record<HouseLetterKey, typeof TASK_GIVEN_VARIABLES | typeof TASK_LATE_VARIABLES | typeof TASKS_GIVEN_VARIABLES | typeof TASK_WAITING_VARIABLES> = {
  task_stuck: TASK_WAITING_VARIABLES,
  task_to_validate: TASK_WAITING_VARIABLES,
  task_given: TASK_GIVEN_VARIABLES,
  tasks_given: TASKS_GIVEN_VARIABLES,
  task_late: TASK_LATE_VARIABLES,
};

/**
 * Les lettres qui ne sont d'aucun programme.
 *
 * Celles du tunnel se règlent dans la brique qui les envoie, parce qu'elles
 * appartiennent à cette étape. Une tâche se donne depuis une fiche, depuis un
 * programme ou depuis la page des tâches : son courrier est le même partout,
 * et c'est ici qu'il s'écrit.
 */
function HouseLetters({ mayManage }: { mayManage: boolean }) {
  const letters = useAsync(() => api.get<HouseLetter[]>('/api/house-letters'), 'house-letters');
  const [draft, setDraft] = useState<Record<string, HouseLetter>>({});
  const [busy, setBusy] = useState('');
  const toast = useToast();

  if (!mayManage || !letters.data) return null;

  /* Ce qu'on est en train d'écrire prime sur ce qui est enregistré : sans ça,
     chaque frappe serait reprise par la réponse du serveur. */
  const now = (key: HouseLetterKey): HouseLetter =>
    draft[key] ?? letters.data!.find((l) => l.key === key)!;

  const edit = (key: HouseLetterKey, patch: Partial<HouseLetter>) =>
    setDraft((d) => ({ ...d, [key]: { ...now(key), ...patch } }));

  const save = async (key: HouseLetterKey) => {
    setBusy(key);
    const { subject, body, enabled } = now(key);
    try {
      await api.patch(`/api/house-letters/${key}`, { subject, body, enabled });
      setDraft((d) => {
        const { [key]: _gone, ...rest } = d;
        return rest;
      });
      letters.reload();
      toast('Saved.');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="card card-pad stack" style={{ maxWidth: 880, gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 16, margin: 0 }}>Letters about tasks</h2>
        <p className="faint" style={{ margin: '2px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
          A task sits in this workspace, and the people it is given to are not all in it every day. These two
          messages are what reaches them — written once here, the same from wherever a task is given.
        </p>
      </div>

      {HOUSE_LETTERS.map((key) => {
        const letter = now(key);
        const dirty = Boolean(draft[key]);
        return (
          <div key={key} className="stack" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <div className="row" style={{ gap: 10 }}>
              <div style={{ flex: 1 }}>
                <h3 style={{ fontSize: 14, margin: 0 }}>{LETTER_SAYS[key].title}</h3>
                <p className="faint" style={{ margin: '2px 0 0', fontSize: 12.5, lineHeight: 1.5 }}>
                  {LETTER_SAYS[key].what}
                </p>
              </div>
              {/* Éteindre, plutôt que vider le gabarit pour arrêter les envois
                  — et le retrouver entier le jour où on les reprend. */}
              <label className="row" style={{ gap: 6, cursor: 'pointer', fontSize: 12.5, flexShrink: 0 }}>
                <input
                  type="checkbox"
                  checked={letter.enabled}
                  onChange={(e) => edit(key, { enabled: e.target.checked })}
                />
                {letter.enabled ? 'On' : 'Off'}
              </label>
            </div>

            <Template
              label="The message"
              help={LETTER_SAYS[key].help}
              value={letter.body}
              onChange={(body) => edit(key, { body })}
              subject={letter.subject}
              onSubject={(subject) => edit(key, { subject })}
              variables={VARIABLES[key]}
            />

            <div className="row" style={{ gap: 8 }}>
              <button className="btn primary sm" disabled={!dirty || busy === key} onClick={() => void save(key)}>
                {busy === key ? 'Saving…' : 'Save'}
              </button>
              {letter.updatedAt && !dirty && (
                <span className="faint" style={{ fontSize: 12 }}>
                  Last changed {formatDate(letter.updatedAt)}
                  {letter.updatedByName ? ` by ${letter.updatedByName}` : ''}.
                </span>
              )}
              {dirty && <span className="faint" style={{ fontSize: 12 }}>Not saved yet.</span>}
            </div>
          </div>
        );
      })}
    </section>
  );
}
