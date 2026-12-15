import { z } from 'zod';
import { formFieldSchema, questionOrderSchema } from './blocks.js';
import { formLangFields, type FormLang } from './formLang.js';

/**
 * Le recrutement d'un centre, pour sa propre équipe : des fiches de poste,
 * chacune avec son formulaire de candidature ouvert par un lien, et un
 * pipeline — des étapes que le centre règle une fois pour tous ses postes.
 *
 * Un candidat n'est pas une fiche de l'annuaire : il le devient quand il est
 * recruté, en passant à une étape « recruté ».
 */

/* ------------------------------------------------------------------ */
/* Le pipeline                                                          */
/* ------------------------------------------------------------------ */

/** Ce qu'une étape veut dire : en cours, recruté (la fiche naît), ou écarté. */
export const HR_STAGE_KINDS = ['open', 'hired', 'lost'] as const;
export type HrStageKind = (typeof HR_STAGE_KINDS)[number];
export const HR_STAGE_KIND_LABEL: Record<HrStageKind, string> = {
  open: 'In progress',
  hired: 'Hired',
  lost: 'Not retained',
};

export const hrStageSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1, 'Name the stage.').max(60),
  kind: z.enum(HR_STAGE_KINDS).default('open'),
});
export type HrStage = z.infer<typeof hrStageSchema>;

export const DEFAULT_HR_STAGES: HrStage[] = [
  { id: 'new', label: 'New', kind: 'open' },
  { id: 'shortlist', label: 'Short list', kind: 'open' },
  { id: 'contacted', label: 'Contacted', kind: 'open' },
  { id: 'interview', label: 'Interview', kind: 'open' },
  { id: 'offer', label: 'Offer sent', kind: 'open' },
  { id: 'hired', label: 'Accepted', kind: 'hired' },
  { id: 'declined', label: 'Not retained', kind: 'lost' },
];

/**
 * Les étapes d'un centre. La première reçoit les candidatures : elle est « en
 * cours ». Deux étapes ne portent pas le même identifiant.
 */
export const hrStagesSchema = z
  .array(hrStageSchema)
  .min(2, 'Keep at least two stages.')
  .max(20)
  .superRefine((stages, ctx) => {
    if (stages[0] && stages[0].kind !== 'open') ctx.addIssue({ code: 'custom', message: 'The first stage receives new applications: it must be “In progress”.' });
    const ids = stages.map((s) => s.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'Two stages share the same id.' });
  });

/* ------------------------------------------------------------------ */
/* Le formulaire de candidature d'un poste                              */
/* ------------------------------------------------------------------ */

export const HR_CORE_KEYS = ['firstName', 'lastName', 'email', 'phone', 'linkedin', 'cv', 'motivation'] as const;
export type HrCoreKey = (typeof HR_CORE_KEYS)[number];
export type HrTextKey = Exclude<HrCoreKey, 'cv'>;
export const HR_TEXT_KEYS = HR_CORE_KEYS.filter((k): k is HrTextKey => k !== 'cv');

export const HR_CORE_LABEL: Record<HrCoreKey, Record<FormLang, string>> = {
  firstName: { fr: 'Prénom', en: 'First name', ar: 'الاسم الشخصي' },
  lastName: { fr: 'Nom', en: 'Last name', ar: 'الاسم العائلي' },
  email: { fr: 'Email', en: 'Email', ar: 'البريد الإلكتروني' },
  phone: { fr: 'Téléphone', en: 'Phone', ar: 'الهاتف' },
  linkedin: { fr: 'Profil LinkedIn', en: 'LinkedIn profile', ar: 'حساب LinkedIn' },
  cv: { fr: 'CV', en: 'CV / résumé', ar: 'السيرة الذاتية' },
  motivation: { fr: 'Pourquoi ce poste ?', en: 'Why this role?', ar: 'لماذا هذا المنصب؟' },
};

export const HR_CORE_KIND: Record<HrCoreKey, string> = {
  firstName: 'Short answer',
  lastName: 'Short answer',
  email: 'Email',
  phone: 'Phone',
  linkedin: 'Link',
  cv: 'File upload',
  motivation: 'Long answer',
};

const coreField = (shown: boolean, required: boolean) =>
  z
    .object({ shown: z.boolean().default(shown), required: z.boolean().default(required), label: z.string().max(300).default('') })
    .default({ shown, required, label: '' });

/** Le libellé d'une question de base dans une langue (même règle que pour les experts). */
export const hrCoreLabel = (
  form: { core: Record<HrCoreKey, { label: string }>; baseLang?: FormLang; texts?: Partial<Record<FormLang, Record<string, string>>> },
  key: HrCoreKey,
  lang: FormLang,
): string => {
  const own = form.core[key].label.trim();
  if (lang === (form.baseLang ?? 'fr')) return own || HR_CORE_LABEL[key][lang];
  return form.texts?.[lang]?.[`core:${key}`]?.trim() || (own ? '' : HR_CORE_LABEL[key][lang]) || own;
};

export const HR_THANKS = 'Votre candidature est bien reçue. Nous la lisons avec attention et revenons vers vous rapidement.';

export const hrFormSchema = z.object({
  /** Les langues ; textes traduits sous `texts` : title, description, thanks, core:<clé>. */
  ...formLangFields,
  core: z
    .object({
      firstName: coreField(true, true),
      lastName: coreField(true, true),
      email: coreField(true, true),
      phone: coreField(true, false),
      linkedin: coreField(true, false),
      cv: coreField(true, true),
      motivation: coreField(true, false),
    })
    .default({}),
  /** Ce que le candidat lit une fois sa candidature envoyée. */
  thanks: z.string().max(2000).default(HR_THANKS),
  /** Les questions que le centre ajoute, en lignes du même tableau. */
  fields: z.array(formFieldSchema).max(60).default([]),
  /** L'ordre des questions, celles de base et celles ajoutées mêlées (voir `orderedQuestions`). */
  order: questionOrderSchema,
});
export type HrForm = z.infer<typeof hrFormSchema>;
export const parseHrForm = (raw: unknown): HrForm => hrFormSchema.parse(raw ?? {});

/* ------------------------------------------------------------------ */
/* Postes et candidats                                                  */
/* ------------------------------------------------------------------ */

export const HR_JOB_STATUSES = ['open', 'closed'] as const;
export type HrJobStatus = (typeof HR_JOB_STATUSES)[number];

export const HR_CONTRACTS = ['CDI', 'CDD', 'Stage', 'Freelance', 'Alternance'] as const;

export const hrJobInput = z.object({
  title: z.string().trim().min(1, 'Name the role.').max(160),
  description: z.string().max(20000).default(''),
  location: z.string().trim().max(120).default(''),
  contract: z.string().trim().max(60).default(''),
  /** À titre indicatif : combien de personnes on pense recruter. */
  openings: z.number().int().min(1).max(999).default(1),
  status: z.enum(HR_JOB_STATUSES).default('open'),
});
export type HrJobInput = z.infer<typeof hrJobInput>;

export interface HrJob {
  id: string;
  title: string;
  description: string;
  location: string;
  contract: string;
  openings: number;
  status: HrJobStatus;
  token: string;
  form: HrForm;
  /** Les candidats par étape. */
  counts: Record<string, number>;
  total: number;
  hired: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrFile {
  uploadId: string;
  filename: string;
  size?: number;
}

export interface HrApplicant {
  id: string;
  jobId: string;
  jobTitle: string;
  stageId: string;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  linkedin: string;
  motivation: string;
  cv: HrFile | null;
  source: 'form' | 'manual';
  /** La langue où il a rempli le formulaire. Vide : la principale. */
  lang: string;
  /** Sa fiche dans Individuals — née quand il est recruté. */
  recordId: string | null;
  note: string;
  stageChangedAt: string;
  createdByName: string;
  createdAt: string;
}

export interface HrHistoryRow {
  id: string;
  fromStage: string;
  toStage: string;
  byName: string;
  createdAt: string;
}

export interface HrApplicantDetail extends HrApplicant {
  answers: { label: string; type: string; value: unknown }[];
  history: HrHistoryRow[];
}

/** L'équipe ajoute un candidat à la main. */
export const hrApplicantInput = z.object({
  firstName: z.string().trim().max(80).default(''),
  lastName: z.string().trim().max(80).default(''),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('An email address.')]).default(''),
  phone: z.string().trim().max(40).default(''),
  linkedin: z.string().trim().max(300).default(''),
  motivation: z.string().max(5000).default(''),
  note: z.string().max(5000).default(''),
  stageId: z.string().max(40).optional(),
  cv: z.object({ uploadId: z.string().min(1).max(80), filename: z.string().max(300), size: z.number().optional() }).nullable().optional(),
  /** Les réponses aux questions ajoutées au formulaire du poste, saisies par l'équipe. */
  answers: z.record(z.unknown()).optional(),
});
export type HrApplicantInput = z.infer<typeof hrApplicantInput>;

export const hrApplicantPatch = hrApplicantInput.partial().extend({ stageId: z.string().max(40).optional() });

/** Ce que le formulaire public envoie. */
export const hrApplyInput = z.object({
  firstName: z.string().trim().max(80).default(''),
  lastName: z.string().trim().max(80).default(''),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Une adresse email valide.')]).default(''),
  phone: z.string().trim().max(40).default(''),
  linkedin: z.string().trim().max(300).default(''),
  motivation: z.string().trim().max(5000).default(''),
  cv: z.object({ uploadId: z.string().min(1).max(80), filename: z.string().max(300), size: z.number().optional() }).nullable().default(null),
  answers: z.record(z.unknown()).default({}),
  lang: z.string().max(5).default(''),
  /** Un champ que personne ne voit : rempli, c'est un robot. */
  website: z.string().optional(),
});
export type HrApplyInput = z.infer<typeof hrApplyInput>;

/** Ce que voit le candidat par le lien. */
export interface PublicJob {
  centerName: string;
  title: string;
  description: string;
  location: string;
  contract: string;
  open: boolean;
  form: HrForm;
}
