/**
 * Le plan d'action : l'équipe fixe objectifs et actions, la startup propose
 * des besoins et publie ses actualités ; ses actions arrivent dans À faire.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import {
  addAction, addNeed, addNews, addObjective, changeNeed, changeObjective, dropObjective, planOf,
} from '../src/services/actionPlan.js';
import { memberActions } from '../src/services/memberActions.js';
import { changeTask } from '../src/services/tasks.js';
import { closeDb, skipWithoutServer, teammate } from './helpers.js';

describe('a startup’s action plan', { skip: skipWithoutServer }, () => {
  before(migrate);
  after(closeDb);

  const setUp = async () => {
    const mark = `${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
    const program = await repo.createProgram({ name: `Builders ${mark}` });
    const edition = await repo.createEdition(program.id, { name: 'Cohorte 1' });
    const track = (await repo.getEditionDetail(edition.id))!.tracks[0]!;
    const org = await dir.createRecord({ kind: 'org', name: `Atlas ${mark}`, origin: 'manual' });
    const founder = await dir.createRecord({ kind: 'person', name: `Karim ${mark}`, origin: 'manual' });
    await dir.linkRecords({ personId: founder.id, orgId: org.id, access: 'admin' });
    const candidate = await repo.createCandidate({ editionId: edition.id, trackId: track.id, orgId: org.id, personId: founder.id });
    const lead = await teammate();
    return { org, founder, candidate, lead: { id: lead.id, name: 'Meriem' } };
  };

  it('holds objectives with a deadline, and their actions as tasks the startup sees', async () => {
    const { founder, candidate, lead } = await setUp();
    let plan = await planOf(candidate.id);
    assert.deepEqual([plan.objectives.length, plan.needs.length, plan.news.length, plan.updatedAt], [0, 0, 0, null], 'an empty plan');

    plan = await addObjective(candidate.id, { title: 'Signer 3 clients B2B', detail: '', dueOn: '2030-03-31' }, lead);
    const objective = plan.objectives[0]!;
    assert.equal(objective.dueOn, '2030-03-31');
    assert.equal(objective.state, 'open');
    assert.equal(plan.updatedByName, 'Meriem', 'who changed it last');

    plan = await addAction(objective.id, { title: 'Préparer la démo', dueOn: '2030-01-20', who: 'startup' }, lead);
    plan = await addAction(objective.id, { title: 'Présenter deux prospects', dueOn: null, who: 'ceed' }, lead);
    const [demo, intro] = plan.objectives[0]!.actions;
    assert.deepEqual([demo!.who, demo!.done, intro!.who], ['startup', false, 'ceed']);
    await assert.rejects(addAction(objective.id, { title: 'Point mentor', dueOn: null, who: 'mentor' }, lead), /no mentor/);

    /* L'action confiée à la startup est dans À faire, rangée dans son programme ; l'autre non. */
    const home = await memberActions(founder.id);
    const line = home.actions.find((a) => a.id === `task:${demo!.id}`);
    assert.ok(line, 'the startup’s action is on its list');
    assert.equal(line!.editionId, candidate.editionId);
    assert.equal(home.actions.some((a) => a.id === `task:${intro!.id}`), false, 'the team’s action is not');

    await changeTask(demo!.id, { state: 'done' }, null);
    plan = await planOf(candidate.id);
    assert.equal(plan.objectives[0]!.actions.find((a) => a.id === demo!.id)!.done, true, 'ticked off, in the plan too');

    plan = await changeObjective(objective.id, { state: 'reached' }, lead);
    assert.equal(plan.objectives[0]!.state, 'reached');
    assert.ok(plan.objectives[0]!.closedAt);
    plan = await changeObjective(objective.id, { state: 'open' }, lead);
    assert.equal(plan.objectives[0]!.closedAt, null, 'reopened');

    plan = await dropObjective(objective.id, lead);
    assert.equal(plan.objectives.length, 0);
  });

  it('takes the startup’s needs for the team to accept or dismiss, and its news', async () => {
    const { org, founder, candidate, lead } = await setUp();
    let plan = await addNeed(candidate.id, { text: 'Trouver un distributeur à Tanger', area: 'markets' }, 'startup', { id: founder.id, name: 'Karim' });
    const need = plan.needs[0]!;
    assert.deepEqual([need.origin, need.state, need.objectiveId], ['startup', 'proposed', null], 'waiting for the team');

    plan = await addObjective(candidate.id, { title: 'Ouvrir le Nord', detail: '', dueOn: '2030-06-30' }, lead);
    plan = await changeNeed(need.id, { state: 'accepted', objectiveId: plan.objectives[0]!.id }, lead);
    assert.equal(plan.needs[0]!.state, 'accepted');
    assert.equal(plan.needs[0]!.decidedByName, 'Meriem');
    assert.equal(plan.needs[0]!.objectiveId, plan.objectives[0]!.id);

    plan = await addNeed(candidate.id, { text: 'Structurer la comptabilité', area: '' }, 'ceed', lead);
    assert.equal(plan.needs[1]!.state, 'accepted', 'noted by the team: accepted at once');

    await addNews(org.id, { kind: 'client', text: '6e dispensaire signé' }, { id: founder.id, name: 'Karim' });
    plan = await planOf(candidate.id, { recordId: founder.id });
    assert.deepEqual(plan.news.map((n) => [n.kind, n.text, n.mine]), [['client', '6e dispensaire signé', true]]);
    assert.equal((await planOf(candidate.id)).news[0]!.mine, undefined, 'the team reads it, without owning it');
  });
});
