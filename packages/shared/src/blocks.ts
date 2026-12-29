import { z } from 'zod';
import { contactProblem, type ContactProblem } from './contact.js';
import { fieldI18nMapSchema, formLangFields, pageI18nMapSchema } from './formLang.js';

/**
 * Block types. Only the five recruitment-and-selection types are implemented;
 * the rest are declared so the enum and the library are stable from day one.
 */
export const BLOCK_TYPES = [
  'sourcing',
  'application',
  'evaluation',
  'committee',
  'selection',
  'workshop',
  'mentoring',
  'deliverable',
  'one_to_one',
  'experts',
  'event',
  'campaign',
  'meeting',
  'custom',
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];

export const blockTypeSchema = z.enum(BLOCK_TYPES);

/** The five types the builder can currently create and configure. */
export const IMPLEMENTED_BLOCK_TYPES = [
  'sourcing',
  'application',
  'evaluation',
  'committee',
  'selection',
  'deliverable',
  'one_to_one',
  'experts',
] as const satisfies readonly BlockType[];

export type ImplementedBlockType = (typeof IMPLEMENTED_BLOCK_TYPES)[number];

export interface BlockTypeMeta {
  type: BlockType;
  label: string;
  /** One line, written from the operator's side of the screen. */
  blurb: string;
  icon: string;
  implemented: boolean;
}

export const BLOCK_TYPE_META: Record<BlockType, BlockTypeMeta> = {
  sourcing: {
    type: 'sourcing',
    label: 'Sourcing',
    blurb: 'Open the call and track where candidates come from.',
    icon: 'megaphone',
    implemented: true,
  },
  application: {
    type: 'application',
    label: 'Application',
    blurb: 'Publish a form. Every submission creates a candidate.',
    icon: 'form',
    implemented: true,
  },
  evaluation: {
    type: 'evaluation',
    label: 'Evaluation',
    blurb: 'Score candidates against weighted criteria.',
    icon: 'star',
    implemented: true,
  },
  committee: {
    type: 'committee',
    label: 'Selection committee',
    blurb: 'Say who reviews and which startups they take — on a date, or spread over days.',
    icon: 'gavel',
    implemented: true,
  },
  selection: {
    type: 'selection',
    label: 'Selection',
    blurb: 'Cut the funnel. Publishes who moves on and who does not.',
    icon: 'filter',
    implemented: true,
  },
  workshop: { type: 'workshop', label: 'Workshop', blurb: 'Coming later.', icon: 'presentation', implemented: false },
  mentoring: { type: 'mentoring', label: 'Mentoring', blurb: 'Coming later.', icon: 'compass', implemented: false },
  deliverable: {
    type: 'deliverable',
    label: 'Deliverables',
    blurb: 'Ask the startups still in for documents and figures, and follow who has sent what.',
    icon: 'file',
    implemented: true,
  },
  one_to_one: {
    type: 'one_to_one',
    label: 'One to One',
    blurb: 'Meetings between each startup and a mentor or an expert — with a report filled in on the spot.',
    icon: 'users',
    implemented: true,
  },
  experts: {
    type: 'experts',
    label: 'Experts',
    blurb: 'Open a directory of experts to the cohort, so the startups can reach them.',
    icon: 'compass',
    implemented: true,
  },
  event: { type: 'event', label: 'Event', blurb: 'Coming later.', icon: 'calendar', implemented: false },
  campaign: { type: 'campaign', label: 'Campaign', blurb: 'Coming later.', icon: 'send', implemented: false },
  meeting: { type: 'meeting', label: 'Meeting', blurb: 'Coming later.', icon: 'users', implemented: false },
  custom: { type: 'custom', label: 'Custom', blurb: 'Coming later.', icon: 'square', implemented: false },
};

export const BLOCK_LIBRARY: { group: string; types: BlockType[] }[] = [
  { group: 'Recruitment & selection', types: ['sourcing', 'application', 'evaluation', 'committee', 'selection'] },
  /* Le One to One prend la place du « Mentoring » prévu et jamais construit :
     un rendez-vous de mentoring en est un, avec un mentor. */
  { group: 'Program delivery', types: ['workshop', 'one_to_one', 'deliverable', 'experts', 'event'] },
  { group: 'Coordination', types: ['campaign', 'meeting', 'custom'] },
];

/* ------------------------------------------------------------------ */
/* Form fields — shared by the application questionnaire               */
/* ------------------------------------------------------------------ */

export const FIELD_TYPES = [
  'short_text',
  'long_text',
  'email',
  'phone',
  'url',
  'number',
  'date',
  'select',
  'multiselect',
  'file',
  /** Une case à cocher pour accepter le texte de la question (données personnelles, règlement…). */
  'consent',
  /**
   * Plusieurs questions qui vont ensemble, répétables au besoin : un fondateur
   * (nom, rôle, LinkedIn), autant de fois qu'il y a de fondateurs.
   */
  'group',
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

/**
 * Les réponses qui disent comment joindre quelqu'un. Un juré ou un mentor lit
 * la candidature, jamais ces lignes-là : la fiche les tient pour privées, et
 * la candidature ne doit pas les laisser passer par une autre porte.
 */
export const CONTACT_FIELD_TYPES: readonly FieldType[] = ['email', 'phone'];

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  short_text: 'Short answer',
  long_text: 'Long answer',
  email: 'Email',
  phone: 'Phone',
  url: 'Link',
  number: 'Number',
  date: 'Date',
  select: 'Single choice',
  multiselect: 'Multiple choice',
  file: 'File upload',
  consent: 'Consent / agreement (tick box)',
  group: 'Group of questions (repeatable)',
};

/** Ce qu'une question d'un groupe peut être : pas un groupe dans le groupe, pas une case d'acceptation. */
export const GROUP_CHILD_TYPES: readonly FieldType[] = FIELD_TYPES.filter((t) => t !== 'group' && t !== 'consent');

/** Les types qu'une pièce demandée ne propose pas : accepter un texte n'est pas une pièce. */
export const NOT_IN_DELIVERABLES: readonly FieldType[] = ['consent', 'group'];

/** Anything bigger is refused rather than silently truncated. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * « Affichée seulement si » : une seule règle, sur une question placée avant.
 * Pas de ET/OU : une règle se lit d'un coup d'œil, et couvre presque tout.
 */
export const SHOW_IF_OPS = ['is', 'is_not', 'includes', 'answered', 'empty'] as const;
export type ShowIfOp = (typeof SHOW_IF_OPS)[number];
export const showIfSchema = z.object({
  fieldId: z.string().min(1),
  op: z.enum(SHOW_IF_OPS),
  value: z.string().default(''),
});
export type ShowIf = z.infer<typeof showIfSchema>;

const baseFieldSchema = z.object({
  id: z.string(),
  type: z.enum(FIELD_TYPES),
  label: z.string().min(1),
  help: z.string().default(''),
  required: z.boolean().default(false),
  options: z.array(z.string()).default([]),
  /** Shown as a column in the candidates table by default. */
  showInTable: z.boolean().default(false),
  /** Which page of the form the question sits on. Ignored on a one-page form. */
  pageId: z.string().default(''),
  /**
   * Le champ de la fiche d'organisation qui la préremplit — et que la réponse
   * envoyée met à jour —, ou rien. Une clé de PROFILE_SOURCES (profile.ts),
   * `attr:<id>` pour un attribut ajouté par CEED, `kpi:<clé>` pour un KPI.
   */
  fromProfile: z.string().optional(),
  /** Pour un KPI : la période demandée (« 2025 »). Vide : la période en cours à l'envoi. */
  fromPeriod: z.string().optional(),
  /**
   * Pour une question « fichier » : le modèle que CEED dépose, que la personne
   * télécharge, remplit et renvoie. Un seul par question.
   */
  template: z.object({ uploadId: z.string(), filename: z.string() }).optional(),
  /** N'accepter en retour qu'un fichier du format du modèle (un Excel pour un Excel). */
  templateFormatOnly: z.boolean().optional(),
  /** Affichée seulement si une question d'avant a telle réponse. Sans règle : toujours. */
  showIf: showIfSchema.optional(),
  /** Ses traductions, langue par langue. Les réponses, elles, restent dans la langue principale. */
  i18n: fieldI18nMapSchema,
  /**
   * Quand la question est entrée dans le formulaire — posé par le serveur à
   * l'enregistrement, jamais par la page. Absent : une question d'avant ce
   * réglage, tenue pour ancienne. Sert à la relance (voir `followUpFieldIds`).
   */
  addedAt: z.string().optional(),
  /**
   * Quand son sens a changé pour la dernière fois (intitulé, type, choix…) —
   * posé par le serveur comme `addedAt`. Une réponse envoyée avant est à revoir.
   */
  changedAt: z.string().optional(),
});

export const formFieldSchema = baseFieldSchema.extend({
  /** Un groupe : ses questions à lui. La réponse est un objet { idQuestion: valeur }, ou une liste d'objets s'il se répète. */
  fields: z.array(baseFieldSchema).optional(),
  /** Un groupe qu'on remplit autant de fois qu'il faut (trois fondateurs, cinq associés). */
  repeatable: z.boolean().optional(),
  /** Le nom d'une entrée, au singulier : « Fondateur » — on lit « Fondateur 1 », « Fondateur 2 ». */
  each: z.string().optional(),
});

/*
 * Une case d'acceptation non cochée n'est pas une réponse, et un groupe dont
 * rien n'est rempli non plus — d'où la descente dans les objets et les listes
 * (un fichier, lui, compte dès qu'il est là).
 */
const blankAnswer = (value: unknown): boolean => {
  if (value === null || value === undefined || value === false) return true;
  if (typeof value === 'string') return !value.trim();
  if (Array.isArray(value)) return value.every(blankAnswer);
  if (typeof value === 'object') return !('uploadId' in value) && Object.values(value).every(blankAnswer);
  return false;
};

/** Les entrées d'un groupe où quelque chose est rempli — une entrée vide n'existe pas. */
export function groupEntries(field: Pick<FormField, 'repeatable'>, value: unknown): Record<string, unknown>[] {
  const list = field.repeatable ? (Array.isArray(value) ? value : []) : value && typeof value === 'object' && !Array.isArray(value) ? [value] : [];
  return list.filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object' && !blankAnswer(e));
}

/** Une entrée commencée à qui il manque une question obligatoire du groupe. */
const groupIncomplete = (field: FormField, value: unknown): boolean =>
  field.type === 'group' && groupEntries(field, value).some((e) => (field.fields ?? []).some((c) => c.required && blankAnswer(e[c.id])));

/** Une règle tenue par une réponse donnée. */
export function conditionMet(rule: ShowIf, value: unknown): boolean {
  const text = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
  switch (rule.op) {
    case 'answered':
      return !blankAnswer(value);
    case 'empty':
      return blankAnswer(value);
    case 'includes':
      return Array.isArray(value) ? value.map(text).includes(rule.value) : text(value) === rule.value;
    case 'is':
      return Array.isArray(value) ? value.length === 1 && text(value[0]) === rule.value : text(value) === rule.value;
    case 'is_not':
      return Array.isArray(value) ? !value.map(text).includes(rule.value) : text(value) !== rule.value;
  }
}

/**
 * La règle d'une question telle qu'elle vaut encore : rien quand la question
 * dont elle dépend n'existe plus, n'est plus avant elle, ou n'a plus l'option
 * attendue — la question redevient toujours visible plutôt que de disparaître
 * pour une raison que personne ne voit.
 */
export function liveRule(field: Pick<FormField, 'id' | 'showIf'>, fields: readonly Pick<FormField, 'id' | 'type' | 'options'>[]): ShowIf | null {
  const rule = field.showIf;
  if (!rule) return null;
  const at = fields.findIndex((f) => f.id === field.id);
  const parentAt = fields.findIndex((f) => f.id === rule.fieldId);
  if (parentAt < 0 || (at >= 0 && parentAt >= at)) return null;
  const parent = fields[parentAt]!;
  if ((rule.op === 'is' || rule.op === 'is_not' || rule.op === 'includes') && (parent.type === 'select' || parent.type === 'multiselect')) {
    if (!parent.options.includes(rule.value)) return null;
  }
  return rule;
}

/**
 * Les questions qu'on voit avec ces réponses, dans l'ordre du formulaire. En
 * chaîne : une question qui dépend d'une question cachée l'est aussi.
 * `fields` est le formulaire entier — toutes pages confondues.
 */
export function shownFieldIds(fields: readonly FormField[], answers: Record<string, unknown>): Set<string> {
  const shown = new Set<string>();
  for (const field of fields) {
    const rule = liveRule(field, fields);
    if (!rule || (shown.has(rule.fieldId) && conditionMet(rule, answers[rule.fieldId]))) shown.add(field.id);
  }
  return shown;
}

/**
 * L'ordre des questions d'un formulaire en tableau, où les questions de base et
 * celles que le centre ajoute se mêlent : `core:<clé>`, ou l'id d'une question
 * ajoutée. Vide : l'ordre par défaut, les questions de base d'abord.
 */
export const questionOrderSchema = z.array(z.string().max(80)).max(300).default([]);

export type QuestionSlot<K extends string, F> = { id: string; core: K; field?: undefined } | { id: string; core?: undefined; field: F };

/**
 * Les questions dans l'ordre réglé. Ce que l'ordre ne cite pas — une question
 * ajoutée depuis, une question de base nouvelle — vient après, dans l'ordre par
 * défaut ; ce qu'il cite et qui n'existe plus est ignoré.
 */
export function orderedQuestions<K extends string, F extends { id: string }>(
  order: readonly string[] | undefined,
  coreKeys: readonly K[],
  fields: readonly F[],
): QuestionSlot<K, F>[] {
  const all = new Map<string, QuestionSlot<K, F>>();
  for (const k of coreKeys) all.set(`core:${k}`, { id: `core:${k}`, core: k });
  for (const f of fields) if (!all.has(f.id)) all.set(f.id, { id: f.id, field: f });
  const out: QuestionSlot<K, F>[] = [];
  const seen = new Set<string>();
  for (const id of [...(order ?? []), ...all.keys()]) {
    const slot = all.get(id);
    if (slot && !seen.has(id)) {
      seen.add(id);
      out.push(slot);
    }
  }
  return out;
}

/** Les réponses sans celles des questions cachées : une réponse donnée puis cachée ne part pas. */
export function shownAnswers(fields: readonly FormField[], answers: Record<string, unknown>): Record<string, unknown> {
  const shown = shownFieldIds(fields, answers);
  const known = new Set(fields.map((f) => f.id));
  return Object.fromEntries(Object.entries(answers).filter(([id]) => !known.has(id) || shown.has(id)));
}

/** Où en est un formulaire : les questions répondues, parmi celles qu'on voit. */
export function formProgress(fields: readonly FormField[], answers: Record<string, unknown>): { done: number; total: number } {
  const shown = shownFieldIds(fields, answers);
  const visible = fields.filter((f) => shown.has(f.id));
  return { done: visible.filter((f) => !blankAnswer(answers[f.id])).length, total: visible.length };
}

/** Les questions obligatoires restées vides, parmi celles qu'on voit. */
export function missingRequired(fields: readonly FormField[], answers: Record<string, unknown>): FormField[] {
  const shown = shownFieldIds(fields, answers);
  /* Un groupe : au moins une entrée s'il est obligatoire, et chaque entrée commencée complète. */
  return fields.filter((f) => shown.has(f.id) && ((f.required && blankAnswer(answers[f.id])) || groupIncomplete(f, answers[f.id])));
}

/**
 * Les cases d'acceptation obligatoires, posées et pas encore cochées : tant
 * qu'il en reste, le bouton d'envoi attend. Le serveur refuse de toute façon
 * (une case non cochée est une réponse manquante).
 */
export function pendingConsents(fields: readonly FormField[], answers: Record<string, unknown>): FormField[] {
  const shown = shownFieldIds(fields, answers);
  return fields.filter((f) => f.type === 'consent' && f.required && shown.has(f.id) && answers[f.id] !== true);
}

/**
 * Les adresses et numéros faux d'un formulaire, question par question — y
 * compris dans chaque entrée d'un groupe (le problème est rangé sous le groupe).
 */
export function contactProblemsOf(fields: readonly FormField[], answers: Record<string, unknown>): Record<string, Exclude<ContactProblem, ''>> {
  const out: Record<string, Exclude<ContactProblem, ''>> = {};
  for (const f of fields) {
    if (f.type === 'group') {
      for (const entry of groupEntries(f, answers[f.id])) {
        for (const c of f.fields ?? []) {
          const problem = contactProblem(c.type, entry[c.id]);
          if (problem) out[f.id] = problem;
        }
      }
      continue;
    }
    const problem = contactProblem(f.type, answers[f.id]);
    if (problem) out[f.id] = problem;
  }
  return out;
}

/** Une réponse en texte, pour la lire dans une fiche ou un tableau. */
export function answerText(value: unknown): string {
  if (value === true) return '✓ Accepted';
  if (value === false || value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    /* Des entrées de groupe (trois fondateurs) se séparent plus nettement que des choix. */
    const entries = value.some((v) => v && typeof v === 'object' && !('filename' in v));
    return value.map(answerText).filter(Boolean).join(entries ? ' ; ' : ', ');
  }
  if (typeof value === 'object') {
    /* Un fichier se lit par son nom ; une entrée de groupe, par ses réponses. */
    if ('filename' in value) return String((value as { filename: unknown }).filename);
    return Object.values(value).map(answerText).filter(Boolean).join(' · ');
  }
  return String(value);
}

/** La règle en quelques mots, pour le badge d'une question fermée : « If Secteur = Agritech ». */
export function ruleSaid(rule: ShowIf, fields: readonly Pick<FormField, 'id' | 'label'>[]): string {
  const parent = fields.find((f) => f.id === rule.fieldId)?.label ?? 'a question';
  const short = parent.length > 28 ? `${parent.slice(0, 27)}…` : parent;
  switch (rule.op) {
    case 'is':
      return `If ${short} = ${rule.value}`;
    case 'is_not':
      return `If ${short} ≠ ${rule.value}`;
    case 'includes':
      return `If ${short} includes ${rule.value}`;
    case 'answered':
      return `If ${short} is answered`;
    case 'empty':
      return `If ${short} is empty`;
  }
}

/** L'extension d'un nom de fichier, en minuscules, sans le point — « xlsx ». */
export const extensionOf = (filename: string): string => {
  const dot = filename.lastIndexOf('.');
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
};

/**
 * Ce qu'un fichier renvoyé doit être quand la question exige le format de son
 * modèle — les extensions sœurs comprises (un .xls pour un .xlsx).
 */
export function acceptedExtensions(field: Pick<FormField, 'template' | 'templateFormatOnly'>): string[] | null {
  if (!field.template || !field.templateFormatOnly) return null;
  const ext = extensionOf(field.template.filename);
  if (!ext) return null;
  const FAMILIES = [['xlsx', 'xls', 'xlsm', 'ods', 'csv'], ['docx', 'doc', 'odt', 'rtf'], ['pptx', 'ppt', 'odp'], ['pdf']];
  return FAMILIES.find((f) => f.includes(ext)) ?? [ext];
}

export type FormField = z.infer<typeof formFieldSchema>;

/**
 * La date d'ajout de chaque question, posée par le serveur : une question
 * déjà là garde la sienne (ou n'en a pas, si elle date d'avant), une question
 * nouvelle prend `now`. Ce que la page envoie pour `addedAt` est ignoré.
 */
export function stampAddedAt<F extends { id: string; addedAt?: string; changedAt?: string }>(before: readonly F[] | undefined, after: readonly F[], now = new Date().toISOString()): F[] {
  const known = new Map((before ?? []).map((f) => [f.id, f]));
  return after.map((f) => {
    const prev = known.get(f.id);
    const { addedAt: _ignored, changedAt: _ignoredToo, ...rest } = f;
    const addedAt = prev ? prev.addedAt : now;
    /* Une question déjà là dont le sens a changé : la date de la modification. */
    const changedAt = prev ? (questionChanged(prev, f) ? now : prev.changedAt) : undefined;
    return { ...rest, ...(addedAt ? { addedAt } : {}), ...(changedAt ? { changedAt } : {}) } as F;
  });
}

/**
 * Ce qui change le sens d'une question, et donc ce qu'on a pu y répondre :
 * son intitulé, son type, ses choix, les questions d'un groupe, et le passage
 * en « obligatoire ». Pas le texte d'aide, les traductions, la page, la
 * colonne du tableau ni la condition d'affichage.
 */
function questionChanged(before: object, after: object): boolean {
  type Q = { type?: string; label?: string; options?: string[]; required?: boolean; fields?: Q[] };
  const sense = (q: Q): unknown => ({
    type: q.type ?? '',
    label: (q.label ?? '').trim(),
    options: (q.options ?? []).map((o) => o.trim()),
    fields: (q.fields ?? []).map((c) => ({ id: (c as { id?: string }).id, ...(sense(c) as object), required: Boolean(c.required) })),
  });
  const b = before as Q;
  const a = after as Q;
  if (Boolean(a.required) && !b.required) return true;
  return JSON.stringify(sense(b)) !== JSON.stringify(sense(a));
}

/** La dernière fois qu'une question a bougé : ajoutée ou modifiée. */
export function questionStamp(field: Pick<FormField, 'addedAt' | 'changedAt'> | undefined): number {
  return Math.max(Date.parse(field?.addedAt ?? '') || 0, Date.parse(field?.changedAt ?? '') || 0);
}

/**
 * Les questions qu'une réponse envoyée n'a pas pu voir telles qu'elles sont :
 * ajoutées après son envoi et restées sans réponse, ou modifiées après son
 * envoi et pas répondues depuis (`answeredAt` : quand la personne a répondu à
 * chaque question par un lien de relance), ou reposées à la main par l'équipe
 * (`asked`). Toutes, qu'on les voie ou non
 * aujourd'hui — une nouvelle question peut dépendre d'une autre.
 */
export function newFieldIdsSince(
  fields: readonly FormField[],
  answers: Record<string, unknown>,
  submittedAt: string | null | undefined,
  answeredAt: Record<string, string> = {},
  asked: readonly string[] = [],
): string[] {
  if (!submittedAt) return [];
  const sent = Date.parse(submittedAt);
  if (Number.isNaN(sent)) return [];
  return fields
    .filter((f) => {
      /* Reposée à la main par l'équipe, et pas encore répondue depuis. */
      if (asked.includes(f.id)) return true;
      if (f.addedAt && Date.parse(f.addedAt) > sent && blankAnswer(answers[f.id])) return true;
      const changed = Date.parse(f.changedAt ?? '') || 0;
      return changed > sent && changed > (Date.parse(answeredAt[f.id] ?? '') || 0);
    })
    .map((f) => f.id);
}

/**
 * Parmi elles, celles qui sont à revoir parce qu'elles ont été modifiées — et
 * non parce qu'elles sont nouvelles et vides : la personne y a déjà répondu,
 * ou elles existaient quand elle a répondu.
 */
export function changedFieldIdsSince(
  fields: readonly FormField[],
  answers: Record<string, unknown>,
  submittedAt: string | null | undefined,
  answeredAt: Record<string, string> = {},
  asked: readonly string[] = [],
): string[] {
  const fresh = new Set(newFieldIdsSince(fields, answers, submittedAt, answeredAt, asked));
  const sent = Date.parse(submittedAt ?? '');
  return fields.filter((f) => fresh.has(f.id) && !(f.addedAt && Date.parse(f.addedAt) > sent && blankAnswer(answers[f.id]))).map((f) => f.id);
}

/**
 * Ce qu'il reste à compléter, pour une réponse : les questions nouvelles ou
 * modifiées (`newFieldIdsSince`) que cette personne voit, avec ses réponses.
 * Une case d'acceptation non obligatoire ne compte pas — rien n'y manque.
 */
export function followUpFieldIds(
  fields: readonly FormField[],
  answers: Record<string, unknown>,
  submittedAt: string | null | undefined,
  answeredAt: Record<string, string> = {},
  asked: readonly string[] = [],
): string[] {
  const fresh = new Set(newFieldIdsSince(fields, answers, submittedAt, answeredAt, asked));
  if (!fresh.size) return [];
  const shown = shownFieldIds(fields, answers);
  return fields.filter((f) => fresh.has(f.id) && shown.has(f.id) && !(f.type === 'consent' && !f.required)).map((f) => f.id);
}

/** Une réponse vide, au sens des formulaires (une case non cochée, un groupe sans rien). */
export const isBlankAnswer = (value: unknown): boolean => blankAnswer(value);

/** A step of a multi-page form. */
export const formPageSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  intro: z.string().default(''),
  i18n: pageI18nMapSchema,
});

export type FormPage = z.infer<typeof formPageSchema>;

/* ------------------------------------------------------------------ */
/* Per-type configuration                                              */
/* ------------------------------------------------------------------ */

/**
 * A status a block can put on a candidate. Configurable per block, because the
 * vocabulary differs between a screening and a jury day.
 */
export const blockOutcomeSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  tone: z.enum(['ok', 'warn', 'stop', 'neutral']).default('neutral'),
  /** Proposed automatically once the score reaches this. Null = never proposed. */
  minScore: z.number().nullable().default(null),
  /**
   * What a panel that did not agree lands on. Designated rather than inferred:
   * the fallback of a score grid is its worst band, and "we did not agree" must
   * not mean "rejected".
   */
  whenSplit: z.boolean().default(false),
});

export type BlockOutcome = z.infer<typeof blockOutcomeSchema>;

export const DEFAULT_OUTCOMES: BlockOutcome[] = [
  { id: 'retained', label: 'Retained', tone: 'ok', minScore: 70, whenSplit: false },
  { id: 'hold', label: 'Waitlist', tone: 'warn', minScore: 55, whenSplit: true },
  { id: 'rejected', label: 'Not retained', tone: 'stop', minScore: null, whenSplit: false },
];

/**
 * How a panel's votes become one status. A strict majority of the votes cast —
 * more than half, not merely the most — or everybody agreeing. Anything else
 * lands on the status marked `whenSplit`.
 */
export const VOTE_RULES = ['majority', 'unanimous'] as const;
export type VoteRule = (typeof VOTE_RULES)[number];

export interface VoteTally {
  outcomeId: string | null;
  votes: number;
  cast: number;
  /** True when the rule was not met and the fallback answered instead. */
  split: boolean;
}

export function tallyVotes(votes: string[], outcomes: BlockOutcome[], rule: VoteRule): VoteTally {
  const cast = votes.filter(Boolean).length;
  const fallback = outcomes.find((o) => o.whenSplit)?.id ?? null;
  if (!cast) return { outcomeId: null, votes: 0, cast: 0, split: false };

  const counts = new Map<string, number>();
  for (const vote of votes.filter(Boolean)) counts.set(vote, (counts.get(vote) ?? 0) + 1);
  const [top, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];

  const met = rule === 'unanimous' ? count === cast : count > cast / 2;
  return met
    ? { outcomeId: top, votes: count, cast, split: false }
    : { outcomeId: fallback, votes: count, cast, split: true };
}

/**
 * Whether reviewers may still file anything. An empty date is no deadline —
 * never a closed door, which is why both sides are checked separately.
 */
export function windowState(
  opensAt: string | null,
  closesAt: string | null,
  today = new Date().toISOString().slice(0, 10),
): 'open' | 'not_open' | 'closed' {
  if (opensAt && opensAt > today) return 'not_open';
  if (closesAt && closesAt < today) return 'closed';
  return 'open';
}

/**
 * Who decides whether a brick is open to the outside. `auto` reads the dates,
 * which is the normal case; the other two are a hand laid on it, and a hand
 * beats a plan in **both** directions — forcing it open is the only way to let
 * one latecomer through without moving a deadline already published.
 */
export const BRICK_VISIBILITY = ['auto', 'open', 'closed'] as const;
export type BrickVisibility = (typeof BRICK_VISIBILITY)[number];

/** The window and the override a brick carries, whatever kind of brick it is. */
export interface BrickWindow {
  opensAt: string | null;
  closesAt: string | null;
  visibility: BrickVisibility;
  /** When the override was set, which is the date a visitor is shown. */
  visibilitySetAt: string | null;
  /**
   * The first time this door was ever open. Never cleared.
   *
   * Without it a brick that has been live and is shut again falls back to
   * *scheduled*, which reads as never started. Closed is a state you reach, and
   * reaching it has to be remembered.
   */
  openedAt: string | null;
}

/**
 * Where a brick stands, in one word. Four, and each earns its place: the first
 * says the brick has nothing in it yet, and the other three say whether the
 * door is passable today and — when it is not — which side of the window we are
 * on. Derived, never stored.
 */
export const BRICK_STATUSES = ['not_configured', 'scheduled', 'live', 'closed'] as const;
export type BrickStatus = (typeof BRICK_STATUSES)[number];

export const BRICK_STATUS_LABEL: Record<BrickStatus, string> = {
  not_configured: 'Not set up yet',
  scheduled: 'Scheduled',
  live: 'Live',
  closed: 'Closed',
};

export const BRICK_STATUS_TONE: Record<BrickStatus, 'ok' | 'info' | 'warn' | ''> = {
  not_configured: '',
  scheduled: 'info',
  live: 'ok',
  closed: 'warn',
};

/**
 * Where a configured brick stands against its own window.
 *
 * A lifecycle rather than a reading of dates: **closed is a state you reach**,
 * not the one you start in. A brick that has what it needs but has never been
 * opened is *scheduled* — ready and waiting — whether or not a date says when.
 * Calling that one "closed" read as *finished* and made a jury day planned for
 * the 28th look like a round that was already over.
 *
 * Closing it by hand is the exception, and an honest one: you meant it.
 *
 * It still takes a date or a hand to open a brick. Silence is not consent — it
 * is simply no longer mistaken for an ending.
 */
export function brickStatus(
  config: BrickWindow,
  configured: boolean,
  today = new Date().toISOString().slice(0, 10),
): BrickStatus {
  if (!configured) return 'not_configured';
  if (config.visibility === 'open') return 'live';
  if (config.visibility === 'closed') return 'closed';
  if (config.opensAt && config.opensAt > today) return 'scheduled';
  if (config.closesAt && config.closesAt < today) return 'closed';
  if (config.opensAt || config.closesAt) return 'live';
  // No dates and nothing held: shut. Which word depends on whether this door
  // has ever been open — never started is not the same as over.
  return config.openedAt ? 'closed' : 'scheduled';
}

/**
 * The closing date a door is being held open past, or null.
 *
 * Holding a door open ignores the dates, which is the point of the toggle and
 * what the drawer says in as many words. But a badge reading only "Live" left
 * a jury day whose closing date had gone by looking like one that was simply
 * still running, and the only way to find out otherwise was to open the block
 * and read. This is what a card needs to say so instead.
 */
export const heldOpenPast = (
  config: BrickWindow,
  today = new Date().toISOString().slice(0, 10),
): string | null =>
  config.visibility === 'open' && config.closesAt && config.closesAt < today ? config.closesAt : null;

/** The date to show beside a closed brick: the act if there was one, else the plan. */
export const brickClosedOn = (config: BrickWindow): string | null =>
  config.visibility === 'closed' ? config.visibilitySetAt : config.closesAt;

/** The fields every brick with a window carries, with their defaults. */
export const brickWindowFields = {
  opensAt: z.string().nullable().default(null),
  closesAt: z.string().nullable().default(null),
  visibility: z.enum(BRICK_VISIBILITY).default('auto'),
  visibilitySetAt: z.string().nullable().default(null),
  openedAt: z.string().nullable().default(null),
};


/** The status a score earns: the best band it reaches. No score, no status. */
export function proposedOutcome(score: number | null, outcomes: BlockOutcome[]): string | null {
  if (score === null) return null;
  const bands = outcomes
    .filter((o) => o.minScore !== null)
    .sort((a, b) => (b.minScore ?? 0) - (a.minScore ?? 0));
  return bands.find((o) => score >= (o.minScore ?? 0))?.id ?? outcomes[outcomes.length - 1]?.id ?? null;
}

/* ------------------------------------------------------------------ */
/* Sourcing — the outreach that opens the call                         */
/* ------------------------------------------------------------------ */

/** A channel's id travels in the form's ?via=, so it has to survive a URL. */
export function channelSlug(label: string): string {
  return (
    label
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'channel'
  );
}

/**
 * Where the call is pushed. A channel is a thing rather than a tag because it
 * carries a link: the form stamps the candidate with it, so attribution stops
 * depending on what an applicant remembers.
 */
export const sourcingChannelSchema = z.preprocess(
  // Channels used to be bare strings. An old block still reads.
  (raw) => (typeof raw === 'string' ? { id: channelSlug(raw), label: raw } : raw),
  z.object({
    id: z.string().min(1),
    label: z.string().min(1),
  }),
);

export type SourcingChannel = z.infer<typeof sourcingChannelSchema>;

/**
 * Who the call is written to, as a question asked of the directory rather than a
 * list of addresses. Roles and tags widen it; named records add to whatever they
 * catch.
 */
export const sourcingAudienceSchema = z.object({
  roles: z.array(z.string()).default([]),
  tags: z.array(z.string()).default([]),
  /** Organisations or people picked one by one, on top of the filter. */
  recordIds: z.array(z.string()).default([]),
});

export type SourcingAudience = z.infer<typeof sourcingAudienceSchema>;

/**
 * La première connexion, quand la personne n'en a pas encore.
 *
 * Composed in one place so the preview and the sender write the same
 * paragraph. It travels inside the letter that gives it a reason to exist: a
 * password arriving on its own, an hour before or after the message it is for,
 * reads as two systems talking past each other — and the recipient opens the
 * wrong one first.
 */
export const ACCESS_DEFAULT = `Votre première connexion :
    {{email}}
    {{motdepasse}}
Il vous sera demandé de le remplacer.`;

/** The two names that paragraph may carry, and nothing else. */
/**
 * L'objet d'une lettre, et pourquoi c'est un champ et non une constante.
 *
 * Ce que CEED écrit dans un corps de message lui appartient depuis le début ;
 * l'objet, lui, était fabriqué dans le code — « Due diligence admin — Rafid
 * Tech » — c'est-à-dire la seule ligne que le destinataire lit avant de
 * décider s'il ouvre. Elle est maintenant un gabarit comme les autres, avec
 * les mêmes variables, et ces valeurs ne sont que les défauts : exactement ce
 * qui partait avant, pour que rien ne change tant que personne n'y touche.
 */
export const SUBJECT_DELIVERABLE_REQUEST = '{{phase}} — {{startup}}';
export const SUBJECT_DELIVERABLE_REMINDER = '{{phase}} — {{startup}}';
export const SUBJECT_DELIVERABLE_REJECTED = '{{phase}} — {{piece}} à renvoyer';
export const SUBJECT_SELECTION = '{{phase}} — {{startup}}';
export const SUBJECT_COMMITTEE_JURY = '{{phase}} — {{panel}}';
export const SUBJECT_COMMITTEE_STARTUP = '{{phase}} — {{startup}}';
export const SUBJECT_APPLICATION_RECEIVED = '{{programme}} — candidature de {{startup}}';
export const SUBJECT_APPLICATION_SUBMITTED = '{{startup}} a candidaté — {{appel}}';

export const ACCESS_VARIABLES = [
  { name: 'email', label: 'Their address', what: 'The address they sign in with', example: 'prenom@startup-exemple.ma' },
  { name: 'motdepasse', label: 'Password', what: 'The first one, generated as the letter is written', example: '••••-••••-••••' },
] as const;

export function accessBlock(email: string, password: string, template = ACCESS_DEFAULT): string {
  return fillTemplate(template, { email, motdepasse: password });
}

/**
 * What the preview shows in its place.
 *
 * Everything is the letter except these characters, which cannot exist before
 * the letter does — a password is generated as it is written. Shown as dots so
 * nobody mistakes the sample for the real one.
 */
export const ACCESS_SAMPLE = (email: string, template?: string) =>
  accessBlock(email || 'leur@adresse', '••••-••••-••••', template);

/** What an invitation to apply may carry. */
export const SOURCING_VARIABLES = [
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'nom', label: 'Their name', what: 'The person or organisation written to', example: 'Prénom Nom' },
  { name: 'lien', label: 'Apply link (this channel)', what: 'The channel’s own link — what makes a candidacy traceable to this call', example: 'https://www.ceedflow.com/me?tab=Programs' },
  { name: 'canal', label: 'Channel', what: 'What this call is counted as', example: 'Réseau CEED' },
  { name: 'cloture', label: 'Closing date', what: 'The day the form shuts, written out', example: '15 novembre 2026' },
] as const;

export const sourcingConfigSchema = z.object({
  channels: z.array(sourcingChannelSchema).default([]),
  audience: sourcingAudienceSchema.default({ roles: [], tags: [], recordIds: [] }),
  outreach: z
    .object({
      subject: z.string().default(''),
      body: z.string().default(''),
      /**
       * How this block hands somebody their first password.
       *
       * Here rather than in a settings page because it is part of the letter:
       * whoever writes the letter is the one who can see whether the paragraph
       * reads right under it, and sending them to another screen to find out
       * what `{{acces}}` will say is sending them away from the only place the
       * question can be answered.
       */
      access: z.string().default(ACCESS_DEFAULT),
      /** Which channel a mailed invitation counts as, so its link goes in. */
      channelId: z.string().nullable().default(null),
    })
    .default({ subject: '', body: '', channelId: null, access: ACCESS_DEFAULT }),
});

/** Where the form's link for one channel points. */
export function applyLink(token: string, channelId: string | null, origin = ''): string {
  const path = `/apply/${token}`;
  const url = channelId ? `${path}?via=${encodeURIComponent(channelId)}` : path;
  return origin ? origin.replace(/\/$/, '') + url : url;
}

/**
 * A condition the applicant ticks before starting. Informative ones are read and
 * acknowledged; a gate holds the form shut until every box is ticked.
 */
export const eligibilitySchema = z.object({
  mode: z.enum(['informative', 'gate']).default('informative'),
  criteria: z.array(z.object({ id: z.string(), label: z.string().min(1) })).default([]),
});

export type Eligibility = z.infer<typeof eligibilitySchema>;

/** What an acknowledgment of a submitted application may carry. */
export const APPLICATION_VARIABLES = [
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The organisation that applied', example: 'Startup Exemple' },
  { name: 'programme', label: 'Programme', what: 'The edition they applied to', example: 'The Builders — Cohorte 1' },
  { name: 'appel', label: 'Call', what: 'The name of this application block', example: 'Appel à candidatures' },
  { name: 'lien', label: 'Link to their space', what: 'Their own space, where they follow it', example: 'https://www.ceedflow.com/me?tab=Programs' },
] as const;

/* A receipt, and nothing more. The one thing it has to do is stop somebody
   writing to ask whether their file arrived. */
const APPLICATION_RECEIVED = `Bonjour {{prenom}},

Nous avons bien reçu la candidature de {{startup}} à {{programme}}.

Vous pouvez la relire à tout moment depuis votre espace : {{lien}}

{{acces}}

Nous revenons vers vous à l'issue de l'instruction.

L'équipe CEED`;

export const applicationConfigSchema = z.object({
  ...brickWindowFields,
  /** Les langues où le formulaire se lit. */
  ...formLangFields,
  /** What somebody arriving late is told. Empty falls back to a plain sentence. */
  closedMessage: z.string().default(''),
  intro: z.string().default(''),
  confirmation: z.string().default('Thank you. Your application has been received.'),
  publicToken: z.string().default(''),
  /** Everything on one page, or split into named steps. */
  layout: z.enum(['single', 'paged']).default('single'),
  pages: z.array(formPageSchema).default([]),
  fields: z.array(formFieldSchema).default([]),
  eligibility: eligibilitySchema.default({ mode: 'informative', criteria: [] }),

  /* ---- Settings ---- */
  /** Applicants may reopen and change what they sent, while the call is open. */
  allowEditAfterSubmit: z.boolean().default(false),
  /** Waits on a mail provider. Recorded as intent until one is connected. */
  confirmationEmail: z.boolean().default(true),
  /** What that acknowledgment says. One message, so it sits with its switch. */
  receivedMessage: z.string().default(APPLICATION_RECEIVED),
  /**
   * Les objets des deux lettres qu'un dépôt déclenche : celle au candidat, et
   * celle à l'équipe. La seconde n'a pas de corps réglable — c'est un relevé
   * de quatre lignes — mais son objet, lui, atterrit dans une boîte CEED que
   * quelqu'un trie.
   */
  subjects: z
    .object({
      received: z.string().default(SUBJECT_APPLICATION_RECEIVED),
      submitted: z.string().default(SUBJECT_APPLICATION_SUBMITTED),
    })
    .default({}),
    /**
     * How this block hands somebody their first password.
     *
     * Here rather than in a settings page because it is part of the letter:
     * whoever writes the letter is the one who can see whether the paragraph
     * reads right under it, and sending them to another screen to find out
     * what `{{acces}}` will say is sending them away from the only place the
     * question can be answered.
     */
    access: z.string().default(ACCESS_DEFAULT),
  notifyOnSubmit: z.array(z.string()).default([]),
  /** Refuse a second application from the same organisation. */
  onePerOrganisation: z.boolean().default(true),
});

/** What is actually marked. A section's children are these. */
export const criterionLeafSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  help: z.string().default(''),
  /**
   * What share of the final mark this criterion carries, as a percentage, or
   * null for "take an equal cut of whatever is left".
   *
   * It replaces a pair of numbers that looked alike and were not: a weight,
   * which decided, and a `marked out of`, which was divided out before any
   * weighing and decided nothing — so a criterion marked out of 20 read as
   * twice as important and was not. The scale is now one decision for the whole
   * grid, and this is the only dial that moves anything.
   */
  share: z.number().min(0).max(100).nullable().default(null),
  /** Read from grids written before the scale moved onto the block. */
  weight: z.number().min(0).default(1),
  max: z.number().min(1).default(10),
});

/**
 * A criterion is marked directly, or it is a **section** whose children are.
 * One level only: deeper than that is a spreadsheet, not a grid.
 */
export const evaluationCriterionSchema = criterionLeafSchema.extend({
  children: z.array(criterionLeafSchema).default([]),
});

export type CriterionLeaf = z.infer<typeof criterionLeafSchema>;
export type EvaluationCriterion = z.infer<typeof evaluationCriterionSchema>;

/** The default scale of a grid, and what a new evaluation is marked out of. */
export const DEFAULT_MARKED_OUT_OF = 10;

/**
 * What each criterion really carries, as a percentage of the final mark.
 *
 * A criterion you left blank takes an equal cut of whatever the ones you set
 * have not claimed — so a grid nobody has weighted is an even average, which is
 * the common case and needs no thought. When every criterion is set and they do
 * not add up to a hundred, they are scaled to fit rather than refused: the rule
 * is ours, the last word is yours.
 */
export function criterionShares(criteria: EvaluationCriterion[]): Map<string, number> {
  const out = new Map<string, number>();
  if (!criteria.length) return out;
  const set = criteria.filter((c) => c.share !== null);
  const blank = criteria.filter((c) => c.share === null);
  const claimed = set.reduce((n, c) => n + (c.share ?? 0), 0);

  if (blank.length) {
    const left = Math.max(0, 100 - claimed) / blank.length;
    for (const c of set) out.set(c.id, c.share ?? 0);
    for (const c of blank) out.set(c.id, left);
    return out;
  }
  // All of them set: scale to a hundred so the arithmetic still holds.
  for (const c of set) out.set(c.id, claimed ? ((c.share ?? 0) / claimed) * 100 : 0);
  return out;
}

/** What is left to hand out, and to how many criteria. Null when none is blank. */
export function sharesLeft(criteria: EvaluationCriterion[]): { left: number; among: number } | null {
  const blank = criteria.filter((c) => c.share === null);
  if (!blank.length) return null;
  const claimed = criteria.reduce((n, c) => n + (c.share ?? 0), 0);
  return { left: Math.max(0, 100 - claimed), among: blank.length };
}

/** More than a hundred handed out, which the grid will scale back. */
export function sharesOver(criteria: EvaluationCriterion[]): number {
  return Math.max(0, criteria.reduce((n, c) => n + (c.share ?? 0), 0) - 100);
}

/**
 * The things a mark is given on, each carrying the share of the final mark it
 * really has. A criterion's mark is the plain average of its sub-criteria —
 * they are points to consider under one heading, not weights of their own.
 */
export function gridLeaves(
  criteria: EvaluationCriterion[],
  markedOutOf = DEFAULT_MARKED_OUT_OF,
): CriterionLeaf[] {
  const shares = criterionShares(criteria);
  return criteria.flatMap((criterion) => {
    const share = shares.get(criterion.id) ?? 0;
    if (!criterion.children.length) {
      return [{ ...criterion, weight: share, max: markedOutOf }];
    }
    return criterion.children.map((child) => ({
      ...child,
      weight: share / criterion.children.length,
      max: markedOutOf,
    }));
  });
}

/**
 * The mark a criterion has earned, on the scale it is marked on.
 *
 * Its sub-criteria are points to consider under one heading, so the criterion's
 * mark is their plain average — and a criterion with no sub-criteria is simply
 * marked itself. Null while nothing under it has been marked: an unmarked
 * heading is a question not yet answered, not a zero.
 */
export function criterionMark(
  criterion: EvaluationCriterion,
  marks: Record<string, number>,
): number | null {
  const given = (criterion.children.length ? criterion.children : [criterion])
    .map((c) => marks[c.id])
    .filter((m): m is number => typeof m === 'number');
  if (!given.length) return null;
  return given.reduce((a, b) => a + b, 0) / given.length;
}


/**
 * What an evaluator gives. A **score** is marks on a grid, weighted into a
 * number out of 100. A **verdict** is the status itself: the panel votes in the
 * same words the block produces, and a majority — or unanimity — settles it.
 */
export const EVALUATION_METHODS = ['score', 'verdict'] as const;
export type EvaluationMethod = (typeof EVALUATION_METHODS)[number];

/** How a mark is given. Stars are a rendering of a mark out of five. */
export const EVALUATION_SCALES = ['points', 'stars'] as const;
export type EvaluationScale = (typeof EVALUATION_SCALES)[number];

/**
 * A grid written before the scale moved onto the block, read without changing
 * what it decided.
 *
 * Two things are carried across. The weights, which used to be relative
 * numbers, become the shares they amounted to — leaving them behind would
 * quietly flatten a grid where Team counted three times Impact. And the scale,
 * which used to sit on each criterion, is taken from them when they agree:
 * marks are stored raw, so reading a mark of 8 against the wrong maximum is how
 * a score changes meaning without anybody touching it.
 */
const carryOldGrid = (value: unknown): unknown => {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object') return v;
  const criteria = Array.isArray(v.criteria) ? (v.criteria as Record<string, unknown>[]) : null;
  if (!criteria?.length) return v;
  const out = { ...v };

  if (out.markedOutOf === undefined) {
    const maxes = new Set(criteria.map((c) => (typeof c.max === 'number' ? c.max : DEFAULT_MARKED_OUT_OF)));
    out.markedOutOf = maxes.size === 1 ? [...maxes][0] : DEFAULT_MARKED_OUT_OF;
  }

  return out;
};

/**
 * Stars are a scale of five. Nothing said so, so a grid marked in stars was
 * divided by whatever `marked out of` happened to be — ten by default, which
 * made a perfect five stars worth fifty out of a hundred. The scale follows the
 * way of marking rather than being asked twice.
 */
const starsAreFive = (value: unknown): unknown => {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object') return v;
  return v.scale === 'stars' ? { ...v, markedOutOf: 5 } : v;
};

const carryWeights = (value: unknown): unknown => {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object') return v;
  const criteria = Array.isArray(v.criteria) ? (v.criteria as Record<string, unknown>[]) : null;
  if (!criteria?.length) return v;
  const out = { ...v };
  const untouched = criteria.every((c) => c.share === undefined || c.share === null);
  const weights = criteria.map((c) => (typeof c.weight === 'number' ? c.weight : 1));
  const total = weights.reduce((n, w) => n + w, 0);
  // Equal weights already mean "equal", which is what a blank share says.
  if (untouched && total > 0 && new Set(weights).size > 1) {
    out.criteria = criteria.map((c, i) => ({ ...c, share: Math.round((weights[i] / total) * 1000) / 10 }));
  }
  return out;
};

export const evaluationConfigSchema = z.preprocess(
  (value) => starsAreFive(carryWeights(carryOldGrid(value))),
  z.object({
  method: z.enum(EVALUATION_METHODS).default('score'),
  scale: z.enum(EVALUATION_SCALES).default('points'),
  /**
   * What every criterion is marked out of. One decision for the grid rather
   * than one per line: the number never decided importance anyway, so asking it
   * again on each criterion only made it look as though it did.
   */
  markedOutOf: z.number().int().min(2).max(100).default(DEFAULT_MARKED_OUT_OF),
  voteRule: z.enum(VOTE_RULES).default('majority'),
  /** Empty dates mean no deadline at all; the override beats them either way. */
  ...brickWindowFields,
  criteria: z.array(evaluationCriterionSchema).default([]),
  requireComment: z.boolean().default(false),
  /** The statuses this evaluation can put on a candidate. */
  outcomes: z.array(blockOutcomeSchema).default(DEFAULT_OUTCOMES),
  /**
   * The committee whose panels this evaluation scores. Null resolves to one in
   * the same phase, which is how dropping the two together works; name a block
   * to pin it elsewhere. An evaluation with no committee has nobody to score
   * it — who reviews is the committee's to say, always.
   */
    scopeBlockId: z.string().nullable().default(null),
  }),
);

/* ------------------------------------------------------------------ */
/* Selection committee — one block, N sittings                          */
/* ------------------------------------------------------------------ */

/**
 * How a seated startup gets its time.
 * - 'slots'   the startup picks from what is free, Calendly-style.
 * - 'confirm' the team gives it a time, the startup confirms or declines it.
 * - 'none'    no invitation at all; the team places everyone and tells them how it likes.
 */
export const RSVP_MODES = ['none', 'confirm', 'slots'] as const;
export type RsvpMode = (typeof RSVP_MODES)[number];

/**
 * The committee organises the sittings. It does not score — an Evaluation block
 * in the same phase does that, per committee.
 */
/**
 * Reviewing happens two ways. An **event** is situated: a date, hours, a slot
 * per startup, invitations. **Asynchronous** work is spread out — people call,
 * read and qualify from their desk over days. Both need the same thing from the
 * model: who reviews, and which startups.
 */
export const COMMITTEE_FORMATS = ['event', 'async'] as const;
export type CommitteeFormat = (typeof COMMITTEE_FORMATS)[number];

/**
 * Two doors hang off a committee, and they are not the same door.
 *
 * The block's own window says whether a juror sees the panel and the startups
 * on it — reading, not marking, because what may be marked is the evaluation's
 * business. The `rsvp` window says whether the startups themselves may pick a
 * slot. A jury can be looking at its list days before the booking page opens,
 * and the booking page shuts long before the sitting.
 */
/** What a letter to a juror may carry. */
export const COMMITTEE_JURY_VARIABLES = [
  { name: 'phase', label: 'Step name', what: 'The name of this block, as you named it', example: 'Jury Day' },
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'jure', label: 'Juror', what: 'Their own name', example: 'Prénom Nom' },
  { name: 'panel', label: 'Sitting name', what: 'The name of the sitting they sit on', example: 'Séance 1' },
  { name: 'date', label: 'Date', what: 'The day it is held, written out', example: '15 novembre 2026' },
  { name: 'heures', label: 'Sitting hours', what: 'When it starts and ends', example: '09:00 à 12:00' },
  { name: 'lieu', label: 'Where', what: 'The location, when one is set', example: ', à la lieu de la séance' },
  { name: 'startups', label: 'Who they see', what: 'The startups on their panel, one per line', example: '  · Startup Exemple\\n  · Startup B' },
  { name: 'lien', label: 'Link to their jury grid', what: 'Their own space, where they mark', example: 'https://www.ceedflow.com/me?tab=Programs' },
] as const;

/** What a letter to a startup being convened may carry. */
/** Ce que la lettre de confirmation ajoute : de quoi mettre le rendez-vous dans son agenda. */
export const CALENDAR_VARIABLE = {
  name: 'calendrier',
  label: 'Add to calendar',
  what: 'The Google Calendar and Outlook links for this time — an invitation.ics file is attached to the letter as well',
  example: 'Ajoutez ce rendez-vous à votre agenda :\nGoogle Agenda : https://calendar.google.com/…\nOutlook : https://outlook.office.com/…\nOu ouvrez le fichier invitation.ics joint (Apple Calendar, Outlook…).',
} as const;

export const COMMITTEE_STARTUP_VARIABLES = [
  { name: 'phase', label: 'Step name', what: 'The name of this block, as you named it', example: 'Jury Day' },
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The organisation’s name', example: 'Startup Exemple' },
  { name: 'panel', label: 'Sitting name', what: 'The name of the sitting', example: 'Séance 1' },
  { name: 'date', label: 'Date', what: 'The day, written out', example: '15 novembre 2026' },
  { name: 'heure', label: 'Their time slot', what: 'The time they are expected, when one is set', example: ' à 09:20' },
  { name: 'lieu', label: 'Where', what: 'The location, when one is set', example: ', à la lieu de la séance' },
  { name: 'quand', label: 'Date sentence (per mode)', what: 'The whole sentence, worded for the invitation mode: the day to pick a time on, the time proposed, or the time fixed', example: 'Votre passage devant le jury est fixé au 15 novembre 2026 à 09:20, à la lieu de la séance.', byMode: [{ mode: 'Slot picking', text: 'Le jury se réunit le 15 novembre 2026, à la lieu de la séance.' }, { mode: 'RSVP', text: 'Nous vous proposons de passer devant le jury le 15 novembre 2026 à 09:20, à la lieu de la séance.' }, { mode: 'No RSVP', text: 'Votre passage devant le jury est fixé au 15 novembre 2026 à 09:20, à la lieu de la séance. Merci d’arriver dix minutes en avance.' }] },
  { name: 'action', label: 'Answer sentence + link (per mode)', what: 'Pick a time, or confirm — with their link. Empty when the team fixes everything', example: 'Choisissez l’heure de votre passage ici : https://www.ceedflow.com/book/…', byMode: [{ mode: 'Slot picking', text: 'Choisissez l’heure de votre passage ici : https://www.ceedflow.com/book/…' }, { mode: 'RSVP', text: 'Confirmez votre présence, ou dites-nous si vous ne pouvez pas venir : https://www.ceedflow.com/book/…' }, { mode: 'No RSVP', text: '(rien — la lettre ne fait qu’informer)' }] },
  { name: 'reponse', label: 'Slot-picking / RSVP link', what: 'Their own link to pick a time or to confirm — empty when nothing is asked', example: 'https://www.ceedflow.com/book/…', byMode: [{ mode: 'Slot picking', text: 'https://www.ceedflow.com/book/… — la page où elle choisit son heure' }, { mode: 'RSVP', text: 'https://www.ceedflow.com/book/… — la page où elle confirme ou refuse' }, { mode: 'No RSVP', text: '(vide)' }] },
  { name: 'lien', label: 'Link to their space', what: 'Their own space on this platform', example: 'https://www.ceedflow.com/me?tab=Programs' },
] as const;

export const COMMITTEE_CONFIRM_VARIABLES = [...COMMITTEE_STARTUP_VARIABLES, CALENDAR_VARIABLE] as const;

const COMMITTEE_JURY = `Bonjour {{jure}},

Vous siégez au jury de {{panel}}, le {{date}} de {{heures}}{{lieu}}.

Les startups que vous verrez :

{{startups}}

Votre grille d'évaluation vous attend ici : {{lien}}

{{acces}}

Merci de votre temps.

L'équipe CEED`;

/** La lettre d'avant les modes d'invitation : reconnue pour être remplacée, jamais réécrite si on l'a changée. */
export const LEGACY_COMMITTEE_STARTUP = `Bonjour {{prenom}},

Votre passage devant le jury est fixé au {{date}}{{heure}}{{lieu}}.

Merci d'arriver dix minutes en avance. Tout le détail est dans votre espace : {{lien}}

{{acces}}

À très bientôt,

L'équipe CEED`;

/**
 * La convocation d'une startup, qui suit le mode d'invitation sans qu'on la
 * réécrive : {{quand}} dit le jour à choisir, l'heure proposée ou l'heure
 * fixée, et {{action}} porte le lien pour choisir ou confirmer — vide quand
 * l'équipe fixe tout, et la lettre ne fait alors qu'informer.
 */
const COMMITTEE_STARTUP = `Bonjour {{prenom}},

{{quand}}

{{action}}

Tout le détail est dans votre espace : {{lien}}

{{acces}}

À très bientôt,

L'équipe CEED`;

/** The startup letter as it should read: a block still holding the old default gets the new one. */
export const committeeStartupLetter = (text: string): string =>
  text.trim() === LEGACY_COMMITTEE_STARTUP.trim() ? COMMITTEE_STARTUP : text;

/**
 * Ce qui manque à une lettre pour que la startup puisse répondre : en mode
 * créneaux ou confirmation, il lui faut son lien. Vide quand tout va.
 */
export function inviteLetterGap(mode: RsvpMode, text: string, linkVariables: readonly string[]): string {
  if (mode === 'none') return '';
  if (linkVariables.some((v) => text.includes(`{{${v}}}`))) return '';
  return mode === 'slots'
    ? `The startups pick their time from their own link — add ${linkVariables.map((v) => `{{${v}}}`).join(' or ')} so the letter carries it.`
    : `The startups confirm or decline from their own link — add ${linkVariables.map((v) => `{{${v}}}`).join(' or ')} so the letter carries it.`;
}

/**
 * La confirmation, dès que la startup a choisi ou confirmé son heure : l'heure
 * redite, et de quoi la mettre dans son agenda.
 */
export const SUBJECT_COMMITTEE_CONFIRM = 'Confirmé : {{phase}}, le {{date}}{{heure}}';
export const COMMITTEE_CONFIRM = `Bonjour {{prenom}},

C'est noté, merci d'avoir confirmé.

{{quand}}

{{calendrier}}

Pour changer d'heure ou nous prévenir d'un empêchement : {{reponse}}

À très bientôt,

L'équipe CEED`;

export const committeeConfigSchema = z.preprocess(
  (value) => {
    // `rsvpDeadline` was the booking page's only date before it had a window of
    // its own. Carried across on read so nothing configured is lost.
    const v = value as Record<string, unknown> | null;
    if (!v || typeof v !== 'object') return v;
    const legacy = v.rsvpDeadline;
    if (!legacy || (v.rsvp as Record<string, unknown> | undefined)?.closesAt) return v;
    return { ...v, rsvp: { ...(v.rsvp as object ?? {}), closesAt: legacy } };
  },
  z.object({
    format: z.enum(COMMITTEE_FORMATS).default('event'),
    /**
     * Startups split across panels, or every startup reviewed by every panel.
     * Off is the plain case: three colleagues reading the whole intake.
     */
    assign: z.boolean().default(true),
    /** Only meaningful for an event: nobody is invited to asynchronous work. */
    rsvpMode: z.enum(RSVP_MODES).default('slots'),
    /** The panel as a juror sees it: the list, open or not. */
    ...brickWindowFields,
    /** The booking page the startups answer on. Its own door, its own dates. */
    rsvp: z
      .object(brickWindowFields)
      .default({ opensAt: null, closesAt: null, visibility: 'auto', visibilitySetAt: null, openedAt: null }),
    /**
     * The two letters this block sends, and they are genuinely two: a juror is
     * told who they will see, a startup is told when it is expected. Neither
     * sentence belongs in the other's letter.
     */
    messages: z
      .object({
        jury: z.string().default(COMMITTEE_JURY),
        startup: z.string().default(COMMITTEE_STARTUP),
        /** Sent by itself the moment a startup picks or confirms its time. */
        confirmOn: z.boolean().default(true),
        confirm: z.string().default(COMMITTEE_CONFIRM),
        /** Ce que chacune de ces lettres porte en objet. */
        subjects: z
          .object({
            jury: z.string().default(SUBJECT_COMMITTEE_JURY),
            startup: z.string().default(SUBJECT_COMMITTEE_STARTUP),
            confirm: z.string().default(SUBJECT_COMMITTEE_CONFIRM),
          })
          .default({}),
        /**
         * How this block hands somebody their first password.
         *
         * Here rather than in a settings page because it is part of the letter:
         * whoever writes the letter is the one who can see whether the paragraph
         * reads right under it, and sending them to another screen to find out
         * what `{{acces}}` will say is sending them away from the only place the
         * question can be answered.
         */
        access: z.string().default(ACCESS_DEFAULT),
      })
      .default({}),
  }),
);

/** A stretch of the day a sitting actually pitches in. A day has several. */
export const timeWindowSchema = z.object({
  startsAt: z.string().default('09:00'),
  endsAt: z.string().default('12:00'),
});

export type TimeWindow = z.infer<typeof timeWindowSchema>;

/** One sitting. Its slots are derived from its windows and the time per startup. */
/**
 * A panel: who reviews, and — when the committee is an event — when they sit.
 * The dates and hours below mean nothing for asynchronous work and are ignored.
 */
export const committeeSessionSchema = z.object({
  id: z.string(),
  blockId: z.string(),
  name: z.string().min(1),
  heldOn: z.string().nullable().default(null),
  /** 'HH:MM', local to the edition's city. A day can run several stretches. */
  windows: z.array(timeWindowSchema).default([{ startsAt: '09:00', endsAt: '12:00' }]),
  minutesPerStartup: z.number().int().min(5).default(25),
  location: z.string().default(''),
  /** Ids of people in the directory, resolved for display by the committee view. */
  jury: z.array(z.string()).default([]),
  position: z.number().int().default(0),
});

export type CommitteeSession = z.infer<typeof committeeSessionSchema>;

export interface CommitteeSlot {
  index: number;
  startsAt: string;
  endsAt: string;
  /** Which stretch of the day it belongs to, so the UI can show the breaks. */
  windowIndex: number;
}

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

const toClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Slots are never stored — the windows and the time per startup are the truth. */
export function sessionSlots(session: Pick<CommitteeSession, 'windows' | 'minutesPerStartup'>): CommitteeSlot[] {
  const step = Math.max(5, session.minutesPerStartup);
  const slots: CommitteeSlot[] = [];
  let index = 0;
  session.windows.forEach((window, windowIndex) => {
    const end = toMinutes(window.endsAt);
    for (let at = toMinutes(window.startsAt); at + step <= end; at += step) {
      slots.push({ index: index++, startsAt: toClock(at), endsAt: toClock(at + step), windowIndex });
    }
  });
  return slots;
}

/** Total pitching time on offer, in minutes. */
export function windowMinutes(windows: TimeWindow[]): number {
  return windows.reduce((n, w) => n + Math.max(0, toMinutes(w.endsAt) - toMinutes(w.startsAt)), 0);
}

export const RSVP_STATES = ['pending', 'confirmed', 'declined'] as const;
export type RsvpState = (typeof RSVP_STATES)[number];

export const committeeAssignmentSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  candidateId: z.string(),
  /** The candidate's personal link to confirm or pick a slot. */
  token: z.string(),
  rsvpState: z.enum(RSVP_STATES).default('pending'),
  slotIndex: z.number().int().nullable().default(null),
  /**
   * Where it sits in the order they were put on this sitting, which is the
   * order Fill slots follows. Stored, because the row order of a table that is
   * edited all day is not an order.
   */
  position: z.number().int().default(0),
  respondedAt: z.string().nullable().default(null),
  /** Ce que la startup a dit en refusant — facultatif, vide sinon. */
  rsvpNote: z.string().default(''),
});

export type CommitteeAssignment = z.infer<typeof committeeAssignmentSchema>;

/**
 * A selection is a funnel, nothing more: the statuses of one block decide who
 * reaches the next phase. The band that earns a status lives in the Evaluation,
 * so a score is turned into a decision in exactly one place.
 */
/** The names a selection's letters may carry. */
export const SELECTION_VARIABLES = [
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The organisation’s name', example: 'Startup Exemple' },
  { name: 'decision', label: 'Decision', what: 'What this selection called them — your own label', example: 'Retenue' },
  { name: 'phase', label: 'Step name', what: 'The name of this selection block', example: 'Comité de sélection' },
  { name: 'lien', label: 'Link to their space', what: 'Their own space on this platform', example: 'https://www.ceedflow.com/me?tab=Programs' },
] as const;

/* Whole letters by default, in the language the founders are written to. A
   template somebody has to finish before the first send is a template that
   goes out half-written — and this is the one message a startup remembers. */
const SELECTION_PASS = `Bonjour {{prenom}},

Nous avons le plaisir de vous annoncer que {{startup}} est retenue à l'issue de {{phase}}.

Nous revenons vers vous très vite avec la suite. Vous pouvez suivre votre dossier ici : {{lien}}

{{acces}}

L'équipe CEED`;

const SELECTION_WAIT = `Bonjour {{prenom}},

À l'issue de {{phase}}, {{startup}} est placée sur liste d'attente.

Cela signifie que votre candidature reste en lice : nous revenons vers vous dès qu'une place se libère ou dès que les délibérations sont closes. Vous n'avez rien à faire d'ici là.

L'équipe CEED`;

const SELECTION_FAIL = `Bonjour {{prenom}},

Nous vous remercions d'avoir présenté {{startup}}. À l'issue de {{phase}}, votre candidature n'a pas été retenue.

Le niveau des dossiers reçus était élevé et ce choix a été difficile. Nous vous encourageons à vous présenter à nos prochains appels.

L'équipe CEED`;

export const selectionConfigSchema = z.object({
  /** A shortlist keeps the funnel open. A cohort closes it and forms the promotion. */
  outputKind: z.enum(['shortlist', 'cohort']).default('shortlist'),
  /** Whose statuses decide. Null = the nearest evaluation before this block. */
  fromBlockId: z.string().nullable().default(null),
  /** The statuses that move on. None picked means the rule passes nobody. */
  passOutcomeIds: z.array(z.string()).default([]),
  /**
   * The statuses that are held rather than decided — the waiting list.
   *
   * Empty by default, which keeps a selection binary until somebody asks for a
   * third answer. A status named in both lists passes: moving on outranks
   * waiting, and the alternative was a rule whose result depended on the order
   * two arrays happened to be read in.
   */
  waitOutcomeIds: z.array(z.string()).default([]),
  passLabel: z.string().default('Shortlisted'),
  waitLabel: z.string().default('Waiting list'),
  failLabel: z.string().default('Not selected'),
  publishedAt: z.string().nullable().default(null),
  /**
   * What each audience reads. Kept with the block rather than centrally,
   * because the letters depend on this block's own vocabulary: there is one
   * per outcome, and the outcomes are named two fields above.
   */
  messages: z
    .object({
      pass: z.string().default(SELECTION_PASS),
      wait: z.string().default(SELECTION_WAIT),
      fail: z.string().default(SELECTION_FAIL),
      /** Ce que chaque audience lit avant d'ouvrir. */
      subjects: z
        .object({
          pass: z.string().default(SUBJECT_SELECTION),
          wait: z.string().default(SUBJECT_SELECTION),
          fail: z.string().default(SUBJECT_SELECTION),
        })
        .default({}),
      /**
       * How this block hands somebody their first password.
       *
       * Here rather than in a settings page because it is part of the letter:
       * whoever writes the letter is the one who can see whether the paragraph
       * reads right under it, and sending them to another screen to find out
       * what `{{acces}}` will say is sending them away from the only place the
       * question can be answered.
       */
      access: z.string().default(ACCESS_DEFAULT),
    })
    .default({}),
});

/**
 * Something asked of a startup that is already in.
 *
 * It reuses the form's field shape on purpose: a due diligence asks for
 * documents and for figures — the effectif at the 31st, an IBAN, the name of
 * an auditor — and the medium is a property of the item, not a different kind
 * of thing. Reusing the vocabulary means the founder's side already knows how
 * to draw every one of them.
 *
 * What it does not reuse is the rest of a form: no pages, no sections, no
 * eligibility. A form is put once to people nobody knows yet; this is followed
 * item by item with a population that is known, and the tracking is the
 * subject.
 */
/* ------------------------------------------------------------------ */
/* What a due diligence asks for                                       */
/* ------------------------------------------------------------------ */

/**
 * One thing asked of a startup — which may be several fields, and may occur
 * several times.
 *
 * Two properties, deliberately independent, because they answer different
 * questions:
 *
 *   `kind: 'group'`  — what counts as ONE. A RIB, the bank's name and an IBAN
 *     are one deliverable in three fields. Left as three items, a file missing
 *     only the IBAN reads 2/5, and the number stops measuring what it claims
 *     to measure. Grouped, it reads "bank details · incomplete", which is the
 *     true sentence. The rule for whoever sets it up: group what you would
 *     accept or send back together.
 *
 *   `repeatable`     — how many times it may occur. Five associés, three
 *     target markets. The shape is defined once and instantiated by the
 *     founder, so adding a field later reaches every entry already filled.
 *
 * The four combinations are all ordinary, and nothing here treats one as the
 * special case of another.
 */
export const deliverableItemSchema = formFieldSchema.extend({
  kind: z.enum(['field', 'group']).default('field'),
  /** A group's own fields. Empty on a plain field. */
  fields: z.array(formFieldSchema).default([]),
  repeatable: z.boolean().default(false),
  /**
   * The singular word, asked for only once `repeatable` is on: "Associé", so
   * the founder reads "Add an associé" rather than "Add an entry".
   */
  each: z.string().default(''),
});

export type DeliverableItem = z.infer<typeof deliverableItemSchema>;

/** The fields one entry of this item is made of. A plain field is its own. */
export function itemFields(item: DeliverableItem): FormField[] {
  return item.kind === 'group' ? item.fields : [item];
}

const filled = (value: unknown): boolean =>
  !(value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length));

/**
 * Whether one entry is whole.
 *
 * A group entry answers for its own required fields; a plain repeated value
 * answers for itself. An entry nobody has touched is not incomplete — it does
 * not exist, which is what keeps a stray "add" from blocking a file.
 */
export function entryFilled(item: DeliverableItem, entry: unknown): boolean {
  if (item.kind !== 'group') return filled(entry);
  const values = (entry ?? {}) as Record<string, unknown>;
  return item.fields.some((f) => filled(values[f.id]));
}

export function entryComplete(item: DeliverableItem, entry: unknown): boolean {
  /* Une adresse fautive n'est pas une adresse : la compter comme remplie
     ferait dire « 9/9 » à un dossier que personne ne pourra joindre. */
  const given = (type: string, value: unknown) => filled(value) && !contactProblem(type, value);
  if (item.kind !== 'group') return given(item.type, entry);
  const values = (entry ?? {}) as Record<string, unknown>;
  const need = item.fields.filter((f) => f.required);
  // A group with nothing marked required is complete once anything is in it.
  return need.length
    ? need.every((f) => given(f.type, values[f.id]))
    : item.fields.some((f) => given(f.type, values[f.id]));
}

/**
 * Ce qui cloche dans une réponse, champ par champ, pour le dire au bon endroit.
 *
 * Rendu par identifiant de champ plutôt qu'en une phrase : sur un groupe
 * répété — trois associés, trois adresses — « une adresse est fautive » laisse
 * chercher laquelle.
 */
export function contactProblemsIn(item: DeliverableItem, value: unknown): Record<string, ContactProblem> {
  const out: Record<string, ContactProblem> = {};
  for (const entry of itemEntries(item, value)) {
    if (item.kind !== 'group') {
      const problem = contactProblem(item.type, entry);
      if (problem) out[item.id] = problem;
      continue;
    }
    const values = (entry ?? {}) as Record<string, unknown>;
    for (const field of item.fields) {
      const problem = contactProblem(field.type, values[field.id]);
      if (problem) out[field.id] = problem;
    }
  }
  return out;
}

/** The entries actually present — empty ones are ignored, never counted. */
export function itemEntries(item: DeliverableItem, value: unknown): unknown[] {
  if (!item.repeatable) return entryFilled(item, value) ? [value] : [];
  return (Array.isArray(value) ? value : []).filter((entry) => entryFilled(item, entry));
}

/** Whether anything at all has been sent for this item. */
export function itemGiven(item: DeliverableItem, value: unknown): boolean {
  return itemEntries(item, value).length > 0;
}

/**
 * Whether this item is in order as far as the startup is concerned.
 *
 * Something present and whole, and — for a repeatable one — nothing left half
 * done beside it. Three associés of whom one has no CIN leaves the file
 * incomplete, which is right, and the screen says so in words rather than by a
 * count that would read as a tally of associés.
 */
/**
 * Les pièces facultatives pas encore envoyées. Elles sont demandées — la
 * startup les voit à faire — mais n'entrent dans aucun décompte et ne
 * bloquent rien.
 */
export const optionalLeft = (items: DeliverableItem[], valueOf: (id: string) => unknown): number =>
  itemsShown(items, valueOf).filter((i) => !i.required && !itemComplete(i, valueOf(i.id))).length;

/**
 * Les éléments demandés à cette startup : sans ceux que leur règle cache —
 * « Statuts » seulement si la forme juridique dit SARL. Un élément caché n'est
 * pas demandé, ne compte nulle part et ne bloque rien.
 */
export function itemsShown(items: DeliverableItem[], valueOf: (id: string) => unknown): DeliverableItem[] {
  const shown = shownFieldIds(items, Object.fromEntries(items.map((i) => [i.id, valueOf(i.id)])));
  return items.filter((i) => shown.has(i.id));
}

/** Les éléments obligatoires demandés à cette startup — ceux qu'on voit. */
export const requiredShown = (items: DeliverableItem[], valueOf: (id: string) => unknown): DeliverableItem[] =>
  itemsShown(items, valueOf).filter((i) => i.required);

export function itemComplete(item: DeliverableItem, value: unknown): boolean {
  const entries = itemEntries(item, value);
  return entries.length > 0 && entries.every((entry) => entryComplete(item, entry));
}

/** Entries that were begun and left unfinished — for saying so by name. */
export function itemUnfinished(item: DeliverableItem, value: unknown): number {
  return itemEntries(item, value).filter((entry) => !entryComplete(item, entry)).length;
}

/** Every upload id anywhere in an answer, however deeply it sits. */
export function uploadIdsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(uploadIdsIn);
  if (value && typeof value === 'object') {
    const asFile = value as { uploadId?: unknown };
    if (typeof asFile.uploadId === 'string') return [asFile.uploadId];
    return Object.values(value as Record<string, unknown>).flatMap(uploadIdsIn);
  }
  return [];
}

/**
 * The names a message may carry, and what each one stands for.
 *
 * One list, read by the buttons that insert them, by the preview that fills
 * them, and by the server that sends. A variable that exists in one of those
 * three and not the others is a letter that goes out saying `{{lien}}`.
 */
export const DELIVERABLE_VARIABLES = [
  { name: 'phase', label: 'Step name', what: 'The name of this block, as you named it', example: 'Due diligence administrative' },
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The organisation’s name', example: 'Startup Exemple' },
  {
    name: 'pieces',
    label: 'What is missing',
    what: 'The items this one still owes, one per line',
    /* A shape, not a document: this one is always overridden with the block's
       own items, and a plausible-looking sample here would read as something
       somebody had configured. */
    example: '  · (the items this startup still owes)',
  },
  { name: 'date', label: 'Closing date', what: 'The day this list shuts, written out', example: '15 novembre 2026' },
  { name: 'lien', label: 'Link to upload the items', what: 'Their own space on this platform, where this list is', example: 'https://www.ceedflow.com/me?tab=Programs' },
] as const;

/** Only in a letter about one item sent back. */
export const DELIVERABLE_RETURN_VARIABLES = [
  { name: 'phase', label: 'Step name', what: 'The name of this block, as you named it', example: 'Due diligence administrative' },
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody who already signs in', example: accessBlock('prenom@startup-exemple.ma', '••••-••••-••••') },
  { name: 'prenom', label: 'First name', what: 'The first name of whoever this letter is addressed to', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The organisation’s name', example: 'Startup Exemple' },
  { name: 'piece', label: 'The item', what: 'What was sent back', example: 'Registre de commerce' },
  { name: 'motif', label: 'Reason', what: 'What you wrote when you sent it back', example: 'Le registre date de 2024 — il nous en faut un de moins de trois mois.' },
  { name: 'lien', label: 'Link to upload the items', what: 'Their own space on this platform, where this list is', example: 'https://www.ceedflow.com/me?tab=Programs' },
] as const;

/* The defaults are whole letters, in the language the founders are written to.
   A template somebody has to finish before the first send is a template that
   goes out half-written. */
const DELIVERABLE_REQUEST = `Bonjour {{prenom}},

Votre dossier passe en revue administrative. Merci de nous transmettre les éléments suivants avant le {{date}} :

{{pieces}}

Tout se dépose depuis votre espace : {{lien}}

{{acces}}

L'équipe CEED`;

const DELIVERABLE_REMINDER = `Bonjour {{prenom}},

Il manque encore des éléments à votre dossier, à transmettre avant le {{date}} :

{{pieces}}

Depuis votre espace : {{lien}}

{{acces}}

L'équipe CEED`;

const DELIVERABLE_REJECTED = `Bonjour {{prenom}},

Nous devons vous redemander un élément de votre dossier : {{piece}}.

{{motif}}

Merci de le déposer à nouveau depuis votre espace : {{lien}}

{{acces}}

L'équipe CEED`;

export const deliverableConfigSchema = z.object({
  ...brickWindowFields,
  ...formLangFields,
  /** What the startups are told when they open their list. */
  intro: z.string().default(''),
  items: z.array(deliverableItemSchema).default([]),
  /**
   * The two words this block hands downstream, so a Selection can read it the
   * way it reads a jury's. Renameable, because "complete" is a programme's own
   * vocabulary — some call it conforme, some en règle.
   */
  passLabel: z.string().default('Dossier complet'),
  failLabel: z.string().default('Dossier incomplet'),
  /**
   * What the startups actually read. Kept with the block rather than in a
   * global settings page, because what a due diligence asks for and the words
   * it asks in are one piece of work, edited in one sitting.
   */
  messages: z
    .object({
      request: z.string().default(DELIVERABLE_REQUEST),
      reminder: z.string().default(DELIVERABLE_REMINDER),
      rejected: z.string().default(DELIVERABLE_REJECTED),
      /** L'objet de chacune des trois. */
      subjects: z
        .object({
          request: z.string().default(SUBJECT_DELIVERABLE_REQUEST),
          reminder: z.string().default(SUBJECT_DELIVERABLE_REMINDER),
          rejected: z.string().default(SUBJECT_DELIVERABLE_REJECTED),
        })
        .default({}),
      /**
       * How this block hands somebody their first password.
       *
       * Here rather than in a settings page because it is part of the letter:
       * whoever writes the letter is the one who can see whether the paragraph
       * reads right under it, and sending them to another screen to find out
       * what `{{acces}}` will say is sending them away from the only place the
       * question can be answered.
       */
      access: z.string().default(ACCESS_DEFAULT),
    })
    .default({}),
});

/**
 * `{{startup}}` and the rest, replaced.
 *
 * Shared rather than kept with the sender, because the mail-merge preview has
 * to be the letter and not a rendering of it — two implementations of this is
 * how a screen shows a name filled in and the send goes out with the braces.
 *
 * An unknown name is left exactly where it is: a typo stays visible, where
 * quietly emptying it would send a letter with a hole in the middle.
 *
 * A *known* name with nothing to say is the opposite case, and it takes its
 * line with it. `{{acces}}` sits on a line of its own between two blank ones,
 * and most recipients already have a way in — leaving the line behind would
 * open a three-line gap above the signature in every one of those letters.
 */
export function fillTemplate(template: string, values: Record<string, string>): string {
  const whole = template
    // The line, and the blank one under it: removing only the line still
    // leaves the gap it was keeping.
    .replace(/^[ \t]*\{\{\s*([a-zA-Z_]+)\s*\}\}[ \t]*\r?\n[ \t]*\r?\n/gm, (line, name: string) =>
      values[name] === '' ? '' : line,
    )
    // The same thing at the very end, where there is no blank line under it.
    .replace(/(?:\r?\n[ \t]*)+\{\{\s*([a-zA-Z_]+)\s*\}\}[ \t]*$/g, (line, name: string) =>
      values[name] === '' ? '' : line,
    );
  return whole.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (found, name: string) => values[name] ?? found);
}

const MOIS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

/**
 * A day as a letter to a founder writes it. Parsed by hand, so no timezone
 * moves it, and shared for the same reason as `fillTemplate`: the screen that
 * previews a letter and the sender that writes it must say the same date.
 */
export function longDate(day: string | null | undefined): string {
  if (!day) return '';
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return '';
  return `${d} ${MOIS[m - 1]} ${y}`;
}


/** The ids of what a deliverables block hands out. Fixed; only the words move. */
export const DELIVERABLE_PASS = 'dd_complete';
export const DELIVERABLE_FAIL = 'dd_incomplete';

/** Its two outcomes, in the shape every other block hands downstream. */
export const deliverableOutcomes = (config: DeliverableConfig): BlockOutcome[] => [
  { id: DELIVERABLE_PASS, label: config.passLabel, tone: 'ok', minScore: null, whenSplit: false },
  { id: DELIVERABLE_FAIL, label: config.failLabel, tone: 'stop', minScore: null, whenSplit: false },
];

/* ------------------------------------------------------------------ */
/* One to One — a startup, an interlocutor, a report                   */
/* ------------------------------------------------------------------ */

/**
 * Des rendez-vous entre une startup et un interlocuteur — un mentor, un
 * expert, un investisseur —, chacun avec son compte rendu.
 *
 * The report is a form, built like an application form and filled by the
 * interlocutor in front of the startup. It stays between them and CEED.
 *
 * How a meeting is set — booked by the startup, proposed and confirmed, or
 * simply fixed — is chosen per meeting; `invite` is only what a new one starts
 * with. The door is the interlocutors': it says when they see their meetings
 * and may write the reports.
 */
/** What a letter about a One to One may name. Each variable holds its whole line. */
export const ONE_TO_ONE_STARTUP_VARIABLES = [
  { name: 'prenom', label: 'First name', what: 'The first name of the startup’s contact', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The startup’s name', example: 'Startup Exemple' },
  { name: 'interlocuteur', label: 'Interlocutor', what: 'Who they meet', example: 'Prénom Nom' },
  { name: 'programme', label: 'Programme', what: 'The programme and its edition', example: 'Grow — 2026' },
  { name: 'quand', label: 'Date sentence', what: 'The whole sentence — empty when the startup picks the time', example: 'Le mardi 3 novembre à 10:00, pour 45 minutes.', byMode: [{ mode: 'Slot picking', text: '(vide tant qu’elle n’a pas choisi — puis « Le mardi 3 novembre à 10:00, pour 45 minutes. »)' }, { mode: 'RSVP', text: 'Le mardi 3 novembre à 10:00, pour 45 minutes.' }, { mode: 'No RSVP', text: 'Le mardi 3 novembre à 10:00, pour 45 minutes.' }] },
  { name: 'lieu', label: 'Where', what: 'The whole sentence — empty when no place is set', example: 'Lieu : CEED, Casablanca.' },
  { name: 'visio', label: 'Video link', what: 'The whole sentence with the meeting’s video link — empty when there is none', example: 'Lien de la réunion : https://meet.google.com/abc-defg-hij' },
  { name: 'preparation', label: 'Preparation sentence + link', what: 'Where the startup prepares the session: its member space, signed in — from the invitation on, before a time is picked. Empty when the brick asks for no preparation', example: 'Préparez la séance dans votre espace : https://www.ceedflow.com/prepare/…' },
  { name: 'action', label: 'Answer sentence + link (per mode)', what: 'Book a time, or confirm the one proposed — with the link. Empty when nothing is asked', example: 'Choisissez votre créneau ici : https://www.ceedflow.com/meet/…', byMode: [{ mode: 'Slot picking', text: 'Choisissez votre créneau ici : https://www.ceedflow.com/meet/…' }, { mode: 'RSVP', text: 'Confirmez, ou dites-nous si l’heure ne convient pas : https://www.ceedflow.com/meet/…' }, { mode: 'No RSVP', text: '(rien — la lettre ne fait qu’informer)' }] },
  { name: 'lien', label: 'Booking / RSVP link', what: 'The startup’s own page: the free slots to book from, or the time to confirm', example: 'https://www.ceedflow.com/meet/…', byMode: [{ mode: 'Slot picking', text: 'https://www.ceedflow.com/meet/… — la page des créneaux libres' }, { mode: 'RSVP', text: 'https://www.ceedflow.com/meet/… — la page pour confirmer ou refuser' }, { mode: 'No RSVP', text: 'https://www.ceedflow.com/meet/… — la page du rendez-vous, sans rien à répondre' }] },
  { name: 'lien_preparation', label: 'Preparation link', what: 'The link alone to prepare the session in its member space, signed in — for a sentence of your own. Empty when the brick asks for no preparation', example: 'https://www.ceedflow.com/prepare/…' },
] as const;


export const ONE_TO_ONE_CONFIRM_VARIABLES = [...ONE_TO_ONE_STARTUP_VARIABLES, CALENDAR_VARIABLE] as const;

export const ONE_TO_ONE_PERSON_VARIABLES = [
  { name: 'prenom', label: 'First name', what: 'The interlocutor’s first name', example: 'Prénom' },
  { name: 'startup', label: 'Startup', what: 'The startup they meet', example: 'Startup Exemple' },
  { name: 'programme', label: 'Programme', what: 'The programme and its edition', example: 'Grow — 2026' },
  { name: 'quand', label: 'Date sentence', what: 'The whole sentence — or that the startup will pick a time', example: 'Le mardi 3 novembre à 10:00, pour 45 minutes.' },
  { name: 'lieu', label: 'Where', what: 'The whole sentence — empty when no place is set', example: 'Lieu : CEED, Casablanca.' },
  { name: 'visio', label: 'Video link', what: 'The whole sentence with the meeting’s video link — empty when there is none', example: 'Lien de la réunion : https://meet.google.com/abc-defg-hij' },
  { name: 'lien', label: 'Meeting & report link', what: 'Where they open the meeting and write the report', example: 'https://www.ceedflow.com/meeting/…' },
  { name: 'acces', label: 'First login (email + password)', what: 'The password somebody with no account yet needs — empty for everybody else', example: '' },
] as const;

export const ONE_TO_ONE_PERSON_CONFIRM_VARIABLES = [...ONE_TO_ONE_PERSON_VARIABLES, CALENDAR_VARIABLE] as const;

/** La confirmation, dès que la startup a réservé ou confirmé : à elle, et à qui la reçoit. */
export const ONE_TO_ONE_CONFIRM_SUBJECT = 'Confirmé : votre rendez-vous avec {{interlocuteur}}';
export const ONE_TO_ONE_CONFIRM = `Bonjour {{prenom}},

C'est noté : {{startup}} a rendez-vous avec {{interlocuteur}}, dans le cadre de {{programme}}.

{{quand}}

{{lieu}}

{{visio}}

{{calendrier}}

{{preparation}}

Pour changer d'heure : {{lien}}

À bientôt.`;
export const ONE_TO_ONE_PERSON_CONFIRM_SUBJECT = '{{startup}} a réservé son rendez-vous';
export const ONE_TO_ONE_PERSON_CONFIRM = `Bonjour {{prenom}},

{{startup}} a choisi son rendez-vous avec vous, dans le cadre de {{programme}}.

{{quand}}

{{lieu}}

{{visio}}

{{calendrier}}

La startup, sa préparation et le compte rendu : {{lien}}`;

export const ONE_TO_ONE_STARTUP_SUBJECT = 'Un rendez-vous avec {{interlocuteur}} — {{programme}}';
export const ONE_TO_ONE_STARTUP_DEFAULT = `Bonjour {{prenom}},

Dans le cadre de {{programme}}, {{startup}} a rendez-vous avec {{interlocuteur}}.

{{quand}}

{{lieu}}

{{visio}}

{{action}}

{{preparation}}

À bientôt.`;

export const ONE_TO_ONE_PERSON_SUBJECT = 'Rendez-vous avec {{startup}} — {{programme}}';
export const ONE_TO_ONE_PERSON_DEFAULT = `Bonjour {{prenom}},

Vous avez rendez-vous avec {{startup}}, dans le cadre de {{programme}}.

{{quand}}

{{lieu}}

{{visio}}

Vous retrouvez la startup et le compte rendu à remplir ici : {{lien}}

{{acces}}`;

/**
 * Le calendrier d'un suivi régulier : une période, un rythme, les semaines où
 * l'on ne se voit pas, et quand chaque interlocuteur reçoit dans la semaine.
 * Chaque binôme startup–interlocuteur en tire sa série ; une startup qui
 * choisit son heure choisit un créneau de la semaine, valable à toutes les dates.
 */
export const recurrenceSchema = z.object({
  startsOn: z.string().nullable().default(null),
  endsOn: z.string().nullable().default(null),
  frequency: z.enum(['weekly', 'biweekly', 'monthly']).default('weekly'),
  /** Une fin en nombre de séances, quand il n'y a pas de date de fin. */
  count: z.number().int().min(1).max(52).nullable().default(null),
  /** Les périodes sans séance — vacances, Ramadan — : la séance saute, elle ne se décale pas. */
  excluded: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().default('') })).default([]),
  /** Quand chacun reçoit dans la semaine : 1 = lundi … 7 = dimanche. */
  weekly: z
    .array(z.object({ personId: z.string(), weekday: z.number().int().min(1).max(7), windows: z.array(timeWindowSchema).default([]) }))
    .default([]),
});
export type Recurrence = z.infer<typeof recurrenceSchema>;

export const ONE_TO_ONE_CADENCES = ['single', 'recurring'] as const;
export type OneToOneCadence = (typeof ONE_TO_ONE_CADENCES)[number];

export const ONE_TO_ONE_EVE_STARTUP_SUBJECT = 'Demain : votre rendez-vous avec {{interlocuteur}}';
export const ONE_TO_ONE_EVE_STARTUP = `Bonjour {{prenom}},

Petit rappel : {{startup}} a rendez-vous demain avec {{interlocuteur}}, dans le cadre de {{programme}}.

{{quand}}

{{lieu}}

{{visio}}

{{preparation}}

À demain.`;
export const ONE_TO_ONE_EVE_PERSON_SUBJECT = 'Demain : rendez-vous avec {{startup}}';
export const ONE_TO_ONE_EVE_PERSON = `Bonjour {{prenom}},

Petit rappel : vous recevez {{startup}} demain, dans le cadre de {{programme}}.

{{quand}}

{{lieu}}

{{visio}}

La startup, sa préparation et le compte rendu : {{lien}}`;
export const ONE_TO_ONE_REPORT_REMINDER_SUBJECT = 'Compte rendu à écrire — {{startup}}';
export const ONE_TO_ONE_REPORT_REMINDER = `Bonjour {{prenom}},

Votre rendez-vous avec {{startup}} ({{programme}}) a eu lieu, et son compte rendu n'est pas encore parti. Il ne prend que quelques minutes : {{lien}}

Merci !`;

export const oneToOneConfigSchema = z.object({
  ...brickWindowFields,
  /**
   * Des rendez-vous ponctuels, sur des journées. Le suivi régulier n'existe
   * plus : une brique qui l'avait choisi se lit ponctuelle — ses séances déjà
   * posées restent des rendez-vous comme les autres.
   */
  cadence: z.literal('single').catch('single').default('single'),
  /** Ancien calendrier de suivi régulier — gardé pour relire ce qui fut saisi, inutilisé. */
  recurrence: recurrenceSchema.default({}),
  /** How a meeting is set — for the whole brick, as a committee's is. */
  invite: z.enum(RSVP_MODES).default('confirm'),
  /** Until when a startup may answer its link. Empty: until the brick closes. */
  answerBy: z.string().nullable().default(null),
  /**
   * Les interlocuteurs reçoivent toutes les startups, ou se les partagent.
   * Absent sur les briques d'avant : déduit de l'attribution (voir pairingOf).
   */
  pairing: z.enum(['all', 'assigned', 'together']).optional(),
  /** Quand tous reçoivent tout : combien de rendez-vous une startup peut avoir ici. */
  perStartup: z.number().int().min(1).max(20).default(1),
  durationMinutes: z.number().int().min(5).max(480).default(45),
  location: z.string().default(''),
  /** The people startups meet here, by directory record id. */
  interlocutors: z.array(z.string()).default([]),
  /**
   * Quelles startups la brique reçoit : celles qui ont passé la sélection
   * placée avant elle — la règle de toute brique —, ou toutes celles de la
   * piste, pour un One to One qui n'attend aucune sélection.
   */
  intake: z.enum(['upstream', 'track']).default('upstream'),
  /**
   * Les mentors de chaque startup, parmi les interlocuteurs : un ou plusieurs.
   * Une startup absente de la liste reprend le mentor que la cohorte lui a
   * donné, s'il reçoit ici.
   */
  mentors: z.record(z.array(z.string())).default({}),
  /** The two letters: to the startup, and to the interlocutor. */
  messages: z
    .object({
      startup: z.string().default(ONE_TO_ONE_STARTUP_DEFAULT),
      person: z.string().default(ONE_TO_ONE_PERSON_DEFAULT),
      /** Sent by itself the moment a startup books or confirms: to it, and to whoever it meets. */
      confirmOn: z.boolean().default(true),
      confirm: z.string().default(ONE_TO_ONE_CONFIRM),
      confirmPerson: z.string().default(ONE_TO_ONE_PERSON_CONFIRM),
      subjects: z
        .object({
          startup: z.string().default(ONE_TO_ONE_STARTUP_SUBJECT),
          person: z.string().default(ONE_TO_ONE_PERSON_SUBJECT),
          confirm: z.string().default(ONE_TO_ONE_CONFIRM_SUBJECT),
          confirmPerson: z.string().default(ONE_TO_ONE_PERSON_CONFIRM_SUBJECT),
        })
        .default({}),
      access: z.string().default(ACCESS_DEFAULT),
    })
    .default({}),
  /** The report, as a form: one page or several. */
  report: z
    .object({
      /**
       * Le compte rendu est la préparation elle-même : un seul document, que
       * la startup remplit puis ne touche plus, et que l'interlocuteur
       * complète. Sinon il a ses propres questions — souvent celles de la
       * préparation dupliquées, et pré-remplies de ce que la startup a écrit.
       */
      shared: z.boolean().default(false),
      layout: z.enum(['single', 'paged']).default('single'),
      pages: z.array(formPageSchema).default([]),
      fields: z.array(formFieldSchema).default([]),
    })
    .default({}),
  /**
   * Les rappels : la veille de chaque séance, à la startup et à
   * l'interlocuteur ; et le compte rendu qui tarde, à l'interlocuteur.
   * Éteints tant qu'on ne les allume pas — une brique existante ne se met
   * pas à écrire d'elle-même.
   */
  reminders: z
    .object({
      eve: z.boolean().default(false),
      late: z.boolean().default(false),
      /** How many days after the session the report reminder goes. */
      lateAfterDays: z.number().int().min(1).max(30).default(2),
      eveStartup: z.string().default(ONE_TO_ONE_EVE_STARTUP),
      evePerson: z.string().default(ONE_TO_ONE_EVE_PERSON),
      lateReport: z.string().default(ONE_TO_ONE_REPORT_REMINDER),
      subjects: z
        .object({
          eveStartup: z.string().default(ONE_TO_ONE_EVE_STARTUP_SUBJECT),
          evePerson: z.string().default(ONE_TO_ONE_EVE_PERSON_SUBJECT),
          lateReport: z.string().default(ONE_TO_ONE_REPORT_REMINDER_SUBJECT),
        })
        .default({}),
    })
    .default({}),
  /**
   * La préparation par la startup : des questions auxquelles elle répond
   * avant la séance, que l'interlocuteur lit et corrige. Verrouillée à la
   * main, ou d'elle-même quelques heures avant la séance.
   */
  prep: z
    .object({
      enabled: z.boolean().default(false),
      ...formLangFields,
      layout: z.enum(['single', 'paged']).default('single'),
      pages: z.array(formPageSchema).default([]),
      fields: z.array(formFieldSchema).default([]),
      /** Locked for everybody, now. */
      locked: z.boolean().default(false),
      /** Whether it locks by itself: false, only by hand — open even after the session. */
      autoLock: z.boolean().default(true),
      /** Locked by itself this many hours before each session. Empty: when the session starts. */
      lockHoursBefore: z.number().int().min(0).max(720).nullable().default(null),
    })
    .default({}),
});

/**
 * Partagées ou non : ce que la brique dit, ou, pour une brique d'avant ce
 * réglage, ce que son attribution laissait entendre — des mentors attribués,
 * c'était un partage.
 */
export const pairingOf = (config: { pairing?: 'all' | 'assigned' | 'together'; mentors: Record<string, string[]> }): 'all' | 'assigned' | 'together' =>
  config.pairing ?? (Object.values(config.mentors).some((ids) => ids.length > 0) ? 'assigned' : 'all');

type FormShape = { layout: 'single' | 'paged'; pages: FormPage[]; fields: FormField[] };

/** The startup's preparation questions, or null when the brick asks for none. */
export function prepForm(config: { prep: { enabled: boolean } & FormShape }): FormShape | null {
  if (!config.prep.enabled || !config.prep.fields.length) return null;
  return { layout: config.prep.layout, pages: config.prep.pages, fields: config.prep.fields };
}

/** Whether the report is the preparation itself — one document for both. */
export const sharedReport = (config: { prep: { enabled: boolean } & FormShape; report: { shared?: boolean } }): boolean =>
  Boolean(config.report.shared && prepForm(config));

/** The interlocutor's report questions: the preparation's when they share one document, its own otherwise. */
export function reportForm(config: { prep: { enabled: boolean } & FormShape; report: { shared?: boolean } & FormShape }): FormShape {
  return sharedReport(config) ? prepForm(config)! : { layout: config.report.layout, pages: config.report.pages, fields: config.report.fields };
}

/**
 * La brique Experts : l'annuaire qu'elle ouvre à la cohorte. « Tous » suit le
 * réseau — un expert validé demain y entre de lui-même ; sinon, la liste choisie.
 */
export const expertsConfigSchema = z.object({
  ...brickWindowFields,
  intro: z.string().default(''),
  mode: z.enum(['all', 'pick']).default('all'),
  expertIds: z.array(z.string()).default([]),
});

export const blockConfigSchemas = {
  sourcing: sourcingConfigSchema,
  application: applicationConfigSchema,
  evaluation: evaluationConfigSchema,
  committee: committeeConfigSchema,
  selection: selectionConfigSchema,
  deliverable: deliverableConfigSchema,
  one_to_one: oneToOneConfigSchema,
  experts: expertsConfigSchema,
} as const;

export type SourcingConfig = z.infer<typeof sourcingConfigSchema>;
export type ApplicationConfig = z.infer<typeof applicationConfigSchema>;
export type EvaluationConfig = z.infer<typeof evaluationConfigSchema>;
export type CommitteeConfig = z.infer<typeof committeeConfigSchema>;
export type SelectionConfig = z.infer<typeof selectionConfigSchema>;
export type DeliverableConfig = z.infer<typeof deliverableConfigSchema>;
export type OneToOneConfig = z.infer<typeof oneToOneConfigSchema>;
export type ExpertsConfig = z.infer<typeof expertsConfigSchema>;

export type BlockConfigMap = {
  sourcing: SourcingConfig;
  application: ApplicationConfig;
  evaluation: EvaluationConfig;
  committee: CommitteeConfig;
  selection: SelectionConfig;
  deliverable: DeliverableConfig;
  one_to_one: OneToOneConfig;
  experts: ExpertsConfig;
};

export type AnyBlockConfig = BlockConfigMap[ImplementedBlockType] | Record<string, unknown>;

/**
 * The form as the applicant walks it. One page or several, both sides read it
 * the same way, and a question whose page was deleted still shows up on the first.
 */
export function formPages(
  config: Pick<ApplicationConfig, 'layout' | 'pages' | 'fields'>,
): { page: FormPage; fields: FormField[] }[] {
  if (config.layout !== 'paged' || !config.pages.length) {
    return [{ page: { id: '', name: 'Your application', intro: '' }, fields: config.fields }];
  }
  const known = new Set(config.pages.map((p) => p.id));
  return config.pages.map((page, index) => ({
    page,
    fields: config.fields.filter(
      (field) => field.pageId === page.id || (index === 0 && !known.has(field.pageId)),
    ),
  }));
}

/* ------------------------------------------------------------------ */
/* A block's door                                                      */
/* ------------------------------------------------------------------ */

/** A committee carries two doors; everything else carries one. */
export type BlockDoor = 'main' | 'rsvp';

/**
 * Whether there is anything behind the door yet.
 *
 * Content only — a date is not required, and that is a deliberate choice about
 * who is in charge. An internal review has no schedule: it happens when it
 * happens, and the toggle is how it opens. A rule that guides is useful; the
 * same rule made blocking would have left a perfectly ready block unopenable.
 *
 * Deliberately the lowest bar that is still true: one question, one criterion,
 * one sitting. Judging whether the questions are *good* is not this function's
 * business.
 */
export function blockConfigured(
  block: { type: BlockType; config: unknown },
  door: BlockDoor = 'main',
  sittings = 0,
): boolean {
  switch (block.type) {
    case 'application':
      return (block.config as ApplicationConfig).fields.length > 0;
    case 'evaluation': {
      const c = block.config as EvaluationConfig;
      return c.method === 'verdict' ? c.outcomes.length > 0 : gridLeaves(c.criteria).length > 0;
    }
    case 'committee': {
      const c = block.config as CommitteeConfig;
      // The booking page needs somebody to invite before it means anything.
      if (door === 'rsvp') return c.rsvpMode !== 'none' && sittings > 0;
      return sittings > 0;
    }
    case 'deliverable':
      return (block.config as DeliverableConfig).items.length > 0;
    case 'one_to_one': {
      /* Quelqu'un à rencontrer, et de quoi écrire un compte rendu. */
      const c = block.config as OneToOneConfig;
      return c.interlocutors.length > 0 && reportForm(c).fields.length > 0;
    }
    case 'experts': {
      const c = block.config as ExpertsConfig;
      return c.mode === 'all' || c.expertIds.length > 0;
    }
    default:
      return true;
  }
}

/**
 * The window a door reads from.
 *
 * A committee's panel falls back to its first sitting when no date was set on
 * the door: a jury day planned for the 28th is scheduled for the 28th, and a
 * date on the door itself overrides that to open the list earlier.
 */
export function blockWindow(
  block: { type: BlockType; config: unknown; nextSittingOn?: string | null },
  door: BlockDoor = 'main',
): BrickWindow {
  if (block.type === 'committee' && door === 'rsvp') return (block.config as CommitteeConfig).rsvp;
  const window = block.config as BrickWindow;
  if (block.type === 'committee' && !window.opensAt && block.nextSittingOn) {
    return { ...window, opensAt: block.nextSittingOn };
  }
  return window;
}

/**
 * One reading for the whole product: the badge on the canvas, the public form,
 * the booking page and the evaluator space all ask this and get the same
 * answer.
 */
export function blockStatus(
  block: { type: BlockType; config: unknown; nextSittingOn?: string | null },
  door: BlockDoor = 'main',
  sittings = 0,
  today = new Date().toISOString().slice(0, 10),
): BrickStatus {
  return brickStatus(blockWindow(block, door), blockConfigured(block, door, sittings), today);
}

/** What a door is still waiting for, in one line, or null when it is ready. */
export function blockMissing(
  block: { type: BlockType; config: unknown; nextSittingOn?: string | null },
  door: BlockDoor = 'main',
  sittings = 0,
): string | null {
  if (blockConfigured(block, door, sittings)) return null;
  if (block.type === 'application') return 'Add a question';
  if (block.type === 'evaluation') {
    return (block.config as EvaluationConfig).method === 'verdict' ? 'Name a status' : 'Add a criterion';
  }
  if (block.type === 'committee') return (block.config as CommitteeConfig).format === 'event' ? 'Create a sitting' : 'Create a panel';
  if (block.type === 'deliverable') return 'Ask for something';
  if (block.type === 'one_to_one') {
    return (block.config as OneToOneConfig).interlocutors.length ? 'Add a report question' : 'Name an interlocutor';
  }
  if (block.type === 'experts') return 'Pick an expert';
  return null;
}

export function isImplemented(type: BlockType): type is ImplementedBlockType {
  return (IMPLEMENTED_BLOCK_TYPES as readonly string[]).includes(type);
}

/** Parse a stored JSONB config, filling in every default. Unknown types pass through. */
export function parseBlockConfig(type: BlockType, raw: unknown): AnyBlockConfig {
  if (!isImplemented(type)) return (raw ?? {}) as Record<string, unknown>;
  return blockConfigSchemas[type].parse(raw ?? {}) as AnyBlockConfig;
}

export function defaultBlockConfig(type: BlockType): AnyBlockConfig {
  return parseBlockConfig(type, {});
}

export function defaultBlockName(type: BlockType): string {
  return BLOCK_TYPE_META[type].label;
}

/**
 * Where the work is, among bricks of one kind. A work screen opens on this one
 * unless somebody picked another.
 *
 * Reading order settles ties, so the funnel still reads left to right; what it
 * does not do is decide on its own. Opening on the first brick meant landing on
 * a round closed weeks ago while the jury day planned for next week sat two
 * clicks away.
 */
const AT_WORK: Record<BrickStatus, number> = {
  live: 0,        // happening now
  scheduled: 1,   // next up
  closed: 2,      // done, still readable
  not_configured: 3, // nothing there yet
};

export function rankAtWork(
  block: { type: BlockType; config: unknown; sittings?: number; nextSittingOn?: string | null },
  today = new Date().toISOString().slice(0, 10),
): number {
  return AT_WORK[blockStatus(block, 'main', block.sittings ?? 0, today)];
}

export function blockAtWork<T extends { type: BlockType; config: unknown; sittings?: number; nextSittingOn?: string | null }>(
  blocks: T[],
  today = new Date().toISOString().slice(0, 10),
): T | null {
  if (!blocks.length) return null;
  return blocks.reduce((best, block) =>
    rankAtWork(block, today) < rankAtWork(best, today) ? block : best,
  );
}
