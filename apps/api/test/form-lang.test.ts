/**
 * Un formulaire en plusieurs langues : on le lit dans la sienne, on y répond,
 * et la réponse garde sa langue — les choix, eux, restent ceux d'origine.
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { langsOf, localField, localText, pickLang } from '@ceed/shared';
import { all, migrate } from '../src/db/client.js';
import * as dir from '../src/db/directory.js';
import * as repo from '../src/db/repo.js';
import { CENTER_HEADER } from '../src/routes/guard.js';
import { funnelRoutes } from '../src/routes/funnel.js';
import { translateRoutes } from '../src/routes/translate.js';
import { SESSION_COOKIE, createAccount, createSession, setStaffRole } from '../src/services/auth.js';
import { DEFAULT_CENTER } from '../src/services/centers.js';
import { translateWith } from '../src/services/translate.js';
import { closeDb, skipWithoutServer } from './helpers.js';

describe('form languages, the shared rules', () => {
  const form = { languages: ['en', 'ar'] as const, baseLang: 'fr' as const, texts: { ar: { intro: 'مرحبا' } } };
  it('offers the main language first, and falls back to it', () => {
    assert.deepEqual(langsOf({ languages: ['en', 'ar'], baseLang: 'fr' }), ['fr', 'en', 'ar']);
    assert.equal(pickLang({ languages: ['en'], baseLang: 'fr' }, 'ar'), 'fr');
    assert.equal(pickLang({ languages: ['en'], baseLang: 'fr' }, 'en'), 'en');
    assert.equal(localText({ ...form, languages: [...form.languages] }, 'intro', 'Bonjour', 'ar'), 'مرحبا');
    assert.equal(localText({ ...form, languages: [...form.languages] }, 'intro', 'Bonjour', 'en'), 'Bonjour', 'untranslated: the original');
  });
  it('translates what is shown, never the value that is kept', () => {
    const field = {
      label: 'Secteur',
      help: '',
      options: ['Santé', 'Agriculture'],
      i18n: { en: { label: 'Sector', help: '', options: ['Health', ''] } },
    };
    const en = localField(field, 'en', 'fr');
    assert.equal(en.label, 'Sector');
    assert.deepEqual(en.options, ['Santé', 'Agriculture'], 'values stay in the main language');
    assert.deepEqual(en.optionLabels, ['Health', 'Agriculture'], 'a missing translation shows the original');
    assert.equal(localField(field, 'fr', 'fr').label, 'Secteur');
  });
});

describe('form languages, end to end', { skip: skipWithoutServer }, () => {
  const app = Fastify();
  const mark = `${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  let staffCookie = '';
  let founderCookie = '';
  let founder = '';
  let org = '';
  const token = `tok${mark}`;
  let blockId = '';

  before(async () => {
    await migrate();
    await app.register(cookie);
    await app.register(funnelRoutes);
    await app.register(translateRoutes);
    await app.ready();

    const staffEmail = `kenza.${mark}@example.test`;
    const staff = await dir.createRecord({ kind: 'person', name: `Kenza ${mark}`, emails: [staffEmail], origin: 'manual', centerId: DEFAULT_CENTER });
    const sa = await createAccount({ email: staffEmail, password: 'chosen-by-them', recordId: staff.id });
    await setStaffRole(sa.id, 'editor', DEFAULT_CENTER);
    staffCookie = `${SESSION_COOKIE}=${(await createSession(sa.id)).token}`;

    const email = `salma.${mark}@example.test`;
    const person = await dir.createRecord({ kind: 'person', name: `Salma ${mark}`, emails: [email], origin: 'manual', centerId: DEFAULT_CENTER });
    founder = person.id;
    const fa = await createAccount({ email, password: 'chosen-by-them', recordId: person.id });
    founderCookie = `${SESSION_COOKIE}=${(await createSession(fa.id)).token}`;
    org = (await dir.createRecord({ kind: 'org', name: `Rafid ${mark}`, origin: 'manual', centerId: DEFAULT_CENTER })).id;
    await dir.linkIfNew(person.id, org);

    const program = await repo.createProgram({ name: `Lang ${mark}`, edition: { name: 'C1' } });
    const detail = (await repo.getEditionDetail(program.editions[0]!.id))!;
    await all(`update editions set status = 'Live' where id = $1`, [detail.id]);
    const block = await repo.createBlock(detail.tracks[0]!.phases[0]!.id, 'application', 'Candidature');
    blockId = block.id;
    await repo.updateBlock(block.id, {
      config: {
        publicToken: token,
        visibility: 'open',
        languages: ['ar'],
        baseLang: 'fr',
        texts: { ar: { intro: 'قدّم طلبك' } },
        intro: 'Candidatez',
        fields: [
          {
            id: 'sector',
            type: 'select',
            label: 'Secteur',
            required: true,
            options: ['Santé', 'Agriculture'],
            i18n: { ar: { label: 'القطاع', help: '', options: ['الصحة', 'الزراعة'] } },
          },
        ],
      },
    });
  });
  after(async () => {
    translateWith(null);
    await app.close();
    await closeDb();
  });

  it('hands the form over with its languages and translations', async () => {
    const res = await app.inject({ method: 'GET', url: `/api/public/forms/${token}` });
    assert.equal(res.statusCode, 200, res.body);
    const form = res.json() as { languages: string[]; baseLang: string; texts: Record<string, Record<string, string>>; pages: { fields: { i18n?: Record<string, { label: string }> }[] }[] };
    assert.deepEqual(form.languages, ['fr', 'ar']);
    assert.equal(form.texts.ar?.intro, 'قدّم طلبك');
    assert.equal(form.pages[0]!.fields[0]!.i18n?.ar?.label, 'القطاع');
  });

  it('keeps the language of the answer, and the choice in the main language', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/public/forms/${token}`,
      headers: { cookie: founderCookie },
      payload: { orgId: org, lang: 'ar', answers: { sector: 'Santé' } },
    });
    assert.equal(res.statusCode, 201, res.body);
    const rows = await all<{ lang: string; answers: Record<string, unknown> }>('select lang, answers from candidates where person_id = $1', [founder]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.lang, 'ar');
    assert.equal(rows[0]!.answers.sector, 'Santé');
  });

  it('lets an organisation change what it sent only when the call allows it', async () => {
    const refused = await app.inject({ method: 'GET', url: `/api/public/forms/${token}/mine/${org}`, headers: { cookie: founderCookie } });
    assert.equal(refused.statusCode, 403, refused.body);
    const notAllowed = await app.inject({
      method: 'POST',
      url: `/api/public/forms/${token}`,
      headers: { cookie: founderCookie },
      payload: { orgId: org, edit: true, answers: { sector: 'Agriculture' } },
    });
    assert.equal(notAllowed.statusCode, 403, notAllowed.body);

    const block = (await repo.getBlock(blockId))!;
    await repo.updateBlock(blockId, { config: { ...(block.config as object), allowEditAfterSubmit: true } });
    const form = (await app.inject({ method: 'GET', url: `/api/public/forms/${token}` })).json() as { editable: boolean };
    assert.equal(form.editable, true);
    const applied = (await app.inject({ method: 'GET', url: `/api/public/forms/${token}/applied`, headers: { cookie: founderCookie } })).json() as string[];
    assert.deepEqual(applied, [org], 'the organisation shows as already applied, to be reopened');

    const mine = await app.inject({ method: 'GET', url: `/api/public/forms/${token}/mine/${org}`, headers: { cookie: founderCookie } });
    assert.equal(mine.statusCode, 200, mine.body);
    assert.equal((mine.json() as { answers: Record<string, unknown> }).answers.sector, 'Santé');

    const missing = await app.inject({
      method: 'POST',
      url: `/api/public/forms/${token}`,
      headers: { cookie: founderCookie },
      payload: { orgId: org, edit: true, answers: {} },
    });
    assert.equal(missing.statusCode, 422, 'a change is checked like a first sending');

    const res = await app.inject({
      method: 'POST',
      url: `/api/public/forms/${token}`,
      headers: { cookie: founderCookie },
      payload: { orgId: org, edit: true, answers: { sector: 'Agriculture' } },
    });
    assert.equal(res.statusCode, 200, res.body);
    const rows = await all<{ answers: Record<string, unknown> }>('select answers from candidates where person_id = $1', [founder]);
    assert.equal(rows.length, 1, 'the same application, not a second one');
    assert.equal(rows[0]!.answers.sector, 'Agriculture');
  });

  it('translates a form’s texts for the team', async () => {
    translateWith(async (_from, to, texts) => Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, `${to}:${v}`])));
    const res = await app.inject({
      method: 'POST',
      url: '/api/forms/translate',
      headers: { cookie: staffCookie, [CENTER_HEADER]: DEFAULT_CENTER },
      payload: { from: 'fr', to: ['en', 'ar'], texts: { 'f1.label': 'Secteur', empty: '  ' } },
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json().translations, { en: { 'f1.label': 'en:Secteur' }, ar: { 'f1.label': 'ar:Secteur' } });
    const founderTry = await app.inject({ method: 'POST', url: '/api/forms/translate', headers: { cookie: founderCookie }, payload: { from: 'fr', to: ['en'], texts: { a: 'b' } } });
    assert.equal(founderTry.statusCode, 401, 'the team only');
  });

  it('translates a big form in batches, keeps what came back, and says what is left', async () => {
    const calls: number[] = [];
    let failOnce = true;
    translateWith(async (_from, to, texts) => {
      calls.push(Object.keys(texts).length);
      // Un lot qui échoue deux fois (essai et second essai) : ses textes restent à traduire.
      if (texts['q45'] && failOnce) {
        failOnce = calls.length < 4;
        throw new SyntaxError('Unexpected end of JSON input');
      }
      return Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, `${to}:${v}`]));
    });
    const texts = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`q${i}`, `Question ${i}`]));
    texts.long = 'x'.repeat(12_000); // plus long que l'ancienne limite de 5 000
    const res = await app.inject({
      method: 'POST',
      url: '/api/forms/translate',
      headers: { cookie: staffCookie, [CENTER_HEADER]: DEFAULT_CENTER },
      payload: { from: 'fr', to: ['ar'], texts },
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as { translations: { ar: Record<string, string> }; missing: number; problem?: string };
    assert.ok(calls.every((n) => n <= 30), 'no batch over 30 texts');
    assert.equal(body.translations.ar.q0, 'ar:Question 0');
    assert.equal(body.translations.ar.long, `ar:${'x'.repeat(12_000)}`);
    assert.ok(body.missing > 0 && body.missing <= 30, `the failed batch is left: ${body.missing}`);
    assert.equal(body.translations.ar.q45, undefined);
    assert.match(body.problem ?? '', /cut or malformed/);
  });

  it('says why when nothing could be translated', async () => {
    translateWith(async () => {
      throw new Error('Anthropic answered 404: model not found');
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/forms/translate',
      headers: { cookie: staffCookie, [CENTER_HEADER]: DEFAULT_CENTER },
      payload: { from: 'fr', to: ['en'], texts: { a: 'Bonjour' } },
    });
    assert.equal(res.statusCode, 502, res.body);
    assert.match(res.body, /model not found/);
  });
});
