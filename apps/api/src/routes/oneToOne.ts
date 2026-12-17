/**
 * Les One to One, du côté de l'équipe CEED.
 *
 * Planifier, déplacer, annuler, et écrire un compte rendu à la place d'un
 * interlocuteur qui l'a dicté. L'interlocuteur, lui, passe par son espace
 * (/api/me/meetings, dans auth.ts) et ne voit que ses rendez-vous.
 */
import { dayInput, meetingPatch, planMeetingsInput, reportInput } from '@ceed/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import * as dir from '../db/directory.js';
import { z } from 'zod';
import {
  answerInvitation,
  bookSlot,
  cancelFollowing,
  createDay,
  deleteDay,
  informAll,
  meetingLetterPreview,
  updateDay,
  historyOf,
  invitationFor,
  tellMeeting,
  changeMeeting,
  dropMeeting,
  getMeeting,
  oneToOneView,
  planMeetings,
  saveReport,
  savePrep,
  publicInvitation,
  invitationPreview,
  inviteToBook,
  previewLinks,
  previewPage,
  withPreviewLinks,
} from '../services/oneToOne.js';
import { SESSION_COOKIE, accountForToken } from '../services/auth.js';
import { publicOrigin } from '../services/platform.js';
import { workspaceGuard } from './guard.js';
import { post } from '../services/mail.js';
import { HttpError, notFound, parse } from './util.js';

/** Le collègue qui écrit, tel qu'on l'inscrit sur le compte rendu. */
const actor = async (req: FastifyRequest) => {
  if (!req.staff) throw new HttpError(401, 'Sign in to the CEED workspace.');
  const record = await dir.getRecord(req.staff.recordId);
  return { id: req.staff.recordId, name: record?.name?.trim() || req.staff.email };
};

export async function oneToOneRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());

  app.get('/api/blocks/:id/one-to-one', async (req, reply) => {
    const { id } = req.params as { id: string };
    return (await oneToOneView(id)) ?? notFound(reply, 'One to One not found.');
  });

  app.post('/api/blocks/:id/meetings', async (req, reply) => {
    const { id } = req.params as { id: string };
    const made = await planMeetings(id, parse(planMeetingsInput, req.body));
    reply.code(201);
    return made;
  });

  app.patch('/api/meetings/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { scope } = req.query as { scope?: string };
    const patch = parse(meetingPatch, req.body);
    /* Annuler cette séance et les suivantes d'une série. */
    if (scope === 'following' && patch.status === 'cancelled') {
      if (!(await getMeeting(id))) return notFound(reply, 'Meeting not found.');
      await cancelFollowing(id);
      return getMeeting(id);
    }
    return (await changeMeeting(id, patch)) ?? notFound(reply, 'Meeting not found.');
  });

  /** Écrire à nouveau — après un changement d'heure, ou une lettre restée sans réponse. */
  app.post('/api/meetings/:id/tell', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(await getMeeting(id))) return notFound(reply, 'Meeting not found.');
    const who = parse(z.object({ startup: z.boolean().default(false), person: z.boolean().default(false) }), req.body);
    return tellMeeting(id, who);
  });

  /** La lettre à la startup telle qu'elle partirait, ses liens vérifiés — et en test, à soi. */
  app.get('/api/meetings/:id/letter-preview', async (req) => {
    const { id } = req.params as { id: string };
    return meetingLetterPreview(id);
  });
  app.post('/api/meetings/:id/letter-test', async (req) => {
    const { id } = req.params as { id: string };
    const letter = await meetingLetterPreview(id);
    const to = req.staff?.email ?? '';
    if (!to) throw new HttpError(422, 'No address to send the test to.');
    await post({ kind: 'one_to_one_test', to, toName: '', subject: `[Test] ${letter.subject}`, body: letter.body });
    return { to };
  });

  /* Les journées de la brique : comme les séances d'un comité. */
  app.post('/api/blocks/:id/days', async (req, reply) => {
    const { id } = req.params as { id: string };
    const day = await createDay(id, parse(dayInput, req.body));
    reply.code(201);
    return day;
  });

  app.patch('/api/one-to-one-days/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    return (await updateDay(id, parse(dayInput.partial(), req.body))) ?? notFound(reply, 'Day not found.');
  });

  app.delete('/api/one-to-one-days/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(await deleteDay(id))) return notFound(reply, 'Day not found.');
    reply.code(204);
  });

  /** La lettre d'invitation à réserver, en aperçu — et en test, à soi-même. */
  app.post('/api/blocks/:id/one-to-one/invite-preview', async (req) => {
    const { id } = req.params as { id: string };
    const { candidateId } = parse(z.object({ candidateId: z.string() }), req.body);
    return invitationPreview(id, candidateId);
  });
  app.post('/api/blocks/:id/one-to-one/invite-test', async (req) => {
    const { id } = req.params as { id: string };
    const { candidateId } = parse(z.object({ candidateId: z.string() }), req.body);
    const letter = await invitationPreview(id, candidateId);
    const to = req.staff?.email ?? '';
    if (!to) throw new HttpError(422, 'No address to send the test to.');
    /* Ses liens pas encore nés : leurs pages d'aperçu, qu'on ouvre depuis sa boîte. */
    const body = withPreviewLinks(letter.body, await publicOrigin(), id, candidateId);
    await post({ kind: 'one_to_one_test', to, toName: '', blockId: id, subject: `[Test] ${letter.subject}`, body });
    return { to };
  });
  /** Ce que la startup verra sur ses liens — avant même d'être invitée. Lecture seule. */
  app.get('/api/blocks/:id/one-to-one/preview-page/:candidateId', async (req, reply) => {
    const { id, candidateId } = req.params as { id: string; candidateId: string };
    const page = await previewPage(id, candidateId);
    if (!page) return notFound(reply, 'The startup would read “not found” here: the edition is not live, or the startup is gone.');
    return { ...page, asStaff: true, links: previewLinks('', id, candidateId) };
  });
  /** Inviter à réserver — ou réinviter celles qui l'ont déjà été. */
  app.post('/api/blocks/:id/one-to-one/invite', async (req) => {
    const { id } = req.params as { id: string };
    const input = parse(
      z.object({ candidateIds: z.array(z.string()).min(1, 'Pick at least one startup.'), personId: z.string().nullable().default(null), tell: z.boolean().default(true) }),
      req.body,
    );
    return inviteToBook(id, input.candidateIds, input.personId, input.tell);
  });

  /** Prévenir tous ceux d'une journée (ou de la brique) qui ne l'ont pas été. */
  app.post('/api/blocks/:id/one-to-one/inform', async (req) => {
    const { id } = req.params as { id: string };
    const { dayId } = parse(z.object({ dayId: z.string().nullable().default(null) }), req.body);
    return informAll(id, dayId);
  });

  /* L'histoire des rendez-vous d'une startup : une candidature, ou toute l'organisation. */
  app.get('/api/candidates/:id/meetings', async (req) => {
    const { id } = req.params as { id: string };
    return historyOf({ candidateId: id });
  });

  app.get('/api/records/:id/meetings', async (req) => {
    const { id } = req.params as { id: string };
    return historyOf({ orgId: id });
  });

  app.delete('/api/meetings/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(await dropMeeting(id))) return notFound(reply, 'Meeting not found.');
    reply.code(204);
  });

  /** Le compte rendu écrit par CEED : dicté au téléphone, ou repris d'une note. */
  app.put('/api/meetings/:id/report', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(await getMeeting(id))) return notFound(reply, 'Meeting not found.');
    const { answers, submit } = parse(reportInput, req.body);
    return saveReport(id, answers, submit, await actor(req));
  });

  /** La préparation de la startup, corrigée ou complétée par CEED. */
  app.put('/api/meetings/:id/prep', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!(await getMeeting(id))) return notFound(reply, 'Meeting not found.');
    const { answers } = parse(reportInput, req.body);
    const by = await actor(req);
    return savePrep(id, answers, { side: 'team', name: by.name, byId: by.id });
  });
}

/**
 * La porte de la startup : lire le rendez-vous proposé, et y répondre.
 * Hors de la garde de l'espace de travail — le lien suffit, comme celui du comité.
 */
export async function oneToOnePublicRoutes(app: FastifyInstance) {
  app.get('/api/public/meet/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const found = await invitationFor(token);
    if (!found) return notFound(reply, 'This invitation does not exist.');
    /* CEED qui ouvre le lien d'une startup voit sa page — sans pouvoir y répondre à sa place. */
    return { ...publicInvitation(found.page), asStaff: await isStaff(req) };
  });

  app.post('/api/public/meet/:token', async (req) => {
    const { token } = req.params as { token: string };
    const body = parse(
      z.object({
        accept: z.boolean().optional(),
        /** Un mot en refusant, facultatif. */
        note: z.string().max(1000, 'A thousand characters at most.').optional(),
        dayId: z.string().optional(),
        startTime: z.string().optional(),
        personId: z.string().optional(),
      }),
      req.body,
    );
    const account = await accountForToken(req.cookies?.[SESSION_COOKIE]);
    if (account?.staffRole) {
      throw new HttpError(403, 'You are signed in as CEED: this page books and answers for the startup. Do it from the workspace instead.');
    }
    /* Connectée, la personne de la startup signe sa réponse ; sinon, c'est celle à qui le lien est parti. */
    const byName = account ? ((await dir.getRecord(account.recordId))?.name?.trim() ?? '') : '';
    /* Une case choisie, ou un oui ou non à l'heure proposée. */
    if (body.dayId && body.startTime && body.personId) {
      return publicInvitation(await bookSlot(token, { dayId: body.dayId, startTime: body.startTime, personId: body.personId }, byName));
    }
    if (body.accept === undefined) throw new HttpError(422, 'Pick a time, or answer.');
    return publicInvitation(await answerInvitation(token, body.accept, body.note ?? '', byName));
  });
}

/** Une session CEED sur une page publique : elle regarde, elle ne répond pas pour la startup. */
async function isStaff(req: FastifyRequest): Promise<boolean> {
  const account = await accountForToken(req.cookies?.[SESSION_COOKIE]);
  return Boolean(account?.staffRole);
}
