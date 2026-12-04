/**
 * Copier-coller une brique entre éditions du centre, et dupliquer une édition :
 * tout le contenu vient, sauf les dates.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { all, migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import { builderRoutes } from '../src/routes/builder.js';
import { CENTER_HEADER } from '../src/routes/guard.js';
import { programRoutes } from '../src/routes/programs.js';
import { SESSION_COOKIE, createAccount, createSession, setStaffRole } from '../src/services/auth.js';
import { DEFAULT_CENTER, createCenter, inCenter } from '../src/services/centers.js';
import { closeDb, skipWithoutServer } from './helpers.js';

describe('copying a brick, duplicating an edition', { skip: skipWithoutServer }, () => {
  const app = Fastify();
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let staff = '';
  let source = { editionId: '', phaseId: '', formId: '', committeeId: '', selectionId: '' };
  let target = { programId: '', editionId: '', phaseId: '' };
  let elsewhere = '';

  const call = (method: 'GET' | 'POST', url: string, payload?: object, center?: string) =>
    app.inject({ method, url, payload, headers: { cookie: staff, ...(center ? { [CENTER_HEADER]: center } : {}) } });

  before(async () => {
    await migrate();
    await app.register(cookie);
    await app.register(programRoutes);
    await app.register(builderRoutes);
    await app.ready();

    const r = await dir.createRecord({ kind: 'person', name: `Copier ${mark}`, origin: 'manual', centerId: DEFAULT_CENTER });
    const a = await createAccount({ email: `copier.${mark}@example.test`, password: 'chosen-by-them', recordId: r.id });
    await setStaffRole(a.id, 'admin', DEFAULT_CENTER);
    staff = `${SESSION_COOKIE}=${(await createSession(a.id)).token}`;

    const first = await inCenter(DEFAULT_CENTER, () => repo.createProgram({ name: `Builders ${mark}`, edition: { name: 'C1' } }));
    const detail = (await repo.getEditionDetail(first.editions[0]!.id))!;
    const phase = detail.tracks[0]!.phases[0]!;
    await repo.updatePhase(phase.id, { startsOn: '2026-03-01', endsOn: '2026-04-30' });
    const form = await repo.createBlock(phase.id, 'application', 'Application form');
    await repo.updateBlock(form.id, {
      config: {
        intro: 'Tell us about your startup.',
        opensAt: '2026-03-01',
        closesAt: '2026-03-31T18:00',
        fields: [
          { id: 'f1', type: 'short_text', label: 'Startup name', required: true },
          { id: 'f2', type: 'long_text', label: 'What problem do you solve?' },
        ],
      },
    });
    const committee = await repo.createBlock(phase.id, 'committee', 'Jury');
    await all(
      `insert into committee_sessions (id, block_id, name, held_on, windows, minutes_per_startup, location, jury, position)
       values ($1, $2, 'Morning', '2026-04-10', $3::text::jsonb, 20, 'Room A', '[]', 0)`,
      [`ses_${mark}`, committee.id, JSON.stringify([{ startsAt: '09:00', endsAt: '12:00' }])],
    );
    const selection = await repo.createBlock(phase.id, 'selection', 'Shortlist');
    await repo.updateBlock(selection.id, { config: { fromBlockId: committee.id } });
    source = { editionId: detail.id, phaseId: phase.id, formId: form.id, committeeId: committee.id, selectionId: selection.id };

    const second = await inCenter(DEFAULT_CENTER, () => repo.createProgram({ name: `Women ${mark}`, edition: { name: 'C3' } }));
    const secondDetail = (await repo.getEditionDetail(second.editions[0]!.id))!;
    target = { programId: second.id, editionId: secondDetail.id, phaseId: secondDetail.tracks[0]!.phases[0]!.id };

    const tunisia = (await createCenter({ name: `CEED Tunisie ${mark}`, country: 'Tunisia' })).id;
    const foreign = await inCenter(tunisia, () => repo.createProgram({ name: `Tunis ${mark}`, edition: { name: 'C1' } }));
    elsewhere = (await repo.getEditionDetail(foreign.editions[0]!.id))!.tracks[0]!.phases[0]!.id;
  });
  after(async () => {
    await app.close();
    await closeDb();
  });

  it('pastes a form into another programme with its questions, without its dates', async () => {
    const res = await call('POST', `/api/phases/${target.phaseId}/paste`, { blockId: source.formId });
    assert.equal(res.statusCode, 201, res.body);
    const pasted = res.json() as { id: string; name: string; phaseId: string; config: Record<string, unknown> };
    assert.equal(pasted.name, 'Application form');
    assert.equal(pasted.phaseId, target.phaseId);
    assert.equal(pasted.config.intro, 'Tell us about your startup.');
    assert.deepEqual((pasted.config.fields as { label: string }[]).map((f) => f.label), ['Startup name', 'What problem do you solve?']);
    assert.equal(pasted.config.opensAt, null);
    assert.equal(pasted.config.closesAt, null);
    assert.equal(pasted.config.visibility, 'closed', 'a pasted form starts shut');
    const original = (await repo.getBlock(source.formId))!;
    assert.notEqual(pasted.config.publicToken, (original.config as { publicToken: string }).publicToken, 'its own link');
  });

  it('brings a committee’s sittings without their day, and drops links to the other edition', async () => {
    const jury = (await call('POST', `/api/phases/${target.phaseId}/paste`, { blockId: source.committeeId })).json() as { id: string };
    const sittings = await all<{ heldOn: string | null; location: string; minutes: number }>(
      `select held_on::text as "heldOn", location, minutes_per_startup as minutes from committee_sessions where block_id = $1`,
      [jury.id],
    );
    assert.deepEqual([...sittings], [{ heldOn: null, location: 'Room A', minutes: 20 }]);

    const elsewhereCopy = (await call('POST', `/api/phases/${target.phaseId}/paste`, { blockId: source.selectionId })).json() as { config: { fromBlockId: string | null } };
    assert.equal(elsewhereCopy.config.fromBlockId, null, 'no reaching back into the original edition');
    const sameEdition = (await call('POST', `/api/phases/${source.phaseId}/paste`, { blockId: source.selectionId })).json() as { config: { fromBlockId: string | null } };
    assert.equal(sameEdition.config.fromBlockId, source.committeeId, 'inside its own edition the link holds');
  });

  it('pastes at a position and keeps the phase in order', async () => {
    const res = await call('POST', `/api/phases/${target.phaseId}/paste`, { blockId: source.formId, position: 0 });
    const pasted = res.json() as { id: string };
    const rows = await all<{ id: string; position: number }>('select id, position from blocks where phase_id = $1 order by position', [target.phaseId]);
    assert.equal(rows[0]!.id, pasted.id);
    assert.deepEqual(rows.map((r) => r.position), rows.map((_, i) => i));
  });

  it('refuses a paste into another centre', async () => {
    const res = await call('POST', `/api/phases/${elsewhere}/paste`, { blockId: source.formId });
    assert.ok([403, 404].includes(res.statusCode), `got ${res.statusCode}`);
  });

  it('duplicates an edition with its whole workflow and forms, without dates', async () => {
    const res = await call('POST', `/api/programs/${(await repo.getEditionDetail(source.editionId))!.program.id}/editions`, {
      name: 'C2',
      copyFromEditionId: source.editionId,
    });
    assert.equal(res.statusCode, 201, res.body);
    const copy = (await repo.getEditionDetail((res.json() as { id: string }).id))!;
    const phase = copy.tracks[0]!.phases[0]!;
    assert.equal(phase.startsOn, null);
    assert.equal(phase.endsOn, null);
    const form = phase.blocks.find((b) => b.type === 'application')!;
    assert.equal((form.config as { fields: unknown[] }).fields.length, 2);
    assert.equal((form.config as { closesAt: string | null }).closesAt, null);
    const jury = phase.blocks.find((b) => b.type === 'committee')!;
    const selection = phase.blocks.find((b) => b.name === 'Shortlist')!;
    assert.equal((selection.config as { fromBlockId: string }).fromBlockId, jury.id, 'links point at the copies');
    const [sitting] = await all<{ heldOn: string | null }>(`select held_on::text as "heldOn" from committee_sessions where block_id = $1`, [jury.id]);
    assert.equal(sitting!.heldOn, null);
  });

  it('refuses to copy an edition of another centre', async () => {
    const foreign = (await all<{ id: string }>(`select t.edition_id as id from phases p join tracks t on t.id = p.track_id where p.id = $1`, [elsewhere]))[0]!.id;
    const res = await call('POST', `/api/programs/${target.programId}/editions`, { name: 'Stolen', copyFromEditionId: foreign });
    assert.ok([403, 404].includes(res.statusCode), `got ${res.statusCode}`);
  });
});
