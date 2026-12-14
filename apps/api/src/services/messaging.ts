/**
 * La messagerie.
 *
 * Qui peut lire et écrire se calcule à chaque fois sur la sorte de
 * conversation, jamais sur ce que l'écran a montré :
 *   - team    : ses membres nommés, de l'équipe du centre ;
 *   - support : les gens de l'entreprise, et toute l'équipe du centre ;
 *   - cohort  : les gens des startups sélectionnées de l'édition, et l'équipe
 *               du centre ; en lecture seule une fois l'édition terminée ;
 *   - direct  : les deux personnes — l'équipe ne lit pas ce que deux
 *               startups se disent.
 *
 * Deux portes : l'espace de l'équipe, dans le centre où l'on travaille, et
 * l'espace membre, qui voit ses entreprises dans tous leurs centres.
 */
import { newId } from '@ceed/shared';
import { all, one } from '../db/client.js';
import { expertLink } from './experts.js';
import { HttpError } from '../routes/util.js';
import { inCenter } from './centers.js';
import { post } from './mail.js';
import { notify } from './notifications.js';
import { publicOrigin } from './platform.js';

export type ConversationKind = 'team' | 'support' | 'cohort' | 'direct';
export type Side = { side: 'staff'; centerId: string } | { side: 'member' };

export interface Who {
  recordId: string;
  name: string;
}

interface ConversationRow {
  id: string;
  centerId: string;
  kind: ConversationKind;
  title: string;
  orgId: string | null;
  editionId: string | null;
  pairKey: string | null;
  createdAt: string;
  lastMessageAt: string | null;
}

export interface ConversationSummary {
  id: string;
  kind: ConversationKind;
  centerId: string;
  centerName: string;
  /** Ce que la personne lit en tête : « Équipe CEED Maroc », « Rafid », « Cohorte The Builders · C1 », le nom de l'autre. */
  title: string;
  subtitle: string;
  orgId: string | null;
  editionId: string | null;
  /** La personne en face, pour une conversation à deux. */
  otherId: string | null;
  lastMessage: { body: string; authorName: string; at: string } | null;
  unread: number;
  readOnly: boolean;
  /** Côté équipe : la dernière parole est celle de l'entreprise, personne n'a répondu. */
  awaitingReply: boolean;
}

export interface Message {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorName: string;
  authorOrg: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
  hidden: boolean;
  mine: boolean;
}

const CONV_COLS = `c.id, c.center_id as "centerId", c.kind, c.title, c.org_id as "orgId", c.edition_id as "editionId",
  c.pair_key as "pairKey", c.created_at as "createdAt", c.last_message_at as "lastMessageAt"`;

/* ------------------------------------------------------------------ */
/* Who is who                                                          */
/* ------------------------------------------------------------------ */

/** L'équipe d'un centre : tout compte actif qui y a un rôle. */
export async function isStaffOf(recordId: string, centerId: string): Promise<boolean> {
  const row = await one<{ ok: boolean }>(
    `select exists(
       select 1 from center_staff cs join accounts a on a.id = cs.account_id
        where a.record_id = $1 and cs.center_id = $2 and a.disabled_at is null) as ok`,
    [recordId, centerId],
  );
  return Boolean(row?.ok);
}

const staffRecordsOf = async (centerId: string) =>
  (
    await all<{ id: string }>(
      `select a.record_id as id from center_staff cs join accounts a on a.id = cs.account_id
        where cs.center_id = $1 and a.disabled_at is null`,
      [centerId],
    )
  ).map((r) => r.id);

/** Ses entreprises. */
const orgsOf = async (recordId: string) =>
  all<{ id: string; name: string }>(
    `select r.id, r.name from affiliations a join records r on r.id = a.org_id
      where a.person_id = $1 and r.deleted_at is null order by r.name`,
    [recordId],
  );

/** Les éditions où l'une de ses entreprises est sélectionnée : ses cohortes. */
const cohortsOf = async (recordId: string) =>
  all<{ editionId: string; centerId: string; orgId: string; orgName: string }>(
    `select distinct c.edition_id as "editionId", p.center_id as "centerId", c.org_id as "orgId", o.name as "orgName"
       from candidates c
       join editions e on e.id = c.edition_id and e.deleted_at is null
       join programs p on p.id = e.program_id and p.deleted_at is null
       join records o on o.id = c.org_id
      where c.status = 'Selected' and c.deleted_at is null
        and (c.org_id in (select org_id from affiliations where person_id = $1) or c.person_id = $1)`,
    [recordId],
  );

/** Les gens d'une cohorte : ceux des startups sélectionnées. */
const cohortPeople = async (editionId: string) =>
  all<{ recordId: string; name: string; orgName: string }>(
    `select distinct on (pr.id) pr.id as "recordId", pr.name, o.name as "orgName"
       from candidates c
       join records o on o.id = c.org_id
       join affiliations a on a.org_id = c.org_id
       join records pr on pr.id = a.person_id and pr.deleted_at is null
      where c.edition_id = $1 and c.status = 'Selected' and c.deleted_at is null
      order by pr.id, o.name`,
    [editionId],
  );

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

async function getConversation(id: string): Promise<ConversationRow | null> {
  return one<ConversationRow>(`select ${CONV_COLS} from conversations c where c.id = $1`, [id]);
}

const isMember = async (conversationId: string, recordId: string) =>
  Boolean(await one('select 1 as x from conversation_members where conversation_id = $1 and record_id = $2', [conversationId, recordId]));

/**
 * Peut-on la lire, depuis cette porte ? L'équipe n'y entre que dans le centre
 * où elle travaille ; un membre, partout où ses entreprises sont.
 */
async function canRead(c: ConversationRow, who: Who, side: Side): Promise<boolean> {
  if (side.side === 'staff' && c.centerId !== side.centerId) return false;
  const staffHere = side.side === 'staff' && (await isStaffOf(who.recordId, c.centerId));
  switch (c.kind) {
    case 'team':
      return staffHere && (await isMember(c.id, who.recordId));
    case 'direct':
      return isMember(c.id, who.recordId);
    case 'support':
      if (staffHere) return true;
      return side.side === 'member' && (await orgsOf(who.recordId)).some((o) => o.id === c.orgId);
    case 'cohort':
      if (staffHere) return true;
      return side.side === 'member' && (await cohortsOf(who.recordId)).some((x) => x.editionId === c.editionId);
  }
}

async function readOnly(c: ConversationRow): Promise<boolean> {
  if (c.kind !== 'cohort') return false;
  const row = await one<{ status: string }>('select status from editions where id = $1', [c.editionId]);
  return row?.status === 'Completed';
}

/** La conversation, si on peut la lire — sinon, comme si elle n'existait pas. */
async function open(id: string, who: Who, side: Side): Promise<ConversationRow> {
  const c = await getConversation(id);
  if (!c || !(await canRead(c, who, side))) throw new HttpError(404, 'Conversation not found.');
  return c;
}

/* ------------------------------------------------------------------ */
/* Finding or opening a conversation                                    */
/* ------------------------------------------------------------------ */

async function findOrCreate(
  where: string,
  params: unknown[],
  insert: { centerId: string; kind: ConversationKind; title?: string; orgId?: string | null; editionId?: string | null; pairKey?: string | null; createdBy?: string | null },
): Promise<ConversationRow> {
  const found = await one<ConversationRow>(`select ${CONV_COLS} from conversations c where ${where}`, params);
  if (found) return found;
  await all(
    `insert into conversations (id, center_id, kind, title, org_id, edition_id, pair_key, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing`,
    [newId('cnv'), insert.centerId, insert.kind, insert.title ?? '', insert.orgId ?? null, insert.editionId ?? null, insert.pairKey ?? null, insert.createdBy ?? null],
  );
  return (await one<ConversationRow>(`select ${CONV_COLS} from conversations c where ${where}`, params))!;
}

const supportOf = (centerId: string, orgId: string) =>
  findOrCreate(`c.kind = 'support' and c.center_id = $1 and c.org_id = $2`, [centerId, orgId], { centerId, kind: 'support', orgId });

const cohortOf = (centerId: string, editionId: string) =>
  findOrCreate(`c.kind = 'cohort' and c.edition_id = $1`, [editionId], { centerId, kind: 'cohort', editionId });

/** Les centres d'une entreprise : ceux dont elle est membre. */
const centersOfOrg = async (orgId: string) =>
  (await all<{ id: string }>('select center_id as id from center_members where record_id = $1', [orgId])).map((r) => r.id);

export type StartInput =
  | { kind: 'direct'; recordId: string }
  | { kind: 'support'; orgId: string; centerId?: string }
  | { kind: 'team'; title: string; recordIds: string[] };

/**
 * Ouvrir une conversation — ou retrouver celle qui existe : on n'en a qu'une
 * avec une même personne, qu'une entre une entreprise et un centre.
 */
export async function startConversation(input: StartInput, who: Who, side: Side): Promise<ConversationSummary> {
  if (input.kind === 'support') {
    if (side.side === 'staff') {
      if (!(await centersOfOrg(input.orgId)).includes(side.centerId)) throw new HttpError(404, 'This company is not in your centre.');
      const c = await supportOf(side.centerId, input.orgId);
      return summarise(c, who, side);
    }
    if (!(await orgsOf(who.recordId)).some((o) => o.id === input.orgId)) throw new HttpError(403, 'You can only write for your own companies.');
    const centers = await centersOfOrg(input.orgId);
    const centerId = input.centerId ?? centers[0];
    if (!centerId || !centers.includes(centerId)) throw new HttpError(404, 'This centre does not follow this company.');
    return summarise(await supportOf(centerId, input.orgId), who, side);
  }

  if (input.kind === 'team') {
    if (side.side !== 'staff') throw new HttpError(403, 'Only the CEED team has team groups.');
    const staff = new Set(await staffRecordsOf(side.centerId));
    const members = [...new Set([who.recordId, ...input.recordIds])];
    if (members.some((id) => !staff.has(id))) throw new HttpError(422, 'Everyone in a team group must be on this centre’s team.');
    const title = input.title.trim();
    if (!title) throw new HttpError(422, 'Name the group.', { title: 'Name the group.' });
    const id = newId('cnv');
    await all(`insert into conversations (id, center_id, kind, title, created_by) values ($1,$2,'team',$3,$4)`, [id, side.centerId, title, who.recordId]);
    for (const m of members) await all('insert into conversation_members (conversation_id, record_id) values ($1,$2)', [id, m]);
    return summarise((await getConversation(id))!, who, side);
  }

  /* À deux. */
  if (input.recordId === who.recordId) throw new HttpError(422, 'Pick somebody else.');
  const centerId = await directCenter(input.recordId, who, side);
  const pairKey = [who.recordId, input.recordId].sort().join(':');
  const c = await findOrCreate(`c.kind = 'direct' and c.center_id = $1 and c.pair_key = $2`, [centerId, pairKey], {
    centerId,
    kind: 'direct',
    pairKey,
    createdBy: who.recordId,
  });
  for (const m of [who.recordId, input.recordId]) {
    await all('insert into conversation_members (conversation_id, record_id) values ($1,$2) on conflict do nothing', [c.id, m]);
  }
  return summarise(c, who, side);
}

/**
 * Où deux personnes peuvent se parler à deux : deux membres de l'équipe d'un
 * même centre ; deux personnes de startups d'une même cohorte. Rien d'autre —
 * une startup parle à CEED par la conversation de son entreprise.
 */
async function directCenter(otherId: string, who: Who, side: Side): Promise<string> {
  if (side.side === 'staff') {
    if (await isStaffOf(otherId, side.centerId)) return side.centerId;
    throw new HttpError(403, 'You can write directly to your centre’s team. A company is reached through its conversation with CEED.');
  }
  const mine = await cohortsOf(who.recordId);
  const theirs = new Set((await cohortsOf(otherId)).map((x) => x.editionId));
  const shared = mine.find((x) => theirs.has(x.editionId));
  if (shared) return shared.centerId;
  /* Un expert de l'annuaire ouvert à sa cohorte — et l'expert, pour répondre. */
  const viaExperts = await expertLink(who.recordId, otherId);
  if (viaExperts) return viaExperts;
  throw new HttpError(403, 'You can write directly to people of your cohort.');
}

/* ------------------------------------------------------------------ */
/* Lists                                                               */
/* ------------------------------------------------------------------ */

/** Ce que la personne voit dans sa liste, la plus récente d'abord. */
export async function listConversations(who: Who, side: Side): Promise<ConversationSummary[]> {
  let rows: ConversationRow[];
  if (side.side === 'staff') {
    const C = side.centerId;
    /* Les canaux des cohortes du centre existent dès qu'une startup y est sélectionnée. */
    const editions = await all<{ id: string }>(
      `select distinct c.edition_id as id from candidates c join editions e on e.id = c.edition_id and e.deleted_at is null
         join programs p on p.id = e.program_id and p.deleted_at is null
        where p.center_id = $1 and c.status = 'Selected' and c.deleted_at is null`,
      [C],
    );
    for (const e of editions) await cohortOf(C, e.id);
    rows = await all<ConversationRow>(
      `select ${CONV_COLS} from conversations c
        where c.center_id = $1
          and (c.kind = 'support' and c.last_message_at is not null
               or c.kind = 'cohort'
               or c.kind in ('team', 'direct') and exists (select 1 from conversation_members m where m.conversation_id = c.id and m.record_id = $2))`,
      [C, who.recordId],
    );
    if (!(await isStaffOf(who.recordId, C))) rows = rows.filter((r) => r.kind !== 'support' && r.kind !== 'cohort');
  } else {
    const orgs = (await orgsOf(who.recordId)).map((o) => o.id);
    /* Sa conversation avec l'équipe de chaque centre qui suit ses entreprises est toujours là. */
    for (const org of orgs) for (const centerId of await centersOfOrg(org)) await supportOf(centerId, org);
    const cohorts = await cohortsOf(who.recordId);
    for (const x of cohorts) await cohortOf(x.centerId, x.editionId);
    rows = await all<ConversationRow>(
      `select ${CONV_COLS} from conversations c
        where (c.kind = 'support' and c.org_id = any($1::text[]))
           or (c.kind = 'cohort' and c.edition_id = any($2::text[]))
           or (c.kind = 'direct' and exists (select 1 from conversation_members m where m.conversation_id = c.id and m.record_id = $3))`,
      [orgs, cohorts.map((x) => x.editionId), who.recordId],
    );
  }
  const out = await Promise.all(rows.map((r) => summarise(r, who, side)));
  return out.sort((a, b) => (b.lastMessage?.at ?? '').localeCompare(a.lastMessage?.at ?? '') || a.title.localeCompare(b.title));
}

async function summarise(c: ConversationRow, who: Who, side: Side): Promise<ConversationSummary> {
  const center = await one<{ name: string }>('select name from centers where id = $1', [c.centerId]);
  const centerName = center?.name ?? '';
  let title = c.title;
  let subtitle = '';
  let otherId: string | null = null;
  if (c.kind === 'support') {
    const org = await one<{ name: string }>('select name from records where id = $1', [c.orgId]);
    if (side.side === 'staff') {
      title = org?.name ?? 'Company';
      subtitle = 'Company';
    } else {
      title = `Équipe ${centerName}`;
      subtitle = org?.name ?? '';
    }
  } else if (c.kind === 'cohort') {
    const ed = await one<{ program: string; edition: string }>(
      'select p.name as program, e.name as edition from editions e join programs p on p.id = e.program_id where e.id = $1',
      [c.editionId],
    );
    title = ed ? `${ed.program} · ${ed.edition}` : 'Cohort';
    subtitle = 'Cohort';
  } else if (c.kind === 'direct') {
    const other = await one<{ id: string; name: string }>(
      `select r.id, r.name from conversation_members m join records r on r.id = m.record_id
        where m.conversation_id = $1 and m.record_id <> $2 limit 1`,
      [c.id, who.recordId],
    );
    otherId = other?.id ?? null;
    title = other?.name ?? 'Conversation';
    const org = other ? (await orgsOf(other.id))[0]?.name : '';
    subtitle = (await isStaffOf(other?.id ?? '', c.centerId)) ? 'CEED' : (org ?? '');
  } else {
    const n = await one<{ n: number }>('select count(*)::int as n from conversation_members where conversation_id = $1', [c.id]);
    subtitle = `${n?.n ?? 0} people`;
  }

  const last = await one<{ body: string; authorName: string; at: string; authorId: string | null; deleted: boolean; hidden: boolean }>(
    `select body, author_name as "authorName", created_at as at, author_id as "authorId",
            deleted_at is not null as deleted, hidden_at is not null as hidden
       from messages where conversation_id = $1 order by created_at desc limit 1`,
    [c.id],
  );
  const read = await one<{ at: string | null }>(
    'select last_read_at as at from conversation_members where conversation_id = $1 and record_id = $2',
    [c.id, who.recordId],
  );
  const unread = await one<{ n: number }>(
    `select count(*)::int as n from messages
      where conversation_id = $1 and deleted_at is null and hidden_at is null
        and (author_id is null or author_id <> $2) and ($3::timestamptz is null or created_at > $3)`,
    [c.id, who.recordId, read?.at ?? null],
  );
  /* Sans réponse : la dernière parole vient de l'entreprise, pas de l'équipe. */
  const awaitingReply =
    side.side === 'staff' && c.kind === 'support' && Boolean(last) && !(last!.authorId && (await isStaffOf(last!.authorId, c.centerId)));

  return {
    id: c.id,
    kind: c.kind,
    centerId: c.centerId,
    centerName,
    title,
    subtitle,
    orgId: c.orgId,
    editionId: c.editionId,
    otherId,
    lastMessage: last
      ? { body: last.deleted ? '' : last.hidden ? '' : last.body.slice(0, 160), authorName: last.authorName, at: new Date(last.at).toISOString() }
      : null,
    unread: unread?.n ?? 0,
    readOnly: await readOnly(c),
    awaitingReply,
  };
}

/* ------------------------------------------------------------------ */
/* Messages                                                            */
/* ------------------------------------------------------------------ */

interface MessageRow {
  id: string;
  conversationId: string;
  authorId: string | null;
  authorName: string;
  authorOrg: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  hiddenAt: string | null;
}
const MSG_COLS = `id, conversation_id as "conversationId", author_id as "authorId", author_name as "authorName",
  author_org as "authorOrg", body, created_at as "createdAt", edited_at as "editedAt", deleted_at as "deletedAt", hidden_at as "hiddenAt"`;

const shape = (m: MessageRow, who: Who, staffHere: boolean): Message => ({
  id: m.id,
  conversationId: m.conversationId,
  authorId: m.authorId,
  authorName: m.authorName,
  authorOrg: m.authorOrg,
  /* Masqué : l'équipe le lit encore, pour savoir ce qu'elle a masqué. */
  body: m.deletedAt || (m.hiddenAt && !staffHere) ? '' : m.body,
  createdAt: new Date(m.createdAt).toISOString(),
  editedAt: m.editedAt ? new Date(m.editedAt).toISOString() : null,
  deleted: Boolean(m.deletedAt),
  hidden: Boolean(m.hiddenAt),
  mine: m.authorId === who.recordId,
});

/** Une page de messages, du plus ancien au plus récent ; `before` remonte le fil. */
export async function readMessages(
  id: string,
  who: Who,
  side: Side,
  opts: { before?: string; limit?: number } = {},
): Promise<{ conversation: ConversationSummary; messages: Message[]; more: boolean }> {
  const c = await open(id, who, side);
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const rows = await all<MessageRow>(
    `select ${MSG_COLS} from messages where conversation_id = $1 and ($2::timestamptz is null or created_at < $2)
      order by created_at desc limit $3`,
    [c.id, opts.before ?? null, limit + 1],
  );
  const staffHere = side.side === 'staff' && (await isStaffOf(who.recordId, c.centerId));
  return {
    conversation: await summarise(c, who, side),
    messages: rows.slice(0, limit).reverse().map((m) => shape(m, who, staffHere)),
    more: rows.length > limit,
  };
}

/** Au nom de quoi l'on parle dans cette conversation. */
async function voiceOf(c: ConversationRow, who: Who, side: Side): Promise<string> {
  if (side.side === 'staff') return 'CEED';
  if (c.kind === 'support') return (await one<{ name: string }>('select name from records where id = $1', [c.orgId]))?.name ?? '';
  if (c.kind === 'cohort') return (await cohortsOf(who.recordId)).find((x) => x.editionId === c.editionId)?.orgName ?? '';
  return (await orgsOf(who.recordId))[0]?.name ?? '';
}

export async function postMessage(id: string, body: string, who: Who, side: Side): Promise<Message> {
  const c = await open(id, who, side);
  if (await readOnly(c)) throw new HttpError(409, 'This programme is over: its channel can be read, not written to.');
  const text = body.trim();
  if (!text) throw new HttpError(422, 'Write something.', { body: 'Write something.' });
  if (text.length > 5000) throw new HttpError(422, 'At most 5,000 characters.', { body: 'At most 5,000 characters.' });
  /* Ceux qui le recevront ont leur ligne avant le message : il sera leur premier non lu. */
  const targets = await targetsOf(c, who);
  for (const r of targets) {
    await all(
      `insert into conversation_members (conversation_id, record_id, last_read_at) values ($1,$2,now()) on conflict do nothing`,
      [c.id, r],
    );
  }
  const mid = newId('msg');
  await all(
    `insert into messages (id, conversation_id, author_id, author_name, author_org, body) values ($1,$2,$3,$4,$5,$6)`,
    [mid, c.id, who.recordId, who.name, await voiceOf(c, who, side), text],
  );
  await all(`update conversations set last_message_at = now() where id = $1`, [c.id]);
  /* Écrire, c'est avoir lu jusque-là. */
  await markRead(c.id, who, side);
  await announce(c, who, side, text, targets);
  const row = (await one<MessageRow>(`select ${MSG_COLS} from messages where id = $1`, [mid]))!;
  return shape(row, who, side.side === 'staff');
}

export async function markRead(id: string, who: Who, side: Side): Promise<void> {
  const c = await open(id, who, side);
  await all(
    `insert into conversation_members (conversation_id, record_id, last_read_at) values ($1,$2,now())
     on conflict (conversation_id, record_id) do update set last_read_at = now()`,
    [c.id, who.recordId],
  );
  /* Lue ici, elle l'est aussi dans le centre de notifications ; la suivante en ouvrira une neuve. */
  await all(
    `update notifications set read_at = coalesce(read_at, now()), dedupe_key = null where record_id = $1 and dedupe_key = $2`,
    [who.recordId, keyOf(c.id)],
  );
}

/* ------------------------------------------------------------------ */
/* Telling people                                                       */
/* ------------------------------------------------------------------ */

const keyOf = (conversationId: string) => `msg:${conversationId}`;

/** Les gens d'une entreprise qui peuvent se connecter. */
const orgPeopleWithAccounts = async (orgId: string) =>
  (
    await all<{ id: string }>(
      `select distinct a.person_id as id from affiliations a join accounts ac on ac.record_id = a.person_id and ac.disabled_at is null
        where a.org_id = $1`,
      [orgId],
    )
  ).map((r) => r.id);

/**
 * Qui un message doit prévenir : l'autre côté.
 *   - à deux, en groupe : les autres membres ;
 *   - entreprise ↔ CEED : si l'entreprise écrit, l'équipe du centre (admins et
 *     éditeurs) et ses associés ; si l'équipe écrit, les gens de l'entreprise ;
 *   - cohorte : les autres membres de la cohorte — pas l'équipe, qui y passe
 *     quand elle veut.
 */
async function targetsOf(c: ConversationRow, who: Who): Promise<string[]> {
  let ids: string[] = [];
  if (c.kind === 'team' || c.kind === 'direct') {
    ids = (await all<{ id: string }>('select record_id as id from conversation_members where conversation_id = $1', [c.id])).map((r) => r.id);
  } else if (c.kind === 'support') {
    const people = await orgPeopleWithAccounts(c.orgId!);
    if (await isStaffOf(who.recordId, c.centerId)) ids = people;
    else {
      const team = await all<{ id: string }>(
        `select a.record_id as id from center_staff cs join accounts a on a.id = cs.account_id
          where cs.center_id = $1 and cs.role in ('admin', 'editor') and a.disabled_at is null`,
        [c.centerId],
      );
      ids = [...team.map((r) => r.id), ...people];
    }
  } else {
    const people = await cohortPeople(c.editionId!);
    const withAccounts = await all<{ id: string }>(
      `select record_id as id from accounts where record_id = any($1::text[]) and disabled_at is null`,
      [people.map((p) => p.recordId)],
    );
    ids = withAccounts.map((r) => r.id);
  }
  return [...new Set(ids)].filter((id) => id !== who.recordId);
}

/**
 * Une notification par conversation, pas une par message : tant qu'elle n'est
 * pas lue, la même ligne se met à jour — le compte, le dernier mot.
 */
async function announce(c: ConversationRow, who: Who, side: Side, text: string, targets: string[]): Promise<void> {
  try {
    const key = keyOf(c.id);
    const voice = await voiceOf(c, who, side);
    const from = side.side === 'staff' ? who.name : voice || who.name;
    for (const r of targets) {
      const staff = await isStaffOf(r, c.centerId);
      const unread = await one<{ n: number }>(
        `select count(*)::int as n from messages m join conversation_members cm on cm.conversation_id = m.conversation_id and cm.record_id = $2
          where m.conversation_id = $1 and m.deleted_at is null and m.hidden_at is null and (m.author_id is null or m.author_id <> $2)
            and (cm.last_read_at is null or m.created_at > cm.last_read_at)`,
        [c.id, r],
      );
      const n = Math.max(1, unread?.n ?? 1);
      const place = c.kind === 'cohort' ? ` · ${(await summarise(c, { recordId: r, name: '' }, staff ? { side: 'staff', centerId: c.centerId } : { side: 'member' })).title}` : '';
      const title = staff
        ? `${n} new message${n > 1 ? 's' : ''} from ${from}${place}`
        : `${n} nouveau${n > 1 ? 'x' : ''} message${n > 1 ? 's' : ''} de ${from}${place}`;
      const body = `${who.name.split(' ')[0]} : ${text.slice(0, 200)}`;
      const href = staff ? `/messages?c=${c.id}` : `/me?tab=Messages&c=${c.id}`;
      const updated = await all<{ id: string }>(
        `update notifications set title = $3, body = $4, actor_name = $5 where record_id = $1 and dedupe_key = $2 and read_at is null returning id`,
        [r, key, title, body, who.name],
      );
      if (updated.length) continue;
      /* Une notification lue ailleurs (dans le centre de notifications) libère sa clé. */
      await all(`update notifications set dedupe_key = null where record_id = $1 and dedupe_key = $2`, [r, key]);
      await notify({ recordIds: [r], kind: 'message', title, body, href, actorName: who.name, centerId: c.centerId, dedupeKey: key });
    }
  } catch {
    /* Prévenir est une suite du message, pas le message. */
  }
}

/** Le réglage « me prévenir par mail des messages non lus », oui par défaut. */
async function wantsEmails(recordId: string): Promise<boolean> {
  const row = await one<{ value: unknown }>(
    `select p.value from account_prefs p join accounts a on a.id = p.account_id where a.record_id = $1 and p.key = 'message-emails'`,
    [recordId],
  );
  return row?.value !== false;
}

/**
 * Le mail des messages non lus : une conversation restée sans lecture trente
 * minutes après sa première notification, au plus un mail par conversation et
 * par jour, jamais à qui l'a coupé dans ses réglages.
 */
export async function sendUnreadEmails(minutes = 30): Promise<number> {
  const due = await all<{ notificationId: string; recordId: string; conversationId: string; title: string; body: string; href: string; email: string; name: string; centerId: string }>(
    `select n.id as "notificationId", n.record_id as "recordId", cm.conversation_id as "conversationId", n.title, n.body, n.href,
            a.email, r.name, c.center_id as "centerId"
       from notifications n
       join accounts a on a.record_id = n.record_id and a.disabled_at is null
       join records r on r.id = n.record_id
       join conversation_members cm on cm.record_id = n.record_id and n.dedupe_key = 'msg:' || cm.conversation_id
       join conversations c on c.id = cm.conversation_id
      where n.kind = 'message' and n.read_at is null
        and n.created_at <= now() - make_interval(mins => $1)
        and (cm.emailed_at is null or (cm.emailed_at < now() - interval '1 day' and cm.emailed_at < n.created_at))`,
    [minutes],
  );
  const origin = await publicOrigin();
  let sent = 0;
  for (const d of due) {
    await all('update conversation_members set emailed_at = now() where conversation_id = $1 and record_id = $2', [d.conversationId, d.recordId]);
    if (!(await wantsEmails(d.recordId))) continue;
    const staff = await isStaffOf(d.recordId, d.centerId);
    const link = `${origin}${d.href}`;
    const first = d.name.split(/\s+/)[0] ?? '';
    /* Signé par le centre de la conversation. */
    await inCenter(d.centerId, () => post({
      kind: 'message_unread',
      to: d.email,
      toName: d.name,
      recordId: d.recordId,
      subject: d.title,
      body: staff
        ? [`Hello ${first},`, '', `${d.title}, still unread:`, '', `“${d.body}”`, '', `Read and answer: ${link}`, '', 'You can turn these emails off in your account settings.'].join('\n')
        : [`Bonjour ${first},`, '', `${d.title}, pas encore lus :`, '', `« ${d.body} »`, '', `Lire et répondre : ${link}`, '', 'Vous pouvez couper ces mails dans les paramètres de votre compte.'].join('\n'),
    }));
    sent++;
  }
  return sent;
}

async function ownMessage(messageId: string, who: Who, side: Side): Promise<MessageRow> {
  const m = await one<MessageRow>(`select ${MSG_COLS} from messages where id = $1`, [messageId]);
  if (!m) throw new HttpError(404, 'Message not found.');
  await open(m.conversationId, who, side);
  if (m.authorId !== who.recordId) throw new HttpError(403, 'Only its author can change a message.');
  if (m.deletedAt) throw new HttpError(409, 'This message was removed.');
  return m;
}

export async function editMessage(messageId: string, body: string, who: Who, side: Side): Promise<Message> {
  await ownMessage(messageId, who, side);
  const text = body.trim();
  if (!text) throw new HttpError(422, 'Write something.', { body: 'Write something.' });
  await all('update messages set body = $2, edited_at = now() where id = $1', [messageId, text.slice(0, 5000)]);
  return shape((await one<MessageRow>(`select ${MSG_COLS} from messages where id = $1`, [messageId]))!, who, side.side === 'staff');
}

export async function deleteMessage(messageId: string, who: Who, side: Side): Promise<void> {
  await ownMessage(messageId, who, side);
  await all('update messages set deleted_at = now() where id = $1', [messageId]);
}

/** L'équipe masque un message dans un canal de cohorte ou une conversation avec une entreprise. */
export async function hideMessage(messageId: string, hidden: boolean, who: Who, side: Side): Promise<void> {
  if (side.side !== 'staff') throw new HttpError(403, 'Only the CEED team moderates.');
  const m = await one<MessageRow>(`select ${MSG_COLS} from messages where id = $1`, [messageId]);
  if (!m) throw new HttpError(404, 'Message not found.');
  const c = await open(m.conversationId, who, side);
  if (c.kind !== 'cohort' && c.kind !== 'support') throw new HttpError(403, 'Only cohort channels and company conversations are moderated.');
  await all(
    `update messages set hidden_at = case when $2 then now() else null end, hidden_by = case when $2 then $3 else '' end where id = $1`,
    [messageId, hidden, who.name],
  );
}

/** Le total des non lus, pour la pastille. */
export async function unreadTotal(who: Who, side: Side): Promise<number> {
  return (await listConversations(who, side)).reduce((n, c) => n + c.unread, 0);
}

/* ------------------------------------------------------------------ */
/* Who one may write to                                                 */
/* ------------------------------------------------------------------ */

export interface Contact {
  kind: 'direct' | 'support';
  /** direct : la personne ; support : l'entreprise. */
  id: string;
  name: string;
  detail: string;
  centerId?: string;
}

export async function contactsOf(who: Who, side: Side, q = ''): Promise<Contact[]> {
  const like = `%${q.trim().toLowerCase()}%`;
  if (side.side === 'staff') {
    const staff = await all<{ id: string; name: string; role: string }>(
      `select r.id, r.name, cs.role from center_staff cs join accounts a on a.id = cs.account_id join records r on r.id = a.record_id
        where cs.center_id = $1 and a.disabled_at is null and r.id <> $2 and lower(r.name) like $3 order by r.name`,
      [side.centerId, who.recordId, like],
    );
    const orgs = q.trim()
      ? await all<{ id: string; name: string }>(
          `select r.id, r.name from center_members cm join records r on r.id = cm.record_id
            where cm.center_id = $1 and r.kind = 'org' and r.deleted_at is null and lower(r.name) like $2 order by r.name limit 20`,
          [side.centerId, like],
        )
      : [];
    return [
      ...staff.map((s) => ({ kind: 'direct' as const, id: s.id, name: s.name, detail: `CEED · ${s.role}` })),
      ...orgs.map((o) => ({ kind: 'support' as const, id: o.id, name: o.name, detail: 'Company' })),
    ];
  }
  const out: Contact[] = [];
  for (const org of await orgsOf(who.recordId)) {
    for (const centerId of await centersOfOrg(org.id)) {
      const center = await one<{ name: string }>('select name from centers where id = $1', [centerId]);
      out.push({ kind: 'support', id: org.id, name: `Équipe ${center?.name ?? 'CEED'}`, detail: org.name, centerId });
    }
  }
  const seen = new Set<string>([who.recordId]);
  for (const x of await cohortsOf(who.recordId)) {
    const prog = await one<{ name: string }>('select p.name from editions e join programs p on p.id = e.program_id where e.id = $1', [x.editionId]);
    for (const p of await cohortPeople(x.editionId)) {
      if (seen.has(p.recordId) || !p.name.toLowerCase().includes(q.trim().toLowerCase())) continue;
      seen.add(p.recordId);
      out.push({ kind: 'direct', id: p.recordId, name: p.name, detail: `${p.orgName} · ${prog?.name ?? ''}` });
    }
  }
  return out;
}
