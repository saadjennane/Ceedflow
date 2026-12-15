/**
 * Le recrutement : l'équipe du centre, et le formulaire d'un poste — public,
 * par son lien, avec le dépôt du CV sans compte.
 */
import { MAX_UPLOAD_BYTES, hrApplicantInput, hrApplicantPatch, hrApplyInput, hrJobInput } from '@ceed/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import * as repo from '../db/repo.js';
import { currentCenter } from '../services/centers.js';
import {
  addApplicant,
  applicantDetail,
  applyToJob,
  createJob,
  deleteJob,
  getJob,
  hrStages,
  jobUploader,
  listApplicants,
  listJobs,
  moveApplicant,
  openJobOfToken,
  publicJob,
  removeApplicant,
  renewJobToken,
  saveHrStages,
  saveJobForm,
  updateApplicant,
  updateJob,
} from '../services/recruitment.js';
import { uploadType } from '../services/uploads.js';
import { workspaceGuard } from './guard.js';
import { HttpError, parse } from './util.js';

const by = (req: { staff?: { recordId: string; name: string } }) => (req.staff ? { id: req.staff.recordId, name: req.staff.name } : null);

/** Assez pour une vague de candidatures, pas assez pour remplir le disque. */
const UPLOADS_PER_JOB_PER_HOUR = 300;

export async function recruitmentRoutes(app: FastifyInstance) {
  app.addHook('preHandler', workspaceGuard());

  app.get('/api/recruitment/stages', async () => hrStages(currentCenter()));
  app.put('/api/recruitment/stages', async (req) => {
    const body = parse(z.object({ stages: z.unknown(), moves: z.record(z.string()).default({}) }), req.body);
    return saveHrStages(currentCenter(), body.stages, body.moves);
  });

  app.get('/api/recruitment/jobs', async () => listJobs(currentCenter()));
  app.post('/api/recruitment/jobs', async (req, reply) => {
    const input = parse(hrJobInput, req.body);
    reply.code(201);
    return createJob(currentCenter(), input, by(req));
  });
  app.get('/api/recruitment/jobs/:jobId', async (req) => getJob(currentCenter(), (req.params as { jobId: string }).jobId));
  app.patch('/api/recruitment/jobs/:jobId', async (req) =>
    updateJob(currentCenter(), (req.params as { jobId: string }).jobId, parse(hrJobInput.partial(), req.body)),
  );
  app.put('/api/recruitment/jobs/:jobId/form', async (req) => saveJobForm(currentCenter(), (req.params as { jobId: string }).jobId, req.body));
  app.post('/api/recruitment/jobs/:jobId/token', async (req) => renewJobToken(currentCenter(), (req.params as { jobId: string }).jobId));
  app.delete('/api/recruitment/jobs/:jobId', async (req, reply) => {
    await deleteJob(currentCenter(), (req.params as { jobId: string }).jobId);
    reply.code(204);
  });

  app.get('/api/recruitment/applicants', async (req) => {
    const q = (req.query ?? {}) as { jobId?: string };
    if (q.jobId) await getJob(currentCenter(), q.jobId);
    return listApplicants(currentCenter(), q.jobId || undefined);
  });
  app.post('/api/recruitment/jobs/:jobId/applicants', async (req, reply) => {
    const input = parse(hrApplicantInput, req.body);
    reply.code(201);
    return addApplicant(currentCenter(), (req.params as { jobId: string }).jobId, input, by(req));
  });
  app.get('/api/recruitment/applicants/:applicantId', async (req) => applicantDetail(currentCenter(), (req.params as { applicantId: string }).applicantId));
  app.patch('/api/recruitment/applicants/:applicantId', async (req) =>
    updateApplicant(currentCenter(), (req.params as { applicantId: string }).applicantId, parse(hrApplicantPatch, req.body), by(req)),
  );
  app.post('/api/recruitment/applicants/:applicantId/move', async (req) => {
    const { stageId } = parse(z.object({ stageId: z.string().min(1).max(40) }), req.body);
    return moveApplicant(currentCenter(), (req.params as { applicantId: string }).applicantId, stageId, by(req));
  });
  app.delete('/api/recruitment/applicants/:applicantId', async (req, reply) => {
    await removeApplicant(currentCenter(), (req.params as { applicantId: string }).applicantId);
    reply.code(204);
  });
}

/** Le formulaire d'un poste, ouvert à tous par son lien. */
export async function recruitmentPublicRoutes(app: FastifyInstance) {
  app.get('/api/public/jobs/:token', async (req) => publicJob((req.params as { token: string }).token));

  app.post('/api/public/jobs/:token', async (req, reply) => {
    const input = parse(hrApplyInput, req.body);
    reply.code(201);
    return applyToJob((req.params as { token: string }).token, input);
  });

  /**
   * Le CV, déposé avant l'envoi et sans compte. Il appartient au poste : seule
   * l'équipe de son centre le relit, et seule une candidature à ce poste peut
   * le joindre.
   */
  app.post('/api/public/jobs/:token/upload', async (req, reply) => {
    const job = await openJobOfToken((req.params as { token: string }).token);
    const owner = jobUploader(job.id);
    if ((await repo.uploadsLastHour(owner)) >= UPLOADS_PER_JOB_PER_HOUR) {
      throw new HttpError(429, 'Trop de fichiers en une heure. Réessayez un peu plus tard.');
    }
    const file = await req.file();
    if (!file) throw new HttpError(422, 'Aucun fichier reçu.');
    const mime = uploadType(file.filename, file.mimetype);
    if (!mime) throw new HttpError(422, 'Ce type de fichier n’est pas accepté. Envoyez un PDF, une image ou un document bureautique.');
    const bytes = await file.toBuffer();
    if (!bytes.length) throw new HttpError(422, 'Ce fichier est vide.');
    if (bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'Ce fichier dépasse 10 Mo.');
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
