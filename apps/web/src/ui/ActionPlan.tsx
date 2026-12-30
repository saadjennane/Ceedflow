/**
 * Le plan d'action d'une startup dans un programme — le même écran des deux
 * côtés : l'équipe CEED y fixe les objectifs et les actions et décide des
 * besoins ; la startup y propose ses besoins, publie ses actualités et coche
 * ses actions.
 */
import {
  NEEDS,
  NEWS_KINDS,
  NEWS_KIND_LABEL,
  choiceLabel,
  type ActionOwner,
  type ActionPlan,
  type NewsKind,
  type PlanNeed,
  type PlanObjective,
} from '@ceed/shared';
import { useState } from 'react';
import { api } from '../lib/api';
import { daysUntil, formatDate } from '../lib/format';
import { Icon } from './Icon';
import { useToast } from './Overlays';

/** Le temps écoulé entre la fixation de l'objectif et son échéance. */
export function PlanBar({ from, to }: { from: string; to: string }) {
  const start = Date.parse(from.slice(0, 10));
  const end = Date.parse(to.slice(0, 10));
  const now = Date.now();
  const share = end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : now >= end ? 1 : 0;
  const tone = now > end + 86_400_000 ? 'stop' : share >= 0.8 ? 'warn' : '';
  return (
    <div className={`plan-bar ${tone}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
      <span style={{ width: `${Math.round(share * 100)}%` }} />
    </div>
  );
}

const late = (o: PlanObjective) => o.state === 'open' && o.dueOn !== null && (daysUntil(o.dueOn) ?? 0) < 0;

export function ActionPlanView({
  plan,
  onChange,
  staff,
  fr,
}: {
  plan: ActionPlan;
  onChange: (next: ActionPlan) => void;
  /** L'équipe CEED : elle écrit. Sinon, la startup. */
  staff: boolean;
  fr: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const w = (f: string, e: string) => (fr ? f : e);
  const base = staff ? '' : `/api/me/plan/${plan.candidateId}`;
  const date = (d: string | null) => (d ? formatDate(d) : '—');
  const run = async (call: () => Promise<ActionPlan>, said?: string) => {
    setBusy(true);
    try {
      onChange(await call());
      if (said) toast(said);
      return true;
    } catch (err) {
      toast((err as Error).message, true);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /* ---- Formulaires ---- */
  const [objective, setObjective] = useState({ title: '', dueOn: '' });
  const [actionFor, setActionFor] = useState<string | null>(null);
  const [action, setAction] = useState<{ title: string; dueOn: string; who: ActionOwner }>({ title: '', dueOn: '', who: 'startup' });
  const [need, setNeed] = useState({ text: '', area: '' });
  const [news, setNews] = useState<{ kind: NewsKind; text: string }>({ kind: 'client', text: '' });

  const open = plan.objectives.filter((o) => o.state === 'open');
  const closed = plan.objectives.filter((o) => o.state !== 'open');
  const needsOf = (o: PlanObjective) => plan.needs.filter((n) => n.objectiveId === o.id && n.state !== 'dismissed');
  const whoLabel = (who: ActionOwner, name: string) =>
    who === 'startup' ? plan.orgName : who === 'mentor' ? `${w('Mentor', 'Mentor')}${name ? ` · ${name}` : ''}` : `CEED${name ? ` · ${name}` : ''}`;
  const usedAreas = new Set(plan.needs.map((n) => n.area).filter(Boolean));
  const fromProfile = staff ? [] : plan.profileNeeds.filter((k) => !usedAreas.has(k));

  const tick = (id: string, done: boolean) =>
    run(() =>
      staff
        ? api.patch<ActionPlan>(`/api/plan/actions/${id}`, { state: done ? 'done' : 'open' })
        : api.patch<ActionPlan>(`${base}/actions/${id}`, { state: done ? 'done' : 'open' }),
    );

  const objectiveCard = (o: PlanObjective) => {
    const days = o.dueOn ? daysUntil(o.dueOn) : null;
    const linked = needsOf(o);
    return (
      <div key={o.id} className="card card-pad stack plan-objective" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <strong style={{ flex: 1, fontSize: 14 }}>{o.title}</strong>
          {o.state === 'reached' ? (
            <span className="badge ok">{w('Atteint', 'Reached')}</span>
          ) : o.state === 'dropped' ? (
            <span className="badge">{w('Abandonné', 'Dropped')}</span>
          ) : late(o) ? (
            <span className="badge stop">{w('En retard', 'Late')}</span>
          ) : (
            <span className="badge info">{w('En cours', 'In progress')}</span>
          )}
        </div>
        {o.detail && <p className="muted" style={{ margin: 0, fontSize: 13 }}>{o.detail}</p>}
        <div className="stack" style={{ gap: 4 }}>
          <span className="faint" style={{ fontSize: 12 }}>
            {o.dueOn
              ? `${w('Échéance', 'Due')} ${date(o.dueOn)}${o.state === 'open' && days !== null ? (days >= 0 ? ` · ${w('J-', 'D-')}${days}` : ` · ${w(`${-days} j de retard`, `${-days} d late`)}`) : ''}`
              : w('Sans échéance', 'No deadline')}
            {o.closedAt && o.state !== 'open' ? ` · ${o.state === 'reached' ? w('atteint le', 'reached') : w('abandonné le', 'dropped')} ${date(o.closedAt)}` : ''}
          </span>
          {o.dueOn && o.state === 'open' && <PlanBar from={o.createdAt} to={o.dueOn} />}
        </div>
        {linked.length > 0 && (
          <span className="faint" style={{ fontSize: 12 }}>
            {w('Répond à', 'Answers')} : {linked.map((n) => n.text).join(' · ')}
          </span>
        )}

        {(o.actions.length > 0 || staff) && (
          <ul className="plan-actions">
            {o.actions.map((a) => {
              const can = !busy && (staff || a.who === 'startup');
              return (
                <li key={a.id} className={a.done ? 'done' : ''}>
                  <input
                    type="checkbox"
                    checked={a.done}
                    disabled={!can}
                    aria-label={a.title}
                    onChange={(e) => tick(a.id, e.target.checked)}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="plan-action-title">{a.title}</span>
                    <span className="faint" style={{ display: 'block', fontSize: 12 }}>
                      {[whoLabel(a.who, a.whoName), a.dueOn ? date(a.dueOn) : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </li>
              );
            })}
            {!o.actions.length && <li className="faint" style={{ fontSize: 12.5 }}>{w('Aucune action pour l’instant.', 'No action yet.')}</li>}
          </ul>
        )}

        {staff && (
          <>
            {actionFor === o.id ? (
              <form
                className="row wrap"
                style={{ gap: 6 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await run(
                    () => api.post<ActionPlan>(`/api/plan/objectives/${o.id}/actions`, { ...action, dueOn: action.dueOn || null }),
                    'Action added.',
                  );
                  if (ok) {
                    setAction({ title: '', dueOn: '', who: 'startup' });
                    setActionFor(null);
                  }
                }}
              >
                <input className="input" style={{ flex: 2, minWidth: 180 }} placeholder="What has to be done" value={action.title} onChange={(e) => setAction({ ...action, title: e.target.value })} autoFocus />
                <select className="select" style={{ width: 'auto' }} value={action.who} onChange={(e) => setAction({ ...action, who: e.target.value as ActionOwner })}>
                  <option value="startup">{plan.orgName}</option>
                  <option value="ceed">CEED (me)</option>
                  {plan.hasMentor && <option value="mentor">Its mentor</option>}
                </select>
                <input className="input" type="date" style={{ width: 'auto' }} value={action.dueOn} onChange={(e) => setAction({ ...action, dueOn: e.target.value })} />
                <button className="btn sm primary" disabled={busy || !action.title.trim()}>Add</button>
                <button type="button" className="btn sm ghost" onClick={() => setActionFor(null)}>Cancel</button>
              </form>
            ) : null}
            <div className="row wrap" style={{ gap: 6 }}>
              {o.state === 'open' && actionFor !== o.id && (
                <button className="btn sm" onClick={() => setActionFor(o.id)}>
                  <Icon name="plus" size={12} /> Action
                </button>
              )}
              <div className="spacer" />
              {o.state === 'open' ? (
                <>
                  <button className="btn sm" disabled={busy} onClick={() => run(() => api.patch<ActionPlan>(`/api/plan/objectives/${o.id}`, { state: 'reached' }), 'Objective reached.')}>
                    <Icon name="check" size={12} /> Reached
                  </button>
                  <button className="btn sm ghost" disabled={busy} onClick={() => run(() => api.patch<ActionPlan>(`/api/plan/objectives/${o.id}`, { state: 'dropped' }), 'Objective dropped.')}>
                    Drop
                  </button>
                </>
              ) : (
                <button className="btn sm ghost" disabled={busy} onClick={() => run(() => api.patch<ActionPlan>(`/api/plan/objectives/${o.id}`, { state: 'open' }), 'Objective reopened.')}>
                  Reopen
                </button>
              )}
              <button
                className="btn sm ghost"
                style={{ color: 'var(--stop)' }}
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Delete “${o.title}”? Its actions stay in the task list.`)) {
                    void run(() => api.del<ActionPlan>(`/api/plan/objectives/${o.id}`), 'Objective deleted.');
                  }
                }}
                aria-label="Delete objective"
              >
                <Icon name="trash" size={12} />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  const needRow = (n: PlanNeed) => {
    const objectiveName = plan.objectives.find((o) => o.id === n.objectiveId)?.title;
    return (
      <li key={n.id} className="plan-need">
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 13 }}>{n.text}</span>
          <span className="faint" style={{ display: 'block', fontSize: 12 }}>
            {[
              n.area ? choiceLabel(NEEDS, n.area, fr ? 'fr' : 'en') : null,
              n.origin === 'startup' ? (staff ? `Proposed by ${n.createdByName || plan.orgName}` : w('Proposé par vous', 'Proposed by you')) : w('Noté par CEED', 'Noted by CEED'),
              date(n.createdAt),
              objectiveName ? `→ ${objectiveName}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {n.state === 'proposed' ? (
          <span className="badge warn">{w('À valider', 'To review')}</span>
        ) : n.state === 'accepted' ? (
          <span className="badge ok">{w('Retenu', 'Accepted')}</span>
        ) : (
          <span className="badge">{w('Écarté', 'Dismissed')}</span>
        )}
        {staff ? (
          <span className="row" style={{ gap: 4 }}>
            {n.state !== 'dismissed' && plan.objectives.length > 0 && (
              <select
                className="select"
                style={{ width: 'auto', fontSize: 12 }}
                value={n.objectiveId ?? ''}
                disabled={busy}
                aria-label="Objective"
                onChange={(e) =>
                  run(() => api.patch<ActionPlan>(`/api/plan/needs/${n.id}`, { objectiveId: e.target.value || null, state: 'accepted' }), 'Need linked.')
                }
              >
                <option value="">No objective</option>
                {plan.objectives.filter((o) => o.state === 'open' || o.id === n.objectiveId).map((o) => (
                  <option key={o.id} value={o.id}>{o.title}</option>
                ))}
              </select>
            )}
            {n.state !== 'accepted' && (
              <button className="btn sm" disabled={busy} onClick={() => run(() => api.patch<ActionPlan>(`/api/plan/needs/${n.id}`, { state: 'accepted' }), 'Need accepted.')}>
                Accept
              </button>
            )}
            {n.state !== 'dismissed' && (
              <button className="btn sm ghost" disabled={busy} onClick={() => run(() => api.patch<ActionPlan>(`/api/plan/needs/${n.id}`, { state: 'dismissed', objectiveId: null }), 'Need dismissed.')}>
                Dismiss
              </button>
            )}
          </span>
        ) : (
          n.origin === 'startup' &&
          n.state === 'proposed' && (
            <button className="btn sm ghost" disabled={busy} onClick={() => run(() => api.del<ActionPlan>(`${base}/needs/${n.id}`), w('Besoin retiré.', 'Need withdrawn.'))}>
              {w('Retirer', 'Withdraw')}
            </button>
          )
        )}
      </li>
    );
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      <span className="faint" style={{ fontSize: 12.5 }}>
        {plan.updatedAt
          ? `${w('Mis à jour le', 'Updated')} ${date(plan.updatedAt)}${plan.updatedByName ? ` ${w('par', 'by')} ${plan.updatedByName}` : ''}`
          : staff
            ? 'No plan yet: set the objectives with the startup, then the actions that lead to them.'
            : w('Pas encore de plan : vos objectifs seront fixés avec l’équipe CEED.', 'No plan yet: your objectives will be set with the CEED team.')}
      </span>

      {/* Objectifs, et leur plan d'action. */}
      <section className="stack" style={{ gap: 10 }}>
        <div className="mh-head">
          <h3 className="section-title" style={{ margin: 0 }}>{w('Objectifs', 'Objectives')}</h3>
          {open.length > 0 && <span className="faint num">{open.length}</span>}
        </div>
        {staff && (
          <form
            className="row wrap"
            style={{ gap: 6 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () => api.post<ActionPlan>(`/api/candidates/${plan.candidateId}/plan/objectives`, { title: objective.title, dueOn: objective.dueOn || null }),
                'Objective added.',
              );
              if (ok) setObjective({ title: '', dueOn: '' });
            }}
          >
            <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder="New objective" value={objective.title} onChange={(e) => setObjective({ ...objective, title: e.target.value })} />
            <input className="input" type="date" style={{ width: 'auto' }} aria-label="Deadline" value={objective.dueOn} onChange={(e) => setObjective({ ...objective, dueOn: e.target.value })} />
            <button className="btn sm primary" disabled={busy || !objective.title.trim()}>
              <Icon name="plus" size={12} /> Objective
            </button>
          </form>
        )}
        {!open.length && !closed.length && !staff && (
          <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>{w('Aucun objectif pour l’instant.', 'No objective yet.')}</p>
        )}
        {open.map(objectiveCard)}
        {closed.length > 0 && (
          <details>
            <summary className="faint" style={{ fontSize: 12.5, cursor: 'pointer' }}>
              {w('Objectifs atteints ou abandonnés', 'Reached or dropped')} ({closed.length})
            </summary>
            <div className="stack" style={{ gap: 10, marginTop: 10 }}>{closed.map(objectiveCard)}</div>
          </details>
        )}
      </section>

      {/* Besoins : la startup propose, l'équipe valide. */}
      <section className="stack" style={{ gap: 10 }}>
        <div className="mh-head">
          <h3 className="section-title" style={{ margin: 0 }}>{w('Besoins', 'Needs')}</h3>
          {plan.needs.some((n) => n.state === 'proposed') && (
            <span className="badge warn">{plan.needs.filter((n) => n.state === 'proposed').length} {w('à valider', 'to review')}</span>
          )}
        </div>
        <div className="card card-pad stack" style={{ gap: 10 }}>
          {plan.needs.length > 0 ? (
            <ul className="plan-needs">{plan.needs.map(needRow)}</ul>
          ) : (
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              {staff ? 'No need yet.' : w('Dites à l’équipe ce dont vous avez besoin : elle le relie à un objectif.', 'Tell the team what you need: it links it to an objective.')}
            </p>
          )}
          {fromProfile.length > 0 && (
            <div className="row wrap" style={{ gap: 6, fontSize: 12.5 }}>
              <span className="faint">{w('Depuis votre fiche', 'From your profile')} :</span>
              {fromProfile.map((k) => (
                <button
                  key={k}
                  className="btn sm"
                  disabled={busy}
                  onClick={() => run(() => api.post<ActionPlan>(`${base}/needs`, { text: choiceLabel(NEEDS, k, fr ? 'fr' : 'en'), area: k }), w('Besoin proposé.', 'Need proposed.'))}
                >
                  <Icon name="plus" size={12} /> {choiceLabel(NEEDS, k, fr ? 'fr' : 'en')}
                </button>
              ))}
            </div>
          )}
          <form
            className="row wrap"
            style={{ gap: 6 }}
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(
                () => api.post<ActionPlan>(staff ? `/api/candidates/${plan.candidateId}/plan/needs` : `${base}/needs`, need),
                staff ? 'Need added.' : w('Besoin proposé : l’équipe va le relire.', 'Need proposed: the team will review it.'),
              );
              if (ok) setNeed({ text: '', area: '' });
            }}
          >
            <input
              className="input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder={w('Un besoin, ex. trouver un distributeur à Tanger', 'A need, e.g. find a distributor in Tangier')}
              value={need.text}
              onChange={(e) => setNeed({ ...need, text: e.target.value })}
            />
            <select className="select" style={{ width: 'auto' }} aria-label={w('Domaine', 'Area')} value={need.area} onChange={(e) => setNeed({ ...need, area: e.target.value })}>
              <option value="">{w('Domaine', 'Area')}</option>
              {NEEDS.map((n) => (
                <option key={n.key} value={n.key}>{fr ? n.fr : n.en}</option>
              ))}
            </select>
            <button className="btn sm primary" disabled={busy || !need.text.trim()}>
              {staff ? 'Add' : w('Proposer', 'Propose')}
            </button>
          </form>
        </div>
      </section>

      {/* Actualités : le fil de la startup. */}
      <section className="stack" style={{ gap: 10 }}>
        <div className="mh-head">
          <h3 className="section-title" style={{ margin: 0 }}>{w('Actualités', 'News')}</h3>
          {plan.news.length > 0 && <span className="faint num">{plan.news.length}</span>}
        </div>
        <div className="card card-pad stack" style={{ gap: 10 }}>
          {!staff && (
            <form
              className="row wrap"
              style={{ gap: 6 }}
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await run(() => api.post<ActionPlan>(`${base}/news`, news), w('Actualité publiée.', 'News posted.'));
                if (ok) setNews({ ...news, text: '' });
              }}
            >
              <select className="select" style={{ width: 'auto' }} aria-label={w('Type', 'Kind')} value={news.kind} onChange={(e) => setNews({ ...news, kind: e.target.value as NewsKind })}>
                {NEWS_KINDS.map((k) => (
                  <option key={k} value={k}>{fr ? NEWS_KIND_LABEL[k].fr : NEWS_KIND_LABEL[k].en}</option>
                ))}
              </select>
              <input
                className="input"
                style={{ flex: 1, minWidth: 200 }}
                placeholder={w('Ex. nous venons de signer un nouveau client', 'E.g. we just signed a new client')}
                value={news.text}
                onChange={(e) => setNews({ ...news, text: e.target.value })}
              />
              <button className="btn sm primary" disabled={busy || !news.text.trim()}>{w('Publier', 'Post')}</button>
            </form>
          )}
          {plan.news.length ? (
            <ul className="plan-news">
              {plan.news.map((n) => (
                <li key={n.id}>
                  <span className="badge">{fr ? NEWS_KIND_LABEL[n.kind].fr : NEWS_KIND_LABEL[n.kind].en}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 13 }}>{n.text}</span>
                    <span className="faint" style={{ display: 'block', fontSize: 12 }}>
                      {[date(n.createdAt), n.byName].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {n.mine && (
                    <button
                      className="btn sm ghost icon"
                      disabled={busy}
                      aria-label={w('Supprimer', 'Delete')}
                      onClick={() => run(() => api.del<ActionPlan>(`${base}/news/${n.id}`), w('Actualité supprimée.', 'News deleted.'))}
                    >
                      <Icon name="trash" size={12} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              {staff ? 'The startup has posted no news yet.' : w('Un client signé, une version du produit, une recrue : partagez vos nouvelles avec l’équipe.', 'A client signed, a product release, a hire: share your news with the team.')}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
