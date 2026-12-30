/**
 * Le plan d'action : l'équipe dans son espace, la startup dans le sien.
 */
import {
  newsInput,
  objectiveInput,
  objectivePatch,
  planActionInput,
  planNeedInput,
  planNeedPatch,
  taskPatch,
} from '@ceed/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import * as dir from '../db/directory.js';
import * as repo from '../db/repo.js';
import {
  actionCandidate,
  addAction,
  addNeed,
  addNews,
  addObjective,
  changeNeed,
  changeObjective,
  dropNeed,
  dropNews,
  dropObjective,
  needCandidate,
  newsOf,
  planOf,
} from '../services/actionPlan.js';
import { SESSION_COOKIE, accountForToken } from '../services/auth.js';
import { changeTask } from '../services/tasks.js';
import { workspaceGuard } from './guard.js';
import { HttpError, notFound, parse } from './util.js';

const staffBy = (req: FastifyRequest) => {
  if (!req.staff) throw new HttpError(401, 'Sign in to the CEED workspace.');
  return { id: req.staff.recordId, name: req.staff.name };
};

export async function actionPlanRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());

  app.get('/api/candidates/:id/plan', async (req) => {
    const { id } = req.params as { id: string };
    return planOf(id);
  });

  app.post('/api/candidates/:id/plan/objectives', async (req, reply) => {
    const { id } = req.params as { id: string };
    reply.code(201);
    return addObjective(id, parse(objectiveInput, req.body), staffBy(req));
  });

  app.patch('/api/plan/objectives/:id', async (req) => {
    const { id } = req.params as { id: string };
    return changeObjective(id, parse(objectivePatch, req.body), staffBy(req));
  });

  app.delete('/api/plan/objectives/:id', async (req) => {
    const { id } = req.params as { id: string };
    return dropObjective(id, staffBy(req));
  });

  app.post('/api/plan/objectives/:id/actions', async (req, reply) => {
    const { id } = req.params as { id: string };
    reply.code(201);
    return addAction(id, parse(planActionInput, req.body), staffBy(req));
  });

  /** Cocher une action depuis le plan : c'est une tâche, on en change l'état. */
  app.patch('/api/plan/actions/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const candidateId = await actionCandidate(id);
    if (!candidateId) return notFound(reply, 'Action not found.');
    const { state } = parse(taskPatch.pick({ state: true }), req.body);
    await changeTask(id, { state }, staffBy(req));
    return planOf(candidateId);
  });

  app.post('/api/candidates/:id/plan/needs', async (req, reply) => {
    const { id } = req.params as { id: string };
    reply.code(201);
    return addNeed(id, parse(planNeedInput, req.body), 'ceed', staffBy(req));
  });

  app.patch('/api/plan/needs/:id', async (req) => {
    const { id } = req.params as { id: string };
    return changeNeed(id, parse(planNeedPatch, req.body), staffBy(req));
  });

  app.delete('/api/plan/needs/:id', async (req) => {
    const { id } = req.params as { id: string };
    return dropNeed(id, staffBy(req));
  });
}

/**
 * La startup : elle lit son plan, propose des besoins, publie ses actualités
 * et coche ses actions — rien de ce que l'équipe a écrit ne se réécrit d'ici.
 */
export async function memberActionPlanRoutes(app: FastifyInstance) {
  const who = async (req: FastifyRequest) => {
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to continue.');
    if (account.mustChangePassword) throw new HttpError(403, 'Choose your own password before going further.', { mustChangePassword: 'true' });
    const record = await dir.getRecord(account.recordId);
    return { id: account.recordId, name: record?.name ?? '' };
  };
  /** Sa candidature à lui — sinon, comme si elle n'existait pas. */
  const mine = async (req: FastifyRequest, candidateId: string) => {
    const me = await who(req);
    const candidate = await repo.getCandidate(candidateId);
    const theirs = candidate && (candidate.personId === me.id || (await dir.orgIdsOf(me.id)).has(candidate.orgId));
    if (!candidate || !theirs) throw new HttpError(404, 'Programme not found.');
    return { me, candidate };
  };

  app.get('/api/me/plan/:candidateId', async (req) => {
    const { candidateId } = req.params as { candidateId: string };
    const { me } = await mine(req, candidateId);
    return planOf(candidateId, { recordId: me.id });
  });

  app.post('/api/me/plan/:candidateId/needs', async (req, reply) => {
    const { candidateId } = req.params as { candidateId: string };
    const { me } = await mine(req, candidateId);
    await addNeed(candidateId, parse(planNeedInput, req.body), 'startup', me);
    reply.code(201);
    return planOf(candidateId, { recordId: me.id });
  });

  /** Retirer un besoin qu'elle a proposé, tant que l'équipe ne l'a pas traité. */
  app.delete('/api/me/plan/:candidateId/needs/:id', async (req, reply) => {
    const { candidateId, id } = req.params as { candidateId: string; id: string };
    const { me } = await mine(req, candidateId);
    const need = await needCandidate(id);
    if (!need || need.candidateId !== candidateId || need.origin !== 'startup' || need.state !== 'proposed') {
      return notFound(reply, 'Need not found.');
    }
    await dropNeed(id, me);
    return planOf(candidateId, { recordId: me.id });
  });

  /** Ses actions : celles confiées à la startup, et seulement celles-là. */
  app.patch('/api/me/plan/:candidateId/actions/:id', async (req, reply) => {
    const { candidateId, id } = req.params as { candidateId: string; id: string };
    const { me, candidate } = await mine(req, candidateId);
    const plan = await planOf(candidateId, { recordId: me.id });
    const action = plan.objectives.flatMap((o) => o.actions).find((a) => a.id === id);
    if (!action || action.who !== 'startup' || (await actionCandidate(id)) !== candidate.id) return notFound(reply, 'Action not found.');
    const { state } = parse(taskPatch.pick({ state: true }), req.body);
    if (state !== 'done' && state !== 'open') throw new HttpError(422, 'An action is either done or still to do.');
    await changeTask(id, { state }, me);
    return planOf(candidateId, { recordId: me.id });
  });

  app.post('/api/me/plan/:candidateId/news', async (req, reply) => {
    const { candidateId } = req.params as { candidateId: string };
    const { me, candidate } = await mine(req, candidateId);
    await addNews(candidate.orgId, parse(newsInput, req.body), me);
    reply.code(201);
    return planOf(candidateId, { recordId: me.id });
  });

  app.delete('/api/me/plan/:candidateId/news/:id', async (req, reply) => {
    const { candidateId, id } = req.params as { candidateId: string; id: string };
    const { me, candidate } = await mine(req, candidateId);
    const item = await newsOf(id);
    if (!item || item.orgId !== candidate.orgId || item.byId !== me.id) return notFound(reply, 'News not found.');
    await dropNews(id);
    return planOf(candidateId, { recordId: me.id });
  });
}
