/**
 * La messagerie, par ses deux portes : l'espace de l'équipe (dans le centre où
 * l'on travaille) et l'espace membre. Les mêmes formes des deux côtés ; ce que
 * chacun peut lire se décide dans le service, pas ici.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { one } from '../db/client.js';
import { SESSION_COOKIE, accountForToken } from '../services/auth.js';
import { currentCenter } from '../services/centers.js';
import {
  contactsOf,
  deleteMessage,
  editMessage,
  hideMessage,
  listConversations,
  markRead,
  postMessage,
  readMessages,
  startConversation,
  unreadTotal,
  type Side,
  type Who,
} from '../services/messaging.js';
import { workspaceGuard } from './guard.js';
import { HttpError, parse } from './util.js';

const startInput = z.discriminatedUnion('kind', [
  /* `withId` plutôt que `recordId` : la personne n'est pas forcément une fiche du centre (un collègue). */
  z.object({ kind: z.literal('direct'), withId: z.string().min(1) }),
  z.object({ kind: z.literal('support'), orgId: z.string().min(1), centerId: z.string().optional() }),
  z.object({ kind: z.literal('team'), title: z.string().trim().min(1, 'Name the group.').max(80), memberIds: z.array(z.string()).default([]) }),
]);
const bodyInput = z.object({ body: z.string().max(5000) });
const pageQuery = z.object({ before: z.string().optional(), limit: z.coerce.number().int().optional() });

/** Les routes, posées sous un préfixe, pour une porte. */
function routes(app: FastifyInstance, prefix: string, door: (req: FastifyRequest) => Promise<{ who: Who; side: Side }>) {
  app.get(`${prefix}/conversations`, async (req) => {
    const { who, side } = await door(req);
    return listConversations(who, side);
  });

  app.get(`${prefix}/unread`, async (req) => {
    const { who, side } = await door(req);
    return { count: await unreadTotal(who, side) };
  });

  app.get(`${prefix}/contacts`, async (req) => {
    const { who, side } = await door(req);
    const { q } = (req.query ?? {}) as { q?: string };
    return contactsOf(who, side, q ?? '');
  });

  app.post(`${prefix}/conversations`, async (req, reply) => {
    const { who, side } = await door(req);
    const input = parse(startInput, req.body);
    reply.code(201);
    return startConversation(
      input.kind === 'direct'
        ? { kind: 'direct', recordId: input.withId }
        : input.kind === 'team'
          ? { kind: 'team', title: input.title, recordIds: input.memberIds }
          : input,
      who,
      side,
    );
  });

  app.get(`${prefix}/conversations/:id`, async (req) => {
    const { who, side } = await door(req);
    const { id } = req.params as { id: string };
    return readMessages(id, who, side, parse(pageQuery, req.query ?? {}));
  });

  app.post(`${prefix}/conversations/:id/messages`, async (req, reply) => {
    const { who, side } = await door(req);
    const { id } = req.params as { id: string };
    reply.code(201);
    return postMessage(id, parse(bodyInput, req.body).body, who, side);
  });

  app.post(`${prefix}/conversations/:id/read`, async (req, reply) => {
    const { who, side } = await door(req);
    await markRead((req.params as { id: string }).id, who, side);
    reply.code(204);
  });

  app.patch(`${prefix}/messages/:messageId`, async (req) => {
    const { who, side } = await door(req);
    return editMessage((req.params as { messageId: string }).messageId, parse(bodyInput, req.body).body, who, side);
  });

  app.delete(`${prefix}/messages/:messageId`, async (req, reply) => {
    const { who, side } = await door(req);
    await deleteMessage((req.params as { messageId: string }).messageId, who, side);
    reply.code(204);
  });

  app.post(`${prefix}/messages/:messageId/hide`, async (req, reply) => {
    const { who, side } = await door(req);
    const { hidden } = parse(z.object({ hidden: z.boolean().default(true) }), req.body ?? {});
    await hideMessage((req.params as { messageId: string }).messageId, hidden, who, side);
    reply.code(204);
  });
}

/** L'équipe CEED, dans le centre où elle travaille. */
export async function messageRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());
  routes(app, '/api/messages', async (req) => ({
    who: { recordId: req.staff!.recordId, name: req.staff!.name },
    side: { side: 'staff', centerId: currentCenter() },
  }));
}

/** Les membres : startups, jurés, mentors — tout compte qui se connecte. */
export async function memberMessageRoutes(app: FastifyInstance) {
  routes(app, '/api/me/messages', async (req) => {
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to continue.');
    if (account.mustChangePassword) throw new HttpError(403, 'Choose your own password before going further.', { mustChangePassword: 'true' });
    const record = await one<{ name: string }>('select name from records where id = $1', [account.recordId]);
    return { who: { recordId: account.recordId, name: record?.name ?? '' }, side: { side: 'member' } };
  });
}
