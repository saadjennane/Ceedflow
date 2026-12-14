import { AddedFacts } from '../../ui/SheetExtras';
import { ExpertMark } from '../experts/ExpertMark';
import { KpiPanel } from '../../ui/KpiPanel';
import {
  LEGAL_FORMS,
  MATURITY_LEVELS,
  SECTORS,
  type ProfileSection,
  ORIGIN_LABEL,
  isOpen,
  type Task,
  profileOf,
  profileStarted,
  type Affiliation,
  type DirectoryRecord,
  type RecordDetail,
  type RecordKind,
  type RemovalPlan,
} from '@ceed/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Icon } from '../../ui/Icon';
import { SearchBox } from '../../ui/SearchBox';
import { ConfirmDialog, Modal, useToast } from '../../ui/Overlays';
import '../../ui/builder.css';
import '../../ui/directory.css';
import { AccountCard } from './AccountCard';
import { MailsCard } from './MailsCard';
import { initials } from './DirectoryPage';
import { RecordModal } from './RecordModal';
import { TaskDrawer } from '../../ui/TaskDrawer';
import { TaskModal } from '../../ui/TaskModal';
import { Row as TaskRow } from '../TasksPage';
import { ProfileBar, ProfileFacts } from '../../ui/OrgProfile';
import { OrgSheet } from '../../ui/OrgSheet';
import { ProfileBlocks } from '../../ui/ProfileBlocks';
import { KeyFigures, OrgOverview, type OrgOverviewData } from './OrgOverview';
import { OrgActivity } from './OrgActivity';
import { Coordinates, Hero, OrgContent, PersonContent, Ring } from '../../ui/Showcase';
import { Companions, OrgFiles } from './OrgFiles';

/** Les vues de la page d'une organisation. */
type OrgView = 'overview' | 'sheet' | 'activity' | 'team' | 'files';
const ORG_VIEWS: { key: OrgView; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'sheet', label: 'Sheet' },
  { key: 'activity', label: 'Activity' },
  { key: 'team', label: 'Team' },
  { key: 'files', label: 'Documents' },
];

/** Qui elle est, en quelques mots : secteur, maturité, ville, forme. */
function identityPills(record: DirectoryRecord): string[] {
  const p = profileOf(record);
  const word = (list: readonly { key: string; en: string }[], key: string) => list.find((c) => c.key === key)?.en ?? '';
  return [word(SECTORS, p.sector), word(MATURITY_LEVELS, p.maturity), record.city, word(LEGAL_FORMS, p.legalForm)].filter(Boolean);
}

export function RecordPage() {
  const { recordId = '' } = useParams();
  const detail = useAsync(() => api.get<RecordDetail>(`/api/records/${recordId}`), recordId);
  const [editing, setEditing] = useState(false);
  /* La fiche en sections, à part de la fenêtre qui édite les coordonnées. */
  const [filling, setFilling] = useState(false);
  /* Chaque fermeture de la fiche relit ses attributs et son journal. */
  const [sheetVersion, setSheetVersion] = useState(0);
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [giving, setGiving] = useState(false);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const tasks = useAsync(() => api.get<Task[]>(`/api/tasks?recordId=${recordId}&open=all`), `tasks:${recordId}`);
  /* Une organisation : ce qu'on veut savoir en l'ouvrant — relu à chaque fermeture de la fiche. */
  const overview = useAsync(
    () => api.get<OrgOverviewData>(`/api/records/${recordId}/overview`).catch(() => null),
    `overview:${recordId}:${sheetVersion}`,
  );
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as OrgView | null) ?? 'overview';
  const setView = (next: OrgView) =>
    setParams((p) => {
      const q = new URLSearchParams(p);
      q.set('view', next);
      return q;
    }, { replace: true });
  const [fillAt, setFillAt] = useState<ProfileSection | undefined>(undefined);
  const navigate = useNavigate();
  const toast = useToast();

  if (detail.error) return <div className="page empty">{detail.error}</div>;
  if (!detail.data) return <div className="page empty">Loading…</div>;

  const { record, links, account } = detail.data;
  const isOrg = record.kind === 'org';
  const backTo = isOrg ? '/organisations' : '/individuals';

  return (
    <>
      <header className="topbar">
        <span className="crumbs">
          <Link to={backTo}>{isOrg ? 'Organisations' : 'Individuals'}</Link> ›
        </span>
        <h1>
          {record.name} {record.testOwner && <span className="badge warn">TEST</span>}
        </h1>
        <div className="spacer" />
        {!isOrg && <ExpertMark recordId={record.id} canWrite />}
        <button className="btn" onClick={() => setEditing(true)}>
          <Icon name="edit" size={14} /> Edit
        </button>
      </header>

      <div className="page rec-layout">
        <div className="stack" style={{ gap: 14 }}>
          {isOrg ? (
            <Hero
              name={record.name}
              imageId={record.logoUploadId}
              brandColour={record.brandColour}
              eyebrow={
                <>
                  {record.roles.map((r) => (
                    <span className="badge info" key={r}>{r}</span>
                  ))}
                  {record.testOwner && <span className="badge warn">TEST</span>}
                </>
              }
              pitch={record.pitch || undefined}
              chips={
                <>
                  {identityPills(record).map((pill) => (
                    <span key={pill} className="badge">{pill}</span>
                  ))}
                  {record.tags.map((t) => (
                    <span className="badge" key={`tag:${t}`}>{t}</span>
                  ))}
                </>
              }
              side={
                <>
                  {overview.data && <Ring value={overview.data.profile} label="sheet" tone={overview.data.profile === 100 ? 'ok' : 'blue'} />}
                  <button className="btn primary sm" onClick={() => { setFillAt(undefined); setFilling(true); }}>
                    <Icon name="edit" size={13} /> Edit the sheet
                  </button>
                  <button className="btn ghost sm" onClick={() => setGiving(true)}>
                    <Icon name="plus" size={13} /> Task
                  </button>
                  {overview.data?.candidacies[0] && (
                    <Link className="btn ghost sm" to={`/as/${overview.data.candidacies[0].candidateId}`} target="_blank">
                      <Icon name="eye" size={13} /> As the startup
                    </Link>
                  )}
                </>
              }
            />
          ) : (
            <>
              <Hero
                name={record.name}
                imageId={record.logoUploadId}
                round
                subtitle={
                  [record.jobTitle, links[0]?.record.name].filter(Boolean).length
                    ? `${record.jobTitle || 'Member'}${links[0] ? ` @ ${links[0].record.name}` : ''}`
                    : undefined
                }
                chips={
                  <>
                    {record.roles.map((r) => (
                      <span className="badge info" key={r}>{r}</span>
                    ))}
                    {record.testOwner && <span className="badge warn">TEST</span>}
                    {record.tags.map((t) => (
                      <span className="badge" key={`tag:${t}`}>{t}</span>
                    ))}
                  </>
                }
              />
              {/* Ce qu'elle dit d'elle, et comment la joindre. */}
              <div className="sc-two">
                <PersonContent
                  bio={record.bio}
                  lang="en"
                  facts={[
                    ['Job title', record.jobTitle],
                    ['Department', record.department],
                    ['Organisations', links.map((l) => l.record.name).join(', ')],
                  ]}
                />
                <Coordinates
                  emails={record.emails}
                  phones={record.phones}
                  places={record.places}
                  website={record.website}
                  linkedin={record.linkedin}
                  lang="en"
                  copy
                />
              </div>
            </>
          )}

          {isOrg && overview.data && <KeyFigures figures={overview.data.figures} />}

          {/* Ce qu'elle fait en mots, et comment la joindre. */}
          {isOrg && (
            <div className="sc-two">
              <OrgContent
                profile={profileOf(record)}
                lang="en"
                empty={
                  <button className="linkish" style={{ alignSelf: 'flex-start' }} onClick={() => { setFillAt('activity'); setFilling(true); }}>
                    Describe its activity, the problem it solves and its solution
                  </button>
                }
              />
              <Coordinates
                emails={record.emails}
                phones={record.phones}
                places={record.places}
                website={record.website}
                linkedin={record.linkedin}
                socials={profileOf(record).socials}
                lang="en"
                copy
              />
            </div>
          )}

          {isOrg && (
            <nav className="tabbar" role="tablist" style={{ position: 'static' }}>
              {ORG_VIEWS.map((v) => (
                <button key={v.key} role="tab" className={view === v.key ? 'tab on' : 'tab'} onClick={() => setView(v.key)}>
                  {v.label}
                  {v.key === 'overview' && (overview.data?.asked.length ?? 0) + (overview.data?.alerts.length ?? 0) > 0 && (
                    <span className="badge warn num" style={{ marginLeft: 6 }}>
                      {overview.data!.asked.length + overview.data!.alerts.length}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          )}

          {isOrg && view === 'overview' && overview.data && (
            <>
              <OrgOverview data={overview.data} onFill={() => { setFillAt(undefined); setFilling(true); }} />
              <OrgActivity key={sheetVersion} recordId={record.id} limit={5} />
            </>
          )}

          {/* La fiche que le jury lit, et ce qu'il y manque : c'est ici qu'on
              s'en aperçoit avant une séance, et la barre nomme quoi relancer. */}
          {isOrg && view === 'sheet' && (
            <>
              <div className="card card-pad stack" style={{ gap: 12 }}>
                <ProfileBar profile={profileOf(record)} lang="en" />
                {/* La fiche en blocs : chacun s'ouvre seul dans l'éditeur. */}
                <ProfileBlocks record={record} lang="en" onEdit={(sec) => { setFillAt(sec); setFilling(true); }} />
                {profileStarted(profileOf(record)) && (
                  <details>
                    <summary className="eyebrow" style={{ cursor: 'pointer' }}>The sheet as the jury reads it</summary>
                    <div style={{ marginTop: 10 }}>
                      <ProfileFacts profile={profileOf(record)} name={record.name} lang="en" lead={false} />
                    </div>
                  </details>
                )}
              </div>
              <AddedFacts recordId={record.id} version={sheetVersion} />
              <div className="card card-pad">
                <KpiPanel key={sheetVersion} url={`/api/records/${record.id}/kpis`} lang="en" editable />
              </div>
            </>
          )}

          {isOrg && view === 'activity' && (
            <>
              <OrgActivity key={sheetVersion} recordId={record.id} />
              {/* Le détail de chaque lettre — arrivée ou perdue — reste ici. */}
              <MailsCard recordId={record.id} />
            </>
          )}

          {/* Ce qui l'attend, et ce qu'on attend d'elle : les deux sens du
              mot « concerne », et c'est bien la même liste qu'on vient lire. */}
          {(!isOrg || view === 'overview') && (
          <div className="card">
            <div className="rowcard-head" style={{ padding: '11px 14px' }}>
              <strong style={{ flex: 1, fontFamily: 'var(--display)', fontSize: 13.5 }}>Tasks</strong>
              {tasks.data && tasks.data.length > 0 && (
                <span className="badge num">{tasks.data.filter((t) => isOpen(t)).length}</span>
              )}
              <button className="btn sm" onClick={() => setGiving(true)}>
                <Icon name="plus" size={13} /> Task
              </button>
            </div>
            {!tasks.data?.length ? (
              <div className="empty" style={{ padding: 18 }}>
                <p style={{ margin: 0, fontSize: 12.5 }}>Nothing is being asked here.</p>
              </div>
            ) : (
              <div className="rows" style={{ padding: 10 }}>
                {tasks.data.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    onOpen={() => setOpenTask(task.id)}
                    onTick={async () => {
                      await api.patch(`/api/tasks/${task.id}`, {
                        state: task.state === 'done' ? 'open' : 'done',
                      });
                      tasks.reload();
                    }}
                  />
                ))}
              </div>
            )}
          </div>
          )}

          {isOrg && view === 'team' && <JoinRequests orgId={record.id} onAnswered={detail.reload} />}
          {isOrg && view === 'team' && <Companions recordId={record.id} />}
          {isOrg && view === 'files' && <OrgFiles recordId={record.id} />}

          {(!isOrg || view === 'team') && (
          <div className="card">
            <div className="rowcard-head" style={{ padding: '11px 14px' }}>
              <strong style={{ flex: 1, fontFamily: 'var(--display)', fontSize: 13.5 }}>
                {isOrg ? 'People' : 'Organisations'}
              </strong>
              <span className="badge num">{links.length}</span>
              <button className="btn sm" onClick={() => setLinking(true)}>
                <Icon name="plus" size={13} /> Link {isOrg ? 'a person' : 'an organisation'}
              </button>
            </div>

            {!links.length ? (
              <div className="empty" style={{ padding: 22 }}>
                {isOrg ? (
                  <>
                    <h3>Nobody holds this organisation</h3>
                    <p>An organisation carries at least one person — otherwise nobody can be reached about it.</p>
                  </>
                ) : (
                  <p>Not attached to any organisation — which is allowed: a person can stand on their own.</p>
                )}
              </div>
            ) : (
              <div className="rows" style={{ padding: 10 }}>
                {links.map(({ affiliation, record: other }) => (
                  <div className="rowcard link-row" key={affiliation.id}>
                    <Link to={`/directory/${other.id}`} className="rec-name" style={{ flex: 1, minWidth: 0 }}>
                      <span className="rec-mark">{initials(other.name)}</span>
                      <span>
                        <span style={{ fontWeight: 600, fontSize: 13 }}>{other.name}</span>
                        {affiliation.since && (
                          <span className="faint" style={{ display: 'block', fontSize: 12 }}>
                            since {affiliation.since}
                          </span>
                        )}
                      </span>
                    </Link>
                    {/* Ce qu'ils sont ici, et pas leur métier : celui-là vit
                        sur leur propre fiche. Modifiable sur place, parce
                        qu'un mot faux y restait jusqu'à ce qu'on défasse le
                        lien pour le refaire. */}
                    <LinkRole affiliation={affiliation} onSaved={detail.reload} />
                    <button
                      className="btn ghost icon sm"
                      aria-label="Unlink"
                      onClick={() => setUnlinking(affiliation.id)}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}
        </div>

        <aside className="stack" style={{ gap: 14 }}>
          {/* A person can be given a way in; an organisation is reached through
              the people attached to it. */}
          {!isOrg && <AccountCard record={record} account={account} onChanged={detail.reload} />}

          <div className="card card-pad stack" style={{ gap: 10 }}>
            <div className="eyebrow">The record</div>
            <Fact label="Came from" value={ORIGIN_LABEL[record.origin]} />
            {/* Le programme dont la candidature l'a amenée, et qui l'a ajoutée. */}
            {record.sourceProgramName && <Fact label="Via the programme" value={record.sourceProgramName} />}
            <Fact
              label="Added by"
              value={record.createdByName || (record.origin === 'signup' ? 'Themselves' : record.origin === 'import' ? 'A file import' : 'Not recorded')}
            />
            <Fact label="Added" value={formatDate(record.createdAt)} />
            <p className="faint" style={{ margin: 0, fontSize: 12, lineHeight: 1.5 }}>
              {record.origin === 'signup'
                ? 'Filled in by the person themselves. CEED can still correct it.'
                : 'Kept by the CEED team.'}
            </p>
          </div>

          {/* Ce qui lui a été écrit, et ce qu'il en est advenu — pour une organisation, dans Activité. */}
          {!isOrg && <MailsCard recordId={record.id} />}

          <button className="btn ghost" style={{ color: 'var(--stop)' }} onClick={() => setRemoving(true)}>
            <Icon name="trash" size={13} /> Remove from the directory
          </button>
        </aside>
      </div>

      {openTask && tasks.data?.some((t) => t.id === openTask) && (
        <TaskDrawer
          key={openTask}
          task={tasks.data.find((t) => t.id === openTask)!}
          onClose={() => setOpenTask(null)}
          onChanged={tasks.reload}
        />
      )}

      {giving && (
        <TaskModal
          attach={{
            recordId,
            about: detail.data.record.name,
            owner: { id: recordId, kind: detail.data.record.kind },
          }}
          onClose={() => setGiving(false)}
          onSaved={() => {
            setGiving(false);
            tasks.reload();
          }}
        />
      )}

      {filling && (
        <OrgSheet
          record={record}
          startAt={fillAt}
          lang="en"
          routes={{
            record: `/api/records/${record.id}`,
            revenue: (year) => `/api/records/${record.id}/revenues/${year}`,
            list: (list, itemId) => `/api/records/${record.id}/${list}${itemId ? `/${itemId}` : ''}`,
            team: `/api/records/${record.id}/team`,
            affiliation: (aid) => `/api/affiliations/${aid}`,
            join: { kind: 'staff', orgId: record.id },
            manageTeam: true,
            need: (need) => `/api/records/${record.id}/needs/${need}`,
            documents: (docId) => `/api/records/${record.id}/documents${docId ? `/${docId}` : ''}`,
            attributes: `/api/records/${record.id}/attributes`,
          }}
          onChanged={() => {}}
          onClose={() => {
            setFilling(false);
            setSheetVersion((n) => n + 1);
            detail.reload();
          }}
        />
      )}

      {editing && (
        <RecordModal
          kind={record.kind}
          record={record}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            detail.reload();
          }}
        />
      )}

      {linking && (
        <LinkModal
          record={record}
          taken={links.map((l) => l.record.id)}
          onClose={() => setLinking(false)}
          onSaved={() => {
            setLinking(false);
            detail.reload();
          }}
        />
      )}

      {unlinking && (
        <ConfirmDialog
          title="Remove this link?"
          body="Both records stay in the directory — only the link between them goes."
          confirmLabel="Remove the link"
          onClose={() => setUnlinking(null)}
          onConfirm={async () => {
            await api.del(`/api/affiliations/${unlinking}`);
            detail.reload();
            toast('Link removed.');
          }}
        />
      )}

      {removing && (
        <RemovalDialog
          record={record}
          onClose={() => setRemoving(false)}
          onRemoved={() => {
            toast(`${record.name} removed.`);
            navigate(backTo);
          }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

/**
 * Removing somebody means different things depending on what they were, so the
 * confirmation asks the server what will happen and reads the answer back. A
 * founder leaves with the application they filed; a juror is lifted off their
 * sittings and the marks they already gave stay behind.
 */
function RemovalDialog({
  record,
  onClose,
  onRemoved,
}: {
  record: DirectoryRecord;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [plan, setPlan] = useState<RemovalPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api
      .get<RemovalPlan>(`/api/records/${record.id}/removal`)
      .then(setPlan)
      .catch((err) => setError((err as Error).message));
  }, [record.id]);

  const lines: string[] = [];
  if (plan) {
    if (plan.account) lines.push(`Their account (${plan.account.email}) and any session open on it.`);
    for (const c of plan.candidacies) lines.push(`The application filed for ${c.orgName || 'an organisation'}.`);
    for (const o of plan.organisations) lines.push(`${o.name} — nobody else holds that page.`);
    for (const p of plan.panels) lines.push(`Taken off ${p.name}. The sitting itself stays.`);
    for (const e of plan.evaluations) lines.push(`Taken off the reviewers of ${e.name}.`);
  }

  return (
    <ConfirmDialog
      title={`Remove ${record.name}?`}
      confirmLabel="Remove"
      destructive
      onClose={onClose}
      body={
        !plan ? (
          <span className="faint">{error ?? 'Working out what goes with them…'}</span>
        ) : plan.blocked.length ? (
          <span>{plan.blocked.join(' ')}</span>
        ) : (
          <span>
            {lines.length ? 'This also goes:' : 'Nothing else hangs off this record.'}
            {lines.length > 0 && (
              <ul style={{ margin: '7px 0 0', paddingLeft: 18, lineHeight: 1.6 }}>
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            {plan.scoresKept > 0 && (
              <span className="faint" style={{ display: 'block', marginTop: 8 }}>
                {plan.scoresKept} mark{plan.scoresKept === 1 ? '' : 's'} they already filed stay where they are, under
                the name they were filed with — a published ranking does not move because somebody left.
              </span>
            )}
            <span style={{ display: 'block', marginTop: 8 }}>This cannot be undone.</span>
          </span>
        )
      }
      onConfirm={async () => {
        try {
          await api.del(`/api/records/${record.id}`);
          onRemoved();
        } catch (err) {
          toast((err as Error).message, true);
        }
      }}
    />
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="row" style={{ gap: 10, fontSize: 12.5 }}>
      <span className="faint" style={{ flex: '0 0 84px' }}>
        {label}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>{value}</span>
    </div>
  );
}

/** Attaches an existing record, or creates the other side on the spot. */
/**
 * Le rôle dans cette organisation, corrigé sur place.
 *
 * Saved when the field is left rather than behind a button: it is one word on
 * a row somebody is reading, and a Save next to it would weigh more than what
 * it saves.
 */
function LinkRole({
  affiliation,
  onSaved,
}: {
  affiliation: Affiliation;
  onSaved: () => void;
}) {
  const [role, setRole] = useState(affiliation.role);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const save = async () => {
    if (role.trim() === affiliation.role) return;
    setBusy(true);
    try {
      await api.patch(`/api/affiliations/${affiliation.id}`, { role: role.trim() });
      onSaved();
    } catch (err) {
      setRole(affiliation.role);
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <input
      className="input sm"
      style={{ width: 190, fontSize: 12.5 }}
      value={role}
      disabled={busy}
      placeholder="Their role here"
      aria-label="Their role in this organisation"
      onChange={(e) => setRole(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

function LinkModal({
  record,
  taken,
  onClose,
  onSaved,
}: {
  record: DirectoryRecord;
  taken: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const otherKind: RecordKind = record.kind === 'org' ? 'person' : 'org';
  const options = useAsync(() => api.get<DirectoryRecord[]>(`/api/records?kind=${otherKind}`), otherKind);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [role, setRole] = useState(record.kind === 'org' ? 'Founder & CEO' : '');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const list = (options.data ?? [])
    .filter((o) => !taken.includes(o.id))
    .filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 40);

  const link = async (otherId: string) => {
    setSaving(true);
    try {
      await api.post('/api/affiliations', {
        personId: record.kind === 'person' ? record.id : otherId,
        orgId: record.kind === 'org' ? record.id : otherId,
        role,
      });
      toast('Linked.');
      onSaved();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  if (creating) {
    return (
      <RecordModal
        kind={otherKind}
        onClose={() => setCreating(false)}
        onSaved={(created) => {
          setCreating(false);
          link(created.id);
        }}
      />
    );
  }

  return (
    <Modal
      title={record.kind === 'org' ? `Who holds ${record.name}?` : `Where does ${record.name} belong?`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <div className="spacer" />
          <button className="btn" onClick={() => setCreating(true)}>
            <Icon name="plus" size={13} /> Not in the directory yet
          </button>
        </>
      }
    >
      <div className="grid-2">
        <div className="field">
          <label>Search</label>
          <SearchBox value={query} onChange={setQuery} placeholder="Name…" />
        </div>
        <div className="field">
          <label>Role there</label>
          <input className="input" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Founder & CEO" />
        </div>
      </div>

      <div className="rows" style={{ maxHeight: 280, overflow: 'auto' }}>
        {list.map((o) => (
          <button
            key={o.id}
            className={chosen === o.id ? 'rowcard link-row on' : 'rowcard link-row'}
            disabled={saving}
            onClick={() => {
              setChosen(o.id);
              link(o.id);
            }}
          >
            <span className="rec-mark">{initials(o.name)}</span>
            <span style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <span style={{ fontWeight: 600, fontSize: 13 }}>{o.name}</span>
              <span className="faint" style={{ display: 'block', fontSize: 12 }}>
                {o.roles.join(', ') || o.city || '—'}
              </span>
            </span>
            <span className="faint" style={{ fontSize: 11.5 }}>
              {o.origin === 'signup' ? 'Registered' : o.origin === 'import' ? 'File' : 'By hand'}
            </span>
          </button>
        ))}
        {!list.length && <div className="empty">Nobody matches. Create the record instead.</div>}
      </div>
    </Modal>
  );
}

/**
 * Ceux qui demandent à rejoindre cette organisation. Son équipe peut répondre
 * depuis son espace ; CEED le peut ici — et c'est la seule réponse possible
 * pour une organisation dont personne n'a encore de compte.
 */
function JoinRequests({ orgId, onAnswered }: { orgId: string; onAnswered: () => void }) {
  const requests = useAsync(
    () => api.get<{ id: string; name: string; email: string; createdAt: string }[]>(`/api/records/${orgId}/requests`),
    `requests:${orgId}`,
  );
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  if (!requests.data?.length) return null;
  const answer = async (id: string, name: string, accept: boolean) => {
    setBusy(id);
    try {
      if (accept) await api.post(`/api/org-requests/${id}/accept`);
      else await api.del(`/api/org-requests/${id}`);
      toast(accept ? `${name} joined as a member.` : `${name}'s request was declined.`);
      requests.reload();
      onAnswered();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="card card-pad stack" style={{ gap: 8 }}>
      <strong style={{ fontFamily: 'var(--display)', fontSize: 13.5 }}>Asking to join</strong>
      <span className="faint" style={{ fontSize: 12 }}>
        They named this organisation and see nothing of what it keeps for its team until somebody accepts.
      </span>
      {requests.data.map((r) => (
        <div className="row" key={r.id} style={{ gap: 6 }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 12.5 }}>
            <strong>{r.name}</strong>
            {r.email && <span className="faint"> · {r.email}</span>}
            <span className="faint"> · {formatDate(r.createdAt)}</span>
          </span>
          <button className="btn sm" disabled={busy === r.id} onClick={() => answer(r.id, r.name, false)}>
            Decline
          </button>
          <button className="btn sm primary" disabled={busy === r.id} onClick={() => answer(r.id, r.name, true)}>
            Accept
          </button>
        </div>
      ))}
    </div>
  );
}
