/**
 * Recrutement : les postes du centre, et pour chacun ses candidats, en tableau
 * (une colonne par étape, qu'on fait glisser) ou en liste. Les étapes sont
 * celles du centre, réglées une fois pour tous ses postes.
 */
import {
  FORM_LANGS,
  FORM_LANG_NAME,
  type FormLang,
  type HrApplicant,
  type HrJob,
  type HrStage,
  type FollowUpMark,
} from '@ceed/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAccount } from '../../lib/account';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { useBoardDrag } from '../../ui/BoardDrag';
import { FollowUpButton, FollowUpTag, useFollowUps } from '../../ui/FollowUp';
import { Icon } from '../../ui/Icon';
import { useToast } from '../../ui/Overlays';
import { SearchBox } from '../../ui/SearchBox';
import { ApplicantDrawer, AddApplicantModal } from './ApplicantDrawer';
import { JobFormDrawer } from './JobFormDrawer';
import { JobModal } from './JobModal';
import { StagesModal } from './StagesModal';
import '../../ui/builder.css';
import '../../ui/directory.css';
import '../../ui/experts.css';
import '../../ui/recruitment.css';

export const applyUrl = (token: string) => `${window.location.origin}/jobs/${token}`;

type View = 'board' | 'list';

export function RecruitmentPage() {
  const [params, setParams] = useSearchParams();
  const jobId = params.get('job') ?? '';
  const role = useAccount().me?.account.staffRole;
  const canWrite = role === 'admin' || role === 'editor';
  const jobs = useAsync(() => api.get<HrJob[]>('/api/recruitment/jobs'), 'hr-jobs');
  const stages = useAsync(() => api.get<HrStage[]>('/api/recruitment/stages'), 'hr-stages');
  const [newJob, setNewJob] = useState(false);
  const [editingStages, setEditingStages] = useState(false);
  const job = (jobs.data ?? []).find((j) => j.id === jobId);

  return (
    <>
      <header className="topbar">
        <div>
          {job ? (
            <>
              <Link to="/recruitment" className="faint" style={{ fontSize: 12.5 }}>
                <Icon name="chevronLeft" size={11} /> All roles
              </Link>
              <h1>{job.title}</h1>
            </>
          ) : (
            <>
              <h1>Recruitment</h1>
              <span className="faint" style={{ fontSize: 12.5 }}>The roles the centre is hiring for, and who applied.</span>
            </>
          )}
        </div>
        {canWrite && !job && (
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => setEditingStages(true)}>
              <Icon name="board" size={13} /> Pipeline
            </button>
            <button className="btn sm primary" onClick={() => setNewJob(true)}>
              <Icon name="plus" size={13} /> New role
            </button>
          </div>
        )}
      </header>

      {jobs.loading || stages.loading ? (
        <div className="page faint">Loading…</div>
      ) : jobs.error ? (
        <div className="page">
          <div className="callout warn">{jobs.error}</div>
        </div>
      ) : job ? (
        <JobView job={job} stages={stages.data ?? []} canWrite={canWrite} onJobChanged={() => jobs.reload()} onDeleted={() => { setParams({}); jobs.reload(); }} />
      ) : jobId ? (
        <div className="page">
          <div className="empty">This role is not here any more.</div>
        </div>
      ) : (
        <JobList jobs={jobs.data ?? []} stages={stages.data ?? []} canWrite={canWrite} onOpen={(id) => setParams({ job: id })} onNew={() => setNewJob(true)} />
      )}

      {newJob && (
        <JobModal
          onClose={() => setNewJob(false)}
          onSaved={(j) => {
            setNewJob(false);
            jobs.reload();
            setParams({ job: j.id });
          }}
        />
      )}
      {editingStages && stages.data && (
        <StagesModal
          stages={stages.data}
          counts={(jobs.data ?? []).reduce<Record<string, number>>((acc, j) => {
            for (const [k, n] of Object.entries(j.counts)) acc[k] = (acc[k] ?? 0) + n;
            return acc;
          }, {})}
          onClose={() => setEditingStages(false)}
          onSaved={() => {
            setEditingStages(false);
            stages.reload();
            jobs.reload();
          }}
        />
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Les postes                                                           */
/* ------------------------------------------------------------------ */

function JobList({ jobs, stages, canWrite, onOpen, onNew }: { jobs: HrJob[]; stages: HrStage[]; canWrite: boolean; onOpen: (id: string) => void; onNew: () => void }) {
  if (!jobs.length) {
    return (
      <div className="page">
        <div className="empty stack" style={{ gap: 10, alignItems: 'center' }}>
          <span>No role yet. Write a job description: it gets its own application form and link.</span>
          {canWrite && (
            <button className="btn primary sm" onClick={onNew}>
              <Icon name="plus" size={13} /> New role
            </button>
          )}
        </div>
      </div>
    );
  }
  const open = stages.filter((s) => s.kind === 'open');
  return (
    <div className="page stack" style={{ gap: 10, maxWidth: 1100 }}>
      {jobs.map((j) => (
        <button key={j.id} className="rowcard card-pad hr-job" onClick={() => onOpen(j.id)}>
          <div className="row wrap" style={{ gap: 8 }}>
            <strong style={{ fontSize: 14.5 }}>{j.title}</strong>
            {j.status === 'closed' ? <span className="badge">Closed</span> : <span className="badge ok">Open</span>}
            {j.contract && <span className="badge">{j.contract}</span>}
            {j.location && (
              <span className="faint" style={{ fontSize: 12.5 }}>
                <Icon name="pin" size={11} /> {j.location}
              </span>
            )}
            <div className="spacer" />
            <span className="faint num" style={{ fontSize: 12.5 }}>
              {j.hired}/{j.openings} hired · {j.total} candidate{j.total === 1 ? '' : 's'}
            </span>
          </div>
          {/* Où en sont les candidats, étape par étape. */}
          <div className="hr-funnel">
            {open.map((s) => (
              <span key={s.id} className="hr-funnel-step">
                <span className="num">{j.counts[s.id] ?? 0}</span> {s.label}
              </span>
            ))}
          </div>
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Un poste et ses candidats                                            */
/* ------------------------------------------------------------------ */

function JobView({ job, stages, canWrite, onJobChanged, onDeleted }: { job: HrJob; stages: HrStage[]; canWrite: boolean; onJobChanged: () => void; onDeleted: () => void }) {
  const [view, setViewState] = useState<View>(() => {
    try {
      return localStorage.getItem('ceed.hrView') === 'list' ? 'list' : 'board';
    } catch {
      return 'board';
    }
  });
  const setView = (v: View) => {
    setViewState(v);
    try {
      localStorage.setItem('ceed.hrView', v);
    } catch {
      /* rien à garder */
    }
  };
  const applicants = useAsync(() => api.get<HrApplicant[]>(`/api/recruitment/applicants?jobId=${job.id}`), `hr-applicants:${job.id}`);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState('');
  const toast = useToast();

  const base = job.form.baseLang;
  const langOf = (a: HrApplicant) => a.lang || base;
  const multilingual = job.form.languages.some((l) => l !== base) || (applicants.data ?? []).some((a) => a.lang && a.lang !== base);
  const q = query.trim().toLowerCase();
  const all = (applicants.data ?? []).filter(
    (a) => (!langFilter || langOf(a) === langFilter) && (!q || `${a.name} ${a.email}`.toLowerCase().includes(q)),
  );

  /* Les questions ajoutées au formulaire après coup : qui a quelque chose à compléter. */
  const followUps = useFollowUps(canWrite ? `/api/recruitment/jobs/${job.id}/follow-ups` : null);
  const marks = followUps.summary?.marks ?? {};
  const reload = () => {
    applicants.reload();
    followUps.reload();
    onJobChanged();
  };
  const move = async (a: HrApplicant, stageId: string) => {
    if (a.stageId === stageId) return;
    /* Tout de suite à l'écran ; le serveur confirme. */
    applicants.set((applicants.data ?? []).map((x) => (x.id === a.id ? { ...x, stageId } : x)));
    try {
      const after = await api.post<HrApplicant>(`/api/recruitment/applicants/${a.id}/move`, { stageId });
      if (after.recordId && !a.recordId) toast(`${after.name} is hired — now in Individuals.`);
      reload();
    } catch (err) {
      toast((err as Error).message, true);
      applicants.reload();
    }
  };
  const copyLink = async () => {
    await navigator.clipboard.writeText(applyUrl(job.token)).catch(() => undefined);
    toast('Application link copied.');
  };
  const toggleStatus = async () => {
    try {
      await api.patch(`/api/recruitment/jobs/${job.id}`, { status: job.status === 'open' ? 'closed' : 'open' });
      toast(job.status === 'open' ? 'Closed: the link no longer takes applications.' : 'Open again.');
      onJobChanged();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  return (
    <div className="page stack" style={{ gap: 14 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        {job.status === 'closed' ? <span className="badge">Closed</span> : <span className="badge ok">Open</span>}
        {job.contract && <span className="badge">{job.contract}</span>}
        {job.location && (
          <span className="faint" style={{ fontSize: 12.5 }}>
            <Icon name="pin" size={11} /> {job.location}
          </span>
        )}
        <span className="faint num" style={{ fontSize: 12.5 }}>
          {job.hired}/{job.openings} hired (indicative)
        </span>
        <div className="spacer" />
        <button className="btn sm" onClick={copyLink}>
          <Icon name="link" size={13} /> Copy link
        </button>
        {canWrite && (
          <>
            <button className="btn sm" onClick={() => setFormOpen(true)}>
              <Icon name="form" size={13} /> Form
            </button>
            <button className="btn sm" onClick={() => setEditing(true)}>
              <Icon name="edit" size={13} /> Role
            </button>
            <button className="btn sm" onClick={toggleStatus}>
              {job.status === 'open' ? 'Close' : 'Reopen'}
            </button>
            <FollowUpButton followUps={followUps} what="candidates" />
            <button className="btn sm primary" onClick={() => setAdding(true)}>
              <Icon name="plus" size={13} /> Add candidate
            </button>
          </>
        )}
      </div>

      <div className="row wrap" style={{ gap: 8 }}>
        <div className="seg" role="group" aria-label="View">
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>
            <Icon name="board" size={13} /> Board
          </button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>
            <Icon name="list" size={13} /> List
          </button>
        </div>
        <div style={{ width: 240 }}>
          <SearchBox value={query} onChange={setQuery} placeholder="Search a candidate" />
        </div>
        {multilingual && (
          <div className="seg" role="group" aria-label="Language">
            <button className={!langFilter ? 'on' : ''} onClick={() => setLangFilter('')}>
              Every language
            </button>
            {FORM_LANGS.map((l) => (
              <button key={l} className={langFilter === l ? 'on' : ''} onClick={() => setLangFilter(l)}>
                {FORM_LANG_NAME[l]}
              </button>
            ))}
          </div>
        )}
      </div>

      {applicants.loading ? (
        <div className="faint">Loading…</div>
      ) : applicants.error ? (
        <div className="callout warn">{applicants.error}</div>
      ) : view === 'board' ? (
        <Board applicants={all} stages={stages} canWrite={canWrite} onMove={move} onOpen={setOpen} marks={marks} />
      ) : (
        <ApplicantTable applicants={all} stages={stages} canWrite={canWrite} multilingual={multilingual} base={base} onMove={move} onOpen={setOpen} marks={marks} />
      )}

      {open && <ApplicantDrawer id={open} stages={stages} canWrite={canWrite} onClose={() => setOpen(null)} onChanged={reload} />}
      {adding && (
        <AddApplicantModal
          job={job}
          stages={stages}
          onClose={() => setAdding(false)}
          onAdded={(a) => {
            setAdding(false);
            reload();
            setOpen(a.id);
          }}
        />
      )}
      {editing && (
        <JobModal
          job={job}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onJobChanged();
          }}
          onDeleted={onDeleted}
        />
      )}
      {formOpen && <JobFormDrawer job={job} onClose={() => setFormOpen(false)} onSaved={() => { onJobChanged(); followUps.reload(); }} />}
    </div>
  );
}

/**
 * Le tableau : une colonne par étape. Une carte se fait glisser ; les flèches
 * font la même chose, une étape à la fois — au doigt et au clavier aussi.
 */
function Board({
  applicants,
  stages,
  canWrite,
  onMove,
  onOpen,
  marks,
}: {
  applicants: HrApplicant[];
  stages: HrStage[];
  canWrite: boolean;
  onMove: (a: HrApplicant, stageId: string) => void;
  onOpen: (id: string) => void;
  marks: Record<string, FollowUpMark>;
}) {
  const board = useBoardDrag((id, stageId) => {
    const a = applicants.find((x) => x.id === id);
    if (a) onMove(a, stageId);
  }, canWrite);
  return (
    <div className="task-board hr-board">
      {stages.map((s, at) => {
        const cards = applicants.filter((a) => a.stageId === s.id);
        return (
          <section
            key={s.id}
            className={`task-col${board.over === s.id && board.dragging && !cards.some((c) => c.id === board.dragging) ? ' over' : ''}`}
            data-kind={s.kind}
            {...board.col(s.id)}
          >
            <header className="task-col-head">
              <div className="row" style={{ gap: 8 }}>
                <span className="task-col-dot" aria-hidden="true" />
                <strong>{s.label}</strong>
                <span className="task-col-count num">{cards.length}</span>
              </div>
            </header>
            <div className="task-col-cards">
              {cards.map((a) => (
                <article
                  key={a.id}
                  className={`task-card${board.dragging === a.id ? ' board-placeholder' : ''}`}
                  {...board.card(a.id, s.id)}
                >
                  <button className="task-title task-card-title" onClick={() => onOpen(a.id)}>
                    {a.name}
                  </button>
                  <span className="faint task-card-sub">
                    {a.source === 'manual' ? 'Added by hand' : 'Applied'} · {formatDate(a.createdAt)}
                    {a.lang ? ` · ${a.lang.toUpperCase()}` : ''}
                  </span>
                  <FollowUpTag mark={marks[a.id]} />
                  <div className="row task-card-foot">
                    {a.cv && (
                      <a className="faint" style={{ fontSize: 11.5 }} href={`/api/uploads/${a.cv.uploadId}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                        <Icon name="file" size={11} /> CV
                      </a>
                    )}
                    {a.recordId && (
                      <Link className="faint" style={{ fontSize: 11.5 }} to={`/directory/${a.recordId}`}>
                        <Icon name="users" size={11} /> Individual
                      </Link>
                    )}
                    <div className="spacer" />
                    {canWrite && at > 0 && (
                      <button className="btn ghost icon sm" title={`Back to ${stages[at - 1]!.label}`} aria-label={`Back to ${stages[at - 1]!.label}`} onClick={() => onMove(a, stages[at - 1]!.id)}>
                        <Icon name="chevronLeft" size={12} />
                      </button>
                    )}
                    {canWrite && at < stages.length - 1 && (
                      <button className="btn ghost icon sm" title={`On to ${stages[at + 1]!.label}`} aria-label={`On to ${stages[at + 1]!.label}`} onClick={() => onMove(a, stages[at + 1]!.id)}>
                        <Icon name="chevronRight" size={12} />
                      </button>
                    )}
                  </div>
                </article>
              ))}
              {!cards.length && <div className="task-col-empty faint">Nobody here</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ApplicantTable({
  applicants,
  stages,
  canWrite,
  multilingual,
  base,
  onMove,
  onOpen,
  marks,
}: {
  applicants: HrApplicant[];
  stages: HrStage[];
  canWrite: boolean;
  marks: Record<string, FollowUpMark>;
  multilingual: boolean;
  base: FormLang;
  onMove: (a: HrApplicant, stageId: string) => void;
  onOpen: (id: string) => void;
}) {
  if (!applicants.length) return <div className="empty">No candidate yet. Share the link, or add one by hand.</div>;
  const order = new Map(stages.map((s, i) => [s.id, i]));
  const rows = [...applicants].sort((a, b) => (order.get(a.stageId) ?? 99) - (order.get(b.stageId) ?? 99) || b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="card" style={{ overflowX: 'auto' }}>
      <table className="data">
        <thead>
          <tr>
            <th>Candidate</th>
            <th>Stage</th>
            <th>Email</th>
            <th>Phone</th>
            <th>CV</th>
            {multilingual && <th>Language</th>}
            <th>Since</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td>
                <button className="task-title" onClick={() => onOpen(a.id)}>
                  {a.name}
                </button>
                {a.source === 'manual' && <span className="faint" style={{ fontSize: 11.5 }}> · by hand</span>}
                {marks[a.id] && (
                  <div style={{ marginTop: 3 }}>
                    <FollowUpTag mark={marks[a.id]} />
                  </div>
                )}
              </td>
              <td>
                {canWrite ? (
                  <select className="input" style={{ height: 30, width: 'auto' }} value={a.stageId} onChange={(e) => onMove(a, e.target.value)} aria-label={`Stage of ${a.name}`}>
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  stages.find((s) => s.id === a.stageId)?.label ?? '—'
                )}
              </td>
              <td>{a.email ? <a href={`mailto:${a.email}`}>{a.email}</a> : <span className="faint">—</span>}</td>
              <td>{a.phone || <span className="faint">—</span>}</td>
              <td>
                {a.cv ? (
                  <a href={`/api/uploads/${a.cv.uploadId}`} target="_blank" rel="noreferrer">
                    <Icon name="file" size={12} /> CV
                  </a>
                ) : (
                  <span className="faint">—</span>
                )}
              </td>
              {multilingual && <td>{FORM_LANG_NAME[(a.lang || base) as FormLang] ?? a.lang}</td>}
              <td className="faint num">{formatDate(a.stageChangedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

