/**
 * Le réseau des experts : l'inscription par le lien, la validation, les
 * compétences, et ce qu'une startup en voit — et qui elle contacte.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { DEFAULT_EXPERT_SKILLS } from '@ceed/shared';
import { all, migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import { CENTER_HEADER } from '../src/routes/guard.js';
import { expertPublicRoutes, expertRoutes, memberExpertRoutes } from '../src/routes/experts.js';
import { memberMessageRoutes } from '../src/routes/messages.js';
import { SESSION_COOKIE, createAccount, createSession, setStaffRole } from '../src/services/auth.js';
import { createCenter, inCenter } from '../src/services/centers.js';
import { closeDb, skipWithoutServer } from './helpers.js';

type Who = { record: string; cookie: string; account: string };

describe('experts', { skip: skipWithoutServer }, () => {
  const app = Fastify();
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  /* Un centre à lui, pour que la liste de départ et le lien soient les siens. */
  let center = '';
  let other = '';
  const p: Record<string, Who> = {};
  let joinToken = '';
  let blockId = '';
  let orgId = '';

  const person = async (key: string, centerId: string): Promise<Who> => {
    const email = `${key}.${mark}@example.test`;
    const r = await dir.createRecord({ kind: 'person', name: `${key} ${mark}`, emails: [email], origin: 'manual', centerId });
    const a = await createAccount({ email, password: 'chosen-by-them', recordId: r.id });
    return { record: r.id, account: a.id, cookie: `${SESSION_COOKIE}=${(await createSession(a.id)).token}` };
  };
  const call = (w: Who | null, method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object, centerId?: string) =>
    app.inject({ method, url, payload, headers: { ...(w ? { cookie: w.cookie } : {}), ...(centerId ? { [CENTER_HEADER]: centerId } : {}) } });
  const staff = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object) => call(p.kenza!, method, url, payload, center);

  before(async () => {
    await migrate();
    await app.register(cookie);
    await app.register(expertRoutes);
    await app.register(expertPublicRoutes);
    await app.register(memberExpertRoutes);
    await app.register(memberMessageRoutes);
    await app.ready();
    center = (await createCenter({ name: `CEED Experts ${mark}`, country: 'Morocco' })).id;
    other = (await createCenter({ name: `CEED Ailleurs ${mark}`, country: 'Tunisia' })).id;
    p.kenza = await person('kenza', center);
    await setStaffRole(p.kenza.account, 'editor', center);
    p.hedi = await person('hedi', other);
    await setStaffRole(p.hedi.account, 'admin', other);

    /* Une startup sélectionnée, une autre seulement candidate. */
    const program = await inCenter(center, () => repo.createProgram({ name: `Scale ${mark}`, edition: { name: 'C1' } }));
    const edition = (await repo.getEditionDetail(program.editions[0]!.id))!;
    const trackId = edition.tracks[0]!.id;
    blockId = (await repo.createBlock(edition.tracks[0]!.phases[0]!.id, 'experts')).id;
    for (const [key, founder, status] of [['rafid', 'salma', 'Selected'], ['zed', 'nora', 'Applied']] as const) {
      const org = (await dir.createRecord({ kind: 'org', name: `${key} ${mark}`, origin: 'manual', centerId: center })).id;
      if (key === 'rafid') orgId = org;
      p[founder] = await person(founder, center);
      await dir.linkIfNew(p[founder]!.record, org);
      const c = await repo.createCandidate({ editionId: edition.id, trackId, orgId: org, personId: p[founder]!.record });
      await all('update candidates set status = $2 where id = $1', [c.id, status]);
    }
  });
  after(async () => {
    await app.close();
    await closeDb();
  });

  const skills = async () => (await staff('GET', '/api/experts/skills')).json() as { id: string; label: string; official: boolean; count: number }[];

  it('gives a centre its join link and the starting list of skills', async () => {
    const settings = (await staff('GET', '/api/experts/settings')).json() as { token: string };
    joinToken = settings.token;
    assert.ok(joinToken.length > 10);
    const form = (await call(null, 'GET', `/api/public/experts/${joinToken}`)).json() as { centerName: string; skills: { label: string }[] };
    assert.equal(form.centerName, `CEED Experts ${mark}`);
    assert.deepEqual(form.skills.map((s) => s.label), [...DEFAULT_EXPERT_SKILLS]);
  });

  it('takes a sign-up into the review list, matching a skill written another way', async () => {
    const list = await skills();
    const legal = list.find((s) => s.label.startsWith('Juridique'))!;
    const res = await call(null, 'POST', `/api/public/experts/${joinToken}`, {
      firstName: 'Amal',
      lastName: `Bennis ${mark}`,
      email: `amal.${mark}@example.test`,
      phone: '+212600000001',
      jobTitle: 'Avocate',
      company: 'Cabinet B',
      skillIds: [legal.id],
      otherSkills: ['levée de fonds et financement', 'Cybersécurité'],
      shareContact: true,
    });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(res.json().status, 'pending');

    const after = await skills();
    assert.equal(after.length, list.length + 1, 'the funding skill was matched, cybersecurity was added');
    const cyber = after.find((s) => s.label === 'Cybersécurité')!;
    assert.equal(cyber.official, false, 'a word written by an expert waits for the team');
    assert.equal(after.find((s) => s.label.startsWith('Levée'))!.count, 1);

    const experts = (await staff('GET', '/api/experts')).json() as { name: string; status: string; source: string; skills: unknown[] }[];
    const amal = experts.find((x) => x.name.startsWith('Amal'))!;
    assert.equal(amal.status, 'pending');
    assert.equal(amal.source, 'form');
    assert.equal(amal.skills.length, 3);

    const records = await all(`select 1 from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [`amal.${mark}@example.test`]);
    assert.equal(records.length, 0, 'no individual until the team approves');

    const told = await all(`select 1 from notifications where record_id = $1 and kind = 'expert_signup'`, [p.kenza!.record]);
    assert.equal(told.length, 1, 'the team hears about it');
  });

  it('refuses a sign-up that leaves out what the form requires', async () => {
    const res = await call(null, 'POST', `/api/public/experts/${joinToken}`, {
      firstName: 'X',
      lastName: 'Y',
      email: `xy.${mark}@example.test`,
    });
    assert.equal(res.statusCode, 422, res.body);
    assert.equal((await all(`select 1 from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [`xy.${mark}@example.test`])).length, 0, 'nothing is written');
  });

  it('never makes a second record: the same email is the same person', async () => {
    const known = await dir.createRecord({ kind: 'person', name: `Yassir ${mark}`, emails: [`yassir.${mark}@example.test`], origin: 'manual', centerId: other });
    const skill = (await skills())[0]!;
    for (let i = 0; i < 2; i++) {
      const res = await call(null, 'POST', `/api/public/experts/${joinToken}`, {
        firstName: 'Yassir',
        lastName: mark,
        email: `YASSIR.${mark}@example.test`,
        jobTitle: 'CFO',
        company: 'Fin',
        skillIds: [skill.id],
      });
      assert.equal(res.statusCode, 201, res.body);
    }
    const records = await all(`select id from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [`yassir.${mark}@example.test`]);
    assert.equal(records.length, 1);
    const rows = await all<{ record_id: string }>('select record_id from experts where center_id = $1 and record_id = $2', [center, known.id]);
    assert.equal(rows.length, 1);
    const member = async () => (await all('select 1 from center_members where record_id = $1 and center_id = $2', [known.id, center])).length;
    assert.equal(await member(), 0, 'not in the centre’s community before approval');
    const yassir = (await all<{ id: string }>('select id from experts where center_id = $1 and record_id = $2', [center, known.id]))[0]!;
    await staff('POST', `/api/experts/${yassir.id}/approve`);
    assert.equal(await member(), 1, 'approved: the existing individual joins the centre, no new one');
    assert.equal((await all(`select id from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [`yassir.${mark}@example.test`])).length, 1);
    await all(`update experts set status = 'pending' where id = $1`, [yassir.id]);
  });

  it('follows the centre’s form: every question can be renamed, made optional, hidden or required', async () => {
    const settings = (await staff('GET', '/api/experts/settings')).json() as { form: Record<string, unknown> & { core: Record<string, object> } };
    const form = settings.form;
    const core = {
      ...form.core,
      firstName: { shown: true, required: false, label: 'Prénom (facultatif)' },
      lastName: { shown: false, required: false, label: '' },
      email: { shown: true, required: false, label: '' },
      phone: { shown: true, required: true, label: 'Mobile' },
      skills: { shown: true, required: false, label: '' },
      consent: { shown: false, required: false, label: '' },
    };
    const saved = await staff('PUT', '/api/experts/settings/form', { ...form, core });
    assert.equal(saved.statusCode, 200, saved.body);
    const pub = (await call(null, 'GET', `/api/public/experts/${joinToken}`)).json() as { form: { core: Record<string, { label: string; required: boolean }> } };
    assert.equal(pub.form.core.firstName!.label, 'Prénom (facultatif)');

    const missing = await call(null, 'POST', `/api/public/experts/${joinToken}`, { firstName: 'Lina', jobTitle: 'CMO', company: 'M' });
    assert.equal(missing.statusCode, 422, 'the phone became required');

    const ok = await call(null, 'POST', `/api/public/experts/${joinToken}`, {
      firstName: 'Lina',
      lastName: 'Ignored',
      phone: `+2126${mark.slice(-8)}`,
      jobTitle: 'CMO',
      company: 'M',
      shareContact: true,
    });
    assert.equal(ok.statusCode, 201, ok.body);
    const lina = await all<{ last_name: string; share_contact: boolean; email: string }>(
      `select last_name, share_contact, email from experts where center_id = $1 and first_name = 'Lina'`,
      [center],
    );
    assert.equal(lina.length, 1);
    assert.equal(lina[0]!.last_name, '', 'a question not asked is not stored');
    assert.equal(lina[0]!.email, '');
    assert.equal(lina[0]!.share_contact, false, 'consent not asked: nothing is shared');

    await staff('PUT', '/api/experts/settings/form', form);
  });

  it('lets the team approve — with a welcome letter — and merge two skills', async () => {
    const amal = ((await staff('GET', '/api/experts')).json() as { id: string; name: string }[]).find((x) => x.name.startsWith('Amal'))!;
    const res = await staff('POST', `/api/experts/${amal.id}/approve`);
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().status, 'approved');
    assert.ok(res.json().recordId, 'approved: the individual is created');
    const created = await all<{ origin: string }>(`select origin from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [`amal.${mark}@example.test`]);
    assert.equal(created.length, 1);
    const letters = await all(`select 1 from outbox where to_email = $1 and kind = 'expert_welcome'`, [`amal.${mark}@example.test`]);
    assert.equal(letters.length, 1);
    await staff('POST', `/api/experts/${amal.id}/approve`);
    assert.equal((await all(`select 1 from outbox where to_email = $1 and kind = 'expert_welcome'`, [`amal.${mark}@example.test`])).length, 1, 'welcomed once');

    const list = await skills();
    const cyber = list.find((s) => s.label === 'Cybersécurité')!;
    const data = list.find((s) => s.label.startsWith('Protection'))!;
    assert.equal((await staff('POST', `/api/experts/skills/${cyber.id}/merge`, { intoId: data.id })).statusCode, 204);
    const merged = await skills();
    assert.ok(!merged.some((s) => s.id === cyber.id));
    assert.equal(merged.find((s) => s.id === data.id)!.count, 1);
  });

  it('declines without a trace in the directory — or keeps the person, when asked', async () => {
    const skill = (await skills())[0]!;
    const signUp = async (key: string) => {
      const res = await call(null, 'POST', `/api/public/experts/${joinToken}`, {
        firstName: key, lastName: mark, email: `${key}.${mark}@example.test`, jobTitle: 'X', company: 'Y', skillIds: [skill.id],
      });
      assert.equal(res.statusCode, 201, res.body);
      return ((await staff('GET', '/api/experts')).json() as { id: string; name: string }[]).find((x) => x.name === `${key} ${mark}`)!;
    };
    const inDirectory = async (key: string) =>
      (await all(`select 1 from records where exists (select 1 from jsonb_array_elements_text(emails) e where e = $1)`, [`${key}.${mark}@example.test`])).length;

    const nadia = await signUp('nadia');
    const no = await staff('POST', `/api/experts/${nadia.id}/decline`, {});
    assert.equal(no.json().status, 'rejected');
    assert.equal(no.json().recordId, null);
    assert.equal(await inDirectory('nadia'), 0, 'declined: nothing in Individuals');
    const later = await staff('POST', `/api/experts/${nadia.id}/keep`, {});
    assert.ok(later.json().recordId, 'kept afterwards');
    assert.equal(later.json().status, 'rejected', 'kept, still declined');
    assert.equal(await inDirectory('nadia'), 1);

    const karim = await signUp('karim');
    const kept = await staff('POST', `/api/experts/${karim.id}/decline`, { keep: true });
    assert.equal(kept.json().status, 'rejected');
    assert.ok(kept.json().recordId);
    assert.equal(await inDirectory('karim'), 1);
    assert.equal((await all(`select 1 from outbox where to_email = $1 and kind = 'expert_welcome'`, [`karim.${mark}@example.test`])).length, 0, 'no welcome for a declined expert');
  });

  it('adds an individual by hand, approved at once, and only once', async () => {
    const r = await dir.createRecord({ kind: 'person', name: `Omar ${mark}`, emails: [`omar.${mark}@example.test`], origin: 'manual', centerId: center });
    const res = await staff('POST', '/api/experts', { recordId: r.id, jobTitle: 'CTO', skillIds: [(await skills())[0]!.id] });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(res.json().status, 'approved');
    assert.equal((await staff('POST', '/api/experts', { recordId: r.id })).statusCode, 409);
    const of = (await staff('GET', `/api/experts/by-record/${r.id}`)).json() as { expert: { id: string } | null };
    assert.equal(of.expert?.id, res.json().id);
  });

  it('keeps each centre’s experts to itself', async () => {
    const amal = ((await staff('GET', '/api/experts')).json() as { id: string; name: string }[]).find((x) => x.name.startsWith('Amal'))!;
    const res = await call(p.hedi!, 'GET', `/api/experts/${amal.id}`, undefined, other);
    assert.ok([403, 404].includes(res.statusCode), res.body);
    const list = (await call(p.hedi!, 'GET', '/api/experts', undefined, other)).json() as unknown[];
    assert.equal(list.length, 0);
    const approve = await call(p.hedi!, 'POST', `/api/experts/${amal.id}/approve`, undefined, other);
    assert.ok([403, 404].includes(approve.statusCode));
  });

  it('opens the directory to the selected startups only, once the block is live', async () => {
    const shut = (await call(p.salma!, 'GET', '/api/me/experts')).json() as unknown[];
    assert.equal(shut.length, 0, 'a block not opened shows nothing');

    await repo.updateBlock(blockId, { config: { visibility: 'open', mode: 'all' } });
    const dirs = (await call(p.salma!, 'GET', '/api/me/experts')).json() as { blockId: string; experts: { id: string; name: string }[] }[];
    assert.equal(dirs.length, 1);
    const names = dirs[0]!.experts.map((x) => x.name);
    assert.ok(names.some((n) => n.startsWith('Amal')));
    assert.ok(names.some((n) => n.startsWith('Omar')));
    assert.ok(!names.some((n) => n.startsWith('Yassir')), 'pending experts stay out');
    assert.ok(!JSON.stringify(dirs).includes('@example.test'), 'no contact detail before asking');

    assert.equal(((await call(p.nora!, 'GET', '/api/me/experts')).json() as unknown[]).length, 0, 'a candidate not selected sees nothing');

    const omar = dirs[0]!.experts.find((x) => x.name.startsWith('Omar'))!;
    await repo.updateBlock(blockId, { config: { mode: 'pick', expertIds: [omar.id] } });
    const picked = (await call(p.salma!, 'GET', '/api/me/experts')).json() as { experts: { name: string }[] }[];
    assert.deepEqual(picked[0]!.experts.map((x) => x.name), [omar.name]);
  });

  it('notes who contacted whom, and only reveals what the expert accepted', async () => {
    await repo.updateBlock(blockId, { config: { mode: 'all' } });
    const dirs = (await call(p.salma!, 'GET', '/api/me/experts')).json() as { experts: { id: string; name: string }[] }[];
    const amal = dirs[0]!.experts.find((x) => x.name.startsWith('Amal'))!;

    const res = await call(p.salma!, 'POST', `/api/me/experts/${blockId}/${amal.id}/contact`, {});
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().email, `amal.${mark}@example.test`);
    assert.equal(res.json().phone, '+212600000001');
    await call(p.salma!, 'POST', `/api/me/experts/${blockId}/${amal.id}/contact`, { channel: 'email' });

    await staff('PATCH', `/api/experts/${amal.id}`, { shareContact: false });
    const hidden = (await call(p.salma!, 'POST', `/api/me/experts/${blockId}/${amal.id}/contact`, {})).json();
    assert.equal(hidden.email, '');
    assert.equal(hidden.phone, '');

    const nora = await call(p.nora!, 'POST', `/api/me/experts/${blockId}/${amal.id}/contact`, {});
    assert.equal(nora.statusCode, 404, 'outside the cohort, no way in');

    const log = (await staff('GET', `/api/experts/contacts?blockId=${blockId}`)).json() as { orgId: string; channel: string; expertName: string }[];
    assert.equal(log.length, 3);
    assert.ok(log.every((l) => l.orgId === orgId && l.expertName.startsWith('Amal')));
    assert.deepEqual(log.map((l) => l.channel).sort(), ['email', 'reveal', 'reveal']);
    const row = ((await staff('GET', '/api/experts')).json() as { id: string; contacts: number }[]).find((x) => x.id === amal.id)!;
    assert.equal(row.contacts, 1, 'one startup');
    assert.equal(((await call(p.hedi!, 'GET', '/api/experts/contacts', undefined, other)).json() as unknown[]).length, 0);
  });

  it('lets a startup write to an expert of its directory, once the expert has an account', async () => {
    const dirs = (await call(p.salma!, 'GET', '/api/me/experts')).json() as { experts: { id: string; name: string }[] }[];
    const omar = dirs[0]!.experts.find((x) => x.name.startsWith('Omar'))!;
    const omarRecord = (await all<{ record_id: string }>('select record_id from experts where id = $1', [omar.id]))[0]!.record_id;

    const before = await call(p.salma!, 'POST', '/api/me/messages/conversations', { kind: 'direct', withId: omarRecord });
    assert.equal(before.statusCode, 403, 'no account yet: nobody would read it');

    const account = await createAccount({ email: `omar.${mark}@example.test`, password: 'chosen-by-them', recordId: omarRecord });
    const omarWho = { record: omarRecord, account: account.id, cookie: `${SESSION_COOKIE}=${(await createSession(account.id)).token}` };
    const reach = (await call(p.salma!, 'POST', `/api/me/experts/${blockId}/${omar.id}/contact`, { channel: 'message' })).json();
    assert.equal(reach.canMessage, true);
    const conv = await call(p.salma!, 'POST', '/api/me/messages/conversations', { kind: 'direct', withId: omarRecord });
    assert.equal(conv.statusCode, 201, conv.body);
    const back = await call(omarWho, 'POST', '/api/me/messages/conversations', { kind: 'direct', withId: p.salma!.record });
    assert.equal(back.json().id, conv.json().id, 'the expert answers in the same conversation');

    const stranger = await call(p.nora!, 'POST', '/api/me/messages/conversations', { kind: 'direct', withId: omarRecord });
    assert.equal(stranger.statusCode, 403);
  });
});
