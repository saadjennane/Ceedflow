/**
 * Le recrutement d'un centre, pour sa propre équipe.
 *
 * Une fiche de poste porte son formulaire, ouvert à tous par un lien. Ce qu'on
 * y envoie arrive à la première étape du pipeline ; l'équipe peut aussi ajouter
 * un candidat à la main. Les étapes sont celles du centre, les mêmes pour tous
 * ses postes. Passer à une étape « recruté » crée la fiche de la personne dans
 * l'annuaire — ou reprend celle qui porte déjà son email.
 */
import {
  DEFAULT_HR_STAGES,
  HR_TEXT_KEYS,
  hrStagesSchema,
  langsOf,
  missingRequired,
  newId,
  stampAddedAt,
  parseHrForm,
  pickLang,
  shownAnswers,
  type HrApplicant,
  type HrApplicantDetail,
  type HrApplicantInput,
  type HrApplyInput,
  type HrFile,
  type HrForm,
  type HrHistoryRow,
  type HrJob,
  type HrJobInput,
  type HrStage,
  type HrTextKey,
  type PublicJob,
  CONTACT_SAYS,
  contactProblemsOf,
} from '@ceed/shared';
import { randomBytes } from 'node:crypto';
import { all, db, one } from '../db/client.js';
import * as dir from '../db/directory.js';
import { HttpError } from '../routes/util.js';
import { getCenter, inCenter, joinCenter } from './centers.js';
import { notify, teamOfCenter } from './notifications.js';

type By = { id: string; name: string } | null;

const token = () => randomBytes(18).toString('base64url');

/** Le propriétaire d'un fichier déposé par le formulaire d'un poste, sans compte. */
export const jobUploader = (jobId: string) => `hr:${jobId}`;

/* ------------------------------------------------------------------ */
/* Les étapes                                                           */
/* ------------------------------------------------------------------ */

export async function hrStages(centerId: string): Promise<HrStage[]> {
  const row = await one<{ stages: unknown }>('select stages from hr_settings where center_id = $1', [centerId]);
  const parsed = hrStagesSchema.safeParse(row?.stages);
  return parsed.success ? parsed.data : DEFAULT_HR_STAGES;
}

/**
 * De nouvelles étapes. Une étape retirée qui porte encore des candidats les
 * fait passer à celle choisie (`moveTo`), sinon à la première.
 */
export async function saveHrStages(centerId: string, raw: unknown, moves: Record<string, string> = {}): Promise<HrStage[]> {
  const parsed = hrStagesSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message ?? 'These stages do not hold together.');
  const stages = parsed.data;
  const ids = new Set(stages.map((s) => s.id));
  const before = await hrStages(centerId);
  await (await db()).tx(async () => {
    for (const gone of before.filter((s) => !ids.has(s.id))) {
      const to = moves[gone.id] && ids.has(moves[gone.id]!) ? moves[gone.id]! : stages[0]!.id;
      await all(`update hr_applicants set stage_id = $3, stage_changed_at = now(), updated_at = now() where center_id = $1 and stage_id = $2`, [centerId, gone.id, to]);
    }
    /* Ce qui n'est sur aucune étape connue (un réglage d'avant) revient à la première. */
    await all(`update hr_applicants set stage_id = $2 where center_id = $1 and not (stage_id = any($3::text[]))`, [centerId, stages[0]!.id, [...ids]]);
    await all(
      `insert into hr_settings (center_id, stages) values ($1, $2::jsonb)
       on conflict (center_id) do update set stages = excluded.stages, updated_at = now()`,
      [centerId, stages],
    );
  });
  return stages;
}

/* ------------------------------------------------------------------ */
/* Postes                                                               */
/* ------------------------------------------------------------------ */

interface RawJob extends Omit<HrJob, 'form' | 'counts' | 'total' | 'hired'> {
  form: unknown;
  counts: Record<string, number> | null;
}

const JOB = `
  select j.id, j.title, j.description, j.location, j.contract, j.openings, j.status, j.apply_token as token, j.form,
         j.created_by_name as "createdByName", j.created_at as "createdAt", j.updated_at as "updatedAt",
         (select jsonb_object_agg(stage_id, n) from (select stage_id, count(*)::int as n from hr_applicants a where a.job_id = j.id group by stage_id) s) as counts
    from hr_jobs j`;

function shapeJob(r: RawJob, stages: HrStage[]): HrJob {
  const counts = r.counts ?? {};
  const hiredIds = new Set(stages.filter((s) => s.kind === 'hired').map((s) => s.id));
  return {
    ...r,
    form: parseHrForm(r.form),
    counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    hired: Object.entries(counts).reduce((a, [k, n]) => a + (hiredIds.has(k) ? n : 0), 0),
  };
}

export async function listJobs(centerId: string): Promise<HrJob[]> {
  const stages = await hrStages(centerId);
  const rows = await all<RawJob>(`${JOB} where j.center_id = $1 order by j.status, j.created_at desc`, [centerId]);
  return rows.map((r) => shapeJob(r, stages));
}

export async function getJob(centerId: string, id: string): Promise<HrJob> {
  const r = await one<RawJob>(`${JOB} where j.id = $1 and j.center_id = $2`, [id, centerId]);
  if (!r) throw new HttpError(404, 'This role is not in this centre.');
  return shapeJob(r, await hrStages(centerId));
}

export async function createJob(centerId: string, input: HrJobInput, by: By): Promise<HrJob> {
  const id = newId('job');
  await all(
    `insert into hr_jobs (id, center_id, title, description, location, contract, openings, status, apply_token, form, created_by, created_by_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)`,
    [id, centerId, input.title, input.description, input.location, input.contract, input.openings, input.status, token(), parseHrForm({}), by?.id ?? null, by?.name ?? ''],
  );
  return getJob(centerId, id);
}

export async function updateJob(centerId: string, id: string, patch: Partial<HrJobInput>): Promise<HrJob> {
  await getJob(centerId, id);
  const sets: string[] = [];
  const params: unknown[] = [id];
  const put = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (patch.title !== undefined) put('title', patch.title);
  if (patch.description !== undefined) put('description', patch.description);
  if (patch.location !== undefined) put('location', patch.location);
  if (patch.contract !== undefined) put('contract', patch.contract);
  if (patch.openings !== undefined) put('openings', patch.openings);
  if (patch.status !== undefined) put('status', patch.status);
  if (sets.length) await all(`update hr_jobs set ${sets.join(', ')}, updated_at = now() where id = $1`, params);
  return getJob(centerId, id);
}

export async function saveJobForm(centerId: string, id: string, raw: unknown): Promise<HrJob> {
  const before = await getJob(centerId, id);
  const form = parseHrForm(raw);
  form.fields = stampAddedAt(before.form.fields, form.fields);
  await all('update hr_jobs set form = $2::jsonb, updated_at = now() where id = $1', [id, form]);
  return getJob(centerId, id);
}

/** Un nouveau lien : l'ancien ne mène plus nulle part. */
export async function renewJobToken(centerId: string, id: string): Promise<HrJob> {
  await getJob(centerId, id);
  await all('update hr_jobs set apply_token = $2, updated_at = now() where id = $1', [id, token()]);
  return getJob(centerId, id);
}

/** Supprimer un poste, et ses candidats avec lui. Les fiches déjà nées restent dans l'annuaire. */
export async function deleteJob(centerId: string, id: string): Promise<void> {
  await getJob(centerId, id);
  await all('delete from hr_jobs where id = $1', [id]);
}

/* ------------------------------------------------------------------ */
/* Candidats                                                            */
/* ------------------------------------------------------------------ */

const APPLICANT = `
  select a.id, a.job_id as "jobId", j.title as "jobTitle", a.stage_id as "stageId",
         coalesce(r.name, nullif(trim(a.first_name || ' ' || a.last_name), ''), nullif(a.email, ''), 'Candidate') as name,
         a.first_name as "firstName", a.last_name as "lastName", a.email, a.phone, a.linkedin, a.motivation, a.cv,
         a.source, a.lang, a.record_id as "recordId", a.note, a.stage_changed_at as "stageChangedAt",
         a.created_by_name as "createdByName", a.created_at as "createdAt"
    from hr_applicants a
    join hr_jobs j on j.id = a.job_id
    left join records r on r.id = a.record_id and r.deleted_at is null`;

export async function listApplicants(centerId: string, jobId?: string): Promise<HrApplicant[]> {
  return all<HrApplicant>(
    `${APPLICANT} where a.center_id = $1 and ($2::text is null or a.job_id = $2) order by a.stage_changed_at desc`,
    [centerId, jobId ?? null],
  );
}

async function applicantOf(centerId: string, id: string): Promise<HrApplicant> {
  const r = await one<HrApplicant>(`${APPLICANT} where a.id = $1 and a.center_id = $2`, [id, centerId]);
  if (!r) throw new HttpError(404, 'This candidate is not in this centre.');
  return r;
}

export async function applicantDetail(centerId: string, id: string): Promise<HrApplicantDetail> {
  const row = await applicantOf(centerId, id);
  const job = await getJob(centerId, row.jobId);
  const raw = (await one<{ answers: Record<string, unknown> }>('select answers from hr_applicants where id = $1', [id]))?.answers ?? {};
  /* Dans l'ordre du formulaire d'aujourd'hui ; une question retirée depuis garde son libellé d'alors. */
  const labels = (raw.__labels ?? {}) as Record<string, { label: string; type: string }>;
  const answers: HrApplicantDetail['answers'] = [];
  const seen = new Set<string>();
  for (const f of job.form.fields) {
    if (f.id in raw) {
      answers.push({ label: f.label, type: f.type, value: raw[f.id] });
      seen.add(f.id);
    }
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === '__labels' || seen.has(key)) continue;
    answers.push({ label: labels[key]?.label ?? key, type: labels[key]?.type ?? 'short_text', value });
  }
  const history = await all<HrHistoryRow>(
    `select id, from_stage as "fromStage", to_stage as "toStage", by_name as "byName", created_at as "createdAt"
       from hr_applicant_events where applicant_id = $1 order by created_at desc`,
    [id],
  );
  return { ...row, answers, history };
}

/** Un fichier qu'on peut joindre ici : déposé par le formulaire de ce poste, ou par la personne qui l'ajoute. */
async function checkFile(file: HrFile | null | undefined, allowed: string[]): Promise<HrFile | null> {
  if (!file) return null;
  const row = await one<{ uploadedBy: string | null; filename: string; size: number }>(
    'select uploaded_by as "uploadedBy", filename, size from uploads where id = $1',
    [file.uploadId],
  );
  if (!row || !allowed.includes(row.uploadedBy ?? '')) throw new HttpError(422, 'This file cannot be attached here.', { cv: 'Upload the file again.' });
  return { uploadId: file.uploadId, filename: row.filename, size: row.size };
}

export async function addApplicant(centerId: string, jobId: string, input: HrApplicantInput, by: By): Promise<HrApplicant> {
  const job = await getJob(centerId, jobId);
  const stages = await hrStages(centerId);
  const stageId = input.stageId && stages.some((s) => s.id === input.stageId) ? input.stageId : stages[0]!.id;
  if (!`${input.firstName}${input.lastName}${input.email}`.trim()) throw new HttpError(422, 'Their name or email.', { firstName: 'Their name or email.' });
  const allowed = [by?.id ?? '', jobUploader(jobId)];
  const cv = await checkFile(input.cv, allowed);
  /* Les réponses aux questions du formulaire, rangées comme celles d'une candidature envoyée. */
  const form = job.form;
  const answers = shownAnswers(form.fields, input.answers ?? {});
  for (const f of form.fields.filter((x) => x.type === 'file')) {
    const v = answers[f.id] as HrFile | undefined;
    if (v?.uploadId) answers[f.id] = await checkFile(v, allowed);
  }
  const labels = Object.fromEntries(form.fields.map((f) => [f.id, { label: f.label, type: f.type }]));
  const stored = { ...Object.fromEntries(Object.entries(answers).filter(([k]) => k in labels)), __labels: labels };
  const id = newId('hra');
  await all(
    `insert into hr_applicants (id, center_id, job_id, stage_id, first_name, last_name, email, phone, linkedin, motivation, cv, answers, note, source, created_by_name)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, 'manual', $14)`,
    [id, centerId, jobId, stageId, input.firstName, input.lastName, input.email, input.phone, input.linkedin, input.motivation, cv, stored, input.note, by?.name ?? ''],
  );
  await all('insert into hr_applicant_events (id, applicant_id, to_stage, by_name) values ($1, $2, $3, $4)', [newId('hre'), id, stageId, by?.name ?? '']);
  if (stages.find((s) => s.id === stageId)?.kind === 'hired') await ensureRecord(centerId, id, by);
  return applicantOf(centerId, id);
}

export async function updateApplicant(
  centerId: string,
  id: string,
  patch: Partial<HrApplicantInput> & { stageId?: string },
  by: By,
): Promise<HrApplicant> {
  const before = await applicantOf(centerId, id);
  const sets: string[] = [];
  const params: unknown[] = [id];
  const put = (col: string, v: unknown, cast = '') => {
    params.push(v);
    sets.push(`${col} = $${params.length}${cast}`);
  };
  for (const [key, col] of [
    ['firstName', 'first_name'],
    ['lastName', 'last_name'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['linkedin', 'linkedin'],
    ['motivation', 'motivation'],
    ['note', 'note'],
  ] as const) {
    if (patch[key] !== undefined) put(col, patch[key]);
  }
  if (patch.cv !== undefined) put('cv', await checkFile(patch.cv, [by?.id ?? '', jobUploader(before.jobId)]), '::jsonb');
  if (sets.length) await all(`update hr_applicants set ${sets.join(', ')}, updated_at = now() where id = $1`, params);
  if (patch.stageId !== undefined && patch.stageId !== before.stageId) return moveApplicant(centerId, id, patch.stageId, by);
  return applicantOf(centerId, id);
}

/**
 * Passer à une autre étape — par le tableau, ou en glissant une carte. Une
 * étape « recruté » crée sa fiche dans l'annuaire.
 */
export async function moveApplicant(centerId: string, id: string, stageId: string, by: By): Promise<HrApplicant> {
  const before = await applicantOf(centerId, id);
  const stages = await hrStages(centerId);
  const stage = stages.find((s) => s.id === stageId);
  if (!stage) throw new HttpError(422, 'This stage is not in the pipeline.');
  if (before.stageId === stageId) return before;
  await all('update hr_applicants set stage_id = $2, stage_changed_at = now(), updated_at = now() where id = $1', [id, stageId]);
  await all('insert into hr_applicant_events (id, applicant_id, from_stage, to_stage, by_name) values ($1, $2, $3, $4, $5)', [
    newId('hre'),
    id,
    before.stageId,
    stageId,
    by?.name ?? '',
  ]);
  if (stage.kind === 'hired') await ensureRecord(centerId, id, by);
  return applicantOf(centerId, id);
}

export async function removeApplicant(centerId: string, id: string): Promise<void> {
  await applicantOf(centerId, id);
  await all('delete from hr_applicants where id = $1', [id]);
}

/**
 * Sa fiche dans l'annuaire, au moment où il est recruté : celle qui porte déjà
 * son email, complétée de ce qui lui manque, sinon une nouvelle. Une seule fois.
 */
async function ensureRecord(centerId: string, id: string, by: By): Promise<string> {
  const a = await one<{ recordId: string | null; firstName: string; lastName: string; email: string; phone: string; linkedin: string; jobTitle: string }>(
    `select a.record_id as "recordId", a.first_name as "firstName", a.last_name as "lastName", a.email, a.phone, a.linkedin, j.title as "jobTitle"
       from hr_applicants a join hr_jobs j on j.id = a.job_id where a.id = $1`,
    [id],
  );
  if (!a) throw new HttpError(404, 'This candidate is not in this centre.');
  if (a.recordId && (await dir.getRecord(a.recordId))) {
    await joinCenter(a.recordId, centerId, 'manual', { by });
    return a.recordId;
  }
  return inCenter(centerId, async () => {
    const known = a.email ? await dir.findByEmail('person', a.email) : null;
    let recordId: string;
    if (known) {
      recordId = known.id;
      const fill: Record<string, unknown> = {};
      if (!known.linkedin && a.linkedin) fill.linkedin = a.linkedin;
      const phones = (known.phones ?? []).filter(Boolean);
      if (a.phone && !phones.includes(a.phone)) fill.phones = [...phones, a.phone];
      if (Object.keys(fill).length) await dir.updateRecord(recordId, fill);
    } else {
      recordId = (
        await dir.createRecord({
          kind: 'person',
          name: `${a.firstName} ${a.lastName}`.trim() || a.email || 'Recruit',
          firstName: a.firstName,
          lastName: a.lastName,
          emails: a.email ? [a.email] : [],
          phones: a.phone ? [a.phone] : [],
          jobTitle: a.jobTitle,
          linkedin: a.linkedin,
          origin: 'manual',
          centerId,
          by,
        })
      ).id;
    }
    await joinCenter(recordId, centerId, 'manual', { by });
    await all('update hr_applicants set record_id = $2, updated_at = now() where id = $1', [id, recordId]);
    return recordId;
  });
}

/* ------------------------------------------------------------------ */
/* Le formulaire public                                                 */
/* ------------------------------------------------------------------ */

async function jobOfToken(applyToken: string): Promise<{ id: string; centerId: string; status: string; form: HrForm; title: string; description: string; location: string; contract: string }> {
  const row = await one<{ id: string; centerId: string; status: string; form: unknown; title: string; description: string; location: string; contract: string }>(
    `select j.id, j.center_id as "centerId", j.status, j.form, j.title, j.description, j.location, j.contract
       from hr_jobs j join centers c on c.id = j.center_id where j.apply_token = $1 and c.status = 'active'`,
    [applyToken],
  );
  if (!row) throw new HttpError(404, 'This link no longer works.');
  return { ...row, form: parseHrForm(row.form) };
}

export async function publicJob(applyToken: string): Promise<PublicJob> {
  const job = await jobOfToken(applyToken);
  const center = await getCenter(job.centerId);
  return {
    centerName: center?.name ?? 'CEED',
    title: job.title,
    description: job.description,
    location: job.location,
    contract: job.contract,
    open: job.status === 'open',
    form: job.form,
  };
}

/** Le poste d'un lien, pour y déposer un fichier : ouvert, sinon rien. */
export async function openJobOfToken(applyToken: string): Promise<{ id: string; centerId: string }> {
  const job = await jobOfToken(applyToken);
  if (job.status !== 'open') throw new HttpError(410, 'This role is no longer open.');
  return job;
}

/** Une candidature. Elle arrive à la première étape ; postuler deux fois au même poste met à jour la même. */
export async function applyToJob(applyToken: string, input: HrApplyInput): Promise<{ ok: true }> {
  const job = await jobOfToken(applyToken);
  if (job.status !== 'open') throw new HttpError(410, 'Ce poste n’est plus ouvert.');
  if (input.website) return { ok: true };
  const { form } = job;

  const problems: Record<string, string> = {};
  for (const key of HR_TEXT_KEYS) {
    const rule = form.core[key];
    if (rule.shown && rule.required && !String(input[key] ?? '').trim()) problems[key] = 'Obligatoire.';
  }
  if (form.core.cv.shown && form.core.cv.required && !input.cv) problems.cv = 'Obligatoire.';
  const answers = shownAnswers(form.fields, input.answers);
  for (const f of missingRequired(form.fields, answers)) problems[f.id] = 'Obligatoire.';
  /* Une adresse ou un numéro ajoutés au formulaire, mais faux : refusés ici aussi, pas seulement à l'écran. */
  for (const [id, problem] of Object.entries(contactProblemsOf(form.fields, answers))) problems[id] = CONTACT_SAYS[problem];
  if (Object.keys(problems).length) throw new HttpError(422, 'Quelques réponses manquent.', problems);

  /* Les fichiers joints : seulement ceux déposés par ce formulaire. */
  const mine = jobUploader(job.id);
  const cv = form.core.cv.shown ? await checkFile(input.cv, [mine]) : null;
  for (const f of form.fields.filter((x) => x.type === 'file')) {
    const v = answers[f.id] as HrFile | undefined;
    if (v?.uploadId) answers[f.id] = await checkFile(v, [mine]);
  }
  /* Et ceux des groupes (le CV de chaque associé…), entrée par entrée. */
  for (const g of form.fields.filter((x) => x.type === 'group')) {
    const files = (g.fields ?? []).filter((c) => c.type === 'file');
    if (!files.length) continue;
    const fix = async (entry: Record<string, unknown>) => {
      const out = { ...entry };
      for (const c of files) {
        const v = out[c.id] as HrFile | undefined;
        if (v?.uploadId) out[c.id] = await checkFile(v, [mine]);
      }
      return out;
    };
    const v = answers[g.id];
    if (Array.isArray(v)) answers[g.id] = await Promise.all(v.map((e) => fix((e ?? {}) as Record<string, unknown>)));
    else if (v && typeof v === 'object') answers[g.id] = await fix(v as Record<string, unknown>);
  }

  const shown = (key: HrTextKey) => (form.core[key].shown ? input[key].trim() : '');
  const email = shown('email').toLowerCase();
  const name = `${shown('firstName')} ${shown('lastName')}`.trim() || email || 'Candidate';
  const labels = Object.fromEntries(form.fields.map((f) => [f.id, { label: f.label, type: f.type }]));
  const stored = { ...Object.fromEntries(Object.entries(answers).filter(([k]) => k in labels)), __labels: labels };
  const lang = langsOf(form).length > 1 ? pickLang(form, input.lang) : '';
  const values = [shown('firstName'), shown('lastName'), email, shown('phone'), shown('linkedin'), shown('motivation'), cv, stored, lang];

  const existing = email ? await one<{ id: string }>('select id from hr_applicants where job_id = $1 and lower(email) = $2', [job.id, email]) : null;
  if (existing) {
    await all(
      `update hr_applicants set first_name = $2, last_name = $3, email = $4, phone = $5, linkedin = $6, motivation = $7,
         cv = coalesce($8::jsonb, cv), answers = $9::jsonb, lang = $10, updated_at = now() where id = $1`,
      [existing.id, ...values],
    );
  } else {
    const stages = await hrStages(job.centerId);
    const id = newId('hra');
    await all(
      `insert into hr_applicants (id, center_id, job_id, stage_id, first_name, last_name, email, phone, linkedin, motivation, cv, answers, lang, source)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, 'form')`,
      [id, job.centerId, job.id, stages[0]!.id, ...values],
    );
    await all('insert into hr_applicant_events (id, applicant_id, to_stage) values ($1, $2, $3)', [newId('hre'), id, stages[0]!.id]);
  }
  await notify({
    recordIds: await teamOfCenter(job.centerId),
    kind: 'hr_application',
    title: `${name} applied for ${job.title}`,
    href: `/recruitment?job=${job.id}`,
    centerId: job.centerId,
  });
  return { ok: true };
}

/** Le centre d'un fichier déposé par le formulaire d'un poste — pour décider qui le lit. */
export async function centerOfJobUpload(uploadedBy: string | null): Promise<string | null | undefined> {
  if (!uploadedBy?.startsWith('hr:')) return undefined;
  const row = await one<{ centerId: string }>('select center_id as "centerId" from hr_jobs where id = $1', [uploadedBy.slice(3)]);
  return row?.centerId ?? null;
}
