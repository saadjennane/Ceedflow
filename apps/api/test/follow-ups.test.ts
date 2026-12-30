/**
 * Les relances : une question ajoutée à un formulaire après qu'on y a
 * répondu. Sa date d'ajout, posée par le serveur ; qui a quelque chose à
 * compléter ; l'email et son lien personnel ; la page qui ne montre que les
 * nouvelles questions ; et les réponses qui s'ajoutent à la réponse existante.
 *
 * Le chemin est le même pour les six formulaires — ici, celui d'un poste,
 * qui n'a besoin d'aucun compte pour répondre.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { followUpFieldIds, stampAddedAt, type FollowUpPage, type FollowUpSummary, type FormField } from '@ceed/shared';
import { all, migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import { CENTER_HEADER } from '../src/routes/guard.js';
import { followUpPublicRoutes, followUpRoutes } from '../src/routes/followUps.js';
import { recruitmentPublicRoutes, recruitmentRoutes } from '../src/routes/recruitment.js';
import { SESSION_COOKIE, createAccount, createSession, setStaffRole } from '../src/services/auth.js';
import { createCenter } from '../src/services/centers.js';
import { closeDb, skipWithoutServer } from './helpers.js';

const field = (id: string, extra: Partial<FormField> = {}): FormField =>
  ({ id, type: 'short_text', label: id, help: '', required: false, options: [], showInTable: false, pageId: '', ...extra }) as FormField;

describe('follow-up rules', () => {
  it('stamps a new question, keeps an old one’s date, and ignores what the page sends', () => {
    const before = [field('a'), field('b', { addedAt: '2026-01-01T00:00:00.000Z' })];
    const after = stampAddedAt(before, [field('a', { addedAt: '1999-01-01T00:00:00.000Z' }), field('b'), field('c')], '2026-06-01T00:00:00.000Z');
    assert.equal(after[0]!.addedAt, undefined, 'a question from before this setting stays old');
    assert.equal(after[1]!.addedAt, '2026-01-01T00:00:00.000Z');
    assert.equal(after[2]!.addedAt, '2026-06-01T00:00:00.000Z');
  });

  it('asks only for questions added after the answer, shown to this person, and still empty', () => {
    const fields = [
      field('old'),
      field('kind', { type: 'select', options: ['x', 'y'] }),
      field('late', { addedAt: '2026-03-01T00:00:00.000Z' }),
      field('ifY', { addedAt: '2026-03-01T00:00:00.000Z', showIf: { fieldId: 'kind', op: 'is', value: 'y' } }),
      field('done', { addedAt: '2026-03-01T00:00:00.000Z' }),
      field('early', { addedAt: '2026-01-01T00:00:00.000Z' }),
    ];
    const answers = { kind: 'x', done: 'already' };
    assert.deepEqual(followUpFieldIds(fields, answers, '2026-02-01 10:00:00+00'), ['late']);
    assert.deepEqual(followUpFieldIds(fields, { ...answers, kind: 'y' }, '2026-02-01 10:00:00+00'), ['late', 'ifY']);
    assert.deepEqual(followUpFieldIds(fields, answers, null), [], 'nothing sent: nothing to complete');
  });

  it('dates a change of meaning — label, type, choices, made required — and not a change of help text', () => {
    const t0 = '2026-01-01T00:00:00.000Z';
    const now = '2026-06-01T00:00:00.000Z';
    const before = [field('a', { addedAt: t0 }), field('b', { addedAt: t0 }), field('c', { type: 'select', options: ['x'], addedAt: t0 }), field('d', { addedAt: t0 }), field('e', { addedAt: t0, changedAt: '2026-02-01T00:00:00.000Z' })];
    const after = stampAddedAt(
      before,
      [field('a', { label: 'A, reworded' }), field('b', { help: 'More help', changedAt: '1999-01-01T00:00:00.000Z' }), field('c', { type: 'select', options: ['x', 'y'] }), field('d', { required: true }), field('e')],
      now,
    );
    assert.deepEqual(after.map((f) => f.changedAt), [now, undefined, now, now, '2026-02-01T00:00:00.000Z']);
    assert.ok(after.every((f) => f.addedAt === t0), 'a change keeps the date it was added');
  });

  it('asks again for a question changed after the answer, until it is answered by a link after the change', () => {
    const fields = [field('a', { changedAt: '2026-03-01T00:00:00.000Z' }), field('b', { changedAt: '2026-01-01T00:00:00.000Z' })];
    const answers = { a: 'old', b: 'old' };
    assert.deepEqual(followUpFieldIds(fields, answers, '2026-02-01 10:00:00+00'), ['a']);
    assert.deepEqual(followUpFieldIds(fields, answers, '2026-02-01 10:00:00+00', { a: '2026-03-02T00:00:00.000Z' }), []);
    assert.deepEqual(followUpFieldIds(fields, answers, '2026-02-01 10:00:00+00', { a: '2026-02-15T00:00:00.000Z' }), ['a'], 'answered before the change: asked again');
  });
});

describe('follow-ups', { skip: skipWithoutServer }, () => {
  const app = Fastify();
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let center = '';
  let other = '';
  let staffCookie = '';
  let otherCookie = '';
  let jobId = '';
  let token = '';
  const email = `lina.${mark}@example.test`;

  const staff = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { cookie: staffCookie, [CENTER_HEADER]: center } });
  const form = (fields: FormField[]) => ({ core: { cv: { shown: false, required: false } }, fields });
  const summary = async () => (await staff('GET', `/api/recruitment/jobs/${jobId}/follow-ups`)).json() as FollowUpSummary;

  before(async () => {
    await migrate();
    await app.register(cookie);
    await app.register(multipart);
    await app.register(recruitmentRoutes);
    await app.register(recruitmentPublicRoutes);
    await app.register(followUpRoutes);
    await app.register(followUpPublicRoutes);
    await app.ready();
    center = (await createCenter({ name: `CEED Follow ${mark}`, country: 'Morocco' })).id;
    other = (await createCenter({ name: `CEED Elsewhere ${mark}`, country: 'Tunisia' })).id;
    const who = async (key: string, centerId: string, role: 'editor' | 'admin') => {
      const mail = `${key}.${mark}@example.test`;
      const r = await dir.createRecord({ kind: 'person', name: `${key} ${mark}`, emails: [mail], origin: 'manual', centerId });
      const a = await createAccount({ email: mail, password: 'chosen-by-them', recordId: r.id });
      await setStaffRole(a.id, role, centerId);
      return `${SESSION_COOKIE}=${(await createSession(a.id)).token}`;
    };
    staffCookie = await who('kenza', center, 'editor');
    otherCookie = await who('hedi', other, 'admin');

    const job = (await staff('POST', '/api/recruitment/jobs', { title: 'Chargé de programme' })).json() as { id: string; token: string };
    jobId = job.id;
    token = job.token;
    assert.equal((await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, form([field('why')]))).statusCode, 200);
    const applied = await app.inject({ method: 'POST', url: `/api/public/jobs/${token}`, payload: { firstName: 'Lina', lastName: 'Alaoui', email, answers: { why: 'Parce que.' } } });
    assert.equal(applied.statusCode, 201, applied.body);
  });
  after(async () => {
    await app.close();
  });

  it('has nothing to ask while the form has not changed', async () => {
    const s = await summary();
    assert.equal(s.due, 0);
    assert.deepEqual(s.marks, {});
  });

  it('dates a question added later — and only that one — on the server', async () => {
    /* La page renvoie une date inventée : ignorée. */
    await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, form([field('why', { addedAt: '2030-01-01T00:00:00.000Z' }), field('notice', { label: 'Préavis', required: true })]));
    const [row] = await all<{ form: { fields: FormField[] } }>('select form from hr_jobs where id = $1', [jobId]);
    assert.notEqual(row!.form.fields[0]!.addedAt, '2030-01-01T00:00:00.000Z', 'kept from its first save');
    assert.ok(row!.form.fields[0]!.addedAt! < row!.form.fields[1]!.addedAt!);
    assert.ok(row!.form.fields[1]!.addedAt);
    const s = await summary();
    assert.equal(s.due, 1);
    assert.equal(s.reachable, 1);
    const [only] = Object.values(s.marks);
    assert.deepEqual(only, { pending: 1, sentAt: null, completedAt: null });
  });

  it('keeps another centre out', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/recruitment/jobs/${jobId}/follow-ups`, headers: { cookie: otherCookie, [CENTER_HEADER]: other } });
    assert.notEqual(res.statusCode, 200);
    const sent = await app.inject({ method: 'POST', url: `/api/recruitment/jobs/${jobId}/follow-ups/send`, headers: { cookie: otherCookie, [CENTER_HEADER]: other } });
    assert.notEqual(sent.statusCode, 200);
  });

  let link = '';
  it('writes to them with a personal link, and says so on their answer', async () => {
    const res = await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { sent: 1, skipped: 0, nothing: 0 });
    const [letter] = await all<{ body: string; kind: string }>(`select body, kind from outbox where to_email = $1 and kind = 'follow_up'`, [email]);
    assert.ok(letter, 'a letter in the outbox');
    link = /\/follow-up\/([\w-]+)/.exec(letter!.body)?.[1] ?? '';
    assert.ok(link, letter!.body);
    const [m] = Object.values((await summary()).marks);
    assert.equal(m!.pending, 1);
    assert.ok(m!.sentAt, 'followed up, not completed yet');
  });

  it('opens on the new questions only, and refuses an empty required answer', async () => {
    const page = (await app.inject({ method: 'GET', url: `/api/public/follow-ups/${link}` })).json() as FollowUpPage;
    assert.deepEqual(page.newIds, ['notice']);
    assert.deepEqual(page.fields.map((f) => f.id), ['notice']);
    assert.deepEqual(page.answers, {}, 'what they sent before stays out of the page');
    const empty = await app.inject({ method: 'POST', url: `/api/public/follow-ups/${link}`, payload: { answers: {} } });
    assert.equal(empty.statusCode, 422);
    assert.equal((await app.inject({ method: 'GET', url: '/api/public/follow-ups/nope' })).statusCode, 404);
  });

  it('adds the answers to the same application — nothing else moves, nothing smuggled in', async () => {
    const res = await app.inject({ method: 'POST', url: `/api/public/follow-ups/${link}`, payload: { answers: { notice: 'Un mois', why: 'Changé !', invented: 'x' } } });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { done: true });
    const rows = await all<{ answers: Record<string, unknown> }>('select answers from hr_applicants where job_id = $1', [jobId]);
    assert.equal(rows.length, 1, 'still one application');
    assert.equal(rows[0]!.answers.notice, 'Un mois');
    assert.equal(rows[0]!.answers.why, 'Parce que.', 'an old answer is not rewritten by the link');
    assert.equal(rows[0]!.answers.invented, undefined);
    const s = await summary();
    assert.equal(s.due, 0);
    const [m] = Object.values(s.marks);
    assert.equal(m!.pending, 0);
    assert.ok(m!.completedAt, 'followed up, completed');
    const page = (await app.inject({ method: 'GET', url: `/api/public/follow-ups/${link}` })).json() as FollowUpPage;
    assert.ok(page.completedAt);
  });

  it('takes a file only if it was left through this link’s form', async () => {
    await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, form([field('why'), field('notice', { label: 'Préavis', required: true }), field('id', { type: 'file', label: 'CIN' })]));
    await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`);
    const [letter] = await all<{ body: string }>(`select body from outbox where to_email = $1 and kind = 'follow_up' order by created_at desc limit 1`, [email]);
    const again = /\/follow-up\/([\w-]+)/.exec(letter!.body)![1]!;
    assert.notEqual(again, link);
    const foreign = await repo.saveUpload({ filename: 'x.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF x'), fieldId: '', uploadedBy: 'someone-else' });
    const refused = await app.inject({ method: 'POST', url: `/api/public/follow-ups/${again}`, payload: { answers: { id: { uploadId: foreign.id, filename: 'x.pdf' } } } });
    assert.equal(refused.statusCode, 422);
    const mine = await repo.saveUpload({ filename: 'cin.pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF cin'), fieldId: '', uploadedBy: `hr:${jobId}` });
    const ok = await app.inject({ method: 'POST', url: `/api/public/follow-ups/${again}`, payload: { answers: { id: { uploadId: mine.id, filename: 'cin.pdf' } } } });
    assert.equal(ok.statusCode, 200, ok.body);
  });

  it('asks again for a changed question, with the earlier answer filled in, and keeps the file already sent', async () => {
    const [prev] = await all<{ form: { fields: FormField[] } }>('select form from hr_jobs where id = $1', [jobId]);
    /* Le texte d'aide seul ne relance personne. */
    await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, form([field('why', { help: 'Deux lignes suffisent.' }), field('notice', { label: 'Préavis', required: true }), field('id', { type: 'file', label: 'CIN' })]));
    assert.equal((await summary()).due, 0);
    /* L'intitulé et la pièce changent : à revoir. */
    await staff('PUT', `/api/recruitment/jobs/${jobId}/form`, form([field('why', { label: 'Pourquoi ce poste, et pourquoi maintenant ?' }), field('notice', { label: 'Préavis', required: true }), field('id', { type: 'file', label: 'CIN, recto et verso' })]));
    const [row] = await all<{ form: { fields: FormField[] } }>('select form from hr_jobs where id = $1', [jobId]);
    assert.equal(row!.form.fields[0]!.addedAt, prev!.form.fields[0]!.addedAt, 'still the question it was');
    assert.ok(row!.form.fields[0]!.changedAt);
    assert.equal(row!.form.fields[1]!.changedAt, undefined);
    const s = await summary();
    assert.equal(s.due, 1);
    assert.equal(Object.values(s.marks)[0]!.pending, 2);

    await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`);
    const [letter] = await all<{ body: string }>(`select body from outbox where to_email = $1 and kind = 'follow_up' order by created_at desc limit 1`, [email]);
    assert.match(letter!.body, /2 questions à mettre à jour/);
    const key = /\/follow-up\/([\w-]+)/.exec(letter!.body)![1]!;
    const page = (await app.inject({ method: 'GET', url: `/api/public/follow-ups/${key}` })).json() as FollowUpPage;
    assert.deepEqual(page.newIds, ['why', 'id']);
    assert.deepEqual(page.changedIds, ['why', 'id']);
    assert.equal(page.answers.why, 'Parce que.', 'the earlier answer, to confirm or change');

    /* On change la première, on garde la pièce déjà envoyée. */
    const res = await app.inject({ method: 'POST', url: `/api/public/follow-ups/${key}`, payload: { answers: { why: 'Parce que maintenant.' } } });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json(), { done: true });
    const [a] = await all<{ answers: Record<string, any> }>('select answers from hr_applicants where job_id = $1', [jobId]);
    assert.equal(a!.answers.why, 'Parce que maintenant.');
    assert.equal(a!.answers.id.filename, 'cin.pdf');
    assert.equal(a!.answers.notice, 'Un mois');
    const done = await summary();
    assert.equal(done.due, 0);
    assert.ok(Object.values(done.marks)[0]!.completedAt);
  });

  it('follows up everyone, or chosen names, on a question ticked by hand — a change nothing dated', async () => {
    const before = await summary();
    assert.equal(before.due, 0, 'nothing pending: the button is still there');
    assert.equal(before.people.length, 1);
    assert.ok(before.questions.some((x) => x.id === 'notice'));

    /* Choisis, mais personne de coché : rien ne part. */
    const none = await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`, { who: 'some', ids: [], questions: ['notice'] });
    assert.deepEqual(none.json(), { sent: 0, skipped: 0, nothing: 0 });
    /* Tout le monde, sans question cochée : rien à demander. */
    const empty = await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`, { who: 'all' });
    assert.deepEqual(empty.json(), { sent: 0, skipped: 0, nothing: 1 });

    const res = await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`, { who: 'some', ids: [before.people[0]!.id], questions: ['notice', 'ghost'] });
    assert.deepEqual(res.json(), { sent: 1, skipped: 0, nothing: 0 });
    const s = await summary();
    assert.equal(s.due, 1);
    assert.equal(Object.values(s.marks)[0]!.pending, 1);

    const [letter] = await all<{ body: string }>(`select body from outbox where to_email = $1 and kind = 'follow_up' order by created_at desc limit 1`, [email]);
    assert.match(letter!.body, /1 question à mettre à jour/);
    const key = /\/follow-up\/([\w-]+)/.exec(letter!.body)![1]!;
    const page = (await app.inject({ method: 'GET', url: `/api/public/follow-ups/${key}` })).json() as FollowUpPage;
    assert.deepEqual(page.newIds, ['notice']);
    assert.equal(page.answers.notice, 'Un mois');
    const ok = await app.inject({ method: 'POST', url: `/api/public/follow-ups/${key}`, payload: { answers: { notice: 'Deux mois' } } });
    assert.deepEqual(ok.json(), { done: true });
    const after = await summary();
    assert.equal(after.due, 0);
    assert.ok(Object.values(after.marks)[0]!.completedAt);
  });

  it('shows the email before it goes, and can write to someone added by hand', async () => {
    const added = (await staff('POST', `/api/recruitment/jobs/${jobId}/applicants`, { firstName: 'Omar', lastName: 'Bennani', email: `omar.${mark}@example.test` })).json() as { id: string };
    assert.ok(added.id, 'added by hand');
    const s = await summary();
    const omar = s.people.find((p) => p.id === added.id);
    assert.ok(omar, 'a candidate added by hand is on the list');
    assert.equal(omar!.manual, true);
    assert.equal(s.people.find((p) => p.id !== added.id)!.manual, false);

    const preview = (await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/preview`, { who: 'some', ids: [added.id], questions: ['why'] })).json() as {
      count: number; to: string; subject: string; body: string;
    };
    assert.equal(preview.count, 1);
    assert.equal(preview.to, 'Omar Bennani');
    assert.match(preview.body, /^Bonjour Omar,/);
    assert.match(preview.body, /\/follow-up\//);
    const none = await all('select 1 from follow_ups where target_id = $1', [added.id]);
    assert.equal(none.length, 0, 'a preview sends nothing');

    const res = await staff('POST', `/api/recruitment/jobs/${jobId}/follow-ups/send`, { who: 'some', ids: [added.id], questions: ['why'] });
    assert.deepEqual(res.json(), { sent: 1, skipped: 0, nothing: 0 });
  });
});

describe('follow-ups on an application form', { skip: skipWithoutServer }, () => {
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  /* Le dernier bloc du fichier ferme la base. */
  after(closeDb);

  it('dates questions saved from the builder, writes to the contact, and adds to the same candidacy', async () => {
    const { DEFAULT_CENTER, inCenter } = await import('../src/services/centers.js');
    const fu = await import('../src/services/followUps.js');
    await migrate();
    const program = await inCenter(DEFAULT_CENTER, () => repo.createProgram({ name: `Follow ${mark}`, edition: { name: 'C1' } }));
    const detail = (await repo.getEditionDetail(program.editions[0]!.id))!;
    const track = detail.tracks[0]!;
    const block = await repo.createBlock(track.phases[0]!.id, 'application', 'Application form');
    await repo.updateBlock(block.id, { config: { fields: [{ id: 'name', type: 'short_text', label: 'Startup name', required: true }] } });

    const person = await dir.createRecord({ kind: 'person', name: `Salma ${mark}`, emails: [`salma.${mark}@example.test`], origin: 'manual', centerId: DEFAULT_CENTER });
    const org = await dir.createRecord({ kind: 'org', name: `Atlas ${mark}`, origin: 'manual', centerId: DEFAULT_CENTER });
    const candidate = await repo.createCandidate({ editionId: detail.id, trackId: track.id, originBlockId: block.id, orgId: org.id, personId: person.id, answers: { name: 'Atlas' } });

    await inCenter(DEFAULT_CENTER, async () => {
      assert.equal((await fu.followUpSummary('application', block.id)).due, 0);
      /* Le builder renvoie toute la liste : l'ancienne question garde sa date, la nouvelle prend la sienne. */
      await repo.updateBlock(block.id, {
        config: { fields: [{ id: 'name', type: 'short_text', label: 'Startup name', required: true }, { id: 'team', type: 'number', label: 'Team size' }] },
      });
      const s = await fu.followUpSummary('application', block.id);
      assert.equal(s.due, 1);
      assert.equal(s.marks[candidate.id]!.pending, 1);
      assert.deepEqual(await fu.sendFollowUps('application', block.id, 'Kenza'), { sent: 1, skipped: 0, nothing: 0 });
    });
    const [row] = await all<{ token: string; toEmail: string }>(`select token, to_email as "toEmail" from follow_ups where target_id = $1`, [candidate.id]);
    assert.equal(row!.toEmail, `salma.${mark}@example.test`);
    const page = await fu.followUpPage(row!.token);
    assert.deepEqual(page.newIds, ['team']);

    /* La startup le voit dans ce qu'elle a à faire, et sur sa candidature dans le parcours. */
    /* Une édition en cours : un brouillon ne se montre pas à la startup. */
    await repo.updateEdition(detail.id, { status: 'Live' });
    await dir.linkRecords({ personId: person.id, orgId: org.id, access: 'admin' });
    const { memberActions } = await import('../src/services/memberActions.js');
    const { journeyFor } = await import('../src/services/journey.js');
    const owed = (await memberActions(person.id)).actions.find((a) => a.kind === 'follow_up');
    assert.ok(owed, 'the follow-up is among what is asked of the startup');
    assert.equal(owed!.href, `/follow-up/${row!.token}`);
    assert.equal(owed!.left, 1);
    assert.equal(owed!.update, false, 'a new question: to fill in, not to update');
    assert.equal(owed!.editionId, detail.id);
    assert.deepEqual((await journeyFor(person.id, candidate.id))!.history.find((h) => h.kind === 'application')!.can, {
      what: 'complete', href: `/follow-up/${row!.token}`, left: 1,
    });

    assert.deepEqual(await fu.completeFollowUp(row!.token, { team: 4 }), { done: true });
    assert.equal((await memberActions(person.id)).actions.some((a) => a.kind === 'follow_up'), false, 'answered: gone');
    assert.equal((await journeyFor(person.id, candidate.id))!.history.find((h) => h.kind === 'application')!.can, undefined);
    const after = await repo.getCandidate(candidate.id);
    assert.deepEqual(after!.answers, { name: 'Atlas', team: 4 });
    const done = await inCenter(DEFAULT_CENTER, () => fu.followUpSummary('application', block.id));
    assert.equal(done.marks[candidate.id]!.pending, 0);
    assert.ok(done.marks[candidate.id]!.completedAt);
  });
});
