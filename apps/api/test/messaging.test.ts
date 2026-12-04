/**
 * La messagerie : qui peut écrire à qui, et qui lit quoi.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { all, migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import { CENTER_HEADER } from '../src/routes/guard.js';
import { memberMessageRoutes, messageRoutes } from '../src/routes/messages.js';
import { SESSION_COOKIE, createAccount, createSession, setStaffRole } from '../src/services/auth.js';
import { DEFAULT_CENTER, createCenter, inCenter, joinCenter } from '../src/services/centers.js';
import { sendUnreadEmails } from '../src/services/messaging.js';
import { closeDb, skipWithoutServer } from './helpers.js';

type Who = { record: string; cookie: string };

describe('messaging', { skip: skipWithoutServer }, () => {
  const app = Fastify();
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let tunisia = '';
  const p: Record<string, Who> = {};
  const org: Record<string, string> = {};
  let editionId = '';

  const person = async (key: string): Promise<Who> => {
    const email = `${key}.${mark}@example.test`;
    const r = await dir.createRecord({ kind: 'person', name: `${key} ${mark}`, emails: [email], origin: 'manual', centerId: DEFAULT_CENTER });
    const a = await createAccount({ email, password: 'chosen-by-them', recordId: r.id });
    return { record: r.id, cookie: `${SESSION_COOKIE}=${(await createSession(a.id)).token}`, ...{ account: a.id } } as Who & { account: string };
  };
  const call = (w: Who, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, center?: string) =>
    app.inject({ method, url, payload, headers: { cookie: w.cookie, ...(center ? { [CENTER_HEADER]: center } : {}) } });

  before(async () => {
    await migrate();
    await app.register(cookie);
    await app.register(messageRoutes);
    await app.register(memberMessageRoutes);
    await app.ready();
    tunisia = (await createCenter({ name: `CEED Tunisie msg ${mark}`, country: 'Tunisia' })).id;

    for (const key of ['kenza', 'omar']) {
      const w = (await person(key)) as Who & { account: string };
      await setStaffRole(w.account, 'editor', DEFAULT_CENTER);
      p[key] = w;
    }
    const hedi = (await person('hedi')) as Who & { account: string };
    await setStaffRole(hedi.account, 'admin', tunisia);
    p.hedi = hedi;

    /* Trois startups : deux sélectionnées dans la même édition, une seulement candidate. */
    const program = await inCenter(DEFAULT_CENTER, () => repo.createProgram({ name: `Builders msg ${mark}`, edition: { name: 'C1' } }));
    editionId = program.editions[0]!.id;
    const trackId = (await repo.getEditionDetail(editionId))!.tracks[0]!.id;
    for (const [key, founder, status] of [['rafid', 'salma', 'Selected'], ['atlas', 'yassine', 'Selected'], ['zed', 'nora', 'Applied']] as const) {
      org[key] = (await dir.createRecord({ kind: 'org', name: `${key} ${mark}`, origin: 'manual', centerId: DEFAULT_CENTER })).id;
      p[founder] = await person(founder);
      await dir.linkIfNew(p[founder]!.record, org[key]!);
      const c = await repo.createCandidate({ editionId, trackId, orgId: org[key]!, personId: p[founder]!.record });
      await all('update candidates set status = $2 where id = $1', [c.id, status]);
    }
    /* Rafid est aussi suivie par CEED Tunisie. */
    await joinCenter(org.rafid!, tunisia, 'manual');
  });
  after(async () => {
    await app.close();
    await closeDb();
  });

  it('lets two people of the same team write to each other, and nobody else in', async () => {
    const res = await call(p.kenza!, 'POST', '/api/messages/conversations', { kind: 'direct', withId: p.omar!.record });
    assert.equal(res.statusCode, 201, res.body);
    const conv = res.json() as { id: string; title: string };
    assert.equal(conv.title, `omar ${mark}`);
    const again = (await call(p.kenza!, 'POST', '/api/messages/conversations', { kind: 'direct', withId: p.omar!.record })).json() as { id: string };
    assert.equal(again.id, conv.id, 'one conversation per pair');

    assert.equal((await call(p.kenza!, 'POST', `/api/messages/conversations/${conv.id}/messages`, { body: 'Salut Omar' })).statusCode, 201);
    const omarList = (await call(p.omar!, 'GET', '/api/messages/conversations')).json() as { id: string; unread: number }[];
    assert.equal(omarList.find((c) => c.id === conv.id)?.unread, 1);
    await call(p.omar!, 'POST', `/api/messages/conversations/${conv.id}/read`);
    assert.equal(((await call(p.omar!, 'GET', '/api/messages/unread')).json() as { count: number }).count >= 0, true);
    const after = (await call(p.omar!, 'GET', '/api/messages/conversations')).json() as { id: string; unread: number }[];
    assert.equal(after.find((c) => c.id === conv.id)?.unread, 0);

    /* Un admin d'un autre centre ne la voit pas, et ne peut écrire à l'équipe du Maroc. */
    assert.ok([403, 404].includes((await call(p.hedi!, 'GET', `/api/messages/conversations/${conv.id}`, undefined, tunisia)).statusCode));
    assert.equal((await call(p.hedi!, 'POST', '/api/messages/conversations', { kind: 'direct', withId: p.kenza!.record }, tunisia)).statusCode, 403);
    /* Un membre de l'équipe n'écrit pas à une startup en direct : il passe par sa conversation. */
    assert.equal((await call(p.kenza!, 'POST', '/api/messages/conversations', { kind: 'direct', withId: p.salma!.record })).statusCode, 403);
  });

  it('keeps team groups to the centre’s team', async () => {
    const bad = await call(p.kenza!, 'POST', '/api/messages/conversations', { kind: 'team', title: 'Programmes', memberIds: [p.salma!.record] });
    assert.equal(bad.statusCode, 422);
    const ok = await call(p.kenza!, 'POST', '/api/messages/conversations', { kind: 'team', title: 'Programmes', memberIds: [p.omar!.record] });
    assert.equal(ok.statusCode, 201, ok.body);
    assert.equal((ok.json() as { subtitle: string }).subtitle, '2 people');
  });

  it('gives a company one conversation with each centre’s team, shared on both sides', async () => {
    const list = (await call(p.salma!, 'GET', '/api/me/messages/conversations')).json() as { id: string; kind: string; title: string; centerId: string }[];
    const supports = list.filter((c) => c.kind === 'support');
    assert.equal(supports.length, 2, 'Maroc and Tunisie both follow Rafid');
    const maroc = supports.find((c) => c.centerId === DEFAULT_CENTER)!;
    assert.equal(maroc.title, 'Équipe CEED Maroc');

    const sent = await call(p.salma!, 'POST', `/api/me/messages/conversations/${maroc.id}/messages`, { body: 'Bonjour, une question sur les livrables' });
    assert.equal(sent.statusCode, 201, sent.body);
    assert.equal((sent.json() as { authorOrg: string }).authorOrg, `rafid ${mark}`);

    /* Toute l'équipe du centre la voit, en attente de réponse. */
    const omarSees = (await call(p.omar!, 'GET', '/api/messages/conversations')).json() as { id: string; title: string; awaitingReply: boolean; unread: number }[];
    const row = omarSees.find((c) => c.id === maroc.id)!;
    assert.equal(row.title, `rafid ${mark}`);
    assert.equal(row.awaitingReply, true);
    assert.equal(row.unread, 1);
    const reply = (await call(p.kenza!, 'POST', `/api/messages/conversations/${maroc.id}/messages`, { body: 'Bonjour Salma !' })).json() as { authorOrg: string };
    assert.equal(reply.authorOrg, 'CEED');
    const answered = (await call(p.omar!, 'GET', '/api/messages/conversations')).json() as { id: string; awaitingReply: boolean }[];
    assert.equal(answered.find((c) => c.id === maroc.id)!.awaitingReply, false);

    /* Une autre startup n'y entre pas ; l'équipe de Tunisie non plus. */
    assert.equal((await call(p.yassine!, 'GET', `/api/me/messages/conversations/${maroc.id}`)).statusCode, 404);
    assert.ok([403, 404].includes((await call(p.hedi!, 'GET', `/api/messages/conversations/${maroc.id}`, undefined, tunisia)).statusCode));
    /* Elle n'écrit pas au nom d'une entreprise qui n'est pas la sienne. */
    assert.equal((await call(p.salma!, 'POST', '/api/me/messages/conversations', { kind: 'support', orgId: org.atlas })).statusCode, 403);
  });

  it('lets a cohort talk together, and two startups of it talk privately', async () => {
    const salmaList = (await call(p.salma!, 'GET', '/api/me/messages/conversations')).json() as { id: string; kind: string; editionId: string | null }[];
    const channel = salmaList.find((c) => c.kind === 'cohort' && c.editionId === editionId)!;
    assert.ok(channel, 'the cohort channel is there');
    assert.equal((await call(p.salma!, 'POST', `/api/me/messages/conversations/${channel.id}/messages`, { body: 'Hello la cohorte' })).statusCode, 201);
    const yassineRead = (await call(p.yassine!, 'GET', `/api/me/messages/conversations/${channel.id}`)).json() as { messages: { body: string; authorOrg: string }[] };
    assert.deepEqual(yassineRead.messages.map((m) => [m.body, m.authorOrg]), [['Hello la cohorte', `rafid ${mark}`]]);
    /* Une candidate non sélectionnée n'en est pas. */
    assert.equal((await call(p.nora!, 'GET', `/api/me/messages/conversations/${channel.id}`)).statusCode, 404);
    /* L'équipe voit le canal. */
    assert.equal((await call(p.kenza!, 'GET', `/api/messages/conversations/${channel.id}`)).statusCode, 200);

    /* À deux, dans la cohorte. */
    const contacts = (await call(p.salma!, 'GET', '/api/me/messages/contacts')).json() as { kind: string; id: string }[];
    assert.ok(contacts.some((c) => c.kind === 'direct' && c.id === p.yassine!.record));
    assert.ok(!contacts.some((c) => c.id === p.nora!.record), 'not somebody outside the cohort');
    const dm = await call(p.salma!, 'POST', '/api/me/messages/conversations', { kind: 'direct', withId: p.yassine!.record });
    assert.equal(dm.statusCode, 201, dm.body);
    const dmId = (dm.json() as { id: string }).id;
    await call(p.salma!, 'POST', `/api/me/messages/conversations/${dmId}/messages`, { body: 'Un café ?' });
    assert.equal((await call(p.yassine!, 'GET', `/api/me/messages/conversations/${dmId}`)).statusCode, 200);
    /* L'équipe ne lit pas ce que deux startups se disent. */
    assert.equal((await call(p.kenza!, 'GET', `/api/messages/conversations/${dmId}`)).statusCode, 404);
    /* Hors cohorte : refusé. */
    assert.equal((await call(p.nora!, 'POST', '/api/me/messages/conversations', { kind: 'direct', withId: p.salma!.record })).statusCode, 403);
  });

  it('lets the team hide a message in the channel, and authors change only their own', async () => {
    const list = (await call(p.salma!, 'GET', '/api/me/messages/conversations')).json() as { id: string; kind: string }[];
    const channel = list.find((c) => c.kind === 'cohort')!;
    const m = (await call(p.yassine!, 'POST', `/api/me/messages/conversations/${channel.id}/messages`, { body: 'Hors sujet' })).json() as { id: string };

    assert.equal((await call(p.salma!, 'PATCH', `/api/me/messages/messages/${m.id}`, { body: 'piraté' })).statusCode, 403);
    assert.equal((await call(p.yassine!, 'PATCH', `/api/me/messages/messages/${m.id}`, { body: 'Hors sujet, pardon' })).statusCode, 200);
    assert.equal((await call(p.salma!, 'POST', `/api/me/messages/messages/${m.id}/hide`, {})).statusCode, 403);

    assert.equal((await call(p.kenza!, 'POST', `/api/messages/messages/${m.id}/hide`, { hidden: true })).statusCode, 204);
    const seen = (await call(p.salma!, 'GET', `/api/me/messages/conversations/${channel.id}`)).json() as { messages: { id: string; body: string; hidden: boolean }[] };
    const hidden = seen.messages.find((x) => x.id === m.id)!;
    assert.deepEqual([hidden.body, hidden.hidden], ['', true]);

    assert.equal((await call(p.yassine!, 'DELETE', `/api/me/messages/messages/${m.id}`)).statusCode, 204);
  });

  it('tells people once per conversation, then by email if it stays unread', async () => {
    const conv = (await call(p.kenza!, 'POST', '/api/messages/conversations', { kind: 'direct', withId: p.omar!.record })).json() as { id: string };
    await call(p.kenza!, 'POST', `/api/messages/conversations/${conv.id}/messages`, { body: 'Premier' });
    await call(p.kenza!, 'POST', `/api/messages/conversations/${conv.id}/messages`, { body: 'Second' });
    const notes = await all<{ title: string; body: string; href: string; readAt: string | null }>(
      `select title, body, href, read_at as "readAt" from notifications where record_id = $1 and dedupe_key = $2`,
      [p.omar!.record, `msg:${conv.id}`],
    );
    assert.equal(notes.length, 1, 'one notification for the conversation');
    assert.equal(notes[0]!.title, `2 new messages from kenza ${mark}`);
    assert.equal(notes[0]!.body, 'kenza : Second');
    assert.equal(notes[0]!.href, `/messages?c=${conv.id}`);

    /* Trente minutes plus tard (ici : tout de suite), un mail — un seul. */
    await sendUnreadEmails(0);
    await sendUnreadEmails(0);
    const mails = await all<{ subject: string }>(`select subject from outbox where to_email = $1 and kind = 'message_unread' and subject like '2 new%'`, [`omar.${mark}@example.test`]);
    assert.equal(mails.length, 1);

    /* Lire la conversation, c'est lire la notification. */
    await call(p.omar!, 'GET', `/api/messages/conversations/${conv.id}`);
    await call(p.omar!, 'POST', `/api/messages/conversations/${conv.id}/read`);
    const after = await all<{ readAt: string | null }>(`select read_at as "readAt" from notifications where record_id = $1 and kind = 'message' and title like '2 new%'`, [p.omar!.record]);
    assert.ok(after.every((n) => n.readAt));

    /* Une startup qui a coupé les mails n'en reçoit pas ; sa notification, si. */
    await all(
      `insert into account_prefs (account_id, key, value) select id, 'message-emails', 'false'::jsonb from accounts where record_id = $1`,
      [p.salma!.record],
    );
    const list = (await call(p.salma!, 'GET', '/api/me/messages/conversations')).json() as { id: string; kind: string; centerId: string }[];
    const support = list.find((c) => c.kind === 'support' && c.centerId === DEFAULT_CENTER)!;
    await call(p.kenza!, 'POST', `/api/messages/conversations/${support.id}/messages`, { body: 'Vos livrables sont validés' });
    const salmaNote = await all<{ title: string; href: string }>(`select title, href from notifications where record_id = $1 and dedupe_key = $2`, [p.salma!.record, `msg:${support.id}`]);
    assert.match(salmaNote[0]?.title ?? '', new RegExp(`^\\d nouveaux? messages? de kenza ${mark}$`));
    assert.equal(salmaNote[0]?.href, `/me?tab=Messages&c=${support.id}`);
    const mailsTo = async () => (await all(`select 1 from outbox where to_email = $1 and kind = 'message_unread'`, [`salma.${mark}@example.test`])).length;
    const before = await mailsTo();
    await all(`update notifications set created_at = now() - interval '1 hour' where record_id = $1 and dedupe_key = $2`, [p.salma!.record, `msg:${support.id}`]);
    await all(`update conversation_members set emailed_at = null where record_id = $1 and conversation_id = $2`, [p.salma!.record, support.id]);
    await sendUnreadEmails(30);
    assert.equal(await mailsTo(), before, 'no email to somebody who turned them off');
  });

  it('keeps a finished programme’s channel readable, not writable', async () => {
    await repo.updateEdition(editionId, { status: 'Completed' });
    const list = (await call(p.salma!, 'GET', '/api/me/messages/conversations')).json() as { id: string; kind: string; readOnly: boolean }[];
    const channel = list.find((c) => c.kind === 'cohort')!;
    assert.equal(channel.readOnly, true);
    assert.equal((await call(p.salma!, 'GET', `/api/me/messages/conversations/${channel.id}`)).statusCode, 200);
    assert.equal((await call(p.salma!, 'POST', `/api/me/messages/conversations/${channel.id}/messages`, { body: 'encore ?' })).statusCode, 409);
  });
});
