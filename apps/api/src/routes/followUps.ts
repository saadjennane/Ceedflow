/**
 * Les relances. Côté équipe : qui a des questions à compléter, et le bouton
 * qui leur écrit — une adresse par formulaire, pour que chaque identifiant
 * soit vérifié pour le centre comme partout ailleurs. Côté public : la page
 * du lien personnel.
 */
import { MAX_UPLOAD_BYTES, followUpSendSchema, type FollowUpKind } from '@ceed/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import * as dir from '../db/directory.js';
import * as repo from '../db/repo.js';
import { currentCenter } from '../services/centers.js';
import {
  assertScopeHere,
  completeFollowUp,
  followUpPage,
  followUpSummary,
  followUpUploader,
  previewFollowUp,
  sendFollowUps,
} from '../services/followUps.js';
import { uploadType } from '../services/uploads.js';
import { workspaceGuard } from './guard.js';
import { HttpError, parse } from './util.js';

const byName = async (req: FastifyRequest) => {
  if (!req.staff) return '';
  return (await dir.getRecord(req.staff.recordId))?.name?.trim() || req.staff.email;
};

/** Assez pour une personne qui joint quelques pièces, pas assez pour remplir le disque. */
const UPLOADS_PER_LINK_PER_HOUR = 40;

export async function followUpRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());

  /* Pour chaque formulaire : l'état des réponses, et la relance. */
  const pair = (url: string, kind: FollowUpKind, scopeOf: (req: FastifyRequest) => string) => {
    app.get(url, async (req) => {
      const scope = scopeOf(req);
      await assertScopeHere(kind, scope);
      return followUpSummary(kind, scope);
    });
    app.post(`${url}/send`, async (req) => {
      const scope = scopeOf(req);
      await assertScopeHere(kind, scope);
      return sendFollowUps(kind, scope, await byName(req), parse(followUpSendSchema, req.body ?? {}));
    });
    /* L'email tel qu'il partira, avant de l'envoyer. */
    app.post(`${url}/preview`, async (req) => {
      const scope = scopeOf(req);
      await assertScopeHere(kind, scope);
      return previewFollowUp(kind, scope, parse(followUpSendSchema, req.body ?? {}));
    });
  };
  const id = (req: FastifyRequest) => (req.params as { id: string }).id;

  pair('/api/blocks/:id/follow-ups/application', 'application', id);
  pair('/api/blocks/:id/follow-ups/prep', 'prep', id);
  pair('/api/blocks/:id/follow-ups/report', 'report', id);
  pair('/api/recruitment/jobs/:jobId/follow-ups', 'hr', (req) => (req.params as { jobId: string }).jobId);
  pair('/api/experts-follow-ups', 'expert', () => currentCenter());
  pair('/api/editions/:id/reporting/moments/:momentId/follow-ups', 'kpi', (req) => {
    const { id: editionId, momentId } = req.params as { id: string; momentId: string };
    return `${editionId}:${momentId}`;
  });
}

export async function followUpPublicRoutes(app: FastifyInstance) {
  app.get('/api/public/follow-ups/:token', async (req) => followUpPage((req.params as { token: string }).token));

  app.post('/api/public/follow-ups/:token', async (req) => {
    const { answers } = parse(z.object({ answers: z.record(z.unknown()).default({}) }), req.body ?? {});
    return completeFollowUp((req.params as { token: string }).token, answers);
  });

  /** Un fichier, déposé avant l'envoi et sans compte : il n'appartient qu'à ce lien. */
  app.post('/api/public/follow-ups/:token/upload', async (req, reply) => {
    const owner = await followUpUploader((req.params as { token: string }).token);
    if ((await repo.uploadsLastHour(owner)) >= UPLOADS_PER_LINK_PER_HOUR) {
      throw new HttpError(429, 'Too many files in an hour. Try again a little later.');
    }
    const file = await req.file();
    if (!file) throw new HttpError(422, 'No file received.');
    const mime = uploadType(file.filename, file.mimetype);
    if (!mime) throw new HttpError(422, 'This kind of file is not accepted. Send a PDF, an image or an office document.');
    const bytes = await file.toBuffer();
    if (!bytes.length) throw new HttpError(422, 'That file is empty.');
    if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'This file is over 10 MB.');
    reply.code(201);
    return repo.saveUpload({
      filename: file.filename,
      mime,
      bytes,
      fieldId: (file.fields.fieldId as { value?: string } | undefined)?.value ?? '',
      uploadedBy: owner,
    });
  });
}
