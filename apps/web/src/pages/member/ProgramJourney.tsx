/**
 * Un programme, tel que la startup le suit : où elle en est, ce qui l'attend,
 * ce qu'elle y a fait.
 *
 * The Home, filtered to one programme — the same actions and the same
 * calendar, not copies — with what only this page can say on top: the phases
 * of the programme as it is built, and the history of the startup's way
 * through it, read off what it actually did.
 */
import { longDate, type ActionPlan, type MemberAction, type MemberActivity, type Task, type TaskItem } from '@ceed/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useLang } from '../../lib/lang';
import { useAsync } from '../../lib/useAsync';
import { Icon } from '../../ui/Icon';
import { ActionPlanView } from '../../ui/ActionPlan';
import { Drawer } from '../../ui/Overlays';
import { MemberHome, listsOf, type CandidacyState } from './MemberHome';
import { OwedItems, type Owed } from './OwedItems';
import { Answer } from './ReviewPage';

export interface Journey {
  phases: { id: string; name: string; state: 'done' | 'current' | 'upcoming' }[];
  next: string | null;
  status: string;
  startsOn: string | null;
  endsOn: string | null;
  history: {
    at: string; kind: string; label: string; phase: string | null; href?: string;
    /** Ce qu'on peut encore y faire : compléter, modifier, mettre à jour. */
    can?: { what: 'complete' | 'edit' | 'update'; href: string; left?: number };
  }[];
  /** Sa candidature, question par question. */
  application: { label: string; value: unknown; type: string }[];
  /** Les chargés de cohorte, à qui écrire. */
  leads?: { name: string; email: string }[];
}

/** Le bouton d'un envoi qu'on peut encore changer. */
function canLabel(can: { what: 'complete' | 'edit' | 'update'; left?: number }, fr: boolean): string {
  if (can.what === 'edit') return fr ? 'Modifier' : 'Edit';
  const n = can.left ? ` (${can.left})` : '';
  return can.what === 'update' ? (fr ? `Mettre à jour${n}` : `Update${n}`) : fr ? `Compléter${n}` : `Complete${n}`;
}

const KIND_ICON: Record<string, string> = {
  application: 'form',
  selection: 'check',
  committee: 'gavel',
  deliverable: 'file',
  one_to_one: 'users',
  preparation: 'edit',
  kpi: 'board',
};

export function ProgramJourney({
  state,
  home,
  readOnly,
  previewJourneys,
  onBack,
  onOwed,
  onTick,
  onTickItem,
  onGo,
}: {
  state: CandidacyState | null;
  home: { actions: MemberAction[]; upcoming: MemberActivity[] } | null;
  readOnly: boolean;
  /** En aperçu, le parcours vient avec la page : la route membre n'est pas à CEED. */
  previewJourneys?: Record<string, Journey | null>;
  onBack: () => void;
  onOwed: (candidateId: string, owed: Owed[]) => void;
  onTick: (task: Task) => void;
  onTickItem: (task: Task, item: TaskItem) => void;
  onGo: (href: string) => void;
}) {
  const { t, lang } = useLang();
  const fr = lang === 'fr';
  const journey = useAsync(
    async () => (state && !readOnly ? api.get<Journey>(`/api/me/journey/${state.candidateId}`) : null),
    `journey:${state?.candidateId ?? ''}`,
  );
  /* La candidature se relit dans un panneau, comme une liste de pièces. */
  const [reading, setReading] = useState(false);
  /* Le plan d'action du programme : objectifs, besoins, actualités. */
  const plan = useAsync(
    async () => (state && !readOnly ? api.get<ActionPlan>(`/api/me/plan/${state.candidateId}`).catch(() => null) : null),
    `plan:${state?.candidateId ?? ''}`,
  );
  /* Une liste de pièces s'ouvre seule, depuis sa ligne : la page du programme
     reste une liste de ce qui est à faire et de ce qui est fait. */
  const [params, setParams] = useSearchParams();
  const listId = params.get('list');
  const closeList = () =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      next.delete('list');
      return next;
    });
  if (!state) return <div className="empty">{t('prog.none')}</div>;
  const p = state.programme;
  const openList = listId ? (state.owed.find((o) => o.block.id === listId) ?? null) : null;
  const j = readOnly ? (previewJourneys?.[state.candidateId] ?? null) : journey.data;
  const editionId = p.editionId;
  const mine = home
    ? {
        actions: home.actions.filter((a) => a.editionId === editionId),
        upcoming: home.upcoming.filter((u) => u.editionId === editionId),
      }
    : null;

  return (
    <div className="stack" style={{ gap: 16 }}>
      {/* L'en-tête : le programme, et où l'on en est. */}
      <section className="card card-pad stack" style={{ gap: 12 }}>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn ghost icon sm" onClick={onBack} aria-label={t('prog.back')}>
            <Icon name="chevronLeft" size={14} />
          </button>
          <span className="rec-mark" style={{ background: p.colour ?? 'var(--blue)', color: '#fff' }} aria-hidden="true">
            {p.programName.slice(0, 1).toUpperCase()}
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>{p.programName}</h2>
            <span className="faint" style={{ fontSize: 12.5 }}>
              {[p.editionName, state.orgName, p.startsOn ? formatDate(p.startsOn) : null, p.endsOn ? `→ ${formatDate(p.endsOn)}` : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        </div>

        {/* Les phases du programme tel qu'il est construit — pas une liste écrite d'avance. */}
        {j && j.phases.length > 0 && (
          <div className="stack" style={{ gap: 8 }}>
            <div className="journey-steps" role="list">
              {j.phases.map((ph) => (
                <div key={ph.id} role="listitem" className={`journey-step ${ph.state}`}>
                  <span className="journey-dot">
                    {ph.state === 'done' ? <Icon name="check" size={11} /> : null}
                  </span>
                  <span className="journey-name">{ph.name}</span>
                </div>
              ))}
            </div>
            <span className="faint" style={{ fontSize: 12.5 }}>
              {j.phases.find((x) => x.state === 'current')
                ? `${fr ? 'Phase actuelle' : 'Current phase'} : ${j.phases.find((x) => x.state === 'current')!.name}`
                : ''}
              {j.next ? ` · ${fr ? 'Ensuite' : 'Next'} : ${j.next}` : ''}
            </span>
          </div>
        )}

        {/* Qui suit la cohorte : à qui écrire pour une question sur le programme. */}
        {j?.leads && j.leads.length > 0 && (
          <div className="row wrap" style={{ gap: 6, fontSize: 12.5 }}>
            <span className="faint">
              {fr ? (j.leads.length > 1 ? 'Chargés de cohorte' : 'Chargé·e de cohorte') : j.leads.length > 1 ? 'Cohort leads' : 'Cohort lead'} :
            </span>
            {j.leads.map((l, i) => (
              <span key={l.email || l.name}>
                {l.email ? <a href={`mailto:${l.email}`}>{l.name}</a> : l.name}
                {i < j.leads!.length - 1 ? ',' : ''}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Une liste de pièces s'ouvre dans un panneau, par-dessus la page du programme :
          on y relit ce qui a été envoyé, on complète, on remplace. */}
      {openList && (
        <Drawer title={openList.block.name} subtitle={p.programName} onClose={closeList} wide guard={false}>
          <OwedItems
            candidateId={state.candidateId}
            orgName={state.orgName}
            given={[openList]}
            startOpen
            onSaved={(owed) => onOwed(state.candidateId, owed)}
            readOnly={readOnly}
          />
        </Drawer>
      )}
      {reading && j && (
        <Drawer
          title={fr ? 'Votre candidature' : 'Your application'}
          subtitle={p.programName}
          onClose={() => setReading(false)}
          wide
          guard={false}
          footer={(() => {
            const can = j.history.find((e) => e.kind === 'application')?.can;
            return can && !readOnly ? (
              <button className="btn primary" onClick={() => onGo(can.href)}>{canLabel(can, fr)}</button>
            ) : undefined;
          })()}
        >
          <div className="stack" style={{ gap: 14 }}>
            {j.application.map((a) => (
              <div key={a.label}>
                <div className="eyebrow">{a.label}</div>
                <Answer value={a.value} type={a.type} />
              </div>
            ))}
          </div>
        </Drawer>
      )}

      {/* Ce qui est attendu, et ce qui vient — les mêmes lignes que la Home. */}
      {mine && (
        <MemberHome
          home={mine}
          programs={[]}
          onTick={onTick}
          onTickItem={onTickItem}
          onOpen={() => undefined}
          onGo={onGo}
          withProgrammes={false}
          split
          documents={[{ editionId, programName: p.programName, lists: listsOf(state.owed) }]}
        />
      )}

      {/* Le plan d'action : ouvert quand la startup est dans la cohorte, ou dès qu'il a du contenu. */}
      {plan.data &&
        (j?.status === 'Selected' ||
          plan.data.objectives.length > 0 ||
          plan.data.needs.length > 0 ||
          plan.data.news.length > 0) && (
          <section className="stack" style={{ gap: 10 }} aria-labelledby="pj-plan">
            <div className="mh-head">
              <h2 id="pj-plan">{fr ? 'Plan d’action' : 'Action plan'}</h2>
            </div>
            <ActionPlanView plan={plan.data} onChange={plan.set} staff={false} fr={fr} />
          </section>
        )}

      {/* L'historique : ce qui s'est passé, du plus récent au plus ancien. */}
      {j && (
        <section className="stack" style={{ gap: 10 }} aria-labelledby="pj-history">
          <div className="mh-head">
            <h2 id="pj-history">{fr ? 'Historique' : 'History'}</h2>
            {j.history.length > 0 && <span className="faint num">{j.history.length}</span>}
          </div>
          <div className="card card-pad">
          {!j.history.length && (
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              {fr ? 'Rien encore : ce que vous ferez dans ce programme apparaîtra ici.' : 'Nothing yet: what you do in this programme will appear here.'}
            </p>
          )}
          <ol className="timeline">
            {j.history.map((e, i) => {
              /* Chaque envoi se relit : la candidature et les listes de pièces dans un panneau,
                 le reste sur sa page. Et tant que la brique l'accepte, on y complète ou on y modifie. */
              const see =
                e.kind === 'application' && j.application.length
                  ? () => setReading(true)
                  : e.href
                    ? () => onGo(e.href!)
                    : null;
              return (
                <li key={i} className="timeline-item">
                  <span className="timeline-dot">
                    <Icon name={KIND_ICON[e.kind] ?? 'check'} size={12} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ fontSize: 13 }}>{e.label}</strong>
                    <span className="faint" style={{ display: 'block', fontSize: 12 }}>
                      {[longDate(e.at.slice(0, 10)), e.phase].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className="row" style={{ gap: 6, flexShrink: 0 }}>
                    {e.can && !readOnly && (
                      <button className="btn sm primary" onClick={() => onGo(e.can!.href)}>{canLabel(e.can, fr)}</button>
                    )}
                    {see && (
                      <button className="btn sm" onClick={see}>{fr ? 'Voir' : 'View'}</button>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          </div>
        </section>
      )}
    </div>
  );
}
