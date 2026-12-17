/**
 * Le recrutement : un poste et son lien, la candidature avec son CV, le
 * pipeline réglable, et la fiche qui naît dans l'annuaire au recrutement.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { DEFAULT_HR_STAGES, HR_CORE_KEYS, orderedQuestions } from '@ceed/shared';
import { all, migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import { CENTER_HEADER } from '../src/routes/guard.js';
import { recruitmentPublicRoutes, recruitmentRoutes } from '../src/routes/recruitment.js';
import { SESSION_COOKIE, createAccount, createSession, setStaffRole } from '../src/services/auth.js';
import { createCenter } from '../src/services/centers.js';
import { centerOfJobUpload, jobUploader } from '../src/services/recruitment.js';
import { closeDb, skipWithoutServer } from './helpers.js';

type Who = { record: string; cookie: string; account: string };
type Applicant = { id: string; stageId: string; name: string; recordId: string | null; cv: { uploadId: string } | null; source: string; lang: string };

describe('recruitment', { skip: skipWithoutServer }, () => {
  const app = Fastify();
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let center = '';
  let other = '';
  const p: Record<string, Who> = {};
  let jobId = '';
  let token = '';

  const person = async (key: string, centerId: string): Promise<Who> => {
    const email = `${key}.${mark}@example.test`;
    const r = await dir.createRecord({ kind: 'person', name: `${key} ${mark}`, emails: [email], origin: 'manual', centerId });
    const a = await createAccount({ email, password: 'chosen-by-them', recordId: r.id });
    return { record: r.id, account: a.id, cookie: `${SESSION_COOKIE}=${(await createSession(a.id)).token}` };
  };
  const call = (w: Who | null, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object, centerId?: string) =>
    app.inject({ method, url, payload, headers: { ...(w ? { cookie: w.cookie } : {}), ...(centerId ? { [CENTER_HEADER]: centerId } : {}) } });
  const staff = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) => call(p.kenza!, method, url, payload, center);
  const applicants = async () => (await staff('GET', `/api/recruitment/applicants?jobId=${jobId}`)).json() as Applicant[];
  const cvFile = async (owner: string) =>
    (await repo.saveUpload({ filename: 'cv.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4 cv'), fieldId: '', uploadedBy: owner })).id;
  const recordsWith = (email: string) => all(`select id from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [email]);

  before(async () => {
    await migrate();
    await app.register(cookie);
    await app.register(recruitmentRoutes);
    await app.register(recruitmentPublicRoutes);
    await app.ready();
    center = (await createCenter({ name: `CEED Hiring ${mark}`, country: 'Morocco' })).id;
    other = (await createCenter({ name: `CEED Other ${mark}`, country: 'Tunisia' })).id;
    p.kenza = await person('kenza', center);
    await setStaffRole(p.kenza.account, 'editor', center);
    p.hedi = await person('hedi', other);
    await setStaffRole(p.hedi.account, 'admin', other);
  });
  after(async () => {
    await app.close();
    await closeDb();
  });

  it('starts a centre on the default pipeline and opens a role with its own link', async () => {
    const stages = (await staff('GET', '/api/recruitment/stages')).json() as { id: string }[];
    assert.deepEqual(stages.map((s) => s.id), DEFAULT_HR_STAGES.map((s) => s.id));
    const res = await staff('POST', '/api/recruitment/jobs', { title: 'Chargé de programme', description: 'Accompagner les startups.', openings: 2, contract: 'CDI' });
    assert.equal(res.statusCode, 201, res.body);
    const job = res.json() as { id: string; token: string; openings: number; status: string };
    assert.equal(job.openings, 2);
    assert.equal(job.status, 'open');
    jobId = job.id;
    token = job.token;
    const pub = (await call(null, 'GET', `/api/public/jobs/${token}`)).json() as { title: string; centerName: string; open: boolean };
    assert.equal(pub.title, 'Chargé de programme');
    assert.equal(pub.centerName, `CEED Hiring ${mark}`);
    assert.equal(pub.open, true);
  });

  it('keeps one centre out of another centre’s roles', async () => {
    assert.notEqual((await call(p.hedi!, 'GET', `/api/recruitment/jobs/${jobId}`, undefined, other)).statusCode, 200);
    const theirs = (await call(p.hedi!, 'GET', '/api/recruitment/jobs', undefined, other)).json() as unknown[];
    assert.equal(theirs.length, 0);
  });

  it('takes an application into the first stage, with its CV, and without an individual', async () => {
    const cv = await cvFile(jobUploader(jobId));
    const email = `lina.${mark}@example.test`;
    const res = await call(null, 'POST', `/api/public/jobs/${token}`, {
      firstName: 'Lina',
      lastName: 'Alaoui',
      email,
      cv: { uploadId: cv, filename: 'cv.pdf' },
      lang: 'ar',
    });
    assert.equal(res.statusCode, 201, res.body);
    const list = await applicants();
    assert.equal(list.length, 1);
    assert.equal(list[0]!.stageId, 'new');
    assert.equal(list[0]!.source, 'form');
    assert.equal(list[0]!.cv?.uploadId, cv);
    assert.equal(list[0]!.lang, '', 'one language only: nothing to remember');
    assert.equal((await recordsWith(email)).length, 0, 'no individual until they are hired');
    const told = await all(`select 1 from notifications where record_id = $1 and kind = 'hr_application'`, [p.kenza!.record]);
    assert.equal(told.length, 1);

    /* Postuler une deuxième fois met à jour la même candidature. */
    await call(null, 'POST', `/api/public/jobs/${token}`, { firstName: 'Lina', lastName: 'Alaoui B.', email, cv: { uploadId: cv, filename: 'cv.pdf' } });
    assert.equal((await applicants()).length, 1);
  });

  it('refuses what the form requires, and a file that was not left by this form', async () => {
    const missing = await call(null, 'POST', `/api/public/jobs/${token}`, { firstName: 'X', lastName: 'Y', email: `xy.${mark}@example.test` });
    assert.equal(missing.statusCode, 422, 'the CV is required by default');
    const foreign = await cvFile('someone-else');
    const stolen = await call(null, 'POST', `/api/public/jobs/${token}`, {
      firstName: 'X',
      lastName: 'Y',
      email: `xy.${mark}@example.test`,
      cv: { uploadId: foreign, filename: 'x.pdf' },
    });
    assert.equal(stolen.statusCode, 422, stolen.body);
  });

  it('lets the team add a candidate by hand and move them along — the individual is born when hired', async () => {
    const email = `omar.${mark}@example.test`;
    const res = await staff('POST', `/api/recruitment/jobs/${jobId}/applicants`, { firstName: 'Omar', lastName: 'K', email, stageId: 'shortlist' });
    assert.equal(res.statusCode, 201, res.body);
    const omar = res.json() as Applicant;
    assert.equal(omar.source, 'manual');
    assert.equal(omar.stageId, 'shortlist');

    const moved = (await staff('POST', `/api/recruitment/applicants/${omar.id}/move`, { stageId: 'interview' })).json() as Applicant;
    assert.equal(moved.recordId, null);
    assert.equal((await recordsWith(email)).length, 0);

    const hired = (await staff('POST', `/api/recruitment/applicants/${omar.id}/move`, { stageId: 'hired' })).json() as Applicant;
    assert.ok(hired.recordId, 'hired: an individual');
    assert.equal((await recordsWith(email)).length, 1);
    const member = await all('select 1 from center_members where record_id = $1 and center_id = $2', [hired.recordId, center]);
    assert.equal(member.length, 1, 'in this centre’s directory');

    const detail = (await staff('GET', `/api/recruitment/applicants/${omar.id}`)).json() as { history: { toStage: string }[] };
    assert.deepEqual(detail.history.map((h) => h.toStage), ['hired', 'interview', 'shortlist']);
  });

  it('reuses the individual who already carries the email', async () => {
    const email = `sara.${mark}@example.test`;
    const known = await dir.createRecord({ kind: 'person', name: `Sara ${mark}`, emails: [email], origin: 'manual', centerId: other });
    const res = await staff('POST', `/api/recruitment/jobs/${jobId}/applicants`, { firstName: 'Sara', lastName: 'M', email });
    const sara = res.json() as Applicant;
    const hired = (await staff('PATCH', `/api/recruitment/applicants/${sara.id}`, { stageId: 'hired' })).json() as Applicant;
    assert.equal(hired.recordId, known.id);
    assert.equal((await recordsWith(email)).length, 1, 'never a second individual');
  });

  it('lets the centre set its own stages, moving whoever sat on a stage taken away', async () => {
    const lina = (await applicants()).find((a) => a.name.startsWith('Lina'))!;
    await staff('POST', `/api/recruitment/applicants/${lina.id}/move`, { stageId: 'contacted' });
    const stages = DEFAULT_HR_STAGES.filter((s) => s.id !== 'contacted').map((s) => (s.id === 'new' ? { ...s, label: 'Nouveau' } : s));
    const res = await staff('PUT', '/api/recruitment/stages', { stages, moves: { contacted: 'shortlist' } });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal((await applicants()).find((a) => a.id === lina.id)!.stageId, 'shortlist');
    assert.equal(((await staff('GET', '/api/recruitment/stages')).json() as { label: string }[])[0]!.label, 'Nouveau');

    const bad = await staff('PUT', '/api/recruitment/stages', { stages: [{ id: 'hired', label: 'Hired', kind: 'hired' }, { id: 'x', label: 'X' }] });
    assert.equal(bad.statusCode, 422, 'the first stage receives applications: it is in progress');
  });

  it('keeps the order of the questions, those of the form and those added mixed', async () => {
    const form = (await staff('GET', `/api/recruitment/jobs/${jobId}`)).json() as { form: { fields: { id: string }[] } & Record<string, unknown> };
    const added = { id: 'fld_order', type: 'short_text', label: 'Disponible quand ?', help: '', required: false, options: [], showInTable: false, pageId: '' };
    const order = ['core:email', 'fld_order', 'core:firstName', 'gone'];
    const res = await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, { ...form.form, fields: [...form.form.fields, added], order });
    assert.equal(res.statusCode, 200, res.body);
    const pub = (await call(null, 'GET', `/api/public/jobs/${token}`)).json() as { form: { order: string[]; fields: { id: string }[] } };
    assert.deepEqual(pub.form.order, order);
    const slots = orderedQuestions(pub.form.order, HR_CORE_KEYS, pub.form.fields).map((s) => s.id);
    // L'ordre réglé d'abord, ce qui n'existe plus ignoré, le reste ensuite dans l'ordre par défaut.
    assert.deepEqual(slots.slice(0, 4), ['core:email', 'fld_order', 'core:firstName', 'core:lastName']);
    assert.equal(slots.length, HR_CORE_KEYS.length + pub.form.fields.length);
  });

  it('keeps the answers the team types when adding a candidate by hand', async () => {
    const res = await staff('POST', `/api/recruitment/jobs/${jobId}/applicants`, {
      firstName: 'Omar',
      email: `omar.${mark}@example.test`,
      motivation: 'Recommandé par un mentor.',
      answers: { fld_order: 'Dès janvier', unknown: 'ignored' },
    });
    assert.equal(res.statusCode, 201, res.body);
    const detail = (await staff('GET', `/api/recruitment/applicants/${(res.json() as { id: string }).id}`)).json() as { motivation: string; answers: { label: string; value: unknown }[] };
    assert.equal(detail.motivation, 'Recommandé par un mentor.');
    assert.deepEqual(detail.answers.map((a) => [a.label, a.value]), [['Disponible quand ?', 'Dès janvier']]);
  });

  it('asks a question only when its condition holds, and wants a required agreement ticked', async () => {
    const form = (await staff('GET', `/api/recruitment/jobs/${jobId}`)).json() as { form: { fields: object[] } & Record<string, unknown> };
    const fields = [
      { id: 'fld_car', type: 'select', label: 'Véhicule ?', help: '', required: true, options: ['Oui', 'Non'], showInTable: false, pageId: '' },
      { id: 'fld_kind', type: 'short_text', label: 'Lequel ?', help: '', required: true, options: [], showInTable: false, pageId: '', showIf: { fieldId: 'fld_car', op: 'is', value: 'Oui' } },
      { id: 'fld_gdpr', type: 'consent', label: 'J’accepte le traitement de mes données.', help: '', required: true, options: [], showInTable: false, pageId: '' },
    ];
    assert.equal((await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, { ...form.form, fields })).statusCode, 200);
    const base = { firstName: 'Sara', lastName: 'B', email: `sara.${mark}@example.test`, cv: { uploadId: await cvFile(jobUploader(jobId)), filename: 'cv.pdf' } };
    // « Non » : la question conditionnelle n'est pas posée ; l'acceptation non cochée est refusée.
    const unticked = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_car: 'Non', fld_gdpr: false } });
    assert.equal(unticked.statusCode, 422, unticked.body);
    // « Non », coché : la question conditionnelle n'étant pas posée, rien ne manque.
    const hidden = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_car: 'Non', fld_gdpr: true } });
    assert.equal(hidden.statusCode, 201, hidden.body);
    // « Oui » : la question conditionnelle devient obligatoire.
    const missing = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_car: 'Oui', fld_gdpr: true } });
    assert.equal(missing.statusCode, 422, missing.body);
    const ok = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_car: 'Oui', fld_kind: 'Citadine', fld_gdpr: true } });
    assert.equal(ok.statusCode, 201, ok.body);
  });

  it('refuses a malformed email given to an added question, on the server too', async () => {
    const form = (await staff('GET', `/api/recruitment/jobs/${jobId}`)).json() as { form: Record<string, unknown> };
    const fields = [{ id: 'fld_ref', type: 'email', label: 'Email de votre référent', help: 'Quelqu’un qui vous connaît bien.', required: false, options: [], showInTable: false, pageId: '' }];
    assert.equal((await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, { ...form.form, fields })).statusCode, 200);
    const base = { firstName: 'Nora', lastName: 'K', email: `nora.${mark}@example.test`, cv: { uploadId: await cvFile(jobUploader(jobId)), filename: 'cv.pdf' } };
    const bad = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_ref: 'pas-une-adresse' } });
    assert.equal(bad.statusCode, 422, bad.body);
    const good = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_ref: `ref.${mark}@example.test` } });
    assert.equal(good.statusCode, 201, good.body);
  });

  it('takes a repeatable group: at least one entry when required, each begun entry whole, emails checked inside', async () => {
    const form = (await staff('GET', `/api/recruitment/jobs/${jobId}`)).json() as { form: Record<string, unknown> };
    const child = (id: string, type: string, label: string, required: boolean) => ({ id, type, label, help: '', required, options: [], showInTable: false, pageId: '' });
    const fields = [
      {
        ...child('fld_refs', 'group', 'Vos références', true),
        repeatable: true,
        each: 'Référence',
        fields: [child('ref_name', 'short_text', 'Nom', true), child('ref_mail', 'email', 'Email', false)],
      },
    ];
    assert.equal((await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, { ...form.form, fields })).statusCode, 200);
    const saved = (await staff('GET', `/api/recruitment/jobs/${jobId}`)).json() as { form: { fields: { fields?: unknown[]; repeatable?: boolean; each?: string }[] } };
    assert.equal(saved.form.fields[0]!.fields?.length, 2, 'the group keeps its questions');
    assert.equal(saved.form.fields[0]!.repeatable, true);
    assert.equal(saved.form.fields[0]!.each, 'Référence');

    const base = { firstName: 'Lina', lastName: 'T', email: `lina.${mark}@example.test`, cv: { uploadId: await cvFile(jobUploader(jobId)), filename: 'cv.pdf' } };
    const none = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_refs: [] } });
    assert.equal(none.statusCode, 422, 'a required group wants one entry');
    const half = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_refs: [{ ref_name: 'Omar' }, { ref_mail: `x.${mark}@example.test` }] } });
    assert.equal(half.statusCode, 422, 'the second entry has no name');
    const badMail = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_refs: [{ ref_name: 'Omar', ref_mail: 'nope' }] } });
    assert.equal(badMail.statusCode, 422, 'an email inside the group is checked');
    const ok = await call(null, 'POST', `/api/public/jobs/${token}`, { ...base, answers: { fld_refs: [{ ref_name: 'Omar', ref_mail: `omar.${mark}@example.test` }, { ref_name: 'Hind' }] } });
    assert.equal(ok.statusCode, 201, ok.body);
    const [row] = await all<{ answers: Record<string, unknown> }>('select answers from hr_applicants where lower(email) = $1', [`lina.${mark}@example.test`]);
    assert.equal((row!.answers.fld_refs as unknown[]).length, 2, 'both entries are kept');
  });

  it('closes a role: its link stops taking applications', async () => {
    await staff('PATCH', `/api/recruitment/jobs/${jobId}`, { status: 'closed' });
    const res = await call(null, 'POST', `/api/public/jobs/${token}`, { firstName: 'Late', lastName: 'Comer', email: `late.${mark}@example.test` });
    assert.equal(res.statusCode, 410);
    assert.equal(((await call(null, 'GET', `/api/public/jobs/${token}`)).json() as { open: boolean }).open, false);
  });

  it('files a CV under the centre that recruits', async () => {
    assert.equal(await centerOfJobUpload(jobUploader(jobId)), center);
    assert.equal(await centerOfJobUpload('rec_x'), undefined);
  });
});
