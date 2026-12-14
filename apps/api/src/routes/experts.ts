/**
 * Le réseau des experts, par ses trois portes : l'équipe du centre, le
 * formulaire d'inscription (public, par son lien), et les startups — qui ne
 * voient que les annuaires ouverts à leur cohorte.
 */
import { EXPERT_CHANNELS, expertJoinInput } from '@ceed/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one } from '../db/client.js';
import { SESSION_COOKIE, accountForToken } from '../services/auth.js';
import { currentCenter } from '../services/centers.js';
import {
  addExpert,
  addSkill,
  contactLog,
  deleteSkill,
  directoriesFor,
  expertDetail,
  expertOfRecord,
  expertSettings,
  joinExperts,
  keepExpert,
  listExperts,
  listSkills,
  mergeSkill,
  publicExpertForm,
  reachExpert,
  removeExpert,
  renewJoinToken,
  reviewExpert,
  saveExpertForm,
  updateExpert,
  updateSkill,
} from '../services/experts.js';
import { workspaceGuard } from './guard.js';
import { HttpError, parse } from './util.js';

const skillsPart = {
  skillIds: z.array(z.string()).max(60).optional(),
  otherSkills: z.array(z.string().trim().min(1).max(120)).max(10).optional(),
};

const addInput = z.object({
  recordId: z.string().optional(),
  person: z
    .object({
      firstName: z.string().trim().min(1, 'Their first name.').max(80),
      lastName: z.string().trim().max(80).default(''),
      email: z.union([z.literal(''), z.string().trim().toLowerCase().email('An email address.')]).default(''),
      phone: z.string().trim().max(40).default(''),
    })
    .optional(),
  jobTitle: z.string().trim().max(120).optional(),
  company: z.string().trim().max(120).optional(),
  bio: z.string().trim().max(2000).optional(),
  linkedin: z.string().trim().max(300).optional(),
  shareContact: z.boolean().optional(),
  ...skillsPart,
});

const patchInput = z.object({
  jobTitle: z.string().max(120).optional(),
  company: z.string().max(120).optional(),
  bio: z.string().max(2000).optional(),
  shareContact: z.boolean().optional(),
  ...skillsPart,
});

const by = (req: { staff?: { recordId: string; name: string } }) => (req.staff ? { id: req.staff.recordId, name: req.staff.name } : null);

/** L'équipe, dans son centre. */
export async function expertRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());

  app.get('/api/experts', async () => listExperts(currentCenter()));

  app.post('/api/experts', async (req, reply) => {
    const input = parse(addInput, req.body);
    reply.code(201);
    return addExpert(currentCenter(), input, by(req));
  });

  app.get('/api/experts/settings', async () => expertSettings(currentCenter()));
  app.put('/api/experts/settings/form', async (req) => ({ form: await saveExpertForm(currentCenter(), req.body) }));
  app.post('/api/experts/settings/token', async () => ({ token: await renewJoinToken(currentCenter()) }));

  app.get('/api/experts/skills', async () => listSkills(currentCenter()));
  app.post('/api/experts/skills', async (req, reply) => {
    const { label } = parse(z.object({ label: z.string().max(120) }), req.body);
    reply.code(201);
    return addSkill(currentCenter(), label, true);
  });
  app.patch('/api/experts/skills/:skillId', async (req, reply) => {
    const patch = parse(z.object({ label: z.string().max(120).optional(), official: z.boolean().optional() }), req.body);
    await updateSkill(currentCenter(), (req.params as { skillId: string }).skillId, patch);
    reply.code(204);
  });
  app.post('/api/experts/skills/:skillId/merge', async (req, reply) => {
    const { intoId } = parse(z.object({ intoId: z.string().min(1) }), req.body);
    await mergeSkill(currentCenter(), (req.params as { skillId: string }).skillId, intoId);
    reply.code(204);
  });
  app.delete('/api/experts/skills/:skillId', async (req, reply) => {
    await deleteSkill(currentCenter(), (req.params as { skillId: string }).skillId);
    reply.code(204);
  });

  app.get('/api/experts/contacts', async (req) => {
    const q = (req.query ?? {}) as { blockId?: string; editionId?: string; expertId?: string };
    return contactLog(currentCenter(), { blockId: q.blockId || undefined, editionId: q.editionId || undefined, expertId: q.expertId || undefined });
  });

  app.get('/api/experts/by-record/:recordId', async (req) => ({
    expert: await expertOfRecord(currentCenter(), (req.params as { recordId: string }).recordId),
  }));

  app.get('/api/experts/:id', async (req) => expertDetail(currentCenter(), (req.params as { id: string }).id));

  app.patch('/api/experts/:id', async (req) => updateExpert(currentCenter(), (req.params as { id: string }).id, parse(patchInput, req.body)));

  app.post('/api/experts/:id/approve', async (req) => reviewExpert(currentCenter(), (req.params as { id: string }).id, 'approved', by(req)));
  app.post('/api/experts/:id/decline', async (req) => {
    const { keep } = parse(z.object({ keep: z.boolean().default(false) }), req.body ?? {});
    return reviewExpert(currentCenter(), (req.params as { id: string }).id, 'rejected', by(req), { keep });
  });
  app.post('/api/experts/:id/keep', async (req) => keepExpert(currentCenter(), (req.params as { id: string }).id, by(req)));

  app.delete('/api/experts/:id', async (req, reply) => {
    await removeExpert(currentCenter(), (req.params as { id: string }).id);
    reply.code(204);
  });
}

/** Le formulaire d'inscription, ouvert à tous par son lien. */
export async function expertPublicRoutes(app: FastifyInstance) {
  app.get('/api/public/experts/:token', async (req) => publicExpertForm((req.params as { token: string }).token));
  app.post('/api/public/experts/:token', async (req, reply) => {
    const input = parse(expertJoinInput, req.body);
    reply.code(201);
    return joinExperts((req.params as { token: string }).token, input);
  });
}

/** Les startups : les annuaires de leurs cohortes, et « Contacter ». */
export async function memberExpertRoutes(app: FastifyInstance) {
  const who = async (cookie: string | undefined) => {
    const account = await accountForToken(cookie);
    if (!account) throw new HttpError(401, 'Sign in to continue.');
    if (account.mustChangePassword) throw new HttpError(403, 'Choose your own password before going further.', { mustChangePassword: 'true' });
    const record = await one<{ name: string }>('select name from records where id = $1', [account.recordId]);
    return { recordId: account.recordId, name: record?.name ?? '' };
  };

  app.get('/api/me/experts', async (req) => directoriesFor((await who(req.cookies[SESSION_COOKIE])).recordId));

  app.post('/api/me/experts/:blockId/:expertId/contact', async (req) => {
    const me = await who(req.cookies[SESSION_COOKIE]);
    const { blockId, expertId } = req.params as { blockId: string; expertId: string };
    const { channel } = parse(z.object({ channel: z.enum(EXPERT_CHANNELS).default('reveal') }), req.body ?? {});
    return reachExpert(me, blockId, expertId, channel);
  });
}
