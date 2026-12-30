/**
 * Le plan d'action d'une startup dans un programme : objectifs, actions,
 * besoins, et le fil d'actualités de la startup.
 *
 * Qui fait quoi : l'équipe écrit les objectifs et les actions, et décide des
 * besoins ; la startup propose ses besoins, publie ses actualités et coche ses
 * actions (par les routes des tâches). Les routes vérifient qui demande ; ce
 * service fait ce qu'on lui dit.
 */
import {
  newId,
  type ActionOwner,
  type ActionPlan,
  type NewsKind,
  type ObjectiveState,
  type OrgNews,
  type PlanNeed,
  type PlanNeedState,
  type PlanObjective,
} from '@ceed/shared';
import { all, one } from '../db/client.js';
import * as repo from '../db/repo.js';
import { HttpError } from '../routes/util.js';
import { createTasks } from './tasks.js';

type By = { id: string; name: string } | null;

/** Le plan a changé : la startup lira « mis à jour le … par … ». */
async function touch(candidateId: string, by: By): Promise<void> {
  await all('update candidates set plan_updated_at = now(), plan_updated_by_name = $2 where id = $1', [candidateId, by?.name ?? '']);
}

async function candidateOf(id: string) {
  const c = await repo.getCandidate(id);
  if (!c) throw new HttpError(404, 'Candidacy not found.');
  return c;
}

export async function planOf(candidateId: string, viewer?: { recordId: string }): Promise<ActionPlan> {
  const c = await candidateOf(candidateId);
  const head = await one<{ updatedAt: string | null; updatedByName: string }>(
    `select plan_updated_at::text as "updatedAt", plan_updated_by_name as "updatedByName" from candidates where id = $1`,
    [candidateId],
  );
  const objectives = await all<Omit<PlanObjective, 'actions'>>(
    `select id, title, detail, due_on::text as "dueOn", state, created_at::text as "createdAt", closed_at::text as "closedAt"
       from plan_objectives where candidate_id = $1 order by position, created_at`,
    [candidateId],
  );
  const tasks = await all<{
    id: string; objectiveId: string; title: string; dueOn: string | null; state: string;
    delegateId: string | null; delegateName: string | null; ownerName: string;
  }>(
    `select t.id, t.objective_id as "objectiveId", t.title, t.due_on::text as "dueOn", t.state,
            t.delegate_id as "delegateId", dg.name as "delegateName", coalesce(o.name, '') as "ownerName"
       from tasks t
       left join records dg on dg.id = t.delegate_id
       left join records o on o.id = t.owner_id
      where t.objective_id = any($1::text[]) and t.state <> 'dropped'
      order by t.due_on nulls last, t.created_at`,
    [objectives.map((o) => o.id)],
  );
  const whoOf = (t: (typeof tasks)[number]): ActionOwner =>
    t.delegateId && t.delegateId === c.orgId ? 'startup' : t.delegateId && t.delegateId === c.mentorId ? 'mentor' : 'ceed';
  const needs = await all<PlanNeed>(
    `select id, text, area, origin, state, objective_id as "objectiveId", note, created_at::text as "createdAt",
            created_by_name as "createdByName", decided_at::text as "decidedAt", decided_by_name as "decidedByName"
       from plan_needs where candidate_id = $1 order by created_at`,
    [candidateId],
  );
  const news = await all<OrgNews & { byId: string | null }>(
    `select id, kind, text, by_name as "byName", by_id as "byId", created_at::text as "createdAt"
       from org_news where org_id = $1 order by created_at desc limit 100`,
    [c.orgId],
  );
  const profile = await all<{ need: string }>('select need from org_needs where org_id = $1 and active order by created_at', [c.orgId]);
  return {
    candidateId,
    orgName: c.orgName,
    updatedAt: head?.updatedAt ?? null,
    updatedByName: head?.updatedByName ?? '',
    objectives: objectives.map((o) => ({
      ...o,
      actions: tasks
        .filter((t) => t.objectiveId === o.id)
        .map((t) => {
          const who = whoOf(t);
          return { id: t.id, title: t.title, dueOn: t.dueOn, done: t.state === 'done', who, whoName: who === 'ceed' ? t.ownerName : (t.delegateName ?? '') };
        }),
    })),
    needs: needs.map((n) => ({ ...n })),
    news: news.map(({ byId, ...n }) => ({ ...n, mine: viewer ? byId === viewer.recordId : undefined })),
    profileNeeds: profile.map((p) => p.need),
    hasMentor: Boolean(c.mentorId),
  };
}

/* ---- Objectifs : l'équipe ---- */

export async function addObjective(candidateId: string, input: { title: string; detail: string; dueOn: string | null }, by: By): Promise<ActionPlan> {
  await candidateOf(candidateId);
  await all(
    `insert into plan_objectives (id, candidate_id, title, detail, due_on, position, created_by_name)
     values ($1, $2, $3, $4, nullif($5, '')::date,
             (select coalesce(max(position), -1) + 1 from plan_objectives where candidate_id = $2), $6)`,
    [newId('obj'), candidateId, input.title.trim(), input.detail.trim(), input.dueOn ?? '', by?.name ?? ''],
  );
  await touch(candidateId, by);
  return planOf(candidateId);
}

async function objectiveCandidate(id: string): Promise<string> {
  const row = await one<{ candidateId: string }>('select candidate_id as "candidateId" from plan_objectives where id = $1', [id]);
  if (!row) throw new HttpError(404, 'Objective not found.');
  return row.candidateId;
}

export async function changeObjective(
  id: string,
  patch: { title?: string; detail?: string; dueOn?: string | null; state?: ObjectiveState },
  by: By,
): Promise<ActionPlan> {
  const candidateId = await objectiveCandidate(id);
  await all(
    `update plan_objectives set
       title = coalesce($2, title),
       detail = coalesce($3, detail),
       due_on = case when $4::boolean then nullif($5, '')::date else due_on end,
       state = coalesce($6, state),
       closed_at = case when $6 is null then closed_at when $6 = 'open' then null else coalesce(closed_at, now()) end
     where id = $1`,
    [id, patch.title?.trim() ?? null, patch.detail ?? null, patch.dueOn !== undefined, patch.dueOn ?? '', patch.state ?? null],
  );
  await touch(candidateId, by);
  return planOf(candidateId);
}

/** Retirer un objectif : ses actions restent des tâches, détachées ; ses besoins reviennent sans objectif. */
export async function dropObjective(id: string, by: By): Promise<ActionPlan> {
  const candidateId = await objectiveCandidate(id);
  await all('delete from plan_objectives where id = $1', [id]);
  await touch(candidateId, by);
  return planOf(candidateId);
}

/* ---- Actions : des tâches rattachées à un objectif ---- */

export async function addAction(
  objectiveId: string,
  input: { title: string; dueOn: string | null; who: ActionOwner },
  by: { id: string; name: string },
): Promise<ActionPlan> {
  const candidateId = await objectiveCandidate(objectiveId);
  const c = await candidateOf(candidateId);
  const delegateId = input.who === 'startup' ? c.orgId : input.who === 'mentor' ? c.mentorId : null;
  if (input.who === 'mentor' && !delegateId) throw new HttpError(422, 'This startup has no mentor yet.', { who: 'This startup has no mentor yet.' });
  const [task] = await createTasks(
    {
      title: input.title, detail: '', dueOn: input.dueOn, ownerIds: [by.id], delegateId,
      recordId: null, editionId: c.editionId, blockId: null, candidateId,
    },
    by,
  );
  await all('update tasks set objective_id = $2 where id = $1', [task!.id, objectiveId]);
  await touch(candidateId, by);
  return planOf(candidateId);
}

/** L'action d'un plan, et le plan auquel elle appartient — pour la cocher depuis le plan. */
export async function actionCandidate(taskId: string): Promise<string | null> {
  const row = await one<{ candidateId: string }>(
    `select o.candidate_id as "candidateId" from tasks t join plan_objectives o on o.id = t.objective_id where t.id = $1`,
    [taskId],
  );
  return row?.candidateId ?? null;
}

/* ---- Besoins : la startup propose, l'équipe décide ---- */

export async function addNeed(
  candidateId: string,
  input: { text: string; area: string },
  origin: 'startup' | 'ceed',
  by: By,
): Promise<ActionPlan> {
  await candidateOf(candidateId);
  /* Noté par l'équipe, un besoin est retenu d'emblée ; proposé par la startup, il attend. */
  const state: PlanNeedState = origin === 'ceed' ? 'accepted' : 'proposed';
  await all(
    `insert into plan_needs (id, candidate_id, text, area, origin, state, created_by_name, decided_at, decided_by_name)
     values ($1, $2, $3, $4, $5, $6, $7, case when $6 = 'accepted' then now() end, case when $6 = 'accepted' then $7 else '' end)`,
    [newId('ned'), candidateId, input.text.trim(), input.area, origin, state, by?.name ?? ''],
  );
  await touch(candidateId, by);
  return planOf(candidateId);
}

export async function needCandidate(id: string): Promise<{ candidateId: string; origin: string; state: string } | null> {
  return one('select candidate_id as "candidateId", origin, state from plan_needs where id = $1', [id]);
}

export async function changeNeed(
  id: string,
  patch: { state?: PlanNeedState; objectiveId?: string | null; note?: string },
  by: By,
): Promise<ActionPlan> {
  const need = await needCandidate(id);
  if (!need) throw new HttpError(404, 'Need not found.');
  if (patch.objectiveId) {
    const owner = await objectiveCandidate(patch.objectiveId);
    if (owner !== need.candidateId) throw new HttpError(422, 'That objective belongs to another plan.');
  }
  await all(
    `update plan_needs set
       state = coalesce($2, state),
       objective_id = case when $3::boolean then $4 else objective_id end,
       note = coalesce($5, note),
       decided_at = case when $2 is not null and $2 <> state then now() else decided_at end,
       decided_by_name = case when $2 is not null and $2 <> state then $6 else decided_by_name end
     where id = $1`,
    [id, patch.state ?? null, patch.objectiveId !== undefined, patch.objectiveId ?? null, patch.note ?? null, by?.name ?? ''],
  );
  await touch(need.candidateId, by);
  return planOf(need.candidateId);
}

export async function dropNeed(id: string, by: By): Promise<ActionPlan> {
  const need = await needCandidate(id);
  if (!need) throw new HttpError(404, 'Need not found.');
  await all('delete from plan_needs where id = $1', [id]);
  await touch(need.candidateId, by);
  return planOf(need.candidateId);
}

/* ---- Actualités : le fil de la startup ---- */

export async function addNews(orgId: string, input: { kind: NewsKind; text: string }, by: By): Promise<void> {
  await all(
    'insert into org_news (id, org_id, kind, text, by_id, by_name) values ($1, $2, $3, $4, $5, $6)',
    [newId('nws'), orgId, input.kind, input.text.trim(), by?.id ?? null, by?.name ?? ''],
  );
}

export async function newsOf(id: string): Promise<{ orgId: string; byId: string | null } | null> {
  return one('select org_id as "orgId", by_id as "byId" from org_news where id = $1', [id]);
}

export async function dropNews(id: string): Promise<void> {
  await all('delete from org_news where id = $1', [id]);
}
