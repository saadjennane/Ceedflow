import {
  uploadIdsIn,
  blockStatus,
  brickClosedOn,
  newId,
  candidateSchema,
  editionIsVisible,
  editionTakesInput,
  setOutcomeInput,
  submitApplicationInput,
  contactProblem,
  CONTACT_SAYS,
  contactProblemsIn,
  type DeliverableConfig,
  formPages,
  orderedBlocks,
  profileOf,
  proposedOutcome,
  type ApplicationConfig,
  type Candidate,
  type EditionStatus,
  type EvaluationConfig,
  type SourcingChannel,
  type TrackWithPhases,
  missingRequired,
  shownAnswers, langsOf, pickLang } from '@ceed/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import * as dir from '../db/directory.js';
import { accountOfRecord } from '../services/auth.js';
import { agendaFor } from '../services/agenda.js';
import { journeyOf } from '../services/journey.js';
import { peopleByIds } from '../db/directory.js';
import * as repo from '../db/repo.js';
import { SESSION_COOKIE, accountForToken } from '../services/auth.js';
import { committeeForEvaluation, committeeView } from '../services/committee.js';
import { acknowledge } from '../services/applicationNotices.js';
import { letters } from '../services/mail.js';
import { launchNotice, sendDueNotices, sendTest } from '../services/notices.js';
import { callOfKind, selectionAudiences, selectionNotices, selectionRoster } from '../services/selectionNotices.js';
import {
  appLink,
  deliverableView,
  deliverablesFor,
  rosterFor,
  tellReturned,
} from '../services/deliverables.js';
import { programsFor, tellAdminsOfRequest } from './auth.js';
import { UPLOADS_PER_HOUR, servingHeaders, uploadType } from '../services/uploads.js';
import { isTestRecord } from '../services/testIdentity.js';
import { memberActions } from '../services/memberActions.js';
import { reviewsFor } from '../services/reviews.js';
import { outcomesByCandidate, outcomesOf, scoresByCandidate, setOutcomeByHand } from '../services/scoring.js';
import {
  announceAudience,
  funnelFor,
  intakeFor,
  overrideOutcome,
  populationsFor,
  rosterAt,
  selectionView,
} from '../services/selection.js';
import { HttpError, notFound, parse } from './util.js';
import { writeBackToSheet } from '../services/formSheet.js';
import { workspaceGuard } from './guard.js';
import { centerOfJobUpload } from '../services/recruitment.js';
import { DEFAULT_CENTER, centersOf, centersOfAccount, inCenter, isGlobalAdmin, programOfBlock } from '../services/centers.js';
import { notify, teamOfCenter } from '../services/notifications.js';
import { meetingsFor, prepUploadsOf } from '../services/oneToOne.js';

const scoreInput = z.object({
  candidateId: z.string(),
  evaluatorId: z.string().min(1),
  evaluatorName: z.string().optional(),
  sessionId: z.string().nullable().optional(),
  marks: z.record(z.number()).default({}),
  /** The status named, when the block asks for a verdict rather than marks. */
  verdict: z.string().optional(),
  comment: z.string().optional(),
  submit: z.boolean().optional(),
});

/**
 * Le dossier que cette étape juge, quand elle en juge un.
 *
 * An Evaluation placed after a Deliverables brick exists to say whether the
 * documents hold up — « dossier complet » is a count, « favorable » is a
 * judgement, and the two are different questions. Somebody answering the
 * second one needs the first in front of them: a status given without knowing
 * that three pieces are still missing is a status given about nothing.
 */
async function fileAhead(track: TrackWithPhases, blockId: string) {
  const ordered = orderedBlocks(track);
  const index = ordered.findIndex((b) => b.id === blockId);
  const brick = ordered
    .slice(0, index === -1 ? undefined : index)
    .filter((b) => b.type === 'deliverable')
    .pop();
  if (!brick) return null;
  const view = await deliverableView(brick.id);
  if (!view) return null;
  return {
    from: { blockId: brick.id, name: brick.name },
    byCandidate: new Map(
      view.rows.map((r) => [
        r.candidate.id,
        { complete: r.complete, accepted: r.accepted, required: r.required, rejected: r.rejected },
      ]),
    ),
  };
}

/** Candidates reaching a block, resolved through its track. */
async function intakeForBlock(blockId: string) {
  const context = await repo.blockContext(blockId);
  if (!context) return null;
  const detail = await repo.getEditionDetail(context.editionId);
  const track = detail?.tracks.find((t) => t.id === context.trackId);
  if (!track) return null;
  const candidates = await repo.listCandidates(context.editionId, context.trackId);
  return { context, track, candidates, intake: await intakeFor(track, blockId, candidates) };
}

/**
 * Three layers, from the outside in: the edition decides whether this door
 * exists at all, the block decides whether it is switched on, and its own
 * window decides whether it is open today. A draft edition and an unpublished
 * block give the same answer as a wrong link, because neither is something a
 * stranger should learn about; a closed call says so, and says when.
 */
const formState = (edition: { status: EditionStatus } | null, block: { type: 'application'; config: ApplicationConfig }) => {
  // A brick with nothing in it has no public existence, exactly like a draft
  // edition: the link resolves to nothing rather than to an empty form.
  const status = blockStatus(block);
  if (!edition || !editionIsVisible(edition.status) || status === 'not_configured') return null;
  if (!editionTakesInput(edition.status)) return 'closed' as const;
  return status === 'live' ? ('open' as const) : status === 'scheduled' ? ('not_open' as const) : ('closed' as const);
};

/**
 * La candidature qu'une organisation a déjà envoyée à cet appel, quand on peut
 * encore la changer : le programme le permet, l'appel est ouvert, et la
 * personne tient cette organisation. Sinon, un refus qui dit pourquoi.
 */
async function editableCandidacy(found: NonNullable<Awaited<ReturnType<typeof repo.findPublicForm>>>, recordId: string, orgId: string) {
  const config = found.block.config as ApplicationConfig;
  if (!config.allowEditAfterSubmit) throw new HttpError(403, 'This call does not let you change an application once sent.');
  if (formState(found.edition, { type: 'application', config }) !== 'open') {
    throw new HttpError(403, config.closedMessage || 'This call for applications is closed.');
  }
  if (!orgId || !(await dir.accessOf(recordId, orgId))) throw new HttpError(403, 'You can only change an application of an organisation you belong to.');
  const sent = (await repo.listCandidates(found.editionId)).find((c) => c.orgId === orgId && c.originBlockId === found.block.id);
  if (!sent) throw new HttpError(404, 'This organisation has not applied to this call yet.');
  return sent;
}

export async function funnelRoutes(app: FastifyInstance) {
  // Everything below is the CEED workspace. Public routes name themselves.
  app.addHook('preHandler', workspaceGuard((url) => url.startsWith('/api/public/') || url === '/api/uploads/:id'));

  /* ---------------- candidates ---------------- */

  app.get('/api/editions/:id/candidates', async (req) => {
    const { id } = req.params as { id: string };
    const { trackId } = req.query as { trackId?: string };
    return repo.listCandidates(id, trackId);
  });

  /** One step of the funnel, opened: who stands there and under which word. */
  app.get('/api/blocks/:id/roster', async (req, reply) => {
    const { id } = req.params as { id: string };
    const context = await repo.blockContext(id);
    if (!context) return notFound(reply, 'Block not found.');
    return rosterAt(context.editionId, context.trackId, id);
  });

  app.get('/api/editions/:id/funnel', async (req) => {
    const { id } = req.params as { id: string };
    const { trackId } = req.query as { trackId?: string };
    const detail = await repo.getEditionDetail(id);
    const track = trackId ? detail?.tracks.find((t) => t.id === trackId) : detail?.tracks[0];
    return track ? funnelFor(id, track.id) : [];
  });

  /**
   * How many startups each block holds right now.
   *
   * Read by every work screen to open on the furthest block down the funnel
   * that still has somebody in it — rather than on whichever one happens to
   * be live, which is how you land on an empty page while the work is two
   * steps back.
   */
  app.get('/api/editions/:id/populations', async (req) => {
    const { id } = req.params as { id: string };
    const { trackId } = req.query as { trackId?: string };
    const detail = await repo.getEditionDetail(id);
    const track = trackId ? detail?.tracks.find((t) => t.id === trackId) : detail?.tracks[0];
    return track ? populationsFor(id, track.id) : {};
  });

  app.post('/api/editions/:id/candidates', async (req, reply) => {
    const { id } = req.params as { id: string };
    const input = parse(
      z.object({
        trackId: z.string(),
        /** Either an organisation already in the directory, or a name to add. */
        orgId: z.string().optional(),
        orgName: z.string().optional(),
        /** Who applied on its behalf. A candidacy with nobody on it is unreachable. */
        personId: z.string().optional(),
        /**
         * Which call this came in through. Naming it is what lets the "one
         * application per organisation" rule see a candidacy that was imported
         * rather than typed into the form.
         */
        originBlockId: z.string().optional(),
        source: z.string().optional(),
        answers: z.record(z.unknown()).optional(),
        /**
         * Who filed, and who else is behind the startup. These used to be typed
         * into the form and thrown away by this schema — the three fields were
         * not declared, and zod drops what it does not know.
         *
         * They do not belong in `answers`: a founder and a team are people in
         * the directory, affiliated to the organisation. That is the same place
         * the founder's own team page writes to.
         */
        contact: z
          .object({
            name: z.string().default(''),
            email: z.string().default(''),
            phone: z.string().default(''),
            role: z.string().default('Founder'),
          })
          .optional(),
        team: z
          .array(z.object({ name: z.string().min(1), email: z.string().default(''), role: z.string().default('') }))
          .default([]),
      }),
      req.body,
    );

    // Adding a candidate by hand puts its organisation in the directory too —
    // there is nowhere else for a candidacy to point.
    let orgId = input.orgId;
    if (!orgId) {
      const name = (input.orgName ?? '').trim();
      if (!name) throw new HttpError(422, 'A name is required.', { orgName: 'A name is required.' });
      const found = await dir.findByName('org', name);
      /* Ajoutée à la main pour ce programme : il est celui qui l'a amenée. */
      const programId = (await repo.getEditionDetail(id))?.program.id ?? null;
      orgId = (found ?? (await dir.createRecord({ kind: 'org', name, roles: ['Startup'], origin: 'manual', sourceProgramId: programId }))).id;
    }

    /** The email tells two people apart when they share a name. */
    const personFor = async (name: string, email: string, phone = '', origin: 'manual' | 'team' = 'manual') => {
      const phones = phone.trim() ? [phone.trim()] : [];
      const clean = name.trim();
      if (!clean) return null;
      /* Une adresse donnée tranche : si elle n'est à personne, c'est quelqu'un
         de nouveau — pas l'homonyme qu'on lierait comme administrateur de la
         page. Le nom ne sert que quand aucune adresse n'est donnée. */
      const found = email.trim() ? await dir.findByEmail('person', email) : await dir.findByName('person', clean);
      return (
        found ??
        (await dir.createRecord({
          kind: 'person', name: clean, emails: email.trim() ? [email.trim()] : [], phones, origin,
          sourceProgramId: (await repo.getEditionDetail(id))?.program.id ?? null,
        }))
      );
    };

    let personId = input.personId;
    if (!personId && input.contact?.name.trim()) {
      const person = await personFor(input.contact.name, input.contact.email, input.contact.phone);
      if (person) {
        personId = person.id;
        await dir.linkRecords({ personId: person.id, orgId, role: input.contact.role, access: 'admin' });
      }
    }

    /* Le contact d'une candidature tient la page de son organisation.
       Said here as well as in the branch above, because a caller that already
       knows the person — an import, a candidacy typed in from an existing
       record — went straight past it. A page nobody holds is a page that stays
       behind when its founder is deleted. */
    if (personId) await dir.linkIfNew(personId, orgId);

    for (const mate of input.team) {
      const person = await personFor(mate.name, mate.email, '', 'team');
      if (person) await dir.linkRecords({ personId: person.id, orgId, role: mate.role, access: 'member' });
    }

    reply.code(201);
    return repo.createCandidate({
      trackId: input.trackId,
      orgId,
      personId,
      originBlockId: input.originBlockId,
      answers: input.answers,
      editionId: id,
      source: input.source || 'Added by CEED',
    });
  });

  app.patch('/api/candidates/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    // `answers` is patchable now: a candidacy typed in by hand is rarely right
    // the first time, and correcting it meant deleting and starting over.
    const patch = parse(
      candidateSchema
        .pick({
          source: true, status: true, trackId: true, mentorId: true, cohortStatus: true,
          personId: true, originBlockId: true, answers: true,
        })
        .partial(),
      req.body,
    );
    const updated = await repo.updateCandidate(id, patch);
    // Withdrawing gives back the time, not the seat: the assignment stays so
    // the withdrawal can be undone and so the record still says which sitting
    // they had been put on.
    if (updated && patch.status === 'Withdrawn') await repo.releaseSlots(id);
    return updated ?? notFound(reply, 'Candidate not found.');
  });

  app.delete('/api/candidates/:id', async (req, reply) => {
    await repo.deleteCandidate((req.params as { id: string }).id, req.staff?.email ?? '');
    reply.code(204);
  });

  /**
   * A new public link, which retires the old one immediately. This is what
   * makes a late applicant safe to let in: reopen the call, send the fresh link
   * to that one person, shut it again once they are through — and everybody who
   * kept the address from the first round finds nothing at it.
   */
  app.post('/api/blocks/:id/application/token', async (req, reply) => {
    const { id } = req.params as { id: string };
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'application') return notFound(reply, 'Application block not found.');
    const config = block.config as ApplicationConfig;
    // Minted the same way the block's first token was, so the two are
    // indistinguishable to anything that reads them.
    const fresh = newId('form').replace('form_', '');
    const updated = await repo.updateBlock(id, { config: { ...config, publicToken: fresh } });
    return updated ?? notFound(reply, 'Application block not found.');
  });

  /* ---------------- public application form ---------------- */


  /**
   * Le formulaire tel qu'on le sert, en un seul endroit.
   *
   * Deux lecteurs : le candidat et l'aperçu du builder. Composer deux fois la
   * même page, c'est se donner deux pages qui divergent — et l'aperçu ne vaut
   * que s'il est vrai.
   */
  const formPayload = (
    found: NonNullable<Awaited<ReturnType<typeof repo.findPublicForm>>>,
    config: ApplicationConfig,
    state: 'open' | 'closed' | 'not_open',
  ) => ({
    programName: found.program?.name ?? '',
    editionName: found.edition?.name ?? '',
    colour: found.program?.colour ?? '#2F5BFF',
    blockName: found.block.name,
    intro: config.intro,
    eligibility: config.eligibility,
    channels: found.channels,
    layout: config.layout,
    pages: formPages(config).map(({ page, fields }) => ({ ...page, fields })),
    languages: langsOf(config),
    baseLang: config.baseLang,
    texts: config.texts,
    opensAt: config.opensAt,
    // The date somebody arriving late is shown: the act if there was one, the
    // deadline otherwise. An edition marked completed has neither.
    closesAt: brickClosedOn(config),
    closedMessage: config.closedMessage,
    state,
    /** Une organisation qui a déjà candidaté peut revenir changer ses réponses tant que l'appel est ouvert. */
    editable: config.allowEditAfterSubmit,
  });

  app.get('/api/public/forms/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const found = await repo.findPublicForm(token);
    if (!found) return notFound(reply, 'This form does not exist.');
    const config = found.block.config as ApplicationConfig;
    const state = formState(found.edition, { type: 'application', config });
    if (!state) return notFound(reply, 'This form does not exist.');
    return formPayload(found, config, state === 'closed' ? 'closed' : state === 'not_open' ? 'not_open' : 'open');
  });

  /**
   * Celles de mes organisations qui ont déjà postulé à cet appel.
   *
   * Demandé à l'ouverture du formulaire et non découvert à l'envoi : le refus
   * arrivait après la dernière question, quand tout avait été rempli pour
   * rien. Seulement les miennes — savoir qui d'autre a postulé n'est à
   * personne d'autre que CEED.
   */
  app.get('/api/public/forms/:token/applied', async (req, reply) => {
    const { token } = req.params as { token: string };
    const found = await repo.findPublicForm(token);
    if (!found) return notFound(reply, 'This form does not exist.');
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to apply.');
    const cfg = found.block.config as ApplicationConfig;
    /* Une candidature qu'on peut reprendre compte aussi : on la rouvre au lieu d'en déposer une deuxième. */
    if (!cfg.onePerOrganisation && !cfg.allowEditAfterSubmit) return [];
    const mine = await dir.orgIdsOf(account.recordId);
    return [
      ...new Set(
        (await repo.listCandidates(found.editionId))
          .filter((c) => c.originBlockId === found.block.id && mine.has(c.orgId))
          .map((c) => c.orgId),
      ),
    ];
  });

  /**
   * Ce qu'une de mes organisations a envoyé à cet appel, pour le reprendre —
   * seulement quand le programme le permet et tant que l'appel est ouvert.
   */
  app.get('/api/public/forms/:token/mine/:orgId', async (req, reply) => {
    const { token, orgId } = req.params as { token: string; orgId: string };
    const found = await repo.findPublicForm(token);
    if (!found) return notFound(reply, 'This form does not exist.');
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to apply.');
    const sent = await editableCandidacy(found, account.recordId, orgId);
    return { candidateId: sent.id, answers: sent.answers };
  });

  /**
   * Le décor de cette page, pour la relire avant de l'ouvrir.
   *
   * Le nom du programme, sa couleur et les canaux ne sont pas ce qu'on édite
   * dans ce panneau : ils viennent d'ici. Les questions, elles, restent celles
   * du brouillon — on se relit pendant qu'on écrit. Et la porte est forcée
   * ouverte : un formulaire encore fermé est précisément celui qu'on veut
   * voir.
   */
  app.get('/api/blocks/:id/form-preview', async (req, reply) => {
    const { id } = req.params as { id: string };
    const found = await repo.findFormByBlock(id);
    if (!found) return notFound(reply, 'This form does not exist.');
    return formPayload(found, found.block.config as ApplicationConfig, 'open');
  });

  /** A channel arrives as its id and is stored under its name, so the Startups
   *  table stays readable and attribution still matches either way. */
  const channelLabel = (channels: SourcingChannel[], source: string): string => {
    const trimmed = source.trim();
    if (!trimmed) return '';
    return channels.find((c) => c.id === trimmed)?.label ?? trimmed;
  };

  app.post('/api/public/forms/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    const found = await repo.findPublicForm(token);
    if (!found) return notFound(reply, 'This form does not exist.');
    const config = found.block.config as ApplicationConfig;
    if (formState(found.edition, { type: 'application', config }) !== 'open') {
      throw new HttpError(403, config.closedMessage || 'This call for applications is closed.');
    }

    // Applying is done signed in: the form knows who is filling it, so nothing
    // about the applicant is retyped and a candidacy points at a real record.
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to apply.');
    // A provisional password opens one door, and it is not this one.
    if (account.mustChangePassword) {
      throw new HttpError(403, 'Choose your own password before applying.', { mustChangePassword: 'true' });
    }

    /* L'espace de test et le vrai ne se mêlent pas : un compte de test ne
       candidate qu'à un programme de test, et un vrai compte jamais à l'un d'eux. */
    if ((await repo.inTestProgram({ blockId: found.block.id })) !== (await isTestRecord(account.recordId))) {
      throw new HttpError(
        403,
        (await isTestRecord(account.recordId))
          ? 'A test account applies only to test programmes.'
          : 'This form belongs to a test programme.',
      );
    }

    const input = parse(submitApplicationInput, req.body);
    /* Une organisation qu'on tient, quel que soit son rôle dedans : le compte
       individuel est le seul passage obligé, et l'équipe d'une startup qui
       postule pour elle n'a pas à attendre que l'administrateur s'en charge. */
    if (input.orgId && !(await dir.accessOf(account.recordId, input.orgId))) {
      throw new HttpError(403, 'You can only apply for an organisation you belong to.');
    }

    // A gate holds the form shut until every criterion is ticked; an
    // informative list only has to have been read.
    if (config.eligibility.mode === 'gate') {
      const unticked = config.eligibility.criteria.filter((c) => !input.acknowledged.includes(c.id));
      if (unticked.length) throw new HttpError(422, 'Every eligibility criterion has to be confirmed.');
    }

    /* Une question cachée par sa règle n'est jamais obligatoire, et sa réponse
       — donnée avant d'être cachée — ne part pas. */
    input.answers = shownAnswers(config.fields, input.answers);
    const missing: Record<string, string> = {};
    for (const field of missingRequired(config.fields, input.answers)) missing[`answers.${field.id}`] = 'This answer is required.';
    /* Et ce qui est là mais ne peut servir à rien : une adresse fautive sur une
       candidature, c'est l'accusé de réception qui ne part pas, et personne ne
       s'en aperçoit avant le jour où elle comptait. */
    for (const field of config.fields) {
      const problem = contactProblem(field.type, input.answers[field.id]);
      if (problem) missing[`answers.${field.id}`] = CONTACT_SAYS[problem];
    }
    if (Object.keys(missing).length) throw new HttpError(422, 'Some answers are missing.', missing);

    /* Reprendre ce qu'on a envoyé : les réponses remplacent les anciennes, sur
       la même candidature — pas de deuxième dossier, pas de nouvel accusé. */
    if (input.edit) {
      const sent = await editableCandidacy(found, account.recordId, input.orgId);
      await repo.updateCandidate(sent.id, { answers: input.answers });
      await repo.claimUploads(sent.id, input.answers, account.recordId);
      try {
        const who = await dir.getRecord(account.recordId);
        await writeBackToSheet(sent.orgId, config.fields, input.answers, {
          kind: 'member', id: account.recordId, name: who?.name ?? account.email, sourceLabel: found.block.name,
        });
      } catch (err) {
        req.log.error(err, 'application to sheet');
      }
      return { confirmation: config.confirmation, candidateId: sent.id, pending: false, updated: true };
    }

    /* L'organisation nommée dans le formulaire n'est créée qu'ici, une fois
       tout le reste vérifié : une réponse manquante ne doit pas laisser une
       page vide dans l'annuaire. Une organisation déjà connue est retrouvée,
       et sa candidature éventuelle refusée avant qu'on y rattache qui que ce soit. */
    const known = input.newOrg ? await dir.findByName('org', input.newOrg.name) : null;
    const orgIdBefore = input.orgId || known?.id || '';
    if (config.onePerOrganisation && orgIdBefore) {
      const already = (await repo.listCandidates(found.editionId)).find(
        (c) => c.orgId === orgIdBefore && c.originBlockId === found.block.id,
      );
      if (already) {
        throw new HttpError(422, 'This organisation has already applied to this call.', {
          orgName: 'This organisation has already applied to this call.',
        });
      }
    }
    /* Une organisation déjà connue, que la personne ne tient pas : la
       candidature est déposée pour elle, et la demande de la rejoindre part
       en même temps — l'équipe ou CEED la valide, et d'ici là la personne ne
       voit rien de ce que l'organisation garde pour elle. */
    /* Une organisation qui naît ici naît dans la communauté du centre qui organise ce programme. */
    const [programCenter] = await centersOf('block', found.block.id);
    const fromProgram = await programOfBlock(found.block.id);
    const opened = input.orgId
      ? null
      : await inCenter(programCenter ?? DEFAULT_CENTER, () =>
          dir.openOrganisation(account.recordId, {
            name: input.newOrg!.name,
            website: input.newOrg!.website,
            /* Ouverte en candidatant : ce programme l'a amenée. */
            sourceProgramId: fromProgram,
          }),
        );
    const orgId = input.orgId || opened!.org.id;
    const pending = Boolean(opened?.pending);
    if (pending) await tellAdminsOfRequest(orgId, account.recordId);

    const candidate = await repo.createCandidate({
      editionId: found.editionId,
      trackId: found.trackId,
      originBlockId: found.block.id,
      orgId,
      personId: account.recordId,
      // The form stamps the channel it came through: ?via= on the link, or the
      // question it asks when the link carried nothing.
      source: channelLabel(found.channels, input.source),
      answers: input.answers,
      /* Une langue que le formulaire n'offre pas n'est pas notée : on retombe sur la principale. */
      lang: langsOf(config).length > 1 ? pickLang(config, input.lang) : '',
    });
    // Attachments are uploaded before the form is sent, so they are claimed here.
    await repo.claimUploads(candidate.id, input.answers, account.recordId);
    if (programCenter) {
      await notify({
        recordIds: await teamOfCenter(programCenter),
        kind: 'application_new',
        title: `New application — ${candidate.orgName}`,
        body: found.block.name,
        href: `/editions/${found.editionId}?tab=startups`,
        actorName: candidate.orgName,
        centerId: programCenter,
        dedupeKey: `application:${candidate.id}`,
      });
    }
    /* Les réponses reliées à la fiche la mettent à jour — sauf pour une
       organisation que la personne ne tient pas encore : sa demande de la
       rejoindre attend, et sa candidature ne réécrit pas la page d'un autre. */
    if (!pending) {
      try {
        const who = await dir.getRecord(account.recordId);
        await writeBackToSheet(orgId, config.fields, input.answers, {
          kind: 'member', id: account.recordId, name: who?.name ?? account.email, sourceLabel: found.block.name,
        });
      } catch (err) {
        req.log.error(err, 'application to sheet');
      }
    }
    /* The receipt, and whoever at CEED asked to hear about each one. Both are
       posted rather than sent: post() never throws, so a mail provider having
       a bad minute cannot undo an application somebody just filed. */
    await acknowledge(found.block.id, candidate.id);
    reply.code(201);
    return { confirmation: config.confirmation, candidateId: candidate.id, pending };
  });

  /**
   * An attachment is uploaded before the form is sent, so it exists on its own
   * until submitting claims it. Signing in is required: files are not a place
   * for anonymous writes.
   */
  app.post('/api/public/uploads', async (req, reply) => {
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to attach a file.');

    if ((await repo.uploadsLastHour(account.recordId)) >= UPLOADS_PER_HOUR) {
      throw new HttpError(429, 'Too many files in an hour. Try again a little later.');
    }
    const file = await req.file();
    if (!file) throw new HttpError(422, 'No file received.');
    const mime = uploadType(file.filename, file.mimetype);
    if (!mime) {
      throw new HttpError(422, 'This kind of file is not accepted. Send a PDF, an image, an office document or a video.');
    }
    const bytes = await file.toBuffer();
    if (!bytes.length) throw new HttpError(422, 'That file is empty.');

    reply.code(201);
    return repo.saveUpload({
      filename: file.filename,
      mime,
      bytes,
      fieldId: (file.fields.fieldId as { value?: string } | undefined)?.value ?? '',
      uploadedBy: account.recordId,
    });
  });

  /** CEED dépose le modèle d'une question « fichier ». */
  app.post('/api/templates', async (req, reply) => {
    const file = await req.file();
    if (!file) throw new HttpError(422, 'No file received.');
    const mime = uploadType(file.filename, file.mimetype);
    if (!mime) throw new HttpError(422, 'This kind of file is not accepted. Send a PDF, an image or an office document.');
    const bytes = await file.toBuffer();
    if (!bytes.length) throw new HttpError(422, 'That file is empty.');
    reply.code(201);
    return repo.saveTemplate({ filename: file.filename, mime, bytes, uploadedBy: req.staff?.recordId ?? '' });
  });

  /** Le modèle, pour quiconque voit le formulaire — le public de la candidature compris. */
  app.get('/api/public/templates/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const template = await repo.getTemplate(id);
    if (!template) return notFound(reply, 'Template not found.');
    reply.headers({ ...servingHeaders(template.mime, template.filename), 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(template.filename)}` });
    return reply.send(template.bytes);
  });

  /**
   * Outside the workspace guard because a juror reads these and is not staff.
   * An attachment is somebody's business plan, so it opens for three people and
   * no others: CEED, the organisation it belongs to, and a juror with that
   * candidacy on their own list.
   */
  app.get('/api/uploads/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const account = await accountForToken(req.cookies[SESSION_COOKIE]);
    if (!account) throw new HttpError(401, 'Sign in to open this file.');
    if (account.mustChangePassword) {
      throw new HttpError(403, 'Choose your own password before going further.', { mustChangePassword: 'true' });
    }

    const upload = await repo.getUpload(id);
    if (!upload) return notFound(reply, 'File not found.');

    if (!account.staffRole) {
      const ownOrgs = await dir.orgIdsOf(account.recordId);
      /* Le sien parce que c'est son organisation, ou parce qu'on vient de le
         déposer et qu'il n'est encore attaché à rien. */
      const ownCandidacy = upload.candidateId ? await repo.getCandidate(upload.candidateId) : null;
      const mine =
        Boolean(upload.orgId && ownOrgs.has(upload.orgId)) ||
        (upload.uploadedBy === account.recordId && !upload.candidateId && !upload.orgId) ||
        /* Un fichier qu'on a joint à la candidature de son organisation (une
           préparation, une réponse) : on le rouvre. */
        Boolean(ownCandidacy && ownOrgs.has(ownCandidacy.orgId) && upload.uploadedBy === account.recordId) ||
        /* Ce que la préparation de sa séance montre — y compris ce que
           l'interlocuteur ou CEED y a joint : la startup relit cette version. */
        Boolean(ownCandidacy && ownOrgs.has(ownCandidacy.orgId) && (await prepUploadsOf(ownCandidacy.id)).includes(id));
      /* Exactement ce que leur écran montre, et rien d'autre : la pièce jointe
         d'une candidature de leur liste, ou le logo affiché sur cette fiche. */
      const reviewing =
        !mine &&
        Boolean(upload.candidateId || upload.orgId) &&
        (await reviewsFor(account.recordId)).some((panel) =>
          panel.items.some(
            (item) =>
              (upload.candidateId && item.candidate.id === upload.candidateId) ||
              (item.profile?.logoUploadId && item.profile.logoUploadId === id) ||
              /* L'image d'un produit, que la fiche lue lui montre. Jamais un
                 document : ceux-là restent à l'organisation et à CEED. */
              (!upload.isDocument && item.profile?.products.some((p) => p.imageUploadId === id)) ||
              /* Un document de la fiche que la startup a joint à cette
                 candidature : il est dans les réponses que le juré lit. */
              uploadIdsIn(item.answers.map((a) => a.value)).includes(id),
          ),
        );
      /* Un fichier joint à un compte rendu de One to One : l'interlocuteur qui
         l'a écrit le rouvre. */
      /* Un fichier que l'interlocuteur a lui-même déposé : citer dans son compte
         rendu l'identifiant d'un autre fichier ne l'ouvre pas. */
      /* Et un fichier de la préparation qu'il lit avant la séance, joint par la
         startup : rattaché à la candidature de cette séance, pas un autre. */
      const reporting =
        !mine &&
        !reviewing &&
        (await meetingsFor(account.recordId)).some(
          (m) =>
            (upload.uploadedBy === account.recordId && uploadIdsIn(Object.values(m.report)).includes(id)) ||
            (upload.candidateId === m.candidateId && uploadIdsIn(Object.values(m.prep ?? {})).includes(id)) ||
            /* Une pièce jointe de la candidature, que sa page de séance lui montre. */
            (upload.candidateId === m.candidateId && uploadIdsIn(Object.values(ownCandidacy?.answers ?? {})).includes(id)),
        );
      // The same answer as a missing file: whoever asked has no business
      // knowing that this one exists.
      if (!mine && !reviewing && !reporting) return notFound(reply, 'File not found.');
    } else if ((await centerOfJobUpload(upload.uploadedBy)) !== undefined && !(await isGlobalAdmin(account.id))) {
      /* Le CV d'une candidature à un poste : à l'équipe du centre qui recrute, et à elle seule. */
      const owner = await centerOfJobUpload(upload.uploadedBy);
      const mine = new Set((await centersOfAccount(account.id)).map((c) => c.centerId));
      if (!owner || !mine.has(owner)) return notFound(reply, 'File not found.');
    } else if (upload.candidateId && !(await isGlobalAdmin(account.id))) {
      /* L'équipe : la pièce d'une candidature reste au centre qui organise le
         programme. Les documents de la fiche, eux, sont communs. */
      const mine = new Set((await centersOfAccount(account.id)).map((c) => c.centerId));
      const owners = await centersOf('candidate', upload.candidateId);
      if (owners.length && !owners.some((c) => mine.has(c))) return notFound(reply, 'File not found.');
    }

    reply.headers(servingHeaders(upload.mime, upload.filename));
    return reply.send(upload.bytes);
  });

  /* ---------------- evaluation ---------------- */

  app.get('/api/blocks/:id/evaluation', async (req, reply) => {
    const { id } = req.params as { id: string };
    const found = await intakeForBlock(id);
    if (!found || found.context.block.type !== 'evaluation') return notFound(reply, 'Evaluation block not found.');

    const block = found.context.block;
    const config = block.config as EvaluationConfig;
    const outcomes = outcomesOf(block);
    const grouped = await scoresByCandidate(block);
    const statuses = await outcomesByCandidate(block);
    const file = await fileAhead(found.track, id);

    const row = (candidate: Candidate) => {
      const entry = grouped.get(candidate.id);
      const status = statuses.get(candidate.id);
      return {
        candidate,
        scores: entry?.scores ?? [],
        consensus: entry?.consensus ?? null,
        submitted: entry?.submitted ?? 0,
        outcomeId: status?.outcomeId ?? null,
        proposedOutcomeId: proposedOutcome(entry?.consensus ?? null, outcomes),
        overridden: status?.overridden ?? false,
        file: file?.byCandidate.get(candidate.id) ?? null,
      };
    };

    // An evaluation sitting in a committee's phase scores that committee: its
    // candidates are the ones on each sitting, and each jury scores its own panel.
    const committee = committeeForEvaluation(found.track, id);
    if (committee) {
      const view = await committeeView(committee.id);
      return {
        block,
        criteria: config.criteria,
        method: config.method,
        scale: config.scale,
        markedOutOf: config.markedOutOf,
        voteRule: config.voteRule,
        requireComment: config.requireComment,
        outcomes,
        fileFrom: file?.from ?? null,
        // Whether the sittings were given startups by hand. When they were,
        // the order they come back in is the running order of the day, which
        // is a column the screen can offer; without it, the rows are simply
        // the whole intake and there is no running order to speak of.
        scope: { blockId: committee.id, name: committee.name, assign: Boolean(view?.config.assign) },
        groups: await Promise.all(
          (view?.sessions ?? []).map(async (session) => ({
            sessionId: session.session.id,
            name: session.session.name,
            heldOn: session.session.heldOn,
            evaluators: await peopleByIds(session.session.jury),
            // Without assignment, every panel reviews the whole intake — the
            // plain case of colleagues reading everything.
            rows: (view?.config.assign
              ? session.assignments.map((a) => a.candidate)
              : found.intake.filter((c) => c.status !== 'Withdrawn')
            ).map(row),
          })),
        ),
      };
    }

    /* Personne ne note — ce qui n'est pas la même chose que personne ne décide.
       A committee says who applies a grid. An internal review has no panel and
       never will: CEED reads the file and gives it a word. Returning no rows
       at all left that step with nothing on screen, so the only way to give
       the word was to open each candidacy one by one from another tab. */
    return {
      block,
      criteria: config.criteria,
      method: config.method,
      scale: config.scale,
      markedOutOf: config.markedOutOf,
      voteRule: config.voteRule,
      requireComment: config.requireComment,
      outcomes,
      fileFrom: file?.from ?? null,
      scope: null,
      groups: [
        {
          sessionId: null,
          name: '',
          heldOn: null,
          evaluators: [],
          rows: found.intake.filter((c) => c.status !== 'Withdrawn').map(row),
        },
      ],
    };
  });

  app.post('/api/blocks/:id/outcomes', async (req, reply) => {
    const { id } = req.params as { id: string };
    const block = await repo.getBlock(id);
    if (!block) return notFound(reply, 'Block not found.');
    const input = parse(z.object({ candidateId: z.string(), outcomeId: z.string() }), req.body);
    await setOutcomeByHand(block, input.candidateId, input.outcomeId);
    reply.code(204);
  });

  app.post('/api/blocks/:id/scores', async (req, reply) => {
    const { id } = req.params as { id: string };
    const input = parse(scoreInput, req.body);
    const block = await repo.getBlock(id);
    if (!block) return notFound(reply, 'Block not found.');
    const config = block.config as { requireComment?: boolean };
    if (input.submit && config.requireComment && !input.comment?.trim()) {
      throw new HttpError(422, 'This block asks every evaluator for a comment.', {
        comment: 'Add a comment before submitting.',
      });
    }
    // The evaluator is a person in the directory. The name is written alongside
    // as a snapshot of who scored that day, never as the link itself.
    const [person] = await peopleByIds([input.evaluatorId]);
    if (!person) throw new HttpError(422, 'That evaluator is not in the directory.');
    return repo.upsertScore({ ...input, blockId: id, evaluatorName: person.name });
  });

  /**
   * Clearing one evaluator's sheet on one startup, so it can be filled in
   * again from nothing. Guarded like every other write here: an observer
   * cannot, an editor can — the mistake this undoes is an editor's to make.
   */
  app.delete('/api/blocks/:id/scores/:candidateId/:evaluatorId', async (req, reply) => {
    const { id, candidateId, evaluatorId } = req.params as {
      id: string; candidateId: string; evaluatorId: string;
    };
    if (!(await repo.getBlock(id))) return notFound(reply, 'Block not found.');
    const gone = await repo.deleteScore(id, candidateId, evaluatorId);
    if (!gone) return notFound(reply, 'There is no sheet to clear.');
    reply.code(204);
  });

  /* ---------------- deliverables ---------------- */

  /**
   * The whole matrix: who was asked, what was asked of them, what came back.
   * One shape for both readings the screen offers — by startup and by item —
   * because two endpoints for one table would eventually disagree.
   */
  app.get('/api/blocks/:id/deliverables', async (req, reply) => {
    const { id } = req.params as { id: string };
    return (await deliverableView(id)) ?? notFound(reply, 'Deliverables block not found.');
  });

  /**
   * CEED recording an item on a startup's behalf — a document handed over at a
   * meeting, a figure given on the phone. The same act the founder performs on
   * their own page, so it writes the same row.
   */
  app.post('/api/blocks/:id/deliverables/:candidateId', async (req, reply) => {
    const { id, candidateId } = req.params as { id: string; candidateId: string };
    const input = parse(z.object({ itemId: z.string(), value: z.unknown() }), req.body);
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'deliverable') return notFound(reply, 'Deliverables block not found.');
    const candidate = await repo.getCandidate(candidateId);
    if (!candidate) return notFound(reply, 'Candidacy not found.');
    const item = ((block.config as DeliverableConfig | undefined)?.items ?? []).find((i) => i.id === input.itemId);
    if (!item) return notFound(reply, 'That is not one of the things asked for here.');
    /* Les mêmes règles que pour la startup : une adresse fausse reste refusée, qui que ce soit qui la tape. */
    const wrong = contactProblemsIn(item, input.value);
    if (Object.keys(wrong).length) {
      const [, problem] = Object.entries(wrong)[0]!;
      throw new HttpError(422, CONTACT_SAYS[problem as 'email' | 'phone'], { [input.itemId]: CONTACT_SAYS[problem as 'email' | 'phone'] });
    }
    await repo.saveReturn(id, candidateId, input.itemId, input.value ?? null);
    await repo.claimUploads(candidateId, { [input.itemId]: input.value }, req.staff!.recordId);
    /* Une pièce reliée à la fiche la met à jour, comme quand la startup l'envoie. */
    if (item.fromProfile && input.value !== null && input.value !== undefined) {
      try {
        const who = await dir.getRecord(req.staff!.recordId);
        await writeBackToSheet(candidate.orgId, [item], { [item.id]: input.value }, {
          kind: 'staff', id: req.staff!.recordId, name: who?.name ?? req.staff!.email, sourceLabel: block.name,
        });
      } catch (err) {
        req.log.error(err, 'deliverable to sheet');
      }
    }
    return deliverableView(id);
  });

  /**
   * Reading one thing that was handed in: in order, or to be sent again.
   *
   * A refusal carries its reason, because "send it again" with nothing else
   * attached is how a file goes round twice. Sending something again puts it
   * back to unread, which the saving does on its own — a refusal that survived
   * the answer to it would leave a file refused for a reason already dealt
   * with.
   */
  app.post('/api/blocks/:id/deliverables/:candidateId/review', async (req, reply) => {
    const { id, candidateId } = req.params as { id: string; candidateId: string };
    const input = parse(
      z.object({
        itemId: z.string(),
        state: z.enum(['received', 'accepted', 'rejected']),
        reason: z.string().default(''),
      }),
      req.body,
    );
    if (input.state === 'rejected' && !input.reason.trim()) {
      throw new HttpError(422, 'Say why it has to be sent again.', { reason: 'They need to know what to fix.' });
    }
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'deliverable') return notFound(reply, 'Deliverables block not found.');
    const found = await repo.reviewReturn(id, candidateId, input.itemId, input.state, input.reason.trim());
    if (!found) return notFound(reply, 'There is nothing there to read yet.');
    /* Told at once, not at the next launch: a piece sitting refused that nobody
       mentioned is the worst state this block has — both sides wait, and the
       closing date arrives. post() never throws, so this cannot undo the call. */
    if (input.state === 'rejected') await tellReturned(id, candidateId, input.itemId, input.reason.trim());
    return deliverableView(id);
  });

  /**
   * Where a letter sends a founder.
   *
   * Asked for rather than guessed at: the setup screen shows what `{{lien}}`
   * becomes, and a screen that assembled that URL itself would eventually show
   * one address while the sender used another. Empty is an answer — it means
   * nothing has told this platform its own address, and the screen says so.
   */
  app.get('/api/app-link', async () => ({ link: await appLink() }));

  /** Who a notice would name, and what stands in the way of each. */
  app.get('/api/blocks/:id/deliverables/roster', async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = req.query as { kind?: string; candidateId?: string };
    const kind = (query.kind ?? 'request') as 'request' | 'reminder';
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'deliverable') return notFound(reply, 'Deliverables block not found.');
    return rosterFor(id, kind, query.candidateId);
  });

  /**
   * What has been written to one startup about this block, and what became of
   * it. Read before writing again: "we already told them" and "it reached
   * them" are different answers, and the second is the one that decides.
   */
  app.get('/api/blocks/:id/deliverables/:candidateId/letters', async (req, reply) => {
    const { id, candidateId } = req.params as { id: string; candidateId: string };
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'deliverable') return notFound(reply, 'Deliverables block not found.');
    return letters({ candidateId, blockId: id });
  });

  /**
   * Launching the act. The server resolves who it names — a client-sent list
   * would make the verification theatre.
   */
  app.post('/api/blocks/:id/deliverables/notify', async (req, reply) => {
    const { id } = req.params as { id: string };
    const input = parse(
      z.object({
        kind: z.enum(['request', 'reminder']),
        scheduledFor: z.string().nullable().optional(),
        body: z.string().min(1, 'Write what they are going to read.'),
        /** One startup, named from its own row. */
        candidateId: z.string().optional(),
      }),
      req.body,
    );
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'deliverable') return notFound(reply, 'Deliverables block not found.');

    // A date past the closing day asks for something nobody will be able to
    // send — refused here rather than abandoned silently a fortnight later.
    const closesAt = (block.config as { closesAt?: string | null }).closesAt;
    if (input.scheduledFor && closesAt && input.scheduledFor.slice(0, 10) > closesAt) {
      throw new HttpError(422, `This list closes on ${closesAt} — a notice dated after that asks for nothing.`, {
        scheduledFor: 'After the list closes.',
      });
    }

    await launchNotice(id, {
      kind: input.kind,
      scheduledFor: input.scheduledFor ?? null,
      body: input.body,
      only: input.candidateId,
      by: req.staff ? { id: req.staff.id, name: req.staff.email } : undefined,
    });
    // Immediate means scheduled for now, and the tick is the only sender — so
    // a crash is a retry rather than a half-sent notice nothing picks up.
    if (!input.scheduledFor) await sendDueNotices();
    return deliverableView(id);
  });

  /** Calling one off. Cancelled, never deleted: this product does not erase an act. */
  app.post('/api/blocks/:id/deliverables/notices/:noticeId/cancel', async (req, reply) => {
    const { id, noticeId } = req.params as { id: string; noticeId: string };
    const notice = await repo.getNotice(noticeId);
    if (!notice || notice.blockId !== id) return notFound(reply, 'Notice not found.');
    if (notice.state !== 'planned') throw new HttpError(422, 'That one has already gone out.');
    await repo.settleNotice(noticeId, 'cancelled', 'Called off before it went.');
    return deliverableView(id);
  });

  /* ---------------- selection ---------------- */

  app.get('/api/blocks/:id/selection', async (req, reply) => {
    const { id } = req.params as { id: string };
    return (await selectionView(id)) ?? notFound(reply, 'Selection block not found.');
  });

  /**
   * Who each outcome's letter would name, and what has already been said.
   *
   * One shape per audience, because they are sent one at a time: a waiting
   * list exists because the decision is not closed, and telling a startup it
   * is refused when it may be fished out next week is worse than the leak that
   * sending everybody together would avoid.
   */
  app.get('/api/blocks/:id/selection/audiences', async (req, reply) => {
    const { id } = req.params as { id: string };
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'selection') return notFound(reply, 'Selection block not found.');
    return selectionAudiences(id);
  });

  app.get('/api/blocks/:id/selection/roster', async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = req.query as { kind?: string; candidateId?: string };
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'selection') return notFound(reply, 'Selection block not found.');
    const kind = query.kind ?? '';
    const entries = await Promise.all(
      (await selectionRoster(id, kind, query.candidateId)).map(async (e) => ({
        candidate: { id: e.subjectId, orgName: e.orgName, email: e.email, contactName: e.toName },
        blocked: e.blocked || 'none',
        askedAt: null,
        owes: false,
        owed: '',
        values: await selectionNotices.preview(id, kind, e.subjectId),
      })),
    );
    return { entries, link: await appLink(), closesAt: null, dateLabel: '' };
  });

  /**
   * Telling one audience what was decided of it.
   *
   * One kind at a time, deliberately: sending all three together is what a
   * waiting list exists to avoid.
   */
  /**
   * Une lettre d'essai, à une adresse qu'on choisit.
   *
   * Composed by the server from the same substitutions the preview shows, and
   * changing nothing: no target claimed, nobody recorded as told, no account
   * opened. A test with side effects would be a send under another name.
   */
  app.post('/api/blocks/:id/notices/test', async (req, reply) => {
    const { id } = req.params as { id: string };
    const input = parse(
      z.object({
        kind: z.string().min(1),
        body: z.string().min(1, 'Write what they are going to read.'),
        /** Le gabarit d'objet, pour que l'essai arrive avec le vrai. */
        subject: z.string().default(''),
        subjectId: z.string().min(1),
        to: z.string().email('Enter an address to try it on.'),
      }),
      req.body,
    );
    if (!(await repo.getBlock(id))) return notFound(reply, 'Block not found.');
    return sendTest(id, input);
  });

  app.post('/api/blocks/:id/selection/notify', async (req, reply) => {
    const { id } = req.params as { id: string };
    const input = parse(
      z.object({
        kind: z.string().min(1),
        scheduledFor: z.string().nullable().optional(),
        body: z.string().min(1, 'Write what they are going to read.'),
        candidateId: z.string().optional(),
      }),
      req.body,
    );
    const block = await repo.getBlock(id);
    if (!block || block.type !== 'selection') return notFound(reply, 'Selection block not found.');

    /* Écrire à une audience, c'est l'annoncer. Fait avant de composer les
       lettres, pour qu'aucune ne parte en disant ce que rien n'enregistre. */
    const call = callOfKind(input.kind);
    if (call) await announceAudience(id, call);

    await launchNotice(id, {
      kind: input.kind,
      scheduledFor: input.scheduledFor ?? null,
      body: input.body,
      only: input.candidateId,
      by: req.staff ? { id: req.staff.id, name: req.staff.email } : undefined,
    });
    if (!input.scheduledFor) await sendDueNotices();
    return selectionAudiences(id);
  });


  /** Put startups on the list the funnel did not send: by name, or by status. */
  /**
   * La page d'une startup, telle qu'elle la voit — et rien de plus.
   *
   * Read-only on purpose. What CEED needs is to check that twenty-four
   * founders will read the right thing before they read it; being able to
   * deposit a document in somebody's file to find that out would be a cure
   * worse than the doubt. So this answers with what they would see and offers
   * no way to act on it.
   *
   * It runs the member's own code rather than a second rendering of the same
   * idea: a preview written twice drifts, and one that drifts is worse than
   * none — it is checked, it looks right, and the founder sees something else.
   */
  app.get('/api/candidates/:id/as-member', async (req, reply) => {
    const { id } = req.params as { id: string };
    const candidate = await repo.getCandidate(id);
    if (!candidate) return notFound(reply, 'Candidacy not found.');
    /* Through the person on the candidacy, because that is whose page it is.
       A candidacy with nobody attached has no page to look at — which is
       itself worth seeing before writing to them. */
    const person = candidate.personId ? await dir.getRecord(candidate.personId) : null;
    const account = candidate.personId ? await accountOfRecord(candidate.personId) : null;
    /* La fiche de la startup, pour que CEED voie aussi ce qu'il en manque. */
    const org = candidate.orgId ? await dir.getRecord(candidate.orgId) : null;
    /* Toutes ses candidatures, pas seulement celle par laquelle on est entré :
       la page montre chacun de ses programmes, et chacun doit se lire comme il se lit. */
    const programs = candidate.personId ? await programsFor(candidate.personId) : [];
    const candidacies = new Map<string, Candidate>([[candidate.id, candidate]]);
    for (const p of programs) {
      for (const c of p.mine) {
        if (candidacies.has(c.id)) continue;
        const other = await repo.getCandidate(c.id);
        if (other) candidacies.set(c.id, other);
      }
    }
    const owed: Record<string, Awaited<ReturnType<typeof deliverablesFor>>> = {};
    const agenda: Record<string, Awaited<ReturnType<typeof agendaFor>>> = {};
    const journeys: Record<string, Awaited<ReturnType<typeof journeyOf>>> = {};
    for (const c of candidacies.values()) {
      owed[c.id] = await deliverablesFor(c.editionId, c);
      agenda[c.id] = await agendaFor(c.id);
      journeys[c.id] = await journeyOf(c, { groupDeliverables: true });
    }
    return {
      candidate: { id: candidate.id, orgName: candidate.orgName, contactName: candidate.contactName, email: candidate.email },
      personId: candidate.personId,
      who: person
        ? { name: person.name, email: person.email, account: account?.state ?? null }
        : null,
      programs,
      panels: candidate.personId ? await reviewsFor(candidate.personId) : [],
      owed,
      agenda,
      journeys,
      /* Sa page d'accueil telle qu'il la voit : les mêmes lignes, lues de la même façon. */
      home: candidate.personId ? await memberActions(candidate.personId) : { actions: [], upcoming: [] },
      profile: org ? profileOf(org) : null,
    };
  });

  app.post('/api/blocks/:id/selection/outcome', async (req, reply) => {
    const { id } = req.params as { id: string };
    const input = parse(setOutcomeInput, req.body);
    return (await overrideOutcome(id, input.candidateId, input.outcome)) ?? notFound(reply, 'Selection not found.');
  });
}
