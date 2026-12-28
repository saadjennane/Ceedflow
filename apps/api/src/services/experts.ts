/**
 * Le réseau des experts d'un centre.
 *
 * Un expert est un individu de l'annuaire, avec une ligne de plus par centre :
 * son statut (à valider, validé, refusé), ses compétences, ce qu'il accepte de
 * partager. Il arrive par le formulaire public — et attend qu'on le valide —
 * ou parce que l'équipe l'ajoute, et il est alors validé d'emblée.
 *
 * Une startup ne le voit que par une brique Experts de sa cohorte, ouverte ;
 * ses coordonnées ne partent qu'à « Contacter », et chaque demande est notée :
 * c'est ce qui permet de dire qui a contacté qui.
 */
import {
  DEFAULT_EXPERT_SKILLS,
  langsOf,
  pickLang,
  fillTemplate,
  EXPERT_TEXT_KEYS,
  type ExpertTextKey,
  blockStatus,
  newId,
  parseBlockConfig,
  parseExpertForm,
  shownAnswers,
  skillKey,
  type CohortExpert,
  type ExpertChannel,
  type ExpertContactRow,
  type ExpertDetail,
  type ExpertDirectory,
  type ExpertForm,
  type ExpertJoinInput,
  type ExpertReach,
  type ExpertRow,
  type ExpertSkill,
  type ExpertsConfig,
  type ExpertStatus,
  missingRequired,
  CONTACT_SAYS,
  contactProblemsOf,
  stampAddedAt,
} from '@ceed/shared';
import { randomBytes } from 'node:crypto';
import { all, db, one } from '../db/client.js';
import * as dir from '../db/directory.js';
import { HttpError } from '../routes/util.js';
import { getCenter, inCenter, joinCenter } from './centers.js';
import { accessFor } from './invitations.js';
import { post } from './mail.js';
import { notify, teamOfCenter } from './notifications.js';

type By = { id: string; name: string } | null;

const token = () => randomBytes(18).toString('base64url');

/* ------------------------------------------------------------------ */
/* Le formulaire et son lien                                           */
/* ------------------------------------------------------------------ */

/**
 * Les réglages du centre, créés à la première lecture — avec la liste de
 * compétences de départ, une seule fois : un centre qui a vidé sa liste ne la
 * voit pas revenir.
 */
async function settingsOf(centerId: string): Promise<{ token: string; form: ExpertForm }> {
  let row = await one<{ token: string; form: unknown }>('select join_token as token, form from expert_settings where center_id = $1', [centerId]);
  if (!row) {
    const made = await all<{ token: string; form: unknown }>(
      `insert into expert_settings (center_id, join_token) values ($1, $2)
       on conflict (center_id) do nothing returning join_token as token, form`,
      [centerId, token()],
    );
    if (made.length) {
      const known = await one<{ n: number }>('select count(*)::int as n from expert_skills where center_id = $1', [centerId]);
      if (!known?.n) {
        let position = 0;
        for (const label of DEFAULT_EXPERT_SKILLS) {
          await all(
            `insert into expert_skills (id, center_id, label, official, position) values ($1, $2, $3, true, $4) on conflict do nothing`,
            [newId('xsk'), centerId, label, position++],
          );
        }
      }
    }
    row = made[0] ?? (await one<{ token: string; form: unknown }>('select join_token as token, form from expert_settings where center_id = $1', [centerId]));
  }
  return { token: row!.token, form: parseExpertForm(row!.form) };
}

export const expertSettings = settingsOf;

export async function saveExpertForm(centerId: string, raw: unknown): Promise<ExpertForm> {
  const before = await settingsOf(centerId);
  const form = parseExpertForm(raw);
  /* Pas de fichier : le formulaire est ouvert à tous, sans compte pour déposer. */
  form.fields = form.fields.filter((f) => f.type !== 'file').map((f) => (f.fields ? { ...f, fields: f.fields.filter((c) => c.type !== 'file') } : f));
  form.fields = stampAddedAt(before.form.fields, form.fields);
  await all('update expert_settings set form = $2::jsonb, updated_at = now() where center_id = $1', [centerId, form]);
  return form;
}

/** Un nouveau lien : l'ancien ne mène plus nulle part. */
export async function renewJoinToken(centerId: string): Promise<string> {
  await settingsOf(centerId);
  const next = token();
  await all('update expert_settings set join_token = $2, updated_at = now() where center_id = $1', [centerId, next]);
  return next;
}

/* ------------------------------------------------------------------ */
/* Compétences                                                          */
/* ------------------------------------------------------------------ */

export async function listSkills(centerId: string): Promise<ExpertSkill[]> {
  await settingsOf(centerId);
  return all<ExpertSkill>(
    `select s.id, s.label, s.official, (select count(*)::int from expert_skill_links l where l.skill_id = s.id) as count
       from expert_skills s where s.center_id = $1 order by s.official desc, s.position, lower(s.label)`,
    [centerId],
  );
}

/** La compétence qui porte déjà ce mot, écrit autrement ou non. */
async function skillByWord(centerId: string, label: string): Promise<{ id: string; official: boolean } | null> {
  const key = skillKey(label);
  if (!key) return null;
  const rows = await all<{ id: string; label: string; official: boolean }>('select id, label, official from expert_skills where center_id = $1', [centerId]);
  return rows.find((r) => skillKey(r.label) === key) ?? null;
}

export async function addSkill(centerId: string, label: string, official = true): Promise<{ id: string }> {
  const clean = label.trim().replace(/\s+/g, ' ');
  if (!clean) throw new HttpError(422, 'Name the skill.', { label: 'Name the skill.' });
  const known = await skillByWord(centerId, clean);
  if (known) {
    if (official && !known.official) await all('update expert_skills set official = true where id = $1', [known.id]);
    return { id: known.id };
  }
  const position = (await one<{ n: number }>('select coalesce(max(position), -1)::int + 1 as n from expert_skills where center_id = $1', [centerId]))?.n ?? 0;
  const id = newId('xsk');
  await all('insert into expert_skills (id, center_id, label, official, position) values ($1, $2, $3, $4, $5)', [id, centerId, clean, official, position]);
  return { id };
}

async function skillHere(centerId: string, id: string) {
  const row = await one<{ id: string; label: string }>('select id, label from expert_skills where id = $1 and center_id = $2', [id, centerId]);
  if (!row) throw new HttpError(404, 'This skill is not in this centre.');
  return row;
}

export async function updateSkill(centerId: string, id: string, patch: { label?: string; official?: boolean }): Promise<void> {
  await skillHere(centerId, id);
  if (patch.label !== undefined) {
    const clean = patch.label.trim().replace(/\s+/g, ' ');
    if (!clean) throw new HttpError(422, 'Name the skill.', { label: 'Name the skill.' });
    const clash = await skillByWord(centerId, clean);
    if (clash && clash.id !== id) throw new HttpError(409, 'Another skill already says that — merge them instead.', { label: 'Already in the list.' });
    await all('update expert_skills set label = $2 where id = $1', [id, clean]);
  }
  if (patch.official !== undefined) await all('update expert_skills set official = $2 where id = $1', [id, patch.official]);
}

/**
 * Deux façons d'écrire la même chose : les experts de l'une passent à l'autre,
 * et la première disparaît. L'autre entre dans la liste, si elle n'y était pas.
 */
export async function mergeSkill(centerId: string, fromId: string, intoId: string): Promise<void> {
  if (fromId === intoId) throw new HttpError(422, 'Pick another skill to merge into.');
  await skillHere(centerId, fromId);
  await skillHere(centerId, intoId);
  await (await db()).tx(async () => {
    await all(
      `insert into expert_skill_links (expert_id, skill_id)
       select expert_id, $2 from expert_skill_links where skill_id = $1 on conflict do nothing`,
      [fromId, intoId],
    );
    await all('delete from expert_skills where id = $1', [fromId]);
    await all('update expert_skills set official = true where id = $1', [intoId]);
  });
}

export async function deleteSkill(centerId: string, id: string): Promise<void> {
  await skillHere(centerId, id);
  await all('delete from expert_skills where id = $1', [id]);
}

/** Les compétences d'un expert : celles de la liste, et les mots écrits à la main. */
async function setSkills(centerId: string, expertId: string, skillIds: string[], otherSkills: string[] = []): Promise<void> {
  const ids = new Set<string>();
  if (skillIds.length) {
    const known = await all<{ id: string }>('select id from expert_skills where center_id = $1 and id = any($2::text[])', [centerId, skillIds]);
    for (const k of known) ids.add(k.id);
  }
  for (const word of otherSkills) {
    if (word.trim()) ids.add((await addSkill(centerId, word, false)).id);
  }
  await all('delete from expert_skill_links where expert_id = $1', [expertId]);
  for (const id of ids) await all('insert into expert_skill_links (expert_id, skill_id) values ($1, $2) on conflict do nothing', [expertId, id]);
}

/* ------------------------------------------------------------------ */
/* Experts                                                              */
/* ------------------------------------------------------------------ */

interface RawRow extends Omit<ExpertRow, 'email' | 'phone' | 'photoUrl'> {
  emails: string[];
  phones: string[];
  logoUploadId: string | null;
}

const ROW = `
  select x.id, x.record_id as "recordId",
         /* Une inscription pas encore validée n'a pas de fiche : ce qu'elle a envoyé en tient lieu. */
         coalesce(r.name, nullif(trim(x.first_name || ' ' || x.last_name), ''), nullif(x.email, ''), 'Expert') as name,
         coalesce(r.emails, case when x.email = '' then '[]'::jsonb else jsonb_build_array(x.email) end) as emails,
         coalesce(r.phones, case when x.phone = '' then '[]'::jsonb else jsonb_build_array(x.phone) end) as phones,
         coalesce(nullif(r.linkedin, ''), x.linkedin, '') as linkedin,
         r.logo_upload_id as "logoUploadId", x.status, x.source, x.job_title as "jobTitle", x.company, x.bio,
         x.share_contact as "shareContact", x.lang, x.submitted_at as "submittedAt", x.reviewed_by_name as "reviewedByName",
         x.reviewed_at as "reviewedAt", x.created_at as "createdAt",
         (select count(distinct coalesce(c.org_id, c.by_id))::int from expert_contacts c where c.expert_id = x.id) as contacts,
         exists (select 1 from accounts a where a.record_id = x.record_id and a.disabled_at is null) as "hasAccount",
         coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'official', s.official) order by s.official desc, s.position, s.label)
                     from expert_skill_links l join expert_skills s on s.id = l.skill_id where l.expert_id = x.id), '[]'::jsonb) as skills
    from experts x left join records r on r.id = x.record_id`;

const photo = (uploadId: string | null) => (uploadId ? `/api/uploads/${uploadId}` : null);

function shape(r: RawRow): ExpertRow {
  const { emails, phones, logoUploadId, ...rest } = r;
  return { ...rest, email: emails?.[0] ?? '', phone: phones?.[0] ?? '', photoUrl: photo(logoUploadId) };
}

export async function listExperts(centerId: string): Promise<ExpertRow[]> {
  const rows = await all<RawRow>(`${ROW} where x.center_id = $1 and (x.record_id is null or r.deleted_at is null) order by lower(coalesce(r.name, x.first_name || ' ' || x.last_name, x.email))`, [centerId]);
  return rows.map(shape);
}

async function rowOf(centerId: string, id: string): Promise<ExpertRow> {
  const r = await one<RawRow>(`${ROW} where x.id = $1 and x.center_id = $2`, [id, centerId]);
  if (!r) throw new HttpError(404, 'This expert is not in this centre.');
  return shape(r);
}

export async function expertOfRecord(centerId: string, recordId: string): Promise<ExpertRow | null> {
  const r = await one<RawRow>(`${ROW} where x.record_id = $1 and x.center_id = $2`, [recordId, centerId]);
  return r ? shape(r) : null;
}

export async function expertDetail(centerId: string, id: string): Promise<ExpertDetail> {
  const row = await rowOf(centerId, id);
  const { form } = await settingsOf(centerId);
  const raw = (await one<{ answers: Record<string, unknown> }>('select answers from experts where id = $1', [id]))?.answers ?? {};
  /* Les réponses dans l'ordre du formulaire d'aujourd'hui ; une question retirée depuis garde son libellé d'alors. */
  const labels = (raw.__labels ?? {}) as Record<string, { label: string; type: string }>;
  const answers: ExpertDetail['answers'] = [];
  const seen = new Set<string>();
  for (const f of form.fields) {
    if (f.id in raw) {
      answers.push({ label: f.label, type: f.type, value: raw[f.id] });
      seen.add(f.id);
    }
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === '__labels' || seen.has(key)) continue;
    answers.push({ label: labels[key]?.label ?? key, type: labels[key]?.type ?? 'short_text', value });
  }
  return { ...row, answers, contactLog: await contactLog(centerId, { expertId: id }) };
}

export interface ManualExpert {
  recordId?: string;
  person?: { firstName: string; lastName: string; email: string; phone?: string };
  jobTitle?: string;
  company?: string;
  bio?: string;
  linkedin?: string;
  skillIds?: string[];
  otherSkills?: string[];
  shareContact?: boolean;
}

/**
 * L'équipe ajoute un expert : un individu de l'annuaire, ou une personne
 * qu'on crée — après l'avoir cherchée par son email, pour ne pas en faire deux.
 */
export async function addExpert(centerId: string, input: ManualExpert, by: By): Promise<ExpertRow> {
  let recordId = input.recordId ?? '';
  if (recordId) {
    const record = await dir.getRecord(recordId);
    if (!record || record.kind !== 'person') throw new HttpError(404, 'Pick an individual.');
  } else if (input.person) {
    const p = input.person;
    const name = `${p.firstName.trim()} ${p.lastName.trim()}`.trim();
    if (!name) throw new HttpError(422, 'Their name.', { firstName: 'Their name.' });
    const known = p.email.trim() ? await dir.findByEmail('person', p.email) : null;
    const record =
      known ??
      (await dir.createRecord({
        kind: 'person',
        name,
        firstName: p.firstName,
        lastName: p.lastName,
        emails: p.email.trim() ? [p.email.trim().toLowerCase()] : [],
        phones: p.phone?.trim() ? [p.phone.trim()] : [],
        jobTitle: input.jobTitle ?? '',
        linkedin: input.linkedin ?? '',
        origin: 'manual',
        centerId,
        by,
      }));
    recordId = record.id;
  } else {
    throw new HttpError(422, 'Pick an individual, or name a new one.');
  }
  await joinCenter(recordId, centerId, 'manual', { by });

  const existing = await one<{ id: string; status: ExpertStatus }>('select id, status from experts where center_id = $1 and record_id = $2', [centerId, recordId]);
  if (existing?.status === 'approved') throw new HttpError(409, 'Already an expert of this centre.');
  const id = existing?.id ?? newId('xpt');
  if (existing) {
    await all(
      `update experts set status = 'approved', reviewed_by = $2, reviewed_by_name = $3, reviewed_at = now(), updated_at = now() where id = $1`,
      [id, by?.id ?? null, by?.name ?? ''],
    );
  } else {
    await all(
      `insert into experts (id, center_id, record_id, status, source, job_title, company, bio, share_contact, reviewed_by, reviewed_by_name, reviewed_at)
       values ($1, $2, $3, 'approved', 'manual', $4, $5, $6, $7, $8, $9, now())`,
      [id, centerId, recordId, input.jobTitle ?? '', input.company ?? '', input.bio ?? '', input.shareContact ?? true, by?.id ?? null, by?.name ?? ''],
    );
  }
  if (input.skillIds || input.otherSkills) await setSkills(centerId, id, input.skillIds ?? [], input.otherSkills ?? []);
  return rowOf(centerId, id);
}

export async function updateExpert(
  centerId: string,
  id: string,
  patch: { jobTitle?: string; company?: string; bio?: string; shareContact?: boolean; skillIds?: string[]; otherSkills?: string[] },
): Promise<ExpertRow> {
  await rowOf(centerId, id);
  const sets: string[] = [];
  const params: unknown[] = [id];
  const put = (col: string, v: unknown) => {
    params.push(v);
    sets.push(`${col} = $${params.length}`);
  };
  if (patch.jobTitle !== undefined) put('job_title', patch.jobTitle.trim());
  if (patch.company !== undefined) put('company', patch.company.trim());
  if (patch.bio !== undefined) put('bio', patch.bio.trim());
  if (patch.shareContact !== undefined) put('share_contact', patch.shareContact);
  if (sets.length) await all(`update experts set ${sets.join(', ')}, updated_at = now() where id = $1`, params);
  if (patch.skillIds || patch.otherSkills) await setSkills(centerId, id, patch.skillIds ?? (await rowOf(centerId, id)).skills.map((s) => s.id), patch.otherSkills ?? []);
  return rowOf(centerId, id);
}

/**
 * La fiche de l'annuaire d'une inscription, au moment où on la garde : celle
 * qui porte déjà son email, sinon une nouvelle. Ce que la fiche existante
 * n'avait pas, l'inscription le complète ; elle n'écrase rien.
 *
 * Si le centre a déjà une ligne d'expert sur cette fiche (ajoutée à la main
 * entre-temps), l'inscription s'y fond plutôt que d'en faire deux.
 */
async function ensureRecord(centerId: string, id: string, by: By): Promise<string> {
  const x = await one<{ recordId: string | null; firstName: string; lastName: string; email: string; phone: string; linkedin: string; jobTitle: string }>(
    `select record_id as "recordId", first_name as "firstName", last_name as "lastName", email, phone, linkedin, job_title as "jobTitle"
       from experts where id = $1`,
    [id],
  );
  if (!x) throw new HttpError(404, 'This expert is not in this centre.');
  if (x.recordId) {
    await joinCenter(x.recordId, centerId, 'signup', { by });
    return id;
  }
  return inCenter(centerId, async () => {
    const known = x.email ? await dir.findByEmail('person', x.email) : null;
    let recordId: string;
    if (known) {
      recordId = known.id;
      const fill: Record<string, unknown> = {};
      if (!known.jobTitle && x.jobTitle) fill.jobTitle = x.jobTitle;
      if (!known.linkedin && x.linkedin) fill.linkedin = x.linkedin;
      const phones = (known.phones ?? []).filter(Boolean);
      if (x.phone && !phones.includes(x.phone)) fill.phones = [...phones, x.phone];
      if (Object.keys(fill).length) await dir.updateRecord(recordId, fill);
      await joinCenter(recordId, centerId, 'signup', { by });
    } else {
      const name = `${x.firstName} ${x.lastName}`.trim() || x.email || 'Expert';
      recordId = (
        await dir.createRecord({
          kind: 'person',
          name,
          firstName: x.firstName,
          lastName: x.lastName,
          emails: x.email ? [x.email] : [],
          phones: x.phone ? [x.phone] : [],
          jobTitle: x.jobTitle,
          linkedin: x.linkedin,
          origin: 'signup',
          centerId,
          by,
        })
      ).id;
    }
    const twin = await one<{ id: string }>('select id from experts where center_id = $1 and record_id = $2 and id <> $3', [centerId, recordId, id]);
    if (twin) {
      /* La ligne déjà là garde son histoire ; l'inscription lui apporte ses compétences. */
      await all('insert into expert_skill_links (expert_id, skill_id) select $2, skill_id from expert_skill_links where expert_id = $1 on conflict do nothing', [id, twin.id]);
      await all('delete from experts where id = $1', [id]);
      return twin.id;
    }
    await all('update experts set record_id = $2, updated_at = now() where id = $1', [id, recordId]);
    return id;
  });
}

/**
 * Valider ou refuser. Valider crée sa fiche dans l'annuaire — ou reprend celle
 * qui existe — et, la première fois, lui écrit : la bienvenue, et de quoi
 * entrer dans son espace, d'où il répondra aux startups. Refuser ne crée rien,
 * sauf si l'équipe choisit de garder la personne dans l'annuaire.
 */
export async function reviewExpert(
  centerId: string,
  id: string,
  status: 'approved' | 'rejected',
  by: By,
  opts: { keep?: boolean } = {},
): Promise<ExpertRow> {
  const before = await rowOf(centerId, id);
  const target = status === 'approved' || opts.keep ? await ensureRecord(centerId, id, by) : id;
  const current = target === id ? before : await rowOf(centerId, target);
  /* Fondue dans une ligne déjà validée : on ne la refuse pas pour autant. */
  if (!(current.status === 'approved' && status === 'rejected' && target !== id)) {
    await all(
      `update experts set status = $2, reviewed_by = $3, reviewed_by_name = $4, reviewed_at = now(), updated_at = now() where id = $1`,
      [target, status, by?.id ?? null, by?.name ?? ''],
    );
  }
  const after = await rowOf(centerId, target);
  if (status === 'approved' && current.status !== 'approved' && after.recordId) await welcome(centerId, after.recordId);
  return after;
}

/** Une inscription refusée, gardée après coup dans l'annuaire. */
export async function keepExpert(centerId: string, id: string, by: By): Promise<ExpertRow> {
  await rowOf(centerId, id);
  return rowOf(centerId, await ensureRecord(centerId, id, by));
}

async function welcome(centerId: string, recordId: string): Promise<void> {
  const record = await dir.getRecord(recordId);
  const email = record?.email?.trim();
  if (!record || !email) return;
  const center = await getCenter(centerId);
  const { form } = await settingsOf(centerId);
  await inCenter(centerId, async () => {
    const values = {
      prenom: record.firstName || record.name,
      nom: record.name,
      centre: center?.name ?? 'CEED',
      acces: await accessFor(recordId),
    };
    await post({
      kind: 'expert_welcome',
      to: email,
      toName: record.name,
      recordId,
      subject: fillTemplate(form.welcome.subject, values),
      body: fillTemplate(form.welcome.body, values),
    });
  });
}

/** Le retirer du réseau. Ce qui s'est passé — les contacts — reste, à son nom. */
export async function removeExpert(centerId: string, id: string): Promise<void> {
  await rowOf(centerId, id);
  await all('delete from experts where id = $1', [id]);
}

/* ------------------------------------------------------------------ */
/* Le formulaire public                                                 */
/* ------------------------------------------------------------------ */

async function centerOfToken(joinToken: string): Promise<string> {
  const row = await one<{ centerId: string }>(
    `select s.center_id as "centerId" from expert_settings s join centers c on c.id = s.center_id
      where s.join_token = $1 and c.status = 'active'`,
    [joinToken],
  );
  if (!row) throw new HttpError(404, 'This link no longer works. Ask the team for the current one.');
  return row.centerId;
}

export async function publicExpertForm(joinToken: string) {
  const centerId = await centerOfToken(joinToken);
  const center = await getCenter(centerId);
  const { form } = await settingsOf(centerId);
  const skills = (await listSkills(centerId)).filter((s) => s.official).map((s) => ({ id: s.id, label: s.label }));
  return { centerName: center?.name ?? 'CEED', logoUploadId: center?.logoUploadId ?? null, form, skills };
}

/**
 * Une inscription. Elle ne crée rien dans l'annuaire : elle garde qui l'a
 * envoyée, et attend la validation. Une personne déjà dans l'annuaire (même
 * email) y est reliée d'emblée, sans fiche de plus. S'inscrire deux fois met à
 * jour la même demande — et ne fait pas sortir du réseau quelqu'un qui y est.
 */
export async function joinExperts(joinToken: string, input: ExpertJoinInput): Promise<{ status: 'pending' | 'already' }> {
  const centerId = await centerOfToken(joinToken);
  if (input.website) return { status: 'pending' };
  const { form } = await settingsOf(centerId);

  /* Chaque question de base suit le réglage du centre : posée ou non, obligatoire ou non. */
  const problems: Record<string, string> = {};
  for (const key of EXPERT_TEXT_KEYS) {
    const rule = form.core[key];
    if (rule.shown && rule.required && !String(input[key] ?? '').trim()) problems[key] = 'Obligatoire.';
  }
  const skills = form.core.skills;
  if (skills.shown && skills.required && !input.skillIds.length && !input.otherSkills.length) problems.skills = 'Choisissez au moins un domaine.';
  if (form.core.consent.shown && form.core.consent.required && !input.shareContact) problems.consent = 'Obligatoire.';
  const answers = shownAnswers(form.fields, input.answers);
  for (const f of missingRequired(form.fields, answers)) problems[f.id] = 'Obligatoire.';
  /* Une adresse ou un numéro ajoutés au formulaire, mais faux : refusés ici aussi, pas seulement à l'écran. */
  for (const [id, problem] of Object.entries(contactProblemsOf(form.fields, answers))) problems[id] = CONTACT_SAYS[problem];
  if (Object.keys(problems).length) throw new HttpError(422, 'Quelques réponses manquent.', problems);

  /* Une question que le centre ne pose pas ne s'enregistre pas, même envoyée. */
  const shown = (key: ExpertTextKey) => (form.core[key].shown ? input[key].trim() : '');
  const email = shown('email').toLowerCase();
  const name = `${shown('firstName')} ${shown('lastName')}`.trim() || email || 'Expert';
  /* Sans case à cocher, rien n'est partagé : le consentement ne se suppose pas. */
  const shareContact = form.core.consent.shown && input.shareContact;
  const skillIds = skills.shown ? input.skillIds : [];
  const otherSkills = skills.shown && form.skillsOther ? input.otherSkills : [];

  const known = email ? await dir.findByEmail('person', email) : null;
  /* La demande déjà là : sur la même fiche, ou, sans fiche encore, sur le même email. */
  const existing = known
    ? await one<{ id: string; status: ExpertStatus }>('select id, status from experts where center_id = $1 and record_id = $2', [centerId, known.id])
    : email
      ? await one<{ id: string; status: ExpertStatus }>('select id, status from experts where center_id = $1 and record_id is null and lower(email) = $2', [centerId, email])
      : null;
  if (existing?.status === 'approved') return { status: 'already' };

  const labels = Object.fromEntries(form.fields.map((f) => [f.id, { label: f.label, type: f.type }]));
  const stored = { ...Object.fromEntries(Object.entries(answers).filter(([k]) => k in labels)), __labels: labels };
  const lang = langsOf(form).length > 1 ? pickLang(form, input.lang) : '';
  const values = [
    lang,
    known?.id ?? null, shown('firstName'), shown('lastName'), email, shown('phone'), shown('linkedin'),
    shown('jobTitle'), shown('company'), shown('bio'), shareContact, stored,
  ];
  const id = existing?.id ?? newId('xpt');
  if (existing) {
    await all(
      `update experts set lang = $2, record_id = coalesce(record_id, $3), first_name = $4, last_name = $5, email = $6, phone = $7, linkedin = $8,
         job_title = $9, company = $10, bio = $11, share_contact = $12, answers = $13::jsonb,
         status = 'pending', source = 'form', submitted_at = now(), reviewed_by = null, reviewed_by_name = '', reviewed_at = null, updated_at = now()
       where id = $1`,
      [id, ...values],
    );
  } else {
    await all(
      `insert into experts (id, center_id, lang, record_id, first_name, last_name, email, phone, linkedin, job_title, company, bio, share_contact, answers,
         status, source, submitted_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, 'pending', 'form', now())`,
      [id, centerId, ...values],
    );
  }
  await setSkills(centerId, id, skillIds, otherSkills);
  await notify({
    recordIds: await teamOfCenter(centerId),
    kind: 'expert_signup',
    title: `${name} wants to join the expert network`,
    body: [shown('jobTitle'), shown('company')].filter(Boolean).join(' · '),
    href: '/experts?tab=review',
    centerId,
  });
  return { status: 'pending' };
}

/* ------------------------------------------------------------------ */
/* Côté startups                                                        */
/* ------------------------------------------------------------------ */

/** Les briques Experts des cohortes de cette personne, avec l'entreprise qui y est. */
async function expertBlocksOf(recordId: string) {
  const rows = await all<{
    blockId: string;
    config: unknown;
    editionId: string;
    editionName: string;
    programName: string;
    centerId: string;
    orgId: string | null;
  }>(
    `select distinct on (b.id) b.id as "blockId", b.config, e.id as "editionId", e.name as "editionName",
            p.name as "programName", p.center_id as "centerId", c.org_id as "orgId"
       from candidates c
       join editions e on e.id = c.edition_id and e.deleted_at is null
       join programs p on p.id = e.program_id and p.deleted_at is null
       join phases ph on ph.track_id = c.track_id
       join blocks b on b.phase_id = ph.id and b.type = 'experts'
      where c.status = 'Selected' and c.deleted_at is null
        and (c.org_id in (select org_id from affiliations where person_id = $1) or c.person_id = $1)
      order by b.id, c.org_id`,
    [recordId],
  );
  return rows
    .map((r) => ({ ...r, config: parseBlockConfig('experts', r.config) as ExpertsConfig }))
    .filter((r) => blockStatus({ type: 'experts', config: r.config }) === 'live');
}

/** Les experts validés qu'une brique montre : tout le réseau, ou ceux choisis. */
async function expertsOfBlock(centerId: string, config: ExpertsConfig): Promise<ExpertRow[]> {
  const approved = (await listExperts(centerId)).filter((x) => x.status === 'approved');
  if (config.mode === 'all') return approved;
  const picked = new Set(config.expertIds);
  return approved.filter((x) => picked.has(x.id));
}

const forCohort = (x: ExpertRow): CohortExpert => ({
  id: x.id,
  name: x.name,
  photoUrl: x.photoUrl,
  jobTitle: x.jobTitle,
  company: x.company,
  bio: x.bio,
  skills: x.skills.map((s) => s.label),
});

export async function directoriesFor(recordId: string): Promise<ExpertDirectory[]> {
  const out: ExpertDirectory[] = [];
  for (const b of await expertBlocksOf(recordId)) {
    out.push({
      blockId: b.blockId,
      editionId: b.editionId,
      programName: b.programName,
      editionName: b.editionName,
      intro: b.config.intro,
      experts: (await expertsOfBlock(b.centerId, b.config)).map(forCohort),
    });
  }
  return out;
}

/**
 * « Contacter » : les coordonnées que l'expert a acceptées, et la note de qui
 * les a demandées. Le moyen choisi ensuite est noté de la même façon.
 */
export async function reachExpert(who: { recordId: string; name: string }, blockId: string, expertId: string, channel: ExpertChannel): Promise<ExpertReach> {
  const block = (await expertBlocksOf(who.recordId)).find((b) => b.blockId === blockId);
  if (!block) throw new HttpError(404, 'This directory is not open to you.');
  const expert = (await expertsOfBlock(block.centerId, block.config)).find((x) => x.id === expertId);
  if (!expert) throw new HttpError(404, 'This expert is not in this directory.');

  await all(
    `insert into expert_contacts (id, center_id, expert_id, expert_name, block_id, edition_id, org_id, by_id, by_name, channel)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [newId('xct'), block.centerId, expert.id, expert.name, block.blockId, block.editionId, block.orgId, who.recordId, who.name, channel],
  );
  return {
    email: expert.shareContact ? expert.email : '',
    phone: expert.shareContact ? expert.phone : '',
    linkedin: expert.linkedin,
    canMessage: expert.hasAccount,
    recordId: expert.recordId ?? "",
  };
}

/**
 * Où un membre et un expert peuvent se parler à deux : l'expert est dans une
 * brique Experts ouverte d'une cohorte du membre — dans un sens ou dans l'autre,
 * pour que l'expert puisse répondre. Le centre de la brique, ou rien.
 */
export async function expertLink(a: string, b: string): Promise<string | null> {
  for (const [member, expertRecord] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const block of await expertBlocksOf(member)) {
      if ((await expertsOfBlock(block.centerId, block.config)).some((x) => x.recordId === expertRecord && x.hasAccount)) return block.centerId;
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Reporting                                                            */
/* ------------------------------------------------------------------ */

export async function contactLog(centerId: string, filter: { expertId?: string; blockId?: string; editionId?: string } = {}): Promise<ExpertContactRow[]> {
  return all<ExpertContactRow>(
    `select c.id, c.expert_id as "expertId", coalesce(r.name, c.expert_name) as "expertName", c.org_id as "orgId",
            coalesce(o.name, '') as "orgName", c.by_name as "byName", c.channel, coalesce(p.name, '') as "programName",
            coalesce(e.name, '') as "editionName", c.block_id as "blockId", c.created_at as "createdAt"
       from expert_contacts c
       left join experts x on x.id = c.expert_id
       left join records r on r.id = x.record_id
       left join records o on o.id = c.org_id
       left join editions e on e.id = c.edition_id
       left join programs p on p.id = e.program_id
      where c.center_id = $1
        and ($2::text is null or c.expert_id = $2)
        and ($3::text is null or c.block_id = $3)
        and ($4::text is null or c.edition_id = $4)
      order by c.created_at desc
      limit 1000`,
    [centerId, filter.expertId ?? null, filter.blockId ?? null, filter.editionId ?? null],
  );
}
