/**
 * Experts : le réseau du centre. L'annuaire des experts validés, les
 * inscriptions reçues par le lien, qui attendent qu'on les valide, et qui a
 * contacté qui.
 */
import {
  EXPERT_CORE_LABEL,
  EXPERT_CORE_KEYS,
  FORM_LANGS,
  FORM_LANG_NAME,
  FIELD_TYPES,
  FIELD_TYPE_LABEL,
  EXPERT_WELCOME_VARIABLES,
  idOf,
  type FieldType,
  type FormField,
  type ExpertDetail,
  type ExpertForm,
  type ExpertRow,
  type ExpertSkill,
} from '@ceed/shared';
import { Fragment, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAccount } from '../../lib/account';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { TagField, TextArea, TextField } from '../../ui/Field';
import { Icon } from '../../ui/Icon';
import { useQuestionRows } from '../../ui/QuestionRows';
import { ConfirmDialog, Drawer, Modal, useToast } from '../../ui/Overlays';
import { SearchBox } from '../../ui/SearchBox';
import { FormLanguages } from '../../ui/FormLanguages';
import { PeoplePicker } from '../directory/PeoplePicker';
import { ExpertAvatar } from '../../ui/ExpertAvatar';
import { ContactsReport } from './ContactsReport';
import { SkillPicker } from './SkillPicker';
import '../../ui/builder.css';
import '../../ui/experts.css';

type Tab = 'directory' | 'review' | 'declined' | 'contacts';

export const joinUrl = (token: string) => `${window.location.origin}/experts/join/${token}`;

export function ExpertsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (['directory', 'review', 'declined', 'contacts'].includes(params.get('tab') ?? '') ? params.get('tab') : 'directory') as Tab;
  const role = useAccount().me?.account.staffRole;
  const canWrite = role === 'admin' || role === 'editor';
  const experts = useAsync(() => api.get<ExpertRow[]>('/api/experts'), 'experts');
  const skills = useAsync(() => api.get<ExpertSkill[]>('/api/experts/skills'), 'expert-skills');
  const settings = useAsync(() => api.get<{ token: string; form: ExpertForm }>('/api/experts/settings'), 'expert-settings');
  const [open, setOpen] = useState<string | null>(params.get('open'));
  const [adding, setAdding] = useState(false);
  const [editingSkills, setEditingSkills] = useState(false);
  const [editingForm, setEditingForm] = useState(false);
  const toast = useToast();

  /* Filtrer par la langue de l'inscription, quand le formulaire en offre plusieurs. */
  const formBase = settings.data?.form.baseLang ?? 'fr';
  const langOf = (x: ExpertRow) => x.lang || formBase;
  const multilingual = (settings.data?.form.languages ?? []).some((l) => l !== formBase) || (experts.data ?? []).some((x) => x.lang && x.lang !== formBase);
  const [langFilter, setLangFilter] = useState('');
  const all = (experts.data ?? []).filter((x) => !langFilter || langOf(x) === langFilter);
  const pending = all.filter((x) => x.status === 'pending');
  const reload = () => {
    experts.reload();
    skills.reload();
  };

  const copyLink = async () => {
    if (!settings.data) return;
    await navigator.clipboard.writeText(joinUrl(settings.data.token)).catch(() => undefined);
    toast('Sign-up link copied.');
  };

  return (
    <>
      <header className="topbar">
        <div>
          <h1>Experts</h1>
          <span className="faint" style={{ fontSize: 12.5 }}>The experts your startups can reach, and what they know.</span>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={copyLink} disabled={!settings.data}>
            <Icon name="link" size={13} /> Copy sign-up link
          </button>
          {canWrite && (
            <>
              <button className="btn sm" onClick={() => setEditingForm(true)}>
                <Icon name="form" size={13} /> Form
              </button>
              <button className="btn sm" onClick={() => setEditingSkills(true)}>
                <Icon name="star" size={13} /> Skills
                {(skills.data ?? []).some((s) => !s.official) && <span className="badge warn">{(skills.data ?? []).filter((s) => !s.official).length}</span>}
              </button>
              <button className="btn sm primary" onClick={() => setAdding(true)}>
                <Icon name="plus" size={13} /> Add expert
              </button>
            </>
          )}
        </div>
      </header>
      <nav className="tabbar" role="tablist" aria-label="Experts">
        {(
          [
            ['directory', 'Directory', all.filter((x) => x.status === 'approved').length],
            ['review', 'To review', pending.length],
            ['declined', 'Declined', 0],
            ['contacts', 'Contacts', 0],
          ] as const
        ).map(([key, label, n]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'tab on' : 'tab'} onClick={() => setParams(key === 'directory' ? {} : { tab: key })}>
            {label}
            {n > 0 && <span className={key === 'review' ? 'nav-count ok' : 'nav-count'}>{n}</span>}
          </button>
        ))}
      </nav>
      <div className="page stack" style={{ gap: 14, maxWidth: 1100 }}>
        {multilingual && tab !== 'contacts' && (
          <div className="row" style={{ gap: 8 }}>
            <span className="faint" style={{ fontSize: 12.5 }}>Signed up in</span>
            <div className="seg" role="group" aria-label="Language">
              <button className={!langFilter ? 'on' : ''} onClick={() => setLangFilter('')}>
                All
              </button>
              {FORM_LANGS.map((l) => (
                <button key={l} className={langFilter === l ? 'on' : ''} onClick={() => setLangFilter(l)}>
                  {FORM_LANG_NAME[l]}
                </button>
              ))}
            </div>
          </div>
        )}
        {experts.loading ? (
          <div className="faint">Loading…</div>
        ) : experts.error ? (
          <div className="callout warn">{experts.error}</div>
        ) : tab === 'directory' ? (
          <Directory experts={all.filter((x) => x.status === 'approved')} skills={skills.data ?? []} onOpen={setOpen} />
        ) : tab === 'review' ? (
          <Review experts={pending} canWrite={canWrite} onOpen={setOpen} onChanged={reload} link={settings.data ? joinUrl(settings.data.token) : ''} />
        ) : tab === 'declined' ? (
          <Declined experts={all.filter((x) => x.status === 'rejected')} canWrite={canWrite} onOpen={setOpen} onChanged={reload} />
        ) : (
          <ContactsReport />
        )}
      </div>

      {open && <ExpertDrawer id={open} skills={skills.data ?? []} canWrite={canWrite} onClose={() => setOpen(null)} onChanged={reload} />}
      {adding && (
        <AddExpertModal
          skills={skills.data ?? []}
          onClose={() => setAdding(false)}
          onAdded={(x) => {
            setAdding(false);
            reload();
            setOpen(x.id);
          }}
        />
      )}
      {editingSkills && <SkillsModal onClose={() => setEditingSkills(false)} onChanged={reload} />}
      {editingForm && settings.data && (
        <FormDrawer
          settings={settings.data}
          skills={skills.data ?? []}
          onClose={() => setEditingForm(false)}
          onSaved={() => settings.reload()}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Directory                                                           */
/* ------------------------------------------------------------------ */

function Directory({ experts, skills, onOpen }: { experts: ExpertRow[]; skills: ExpertSkill[]; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [skill, setSkill] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return experts.filter(
      (x) =>
        (!skill || x.skills.some((s) => s.id === skill)) &&
        (!q || [x.name, x.jobTitle, x.company, ...x.skills.map((s) => s.label)].some((t) => t.toLowerCase().includes(q))),
    );
  }, [experts, query, skill]);
  const used = skills.filter((s) => s.count > 0);

  if (!experts.length) {
    return (
      <div className="empty">
        <h3>No expert yet</h3>
        Share the sign-up link, or add an expert by hand.
      </div>
    );
  }
  return (
    <>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <SearchBox value={query} onChange={setQuery} placeholder="Search a name, a company, a skill" style={{ flex: 1, minWidth: 220 }} />
        <select className="input" style={{ width: 'auto', maxWidth: 320 }} value={skill} onChange={(e) => setSkill(e.target.value)} aria-label="Skill">
          <option value="">All skills</option>
          {used.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} ({s.count})
            </option>
          ))}
        </select>
      </div>
      {!shown.length ? (
        <div className="empty">Nobody matches.</div>
      ) : (
        <div className="xp-grid">
          {shown.map((x) => (
            <ExpertCard key={x.id} expert={x} onOpen={() => onOpen(x.id)} />
          ))}
        </div>
      )}
    </>
  );
}

function ExpertCard({ expert: x, onOpen, children }: { expert: ExpertRow; onOpen: () => void; children?: React.ReactNode }) {
  return (
    <div className="xp-card card">
      <button className="xp-card-main" onClick={onOpen}>
        <ExpertAvatar name={x.name} photoUrl={x.photoUrl} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <b>{x.name}</b>
          <span className="muted">{[x.jobTitle, x.company].filter(Boolean).join(' · ') || '—'}</span>
        </div>
        {x.contacts > 0 && (
          <span className="badge info" title="Startups that contacted this expert">
            {x.contacts} contact{x.contacts > 1 ? 's' : ''}
          </span>
        )}
      </button>
      {x.skills.length > 0 && (
        <div className="xp-chips">
          {x.skills.slice(0, 4).map((s) => (
            <span key={s.id} className={s.official ? 'xp-chip' : 'xp-chip new'}>
              {s.label}
            </span>
          ))}
          {x.skills.length > 4 && <span className="xp-chip more">+{x.skills.length - 4}</span>}
        </div>
      )}
      {children}
    </div>
  );
}

function Review({
  experts,
  canWrite,
  onOpen,
  onChanged,
  link,
}: {
  experts: ExpertRow[];
  canWrite: boolean;
  onOpen: (id: string) => void;
  onChanged: () => void;
  link: string;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [declining, setDeclining] = useState<ExpertRow | null>(null);
  const act = async (x: ExpertRow, verb: 'approve') => {
    setBusy(x.id);
    try {
      await api.post(`/api/experts/${x.id}/${verb}`, {});
      toast(`${x.name} joins the network — a welcome email is on its way.`);
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy('');
    }
  };
  if (!experts.length) {
    return (
      <div className="empty">
        <h3>Nothing to review</h3>
        Sign-ups from the link land here until someone approves them.
        {link && (
          <div className="copy-line" style={{ justifyContent: 'center', marginTop: 10 }}>
            <a className="copy-line-text" style={{ flex: 'none' }} href={link} target="_blank" rel="noreferrer">
              {link}
            </a>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="xp-grid">
      {experts.map((x) => (
        <ExpertCard key={x.id} expert={x} onOpen={() => onOpen(x.id)}>
          <div className="xp-card-foot">
            <span className="faint">
              {x.source === 'form' ? `Signed up ${formatDate(x.submittedAt ?? x.createdAt)}` : 'Added by the team'}
              {x.recordId && (
                <>
                  {' · '}
                  <Link to={`/directory/${x.recordId}`}>Already in Individuals</Link>
                </>
              )}
            </span>
            {canWrite && (
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm ghost" disabled={busy === x.id} onClick={() => setDeclining(x)}>
                  Decline
                </button>
                <button className="btn sm primary" disabled={busy === x.id} onClick={() => act(x, 'approve')}>
                  <Icon name="check" size={13} /> Approve
                </button>
              </div>
            )}
          </div>
        </ExpertCard>
      ))}
      {declining && <DeclineModal expert={declining} onClose={() => setDeclining(null)} onDone={onChanged} />}
    </div>
  );
}

/**
 * Refuser : par défaut, rien n'entre dans l'annuaire. Garder la personne dans
 * Individuals est un choix qu'on fait ici, à la main.
 */
function DeclineModal({ expert: x, onClose, onDone }: { expert: ExpertRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const decline = async (keep: boolean) => {
    setBusy(true);
    try {
      await api.post(`/api/experts/${x.id}/decline`, { keep });
      toast(keep ? `${x.name} declined — kept in Individuals.` : `${x.name} declined.`);
      onDone();
      onClose();
    } catch (err) {
      toast((err as Error).message, true);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Decline ${x.name}?`}
      subtitle={
        x.recordId
          ? 'They stay in Individuals, where they already were — only the sign-up is declined.'
          : 'Nothing is added to Individuals, unless you choose to keep them there.'
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          {!x.recordId && (
            <button className="btn" disabled={busy} onClick={() => decline(true)}>
              Decline, keep in Individuals
            </button>
          )}
          <button className="btn danger" disabled={busy} onClick={() => decline(false)}>
            Decline
          </button>
        </>
      }
    >
      <p className="muted" style={{ margin: 0 }}>No email is sent to them.</p>
    </Modal>
  );
}

function Declined({ experts, canWrite, onOpen, onChanged }: { experts: ExpertRow[]; canWrite: boolean; onOpen: (id: string) => void; onChanged: () => void }) {
  const toast = useToast();
  if (!experts.length) return <div className="empty">No declined sign-up.</div>;
  const keep = async (x: ExpertRow) => {
    try {
      await api.post(`/api/experts/${x.id}/keep`, {});
      toast(`${x.name} is now in Individuals.`);
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  return (
    <div className="xp-grid">
      {experts.map((x) => (
        <ExpertCard key={x.id} expert={x} onOpen={() => onOpen(x.id)}>
          <div className="xp-card-foot">
            <span className="faint">
              Declined {formatDate(x.reviewedAt)}
              {x.reviewedByName ? ` by ${x.reviewedByName}` : ''}
            </span>
            {x.recordId ? (
              <Link to={`/directory/${x.recordId}`} className="faint">
                In Individuals
              </Link>
            ) : (
              canWrite && (
                <button className="btn sm" onClick={() => keep(x)}>
                  Keep in Individuals
                </button>
              )
            )}
          </div>
        </ExpertCard>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* One expert                                                          */
/* ------------------------------------------------------------------ */

const STATUS_BADGE: Record<string, [string, string]> = {
  pending: ['warn', 'To review'],
  approved: ['ok', 'In the network'],
  rejected: ['stop', 'Declined'],
};

function ExpertDrawer({
  id,
  skills,
  canWrite,
  onClose,
  onChanged,
}: {
  id: string;
  skills: ExpertSkill[];
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const detail = useAsync(() => api.get<ExpertDetail>(`/api/experts/${id}`), `expert:${id}`);
  const [draft, setDraft] = useState<{ jobTitle: string; company: string; bio: string; shareContact: boolean; skillIds: string[]; otherSkills: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [declining, setDeclining] = useState(false);
  const toast = useToast();
  const x = detail.data;
  const d = draft ?? (x ? { jobTitle: x.jobTitle, company: x.company, bio: x.bio, shareContact: x.shareContact, skillIds: x.skills.map((s) => s.id), otherSkills: [] } : null);
  const set = (partial: Partial<NonNullable<typeof d>>) => d && setDraft({ ...d, ...partial });

  const save = async () => {
    if (!d) return;
    setSaving(true);
    try {
      await api.patch(`/api/experts/${id}`, d);
      toast('Expert saved.');
      setDraft(null);
      detail.reload();
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };
  const act = async (verb: 'approve' | 'keep') => {
    try {
      await api.post(`/api/experts/${id}/${verb}`, {});
      toast(verb === 'approve' ? 'Approved — a welcome email is on its way.' : 'Now in Individuals.');
      detail.reload();
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  const remove = async () => {
    try {
      await api.del(`/api/experts/${id}`);
      toast('Removed from the network.');
      onChanged();
      onClose();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const [tone, word] = STATUS_BADGE[x?.status ?? 'pending']!;
  return (
    <>
      <Drawer
        wide
        onClose={onClose}
        title={x?.name ?? 'Expert'}
        subtitle={
          x && (
            <span className="row" style={{ gap: 8 }}>
              <span className={`badge ${tone}`}>{word}</span>
              {x.recordId ? <Link to={`/directory/${x.recordId}`}>Open the individual page</Link> : <span className="faint">Not in Individuals</span>}
            </span>
          )
        }
        footer={
          canWrite && x ? (
            <>
              <button className="btn danger sm" onClick={() => setRemoving(true)}>
                <Icon name="trash" size={13} /> Remove
              </button>
              <div className="spacer" />
              {x.status !== 'approved' && (
                <button className="btn" onClick={() => act('approve')}>
                  <Icon name="check" size={13} /> Approve
                </button>
              )}
              {x.status === 'pending' && (
                <button className="btn ghost" onClick={() => setDeclining(true)}>
                  Decline
                </button>
              )}
              {x.status === 'rejected' && !x.recordId && (
                <button className="btn ghost" onClick={() => act('keep')}>
                  Keep in Individuals
                </button>
              )}
              <button className="btn primary" disabled={!draft || saving} onClick={save}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </>
          ) : undefined
        }
      >
        {detail.loading || !x || !d ? (
          <div className="faint">Loading…</div>
        ) : (
          <div className="stack" style={{ gap: 16 }}>
            <div className="row" style={{ gap: 12 }}>
              <ExpertAvatar name={x.name} photoUrl={x.photoUrl} size={52} />
              <div className="stack" style={{ gap: 3, fontSize: 13 }}>
                {x.email && (
                  <span className="row" style={{ gap: 6 }}>
                    <Icon name="mail" size={13} /> {x.email}
                  </span>
                )}
                {x.phone && (
                  <span className="row" style={{ gap: 6 }}>
                    <Icon name="phone" size={13} /> {x.phone}
                  </span>
                )}
                {x.linkedin && (
                  <a className="row" style={{ gap: 6 }} href={x.linkedin} target="_blank" rel="noreferrer">
                    <Icon name="link" size={13} /> LinkedIn
                  </a>
                )}
                <span className="faint">
                  {x.source === 'form' ? `Signed up ${formatDate(x.submittedAt ?? x.createdAt)}` : `Added ${formatDate(x.createdAt)}`}
                  {x.reviewedByName ? ` · reviewed by ${x.reviewedByName}` : ''}
                </span>
              </div>
            </div>

            <div className="grid-2">
              <TextField label="Job title" value={d.jobTitle} onChange={(v) => set({ jobTitle: v })} />
              <TextField label="Company" value={d.company} onChange={(v) => set({ company: v })} />
            </div>
            <TextArea label="Bio" value={d.bio} onChange={(v) => set({ bio: v })} />
            <label className="check">
              <input type="checkbox" checked={d.shareContact} onChange={(e) => set({ shareContact: e.target.checked })} />
              <span>
                Show their email and phone to the startups
                <div className="hint">Off: startups reach them through messages and LinkedIn only.</div>
              </span>
            </label>

            <div className="field">
              <label>Skills</label>
              <SkillPicker skills={skills} value={d.skillIds} onChange={(ids) => set({ skillIds: ids })} others={d.otherSkills} onOthers={(w) => set({ otherSkills: w })} />
            </div>

            {x.answers.length > 0 && (
              <div className="field">
                <label>Answers</label>
                <dl className="xp-answers">
                  {x.answers.map((a) => (
                    <div key={a.label}>
                      <dt>{a.label}</dt>
                      <dd>{Array.isArray(a.value) ? a.value.join(', ') : String(a.value ?? '—') || '—'}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="field">
              <label>Contacts</label>
              {!x.contactLog.length ? (
                <div className="faint">No startup has contacted them yet.</div>
              ) : (
                <ul className="xp-log">
                  {x.contactLog.map((c) => (
                    <li key={c.id}>
                      <b>{c.orgName || c.byName}</b>
                      <span className="muted">
                        {c.channel === 'reveal' ? 'opened the contact details' : `chose ${c.channel}`} · {c.programName} {c.editionName}
                      </span>
                      <span className="faint">{formatDate(c.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>
      {declining && x && (
        <DeclineModal
          expert={x}
          onClose={() => setDeclining(false)}
          onDone={() => {
            detail.reload();
            onChanged();
          }}
        />
      )}
      {removing && x && (
        <ConfirmDialog
          title={`Remove ${x.name} from the network?`}
          body={
            x.recordId
              ? 'Their individual page stays, and so does the record of who contacted them. They leave every experts directory.'
              : 'Their sign-up is deleted. Nothing was added to Individuals.'
          }
          confirmLabel="Remove"
          destructive
          onConfirm={remove}
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Adding by hand                                                       */
/* ------------------------------------------------------------------ */

export function AddExpertModal({
  skills,
  recordId,
  onClose,
  onAdded,
}: {
  skills: ExpertSkill[];
  /** Ajouter depuis la page d'un individu : la personne est déjà choisie. */
  recordId?: string;
  onClose: () => void;
  onAdded: (x: ExpertRow) => void;
}) {
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [picked, setPicked] = useState<string[]>(recordId ? [recordId] : []);
  const [person, setPerson] = useState({ firstName: '', lastName: '', email: '', phone: '' });
  const [facts, setFacts] = useState({ jobTitle: '', company: '' });
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [others, setOthers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const ready = mode === 'existing' ? picked.length > 0 : person.firstName.trim().length > 0;
  const add = async () => {
    setBusy(true);
    try {
      const x = await api.post<ExpertRow>('/api/experts', {
        ...(mode === 'existing' ? { recordId: picked[picked.length - 1] } : { person }),
        ...facts,
        skillIds,
        otherSkills: others,
      });
      toast(`${x.name} is in the network.`);
      onAdded(x);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      wide
      title="Add an expert"
      subtitle="Added by the team, they join the network straight away."
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ready || busy} onClick={add}>
            {busy ? 'Adding…' : 'Add expert'}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 14 }}>
        {!recordId && (
          <div className="seg" role="group" aria-label="Who">
            <button className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')}>
              An individual
            </button>
            <button className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
              Someone new
            </button>
          </div>
        )}
        {!recordId &&
          (mode === 'existing' ? (
            <PeoplePicker label="Individual" value={picked.slice(-1)} onChange={(ids) => setPicked(ids.slice(-1))} help="Pick one person from the directory." />
          ) : (
            <>
              <div className="grid-2">
                <TextField label="First name" value={person.firstName} onChange={(v) => setPerson({ ...person, firstName: v })} autoFocus />
                <TextField label="Last name" value={person.lastName} onChange={(v) => setPerson({ ...person, lastName: v })} />
              </div>
              <div className="grid-2">
                <TextField label="Email" type="email" value={person.email} onChange={(v) => setPerson({ ...person, email: v })} help="If someone already has this address, their page is used." />
                <TextField label="Phone" value={person.phone} onChange={(v) => setPerson({ ...person, phone: v })} />
              </div>
            </>
          ))}
        <div className="grid-2">
          <TextField label="Job title" value={facts.jobTitle} onChange={(v) => setFacts({ ...facts, jobTitle: v })} />
          <TextField label="Company" value={facts.company} onChange={(v) => setFacts({ ...facts, company: v })} />
        </div>
        <div className="field">
          <label>Skills</label>
          <SkillPicker skills={skills} value={skillIds} onChange={setSkillIds} others={others} onOthers={setOthers} />
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Skills                                                              */
/* ------------------------------------------------------------------ */

function SkillsModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const skills = useAsync(() => api.get<ExpertSkill[]>('/api/experts/skills'), 'expert-skills-edit');
  const [word, setWord] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [merging, setMerging] = useState<ExpertSkill | null>(null);
  const [into, setInto] = useState('');
  const [deleting, setDeleting] = useState<ExpertSkill | null>(null);
  const toast = useToast();
  const list = skills.data ?? [];
  const official = list.filter((s) => s.official);
  const proposed = list.filter((s) => !s.official);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast(done);
      skills.reload();
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const row = (s: ExpertSkill) => (
    <li key={s.id} className="xp-skillrow">
      {renaming?.id === s.id ? (
        <input
          className="input"
          autoFocus
          value={renaming.label}
          onChange={(e) => setRenaming({ id: s.id, label: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run(() => api.patch(`/api/experts/skills/${s.id}`, { label: renaming.label }), 'Renamed.').then(() => setRenaming(null));
            if (e.key === 'Escape') setRenaming(null);
          }}
          onBlur={() => setRenaming(null)}
        />
      ) : (
        <span className="xp-skillrow-label">{s.label}</span>
      )}
      <span className="faint" title="Experts with this skill">
        {s.count}
      </span>
      <div className="row" style={{ gap: 2 }}>
        {!s.official && (
          <button className="btn sm" onClick={() => run(() => api.patch(`/api/experts/skills/${s.id}`, { official: true }), 'Added to the list.')}>
            Add to list
          </button>
        )}
        <button className="btn ghost sm" onClick={() => { setMerging(s); setInto(''); }} title="Same thing, written another way">
          Merge
        </button>
        <button className="btn ghost icon sm" aria-label="Rename" onClick={() => setRenaming({ id: s.id, label: s.label })}>
          <Icon name="edit" size={13} />
        </button>
        <button className="btn ghost icon sm" aria-label="Delete" onClick={() => setDeleting(s)}>
          <Icon name="trash" size={13} />
        </button>
      </div>
    </li>
  );

  return (
    <>
      <Modal wide title="Skills" subtitle="The list experts choose from. Skills they write themselves wait here until you keep or merge them." onClose={onClose}>
        {skills.loading ? (
          <div className="faint">Loading…</div>
        ) : (
          <div className="stack" style={{ gap: 16 }}>
            {proposed.length > 0 && (
              <div>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Written by experts</div>
                <ul className="xp-skilllist">{proposed.map(row)}</ul>
              </div>
            )}
            <div>
              <div className="eyebrow" style={{ marginBottom: 6 }}>The list</div>
              <ul className="xp-skilllist">{official.map(row)}</ul>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <input
                className="input"
                placeholder="A new skill"
                value={word}
                onChange={(e) => setWord(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && word.trim()) void run(() => api.post('/api/experts/skills', { label: word }), 'Skill added.').then(() => setWord(''));
                }}
              />
              <button className="btn" disabled={!word.trim()} onClick={() => run(() => api.post('/api/experts/skills', { label: word }), 'Skill added.').then(() => setWord(''))}>
                <Icon name="plus" size={13} /> Add
              </button>
            </div>
          </div>
        )}
      </Modal>
      {merging && (
        <Modal
          title={`Merge “${merging.label}”`}
          subtitle={`Its ${merging.count} expert${merging.count === 1 ? '' : 's'} move to the skill you pick, and this one disappears.`}
          onClose={() => setMerging(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setMerging(null)}>
                Cancel
              </button>
              <button
                className="btn primary"
                disabled={!into}
                onClick={() => run(() => api.post(`/api/experts/skills/${merging.id}/merge`, { intoId: into }), 'Merged.').then(() => setMerging(null))}
              >
                Merge
              </button>
            </>
          }
        >
          <select className="input" value={into} onChange={(e) => setInto(e.target.value)} aria-label="Merge into">
            <option value="">Merge into…</option>
            {list
              .filter((s) => s.id !== merging.id)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                  {s.official ? '' : ' (written by an expert)'}
                </option>
              ))}
          </select>
        </Modal>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.label}”?`}
          body={deleting.count ? `${deleting.count} expert${deleting.count === 1 ? '' : 's'} lose this skill. To keep it on them, merge it into another instead.` : 'Nobody has this skill.'}
          confirmLabel="Delete"
          destructive
          onConfirm={() => void run(() => api.del(`/api/experts/skills/${deleting.id}`), 'Deleted.')}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* The sign-up form                                                     */
/* ------------------------------------------------------------------ */

/**
 * La question des domaines de compétence, telle que l'expert la voit : un choix
 * multiple sur la liste du centre, et « Autre », à rédiger. Les choix sont la
 * liste des compétences : les modifier ici, c'est la modifier partout, tout de
 * suite.
 */
function SkillChoices({ label, other, onOther }: { label: string; other: boolean; onOther: (v: boolean) => void }) {
  const skills = useAsync(() => api.get<ExpertSkill[]>('/api/experts/skills'), 'expert-skills-form');
  const [word, setWord] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const toast = useToast();
  const official = (skills.data ?? []).filter((s) => s.official);
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      skills.reload();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  const add = () => {
    if (!word.trim()) return;
    void run(() => api.post('/api/experts/skills', { label: word })).then(() => setWord(''));
  };

  return (
    <div className="rowcard card-pad stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 8 }}>
        <strong style={{ flex: 1 }}>{label}</strong>
        <span className="badge info">Multiple choice</span>
      </div>
      <div className="help" style={{ marginTop: -4 }}>The choices are your skills list — changes here are saved at once, and apply to every expert.</div>
      {skills.loading ? (
        <div className="faint">Loading…</div>
      ) : (
        <ul className="xp-skilllist">
          {official.map((s) => (
            <li key={s.id} className="xp-skillrow">
              <input type="checkbox" disabled aria-hidden />
              {renaming?.id === s.id ? (
                <input
                  className="input"
                  autoFocus
                  value={renaming.label}
                  onChange={(e) => setRenaming({ id: s.id, label: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void run(() => api.patch(`/api/experts/skills/${s.id}`, { label: renaming.label })).then(() => setRenaming(null));
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                  onBlur={() => setRenaming(null)}
                />
              ) : (
                <span className="xp-skillrow-label" onDoubleClick={() => setRenaming({ id: s.id, label: s.label })}>
                  {s.label}
                </span>
              )}
              <button className="btn ghost icon sm" aria-label="Rename" onClick={() => setRenaming({ id: s.id, label: s.label })}>
                <Icon name="edit" size={13} />
              </button>
              <button
                className="btn ghost icon sm"
                aria-label="Remove"
                title={s.count ? `${s.count} expert(s) have it — use Skills to merge it instead` : 'Remove'}
                onClick={() => run(() => api.del(`/api/experts/skills/${s.id}`))}
              >
                <Icon name="x" size={13} />
              </button>
            </li>
          ))}
          {other && (
            <li className="xp-skillrow">
              <input type="checkbox" disabled aria-hidden />
              <span className="xp-skillrow-label">
                Other… <span className="faint">— the expert writes their own</span>
              </span>
            </li>
          )}
        </ul>
      )}
      <div className="row" style={{ gap: 6 }}>
        <input className="input" placeholder="Add a choice" value={word} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn sm" disabled={!word.trim()} onClick={add}>
          <Icon name="plus" size={13} /> Add
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={other} onChange={(e) => onOther(e.target.checked)} />
        <span>
          Offer “Other”, with their own words
          <div className="hint">What they write waits in Skills, where you keep it in the list or merge it into another.</div>
        </span>
      </label>
    </div>
  );
}

const CORE_KIND: Record<string, string> = {
  firstName: 'Short answer',
  lastName: 'Short answer',
  jobTitle: 'Short answer',
  company: 'Short answer',
  email: 'Email',
  phone: 'Phone',
  linkedin: 'Link',
  skills: 'Multiple choice',
  bio: 'Long answer',
  consent: 'Checkbox',
};

function FormDrawer({
  settings,
  skills,
  onClose,
  onSaved,
}: {
  settings: { token: string; form: ExpertForm };
  skills: ExpertSkill[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<ExpertForm>(settings.form);
  const [token, setToken] = useState(settings.token);
  const [saving, setSaving] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const toast = useToast();
  const dirty = JSON.stringify(form) !== JSON.stringify(settings.form);
  const link = joinUrl(token);
  const rows = useQuestionRows(form, setForm, EXPERT_CORE_KEYS);

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/api/experts/settings/form', form);
      toast('Form saved.');
      onSaved();
      onClose();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };
  const renew = async () => {
    try {
      const res = await api.post<{ token: string }>('/api/experts/settings/token', {});
      setToken(res.token);
      onSaved();
      toast('New link ready — the old one no longer works.');
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  return (
    <>
      <Drawer
        wide
        onClose={onClose}
        dirty={dirty}
        title="Sign-up form"
        subtitle="What an expert fills in to join the network."
        footer={
          <>
            <a className="btn ghost" href={link} target="_blank" rel="noreferrer">
              <Icon name="eye" size={13} /> Preview
            </a>
            <div className="spacer" />
            {dirty && <span className="faint" style={{ fontSize: 12 }}>Unsaved changes</span>}
            <button className="btn ghost" onClick={onClose}>
              Close
            </button>
            <button className="btn primary" disabled={!dirty || saving} onClick={save}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="stack" style={{ gap: 16 }}>
          <div className="field">
            <label>Link</label>
            <div className="copy-line">
              <a className="copy-line-text" href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
              <button className="btn sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Copied.'), () => undefined)}>
                <Icon name="copy" size={13} /> Copy
              </button>
              <button className="btn sm ghost" onClick={() => setRenewing(true)}>
                <Icon name="refresh" size={13} /> New link
              </button>
            </div>
          </div>

          <TextField label="Title" value={form.title} onChange={(v) => setForm({ ...form, title: v })} />
          <TextArea label="Introduction" value={form.intro} onChange={(v) => setForm({ ...form, intro: v })} />

          <div className="field">
            <label>Questions</label>
            <div className="help">
              One line per question: drag it to change the order, rename it, choose its kind, whether it is asked and whether it is required. An empty
              label keeps the default one, in the language of whoever fills it in.
            </div>
            <table className="data xp-core">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Kind</th>
                  <th>Asked</th>
                  <th>Required</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slots.map((slot) => {
                  if (slot.core) {
                  const key = slot.core;
                  const rule = form.core[key];
                  const put = (partial: Partial<typeof rule>) => setForm({ ...form, core: { ...form.core, [key]: { ...rule, ...partial } } });
                  const row = rows.rowProps(slot.id);
                  return (
                    <tr key={slot.id} {...row} className={[row.className, rule.shown ? '' : 'xp-core-off'].filter(Boolean).join(' ') || undefined}>
                      <td>
                        <div className="q-cell">
                        {rows.grip(slot.id, EXPERT_CORE_LABEL[key].en)}
                        <input
                          className="input"
                          value={rule.label}
                          placeholder={EXPERT_CORE_LABEL[key].fr}
                          onChange={(e) => put({ label: e.target.value })}
                          aria-label={`Label of ${EXPERT_CORE_LABEL[key].en}`}
                        />
                        </div>
                      </td>
                      <td className="faint">{CORE_KIND[key]}</td>
                      <td>
                        <input type="checkbox" checked={rule.shown} onChange={(e) => put({ shown: e.target.checked, required: e.target.checked && rule.required })} aria-label={`Ask ${EXPERT_CORE_LABEL[key].en}`} />
                      </td>
                      <td>
                        <input type="checkbox" checked={rule.required} disabled={!rule.shown} onChange={(e) => put({ required: e.target.checked })} aria-label={`Require ${EXPERT_CORE_LABEL[key].en}`} />
                      </td>
                      <td />
                    </tr>
                  );
                  }
                  const f = slot.field;
                  const row = rows.rowProps(slot.id);
                  const put = (partial: Partial<FormField>) => setForm({ ...form, fields: form.fields.map((x) => (x.id === f.id ? { ...x, ...partial } : x)) });
                  const choices = f.type === 'select' || f.type === 'multiselect';
                  return (
                    <Fragment key={f.id}>
                      <tr {...row} className={[row.className, choices ? 'xp-core-has-choices' : ''].filter(Boolean).join(' ') || undefined}>
                        <td>
                          <div className="q-cell">
                            {rows.grip(slot.id, f.label)}
                            <input className="input" value={f.label} placeholder="Your question" onChange={(e) => put({ label: e.target.value })} aria-label="Question" autoFocus={!f.label} />
                          </div>
                        </td>
                        <td>
                          <select
                            className="input"
                            value={f.type}
                            onChange={(e) => {
                              const type = e.target.value as FieldType;
                              put({ type, options: type === 'select' || type === 'multiselect' ? (f.options.length ? f.options : ['Choice 1']) : [] });
                            }}
                            aria-label="Kind"
                          >
                            {FIELD_TYPES.filter((t) => t !== 'file').map((t) => (
                              <option key={t} value={t}>
                                {FIELD_TYPE_LABEL[t]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input type="checkbox" checked disabled aria-label="Asked" />
                        </td>
                        <td>
                          <input type="checkbox" checked={f.required} onChange={(e) => put({ required: e.target.checked })} aria-label="Required" />
                        </td>
                        <td>
                          <button className="btn ghost icon sm" aria-label="Delete question" onClick={() => setForm({ ...form, fields: form.fields.filter((x) => x.id !== f.id), order: form.order.filter((x) => x !== f.id) })}>
                            <Icon name="trash" size={13} />
                          </button>
                        </td>
                      </tr>
                      {choices && (
                        <tr {...row} className={['xp-core-choices', row.className].filter(Boolean).join(' ')}>
                          <td colSpan={5}>
                            <TagField label="Choices" values={f.options} onChange={(options) => put({ options })} placeholder="Type a choice and press Enter" />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <button
              className="btn sm"
              style={{ marginTop: 8, alignSelf: 'flex-start' }}
              onClick={() =>
                setForm({
                  ...form,
                  layout: 'single',
                  fields: [...form.fields, { id: idOf.field(), type: 'short_text', label: '', help: '', required: false, options: [], showInTable: false, pageId: '' }],
                })
              }
            >
              <Icon name="plus" size={13} /> Add question
            </button>
            {/* Ce que retirer une question coûte, dit au moment où on la retire. */}
            {(!form.core.email.shown || !form.core.email.required) && (
              <div className="callout warn" style={{ marginTop: 8 }}>
                <Icon name="alert" size={15} />
                <div>
                  Without an email, a sign-up cannot be matched to someone already in the directory — it makes a new
                  individual — and the expert gets no welcome email nor account, so startups cannot message them.
                </div>
              </div>
            )}
            {!form.core.firstName.shown && !form.core.lastName.shown && (
              <div className="callout warn" style={{ marginTop: 8 }}>
                <Icon name="alert" size={15} />
                <div>No name is asked: experts will be listed under their email.</div>
              </div>
            )}
            {!form.core.consent.shown && (
              <div className="callout" style={{ marginTop: 8 }}>
                <Icon name="info" size={15} />
                <div>Consent not asked: email and phone are not shown to startups — you can turn it on per expert.</div>
              </div>
            )}
          </div>

          {form.core.skills.shown && (
            <SkillChoices other={form.skillsOther} onOther={(v) => setForm({ ...form, skillsOther: v })} label={form.core.skills.label || EXPERT_CORE_LABEL.skills.fr} />
          )}

          {/* Les langues : les textes du formulaire, ses questions de base comme les siennes, et la liste des compétences. */}
          <FormLanguages
            value={form}
            onChange={setForm}
            extra={{
              title: form.title,
              intro: form.intro,
              thanks: form.thanks,
              ...Object.fromEntries(
                EXPERT_CORE_KEYS.filter((k) => form.core[k].shown).map((k) => [`core:${k}`, form.core[k].label.trim() || EXPERT_CORE_LABEL[k][form.baseLang]]),
              ),
              ...(form.core.skills.shown ? Object.fromEntries(skills.filter((x) => x.official).map((x) => [`skill:${x.id}`, x.label])) : {}),
            }}
            extraLabels={{
              title: 'Title',
              intro: 'Introduction',
              thanks: 'After sending',
              ...Object.fromEntries(EXPERT_CORE_KEYS.map((k) => [`core:${k}`, 'Question'])),
              ...Object.fromEntries(skills.map((x) => [`skill:${x.id}`, 'Area of expertise'])),
            }}
          />

          <h3 className="section-title" style={{ marginBottom: -6 }}>Messages</h3>
          <TextArea
            label="After sending"
            help="What the expert reads on screen once the form is sent."
            value={form.thanks}
            onChange={(v) => setForm({ ...form, thanks: v })}
          />
          <TextField
            label="Approval email — subject"
            value={form.welcome.subject}
            onChange={(v) => setForm({ ...form, welcome: { ...form.welcome, subject: v } })}
          />
          <TextArea
            label="Approval email — text"
            rows={10}
            help={`Sent once, when the team approves them. Fills in: ${EXPERT_WELCOME_VARIABLES.map((v) => `{{${v.name}}} ${v.label.toLowerCase()}`).join(' · ')}.`}
            value={form.welcome.body}
            onChange={(v) => setForm({ ...form, welcome: { ...form.welcome, body: v } })}
          />
        </div>
      </Drawer>
      {renewing && (
        <ConfirmDialog
          title="Make a new link?"
          body="The current link stops working at once. Anybody you sent it to will need the new one."
          confirmLabel="New link"
          destructive
          onConfirm={renew}
          onClose={() => setRenewing(false)}
        />
      )}
    </>
  );
}
