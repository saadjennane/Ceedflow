/**
 * Les relances : une question ajoutée à un formulaire, ou modifiée, après
 * qu'on y a répondu.
 *
 * Chaque question porte sa date d'ajout (`addedAt`) et de dernière
 * modification (`changedAt`), posées par le serveur. Une réponse envoyée avant
 * n'a pas pu la voir telle qu'elle est : une question ajoutée depuis et restée
 * vide, ou modifiée depuis et pas répondue par un lien de relance après la
 * modification, et affichée pour cette personne — il y a quelque chose à
 * compléter. L'équipe
 * relance d'un bouton ; chacun reçoit un lien personnel qui n'ouvre que ses
 * nouvelles questions, et ce qu'il y écrit s'ajoute à sa réponse — jamais une
 * deuxième.
 *
 * Un seul mécanisme pour six formulaires. Ce qui change d'un formulaire à
 * l'autre — où sont les questions, où sont les réponses, qui reçoit l'email,
 * comment les réponses s'enregistrent — tient dans un adaptateur.
 */
import {
  CONTACT_SAYS,
  changedFieldIdsSince,
  contactProblemsOf,
  fillTemplate,
  firstNameOf,
  followUpFieldIds,
  missingRequired,
  newFieldIdsSince,
  newId,
  prepForm,
  questionStamp,
  reportForm,
  sharedReport,
  shownFieldIds,
  uploadIdsIn,
  type ApplicationConfig,
  type FollowUpKind,
  type FollowUpMark,
  type FollowUpPage,
  type FollowUpSend,
  type FollowUpSummary,
  type FormField,
  type FormLang,
  type OneToOneConfig,
} from '@ceed/shared';
import { randomBytes } from 'node:crypto';
import { all, one } from '../db/client.js';
import * as dir from '../db/directory.js';
import * as repo from '../db/repo.js';
import { HttpError } from '../routes/util.js';
import { centersOf, currentCenter } from './centers.js';
import { expertSettings } from './experts.js';
import { writeBackToSheet } from './formSheet.js';
import { post } from './mail.js';
import { publicOrigin } from './platform.js';
import { getJob, jobUploader } from './recruitment.js';
import { cohortOf, editionSetup, fieldsAt } from './reporting.js';

/** Une réponse déjà envoyée, et de quoi joindre qui l'a envoyée. */
interface Target {
  id: string;
  submittedAt: string | null;
  answers: Record<string, unknown>;
  email: string;
  name: string;
  firstName: string;
  /** La fiche de qui répond — les fichiers déposés par le lien lui reviennent. */
  recordId: string | null;
  /** La candidature dont dépend la réponse : ses fichiers s'y rattachent. */
  candidateId: string | null;
  orgId: string | null;
  blockId: string | null;
  /** Ajouté à la main par l'équipe, sans passer par le formulaire. */
  manual?: boolean;
}

/** Un formulaire et ses réponses. */
interface Form {
  /** Le nom du formulaire, tel que l'email et la page le disent. */
  title: string;
  /** Le programme — ou le centre — au nom duquel on écrit. */
  from: string;
  fields: FormField[];
  targets: Target[];
  /** Ses langues, quand il en a plusieurs. */
  langs?: { languages: FormLang[]; baseLang: FormLang };
}

interface Adapter {
  /** Le formulaire et toutes ses réponses envoyées. `scopeId` a déjà été vérifié pour ce centre. */
  form(scopeId: string): Promise<Form>;
  /** Enregistre les réponses complétées (toutes, anciennes et nouvelles) et ce qui en découle. */
  save(scopeId: string, target: Target, merged: Record<string, unknown>, added: Record<string, unknown>, fields: FormField[], followUpId: string): Promise<void>;
  /** Qui dépose un fichier par le lien. Rien : pas de fichier dans ce formulaire. */
  uploader?(scopeId: string, followUpId: string): string | null;
}

const token = () => randomBytes(18).toString('base64url');
const fuUploader = (followUpId: string) => `fu:${followUpId}`;

/* ------------------------------------------------------------------ */
/* Les six formulaires                                                  */
/* ------------------------------------------------------------------ */

async function blockOf(blockId: string, type: string) {
  const ctx = await repo.blockContext(blockId);
  if (!ctx || ctx.block.type !== type) throw new HttpError(404, 'Block not found.');
  const edition = await repo.getEditionDetail(ctx.editionId);
  return { ...ctx, programme: edition?.program.name ?? ctx.block.name };
}

const candidateTarget = (c: { id: string; orgId: string; personId?: string | null; email: string; contactName: string; contactFirstName?: string }, extra: Partial<Target>): Target => ({
  id: c.id,
  submittedAt: null,
  answers: {},
  email: c.email,
  name: c.contactName,
  firstName: firstNameOf(c.contactName, c.contactFirstName),
  recordId: c.personId ?? null,
  candidateId: c.id,
  orgId: c.orgId,
  blockId: null,
  ...extra,
});

/** Les fichiers déposés par le lien rejoignent la candidature, au nom de qui répond. */
async function attachToCandidacy(target: Target, added: Record<string, unknown>, followUpId: string): Promise<void> {
  const ids = uploadIdsIn(Object.values(added));
  if (!ids.length || !target.candidateId) return;
  await all(
    `update uploads set candidate_id = $1, uploaded_by = coalesce($3, uploaded_by)
      where id = any($2::text[]) and uploaded_by = $4`,
    [target.candidateId, ids, target.recordId, fuUploader(followUpId)],
  );
}

const ADAPTERS: Record<FollowUpKind, Adapter> = {
  application: {
    async form(blockId) {
      const { block, editionId, programme } = await blockOf(blockId, 'application');
      const config = block.config as ApplicationConfig;
      /* Une candidature ajoutée à la main sans formulaire d'origine revient au premier formulaire de l'édition. */
      const first = (await all<{ id: string }>(
        `select b.id from blocks b join phases ph on ph.id = b.phase_id join tracks t on t.id = ph.track_id
          where t.edition_id = $1 and b.type = 'application'
          order by t.position, ph.position, b.position limit 1`,
        [editionId],
      ))[0]?.id;
      const candidates = (await repo.listCandidates(editionId)).filter(
        (c) => c.originBlockId === blockId || (!c.originBlockId && first === blockId),
      );
      /* Envoyée au plus tard quand elle est entrée dans la base : une candidature importée avec sa date d'origine
         ne se voit pas réclamer les questions qui existaient déjà à son arrivée. */
      const arrived = new Map(
        (await all<{ id: string; at: string }>(
          'select id, greatest(submitted_at, created_at)::text as at from candidates where id = any($1::text[])',
          [candidates.map((c) => c.id)],
        )).map((r) => [r.id, r.at]),
      );
      return {
        title: block.name,
        from: programme,
        fields: config.fields,
        langs: config,
        targets: candidates.map((c) =>
          candidateTarget(c, { submittedAt: arrived.get(c.id) ?? c.submittedAt, answers: c.answers ?? {}, blockId, manual: !c.originBlockId }),
        ),
      };
    },
    async save(blockId, target, merged, added, fields, followUpId) {
      await repo.updateCandidate(target.id, { answers: merged });
      await attachToCandidacy(target, added, followUpId);
      if (target.orgId) {
        const who = target.recordId ? await dir.getRecord(target.recordId) : null;
        const block = await repo.getBlock(blockId);
        try {
          await writeBackToSheet(target.orgId, fields, added, {
            kind: 'member', id: target.recordId ?? '', name: who?.name ?? target.name, sourceLabel: block?.name ?? '',
          });
        } catch {
          /* La fiche qui refuse une valeur ne défait pas la réponse. */
        }
      }
    },
    uploader: (_scope, id) => fuUploader(id),
  },

  hr: {
    async form(jobId) {
      /* Le centre du poste lui-même : la page du lien s'ouvre sans session, donc sans centre courant. */
      const centerId = (await one<{ c: string }>('select center_id as c from hr_jobs where id = $1', [jobId]))?.c;
      if (!centerId) throw new HttpError(404, 'This role no longer exists.');
      const job = await getJob(centerId, jobId);
      /* Les candidats ajoutés à la main aussi : on peut leur demander de remplir le formulaire. */
      const rows = await all<{ id: string; firstName: string; lastName: string; email: string; answers: Record<string, unknown>; createdAt: string; source: string }>(
        `select id, first_name as "firstName", last_name as "lastName", email, answers, created_at::text as "createdAt", source
           from hr_applicants where job_id = $1`,
        [jobId],
      );
      return {
        title: job.title,
        from: (await one<{ name: string }>('select name from centers where id = $1', [centerId]))?.name ?? 'CEED',
        fields: job.form.fields,
        langs: job.form,
        targets: rows.map((r) => {
          const name = `${r.firstName} ${r.lastName}`.trim();
          return {
            id: r.id, submittedAt: r.createdAt, answers: r.answers ?? {}, email: r.email, name, firstName: firstNameOf(name, r.firstName),
            recordId: null, candidateId: null, orgId: null, blockId: null, manual: r.source !== 'form',
          };
        }),
      };
    },
    async save(_jobId, target, merged, _added, fields) {
      /* Les libellés d'aujourd'hui, comme à l'envoi : une question retirée plus tard garde le sien. */
      const labels = { ...((target.answers.__labels ?? {}) as object), ...Object.fromEntries(fields.map((f) => [f.id, { label: f.label, type: f.type }])) };
      await all('update hr_applicants set answers = $2::jsonb, updated_at = now() where id = $1', [target.id, { ...merged, __labels: labels }]);
    },
    uploader: (jobId) => jobUploader(jobId),
  },

  expert: {
    async form(centerId) {
      const { form } = await expertSettings(centerId);
      /* Les experts ajoutés à la main aussi, depuis leur ajout : on peut leur demander de remplir le formulaire. */
      const rows = await all<{ id: string; firstName: string; lastName: string; email: string; recordId: string | null; recordName: string | null; recordEmail: string | null; answers: Record<string, unknown>; submittedAt: string; source: string }>(
        `select e.id, e.first_name as "firstName", e.last_name as "lastName", e.email, e.record_id as "recordId",
                r.name as "recordName", r.email as "recordEmail", e.answers,
                coalesce(e.submitted_at, e.created_at)::text as "submittedAt", e.source
           from experts e left join records r on r.id = e.record_id
          where e.center_id = $1 and (e.source <> 'form' or e.submitted_at is not null) and e.status <> 'rejected'`,
        [centerId],
      );
      return {
        title: 'Experts',
        from: (await one<{ name: string }>('select name from centers where id = $1', [centerId]))?.name ?? 'CEED',
        fields: form.fields,
        langs: form,
        targets: rows.map((r) => {
          const name = `${r.firstName} ${r.lastName}`.trim() || r.recordName || '';
          return {
            id: r.id, submittedAt: r.submittedAt, answers: r.answers ?? {}, email: r.email || r.recordEmail || '', name,
            firstName: firstNameOf(name, r.firstName), recordId: r.recordId, candidateId: null, orgId: null, blockId: null,
            manual: r.source !== 'form',
          };
        }),
      };
    },
    async save(_centerId, target, merged) {
      await all('update experts set answers = $2::jsonb, updated_at = now() where id = $1', [target.id, merged]);
    },
    /* Pas de fichier : le formulaire des experts n'en demande pas. */
  },

  prep: {
    async form(blockId) {
      const { block, editionId, programme } = await blockOf(blockId, 'one_to_one');
      const config = block.config as OneToOneConfig;
      const form = prepForm(config);
      const meetings = form
        ? await all<{ id: string; candidateId: string; prep: Record<string, unknown>; submittedAt: string }>(
            `select id, candidate_id as "candidateId", prep, prep_submitted_at::text as "submittedAt"
               from one_to_one_meetings where block_id = $1 and prep_submitted_at is not null and status <> 'cancelled'`,
            [blockId],
          )
        : [];
      const candidates = new Map((await repo.listCandidates(editionId)).map((c) => [c.id, c]));
      return {
        title: `${block.name} — préparation`,
        from: programme,
        fields: (form?.fields ?? []) as FormField[],
        langs: config.prep,
        targets: meetings.flatMap((m) => {
          const c = candidates.get(m.candidateId);
          return c ? [{ ...candidateTarget(c, { submittedAt: m.submittedAt, answers: m.prep ?? {}, blockId }), id: m.id }] : [];
        }),
      };
    },
    async save(_blockId, target, merged, added, _fields, followUpId) {
      await all('update one_to_one_meetings set prep = $2::jsonb where id = $1', [target.id, merged]);
      await attachToCandidacy(target, added, followUpId);
    },
    uploader: (_scope, id) => fuUploader(id),
  },

  report: {
    async form(blockId) {
      const { block, programme } = await blockOf(blockId, 'one_to_one');
      const config = block.config as OneToOneConfig;
      /* Un seul document pour les deux : la relance de la préparation le couvre. */
      if (sharedReport(config)) return { title: block.name, from: programme, fields: [], targets: [] };
      const meetings = await all<{ id: string; candidateId: string; orgName: string; personId: string; report: Record<string, unknown>; submittedAt: string }>(
        `select m.id, m.candidate_id as "candidateId", coalesce(o.name, '') as "orgName",
                m.person_id as "personId", m.report, m.report_submitted_at::text as "submittedAt"
           from one_to_one_meetings m
           join candidates c on c.id = m.candidate_id
           left join records o on o.id = c.org_id
          where m.block_id = $1 and m.report_submitted_at is not null and m.status <> 'cancelled'`,
        [blockId],
      );
      const targets: Target[] = [];
      for (const m of meetings) {
        const person = await dir.getRecord(m.personId);
        targets.push({
          id: m.id, submittedAt: m.submittedAt, answers: m.report ?? {}, email: person?.email ?? '', name: person?.name ?? '',
          firstName: person ? firstNameOf(person.name, person.firstName) : '', recordId: person?.id ?? null,
          candidateId: m.candidateId, orgId: null, blockId,
        });
      }
      return { title: `${block.name} — compte rendu`, from: programme, fields: reportForm(config).fields as FormField[], targets };
    },
    async save(_blockId, target, merged, added, _fields, followUpId) {
      await all('update one_to_one_meetings set report = $2::jsonb where id = $1', [target.id, merged]);
      await attachToCandidacy(target, added, followUpId);
    },
    uploader: (_scope, id) => fuUploader(id),
  },

  kpi: {
    /* `scopeId` : « édition:moment ». La réponse : « moment:candidature ». */
    async form(scopeId) {
      const [editionId = '', momentId = ''] = scopeId.split(':');
      const detail = await repo.getEditionDetail(editionId);
      const moment = (await editionSetup(editionId)).moments.find((m) => m.id === momentId);
      if (!detail || !moment) throw new HttpError(404, 'Moment not found.');
      const cohort = new Map((await cohortOf(editionId)).map((c) => [c.id, c]));
      const rows = await all<{ candidateId: string; answers: Record<string, unknown>; submittedAt: string }>(
        `select candidate_id as "candidateId", answers, submitted_at::text as "submittedAt"
           from kpi_responses where moment_id = $1 and edition_id = $2 and submitted_at is not null`,
        [momentId, editionId],
      );
      return {
        title: `Indicateurs — ${moment.name}`,
        from: detail.program.name,
        fields: await fieldsAt(editionId, detail.program.id, moment),
        targets: rows.flatMap((r) => {
          const c = cohort.get(r.candidateId);
          return c ? [{ ...candidateTarget(c, { submittedAt: r.submittedAt, answers: r.answers ?? {} }), id: `${momentId}:${c.id}` }] : [];
        }),
      };
    },
    async save(scopeId, target, merged, added, fields, followUpId) {
      const [, momentId = ''] = scopeId.split(':');
      await all('update kpi_responses set answers = $3::text::jsonb, updated_at = now() where moment_id = $1 and candidate_id = $2', [
        momentId, target.candidateId, JSON.stringify(merged),
      ]);
      await attachToCandidacy(target, added, followUpId);
      if (target.orgId) {
        const who = target.recordId ? await dir.getRecord(target.recordId) : null;
        try {
          await writeBackToSheet(target.orgId, fields, added, { kind: 'member', id: target.recordId ?? '', name: who?.name ?? target.name, sourceLabel: 'Reporting' });
        } catch {
          /* La fiche qui refuse une valeur ne défait pas la mesure. */
        }
      }
    },
    uploader: (_scope, id) => fuUploader(id),
  },
};

/* ------------------------------------------------------------------ */
/* Côté équipe : qui a quelque chose à compléter, et la relance          */
/* ------------------------------------------------------------------ */

interface Sent {
  targetId: string;
  sentAt: string;
  completedAt: string | null;
}

/** La dernière relance de chaque réponse. */
async function lastSent(kind: FollowUpKind, scopeId: string): Promise<Map<string, Sent>> {
  const rows = await all<Sent>(
    `select distinct on (target_id) target_id as "targetId", sent_at::text as "sentAt", completed_at::text as "completedAt"
       from follow_ups where kind = $1 and scope_id = $2 order by target_id, sent_at desc`,
    [kind, scopeId],
  );
  return new Map(rows.map((r) => [r.targetId, r]));
}

/**
 * Quand chaque réponse a répondu à chaque question par un lien de relance —
 * la plus récente, toutes relances confondues.
 */
async function answeredOf(kind: FollowUpKind, scopeId: string, targetId?: string): Promise<Map<string, Record<string, string>>> {
  const rows = await all<{ targetId: string; answered: Record<string, string> | string | null }>(
    `select target_id as "targetId", answered from follow_ups
      where kind = $1 and scope_id = $2 and ($3::text is null or target_id = $3) and answered <> '{}'::jsonb`,
    [kind, scopeId, targetId ?? null],
  );
  const out = new Map<string, Record<string, string>>();
  for (const r of rows) {
    const got = (typeof r.answered === 'string' ? JSON.parse(r.answered) : r.answered ?? {}) as Record<string, string>;
    const acc = out.get(r.targetId) ?? {};
    for (const [id, at] of Object.entries(got)) if (!acc[id] || Date.parse(at) > Date.parse(acc[id])) acc[id] = at;
    out.set(r.targetId, acc);
  }
  return out;
}

/**
 * Les questions que l'équipe a reposées à la main, réponse par réponse, et pas
 * encore répondues par un lien depuis.
 */
async function askedOf(kind: FollowUpKind, scopeId: string, answered: Map<string, Record<string, string>>, targetId?: string): Promise<Map<string, string[]>> {
  const rows = await all<{ targetId: string; asked: string[] | string; sentAt: string }>(
    `select target_id as "targetId", asked, sent_at::text as "sentAt" from follow_ups
      where kind = $1 and scope_id = $2 and ($3::text is null or target_id = $3) and asked is not null`,
    [kind, scopeId, targetId ?? null],
  );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const ids = (typeof r.asked === 'string' ? JSON.parse(r.asked) : r.asked) as string[];
    const done = answered.get(r.targetId) ?? {};
    const open = ids.filter((id) => !(done[id] && Date.parse(done[id]) >= Date.parse(r.sentAt)));
    if (open.length) out.set(r.targetId, [...new Set([...(out.get(r.targetId) ?? []), ...open])]);
  }
  return out;
}

/** Ce qu'il faut pour dire, de chaque réponse, ce qu'elle a à compléter. */
async function stateOf(kind: FollowUpKind, scopeId: string, targetId?: string) {
  const answered = await answeredOf(kind, scopeId, targetId);
  const asked = await askedOf(kind, scopeId, answered, targetId);
  return { answered, asked };
}

/**
 * L'état d'une réponse. Une relance ne vaut que pour les questions qu'elle a
 * pu demander : une question ajoutée ou modifiée après elle remet « à compléter ».
 */
function markOf(fields: FormField[], target: Target, sent: Sent | undefined, answered: Record<string, string> = {}, asked: string[] = []): FollowUpMark | null {
  const pending = followUpFieldIds(fields, target.answers, target.submittedAt, answered, asked);
  const newest = Math.max(0, ...pending.map((id) => questionStamp(fields.find((f) => f.id === id))));
  const counts = sent && Date.parse(sent.sentAt) >= newest ? sent : undefined;
  if (!pending.length && !counts) return null;
  return {
    pending: pending.length,
    sentAt: counts?.sentAt ?? null,
    completedAt: pending.length ? null : (counts?.completedAt ?? null),
  };
}

/** Une relance que la startup a reçue et pas encore complétée. */
export interface FollowUpOwed {
  kind: 'application' | 'prep' | 'kpi';
  /** Le formulaire : la candidature, la préparation d'une séance, les indicateurs d'un moment. */
  title: string;
  /** Les questions encore à remplir. */
  pending: number;
  /** Toutes déjà répondues une fois : à mettre à jour plutôt qu'à remplir. */
  update: boolean;
  /** Le lien reçu par email. */
  href: string;
  sentAt: string;
}

/**
 * Les relances encore ouvertes d'une candidature — sa candidature, les
 * préparations de ses séances, ses indicateurs : la dernière de chaque
 * réponse, tant qu'elle a des questions à remplir. Une question ajoutée après
 * la relance n'y est pas : le lien reçu ne l'ouvrirait pas, l'équipe relancera.
 */
export async function followUpsOwed(candidateId: string, meetingIds: string[]): Promise<FollowUpOwed[]> {
  const rows = await all<{ kind: FollowUpOwed['kind']; scopeId: string; targetId: string; token: string; sentAt: string }>(
    `select distinct on (kind, scope_id, target_id) kind, scope_id as "scopeId", target_id as "targetId", token, sent_at::text as "sentAt"
       from follow_ups
      where (kind in ('application', 'prep') and target_id = any($1::text[]))
         or (kind = 'kpi' and target_id like '%:' || $2)
      order by kind, scope_id, target_id, sent_at desc`,
    [[candidateId, ...meetingIds], candidateId],
  );
  const out: FollowUpOwed[] = [];
  for (const r of rows) {
    let form: Awaited<ReturnType<Adapter['form']>>;
    try {
      form = await ADAPTERS[r.kind].form(r.scopeId);
    } catch {
      continue; /* Le formulaire n'existe plus : rien à demander. */
    }
    const target = form.targets.find((t) => t.id === r.targetId);
    if (!target) continue;
    const { answered, asked } = await stateOf(r.kind, r.scopeId, r.targetId);
    const mark = markOf(form.fields, target, { targetId: r.targetId, sentAt: r.sentAt, completedAt: null }, answered.get(r.targetId), asked.get(r.targetId));
    if (!mark?.pending || !mark.sentAt) continue;
    const pending = followUpFieldIds(form.fields, target.answers, target.submittedAt, answered.get(r.targetId), asked.get(r.targetId));
    const changed = new Set(changedFieldIdsSince(form.fields, target.answers, target.submittedAt, answered.get(r.targetId), asked.get(r.targetId)));
    out.push({
      kind: r.kind,
      title: form.title,
      pending: mark.pending,
      update: pending.every((id) => changed.has(id)),
      href: `/follow-up/${r.token}`,
      sentAt: r.sentAt,
    });
  }
  return out;
}

export async function followUpSummary(kind: FollowUpKind, scopeId: string): Promise<FollowUpSummary> {
  const form = await ADAPTERS[kind].form(scopeId);
  const sent = await lastSent(kind, scopeId);
  const { answered, asked } = await stateOf(kind, scopeId);
  const marks: Record<string, FollowUpMark> = {};
  const suggested = new Set<string>();
  for (const t of form.targets) {
    const mark = markOf(form.fields, t, sent.get(t.id), answered.get(t.id), asked.get(t.id));
    if (mark) marks[t.id] = mark;
    for (const id of followUpFieldIds(form.fields, t.answers, t.submittedAt, answered.get(t.id))) suggested.add(id);
  }
  const due = Object.values(marks).filter((m) => m.pending > 0);
  return {
    marks,
    due: due.length,
    reachable: form.targets.filter((t) => marks[t.id]?.pending && t.email.trim()).length,
    people: form.targets
      .filter((t) => t.submittedAt)
      .map((t) => ({
        id: t.id, name: t.name || t.email, reachable: Boolean(t.email.trim()), pending: marks[t.id]?.pending ?? 0, manual: Boolean(t.manual),
        pendingIds: marks[t.id]?.pending ? followUpFieldIds(form.fields, t.answers, t.submittedAt, answered.get(t.id), asked.get(t.id) ?? []) : [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    questions: form.fields.filter((f) => f.type !== 'consent' || f.required).map((f) => ({ id: f.id, label: f.label })),
    suggested: form.fields.filter((f) => suggested.has(f.id)).map((f) => f.id),
  };
}

export const FOLLOW_UP_SUBJECT = '{{programme}} — {{nombre}}';
export const FOLLOW_UP_BODY = `Bonjour {{prenom}},

{{nombre}} dans « {{formulaire}} » :
{{lien}}

Le reste de votre réponse est déjà enregistré. Merci !`;

/**
 * Relance : ceux qui ont quelque chose à compléter (y compris ceux déjà
 * relancés qui n'ont pas répondu), tout le monde, ou des noms choisis. Les
 * questions cochées sont reposées en plus de celles qui sont nouvelles ou
 * modifiées pour chacun ; quelqu'un à qui rien ne serait demandé ne reçoit rien.
 */
/** Qui recevra quoi : la même règle pour l'aperçu de l'email et pour l'envoi. */
async function planFollowUps(kind: FollowUpKind, scopeId: string, choice: Partial<FollowUpSend>) {
  const form = await ADAPTERS[kind].form(scopeId);
  const { answered, asked } = await stateOf(kind, scopeId);
  const who = choice.who ?? 'pending';
  const picked = new Set(choice.ids ?? []);
  /* Les questions reposées : seulement celles du formulaire. */
  const again = form.fields.filter((f) => (choice.questions ?? []).includes(f.id)).map((f) => f.id);
  const letters: { target: Target; pending: string[]; nombre: string }[] = [];
  let skipped = 0;
  let nothing = 0;
  for (const t of form.targets) {
    if (!t.submittedAt) continue;
    if (who === 'some' && !picked.has(t.id)) continue;
    const before = asked.get(t.id) ?? [];
    const pending = followUpFieldIds(form.fields, t.answers, t.submittedAt, answered.get(t.id), [...before, ...again]);
    if (!pending.length) {
      if (who !== 'pending') nothing += 1;
      continue;
    }
    if (!t.email.trim()) {
      skipped += 1;
      continue;
    }
    const nombre = whatChanged(pending, new Set(changedFieldIdsSince(form.fields, t.answers, t.submittedAt, answered.get(t.id), [...before, ...again])));
    letters.push({ target: t, pending, nombre });
  }
  return { form, again, letters, skipped, nothing };
}

/** L'email tel qu'il partira, pour le premier destinataire — et combien le recevront. */
export async function previewFollowUp(
  kind: FollowUpKind,
  scopeId: string,
  choice: Partial<FollowUpSend> = {},
): Promise<{ count: number; to: string | null; subject: string; body: string }> {
  const { form, letters } = await planFollowUps(kind, scopeId, choice);
  const first = letters[0];
  const values = {
    prenom: first ? first.target.firstName || first.target.name : '{{prenom}}',
    programme: form.from,
    formulaire: form.title,
    nombre: first?.nombre ?? '{{nombre}}',
    lien: `${await publicOrigin()}/follow-up/…`,
  };
  return {
    count: letters.length,
    to: first ? first.target.name || first.target.email : null,
    subject: fillTemplate(FOLLOW_UP_SUBJECT, values),
    body: fillTemplate(FOLLOW_UP_BODY, values),
  };
}

export async function sendFollowUps(
  kind: FollowUpKind,
  scopeId: string,
  byName: string,
  choice: Partial<FollowUpSend> = {},
): Promise<{ sent: number; skipped: number; nothing: number }> {
  const { form, again, letters, skipped, nothing } = await planFollowUps(kind, scopeId, choice);
  const origin = await publicOrigin();
  let sent = 0;
  for (const { target: t, nombre } of letters) {
    const to = t.email.trim();
    const id = newId('fu', 12);
    const key = token();
    await all(
      `insert into follow_ups (id, kind, scope_id, target_id, token, to_email, to_name, sent_by_name, asked) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::text::jsonb)`,
      [id, kind, scopeId, t.id, key, to, t.name, byName, again.length ? JSON.stringify(again) : null],
    );
    const values = {
      prenom: t.firstName || t.name,
      programme: form.from,
      formulaire: form.title,
      nombre,
      lien: `${origin}/follow-up/${key}`,
    };
    await post({
      kind: 'follow_up',
      to,
      toName: t.name,
      subject: fillTemplate(FOLLOW_UP_SUBJECT, values),
      body: fillTemplate(FOLLOW_UP_BODY, values),
      recordId: t.recordId,
      blockId: t.blockId,
      candidateId: t.candidateId,
    });
    sent += 1;
  }
  return { sent, skipped, nothing };
}

/** « 1 nouvelle question », « 3 nouvelles questions », « 2 questions à mettre à jour ». */
function whatChanged(pending: string[], changed: Set<string>): string {
  const n = pending.length;
  if (!pending.some((id) => changed.has(id))) return n === 1 ? '1 nouvelle question' : `${n} nouvelles questions`;
  return n === 1 ? '1 question à mettre à jour' : `${n} questions à mettre à jour`;
}

/** Le centre d'une portée de relance, pour qu'une équipe n'agisse que chez elle. */
export async function assertScopeHere(kind: FollowUpKind, scopeId: string): Promise<void> {
  const here = currentCenter();
  let owners: string[] = [];
  if (kind === 'application' || kind === 'prep' || kind === 'report') owners = await centersOf('block', scopeId);
  else if (kind === 'kpi') owners = await centersOf('edition', scopeId.split(':')[0] ?? '');
  else if (kind === 'hr') owners = (await one('select 1 from hr_jobs where id = $1 and center_id = $2', [scopeId, here])) ? [here] : [];
  else owners = scopeId === here ? [here] : [];
  if (!owners.includes(here)) throw new HttpError(404, 'Not found in this centre.');
}

/* ------------------------------------------------------------------ */
/* Côté personne relancée : la page du lien                             */
/* ------------------------------------------------------------------ */

interface Row {
  id: string;
  kind: FollowUpKind;
  scopeId: string;
  targetId: string;
}

async function rowOf(key: string): Promise<Row> {
  const row = await one<Row>(
    `select id, kind, scope_id as "scopeId", target_id as "targetId" from follow_ups where token = $1`,
    [key],
  );
  if (!row) throw new HttpError(404, 'This link does not lead anywhere.');
  return row;
}

async function resolve(key: string) {
  const row = await rowOf(key);
  const form = await ADAPTERS[row.kind].form(row.scopeId);
  const target = form.targets.find((t) => t.id === row.targetId);
  if (!target) throw new HttpError(404, 'This answer no longer exists.');
  const state = await stateOf(row.kind, row.scopeId, row.targetId);
  return { row, form, target, answered: state.answered.get(row.targetId) ?? {}, asked: state.asked.get(row.targetId) ?? [] };
}

/** Ce que la page montre : les questions nouvelles ou modifiées de cette réponse, et seulement elles. */
export async function followUpPage(key: string): Promise<FollowUpPage> {
  const { row, form, target, answered, asked } = await resolve(key);
  const fresh = new Set(newFieldIdsSince(form.fields, target.answers, target.submittedAt, answered, asked));
  const changed = changedFieldIdsSince(form.fields, target.answers, target.submittedAt, answered, asked);
  /* Pour les règles « affichée seulement si » : les réponses dont dépend une nouvelle question, rien de plus.
     Une question modifiée reprend la réponse déjà donnée : on la confirme ou on la change. */
  const parents = new Set(form.fields.filter((f) => fresh.has(f.id) && f.showIf).map((f) => f.showIf!.fieldId));
  const context = Object.fromEntries(Object.entries(target.answers).filter(([k]) => (parents.has(k) && !fresh.has(k)) || changed.includes(k)));
  const done = await one<{ at: string | null }>('select completed_at::text as at from follow_ups where id = $1', [row.id]);
  return {
    title: form.title,
    from: form.from,
    name: target.firstName || target.name,
    fields: form.fields.filter((f) => fresh.has(f.id) || parents.has(f.id)),
    newIds: [...fresh],
    changedIds: changed,
    answers: context,
    completedAt: fresh.size ? null : (done?.at ?? new Date().toISOString()),
    files: Boolean(ADAPTERS[row.kind].uploader),
    languages: form.langs?.languages ?? [],
    baseLang: form.langs?.baseLang ?? 'fr',
  };
}

/** Les réponses aux questions nouvelles ou modifiées : vérifiées comme à l'envoi, ajoutées à la réponse existante. */
export async function completeFollowUp(key: string, answers: Record<string, unknown>): Promise<{ done: boolean }> {
  const { row, form, target, answered, asked } = await resolve(key);
  const fresh = new Set(newFieldIdsSince(form.fields, target.answers, target.submittedAt, answered, asked));
  if (!fresh.size) return { done: true };
  const merged = { ...target.answers };
  for (const [k, v] of Object.entries(answers)) if (fresh.has(k)) merged[k] = v;
  /* Une question que sa règle cache ne part pas — et ne retire pas la réponse déjà donnée. */
  const shown = shownFieldIds(form.fields, merged);
  for (const k of fresh) {
    if (shown.has(k)) continue;
    if (k in target.answers) merged[k] = target.answers[k];
    else delete merged[k];
  }
  const questions = form.fields.filter((f) => fresh.has(f.id));
  const problems: Record<string, string> = {};
  for (const f of missingRequired(form.fields, merged)) if (fresh.has(f.id)) problems[`answers.${f.id}`] = 'This answer is required.';
  for (const [id, problem] of Object.entries(contactProblemsOf(questions, merged))) problems[`answers.${id}`] = CONTACT_SAYS[problem];
  if (Object.keys(problems).length) throw new HttpError(422, 'Some answers are missing.', problems);

  /* Ce que le lien apporte : une réponse d'avant confirmée telle quelle ne réécrit rien (ni la fiche, ni ses fichiers). */
  const same = (k: string) => k in target.answers && JSON.stringify(target.answers[k]) === JSON.stringify(merged[k]);
  const added = Object.fromEntries(Object.entries(merged).filter(([k]) => fresh.has(k) && !same(k)));
  /* Un fichier : seulement un fichier déposé par ce lien. */
  const adapter = ADAPTERS[row.kind];
  const owner = adapter.uploader?.(row.scopeId, row.id) ?? null;
  /* Le fichier déjà envoyé d'une question modifiée reste le sien : seuls les nouveaux sont vérifiés. */
  const had = new Set(uploadIdsIn(Object.values(target.answers)));
  const files = uploadIdsIn(Object.values(added)).filter((id) => !had.has(id));
  if (files.length) {
    if (!owner) throw new HttpError(422, 'This form takes no file.');
    const ok = await all<{ id: string }>('select id from uploads where id = any($1::text[]) and uploaded_by = $2', [files, owner]);
    if (ok.length !== new Set(files).size) throw new HttpError(422, 'A file cannot be attached here. Upload it again.');
  }

  await adapter.save(row.scopeId, target, merged, added, form.fields, row.id);
  /* Répondu aujourd'hui, par ce lien : une modification plus ancienne ne le redemande plus. */
  const now = new Date().toISOString();
  const answeredNow = Object.fromEntries([...fresh].filter((k) => shown.has(k)).map((k) => [k, now]));
  await all(`update follow_ups set answered = answered || $2::text::jsonb where id = $1`, [row.id, JSON.stringify(answeredNow)]);
  /* Une question reposée et répondue à l'instant n'est plus demandée. */
  const left = followUpFieldIds(form.fields, merged, target.submittedAt, { ...answered, ...answeredNow }, asked.filter((id) => !answeredNow[id]));
  if (!left.length) {
    await all('update follow_ups set completed_at = now() where kind = $1 and target_id = $2 and completed_at is null', [row.kind, row.targetId]);
  }
  return { done: !left.length };
}

/** Qui dépose un fichier par ce lien — rien si le formulaire n'en prend pas. */
export async function followUpUploader(key: string): Promise<string> {
  const row = await rowOf(key);
  const owner = ADAPTERS[row.kind].uploader?.(row.scopeId, row.id);
  if (!owner) throw new HttpError(422, 'This form takes no file.');
  return owner;
}
