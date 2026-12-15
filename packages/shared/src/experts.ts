import { z } from 'zod';
import { formFieldSchema, questionOrderSchema, formPageSchema } from './blocks.js';
import { formLangFields, type FormLang } from './formLang.js';

/**
 * Le réseau des experts d'un centre : le formulaire d'inscription, les
 * compétences, et ce qu'une startup voit d'un expert.
 */

/** La liste de départ d'un centre — il la reprend, la complète, la réordonne. */
export const DEFAULT_EXPERT_SKILLS = [
  'Go-to-market & vente aux grands comptes',
  'Levée de fonds & financement',
  'Protection des données & conformité (CNDP, loi 09-08)',
  'Marketing digital, visibilité & marque',
  'Accès aux corporates, aux institutions & à la commande publique (B2G)',
  'Paiement & réglementation fintech',
  'Business model, pricing & product-market fit',
  'Recrutement, équipe & organisation',
  'Juridique : propriété intellectuelle, contrats & structuration',
  'Infrastructure IA, cloud souverain & crédits cloud',
  'Internationalisation',
] as const;

export const EXPERT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ExpertStatus = (typeof EXPERT_STATUSES)[number];

/**
 * Les questions de base du formulaire. Toutes réglables par le centre : leur
 * libellé, si elles sont posées, si elles sont obligatoires. Un libellé vide
 * garde celui par défaut, dans la langue de la personne qui remplit.
 */
export const EXPERT_CORE_KEYS = ['firstName', 'lastName', 'jobTitle', 'company', 'email', 'phone', 'linkedin', 'skills', 'bio', 'consent'] as const;
export type ExpertCoreKey = (typeof EXPERT_CORE_KEYS)[number];
/** Les réponses écrites — tout sauf les compétences et le consentement. */
export type ExpertTextKey = Exclude<ExpertCoreKey, 'skills' | 'consent'>;
export const EXPERT_TEXT_KEYS = EXPERT_CORE_KEYS.filter((k): k is ExpertTextKey => k !== 'skills' && k !== 'consent');

export const EXPERT_CORE_LABEL: Record<ExpertCoreKey, Record<FormLang, string>> = {
  firstName: { fr: 'Prénom', en: 'First name', ar: 'الاسم الشخصي' },
  lastName: { fr: 'Nom', en: 'Last name', ar: 'الاسم العائلي' },
  jobTitle: { fr: 'Fonction', en: 'Job title', ar: 'المنصب' },
  company: { fr: 'Entreprise', en: 'Company', ar: 'الشركة' },
  email: { fr: 'Email', en: 'Email', ar: 'البريد الإلكتروني' },
  phone: { fr: 'Téléphone', en: 'Phone', ar: 'الهاتف' },
  linkedin: { fr: 'Profil LinkedIn', en: 'LinkedIn profile', ar: 'حساب LinkedIn' },
  skills: { fr: 'Domaines de compétence', en: 'Areas of expertise', ar: 'مجالات الخبرة' },
  bio: { fr: 'Quelques mots sur votre parcours', en: 'A few words about your background', ar: 'بضع كلمات عن مسارك' },
  consent: {
    fr: 'J’accepte que mon email et mon téléphone soient communiqués aux startups accompagnées par CEED.',
    en: 'I agree that my email and phone may be shared with the startups CEED supports.',
    ar: 'أوافق على مشاركة بريدي الإلكتروني ورقم هاتفي مع الشركات الناشئة التي ترافقها CEED.',
  },
};

const coreField = (shown: boolean, required: boolean) =>
  z
    .object({ shown: z.boolean().default(shown), required: z.boolean().default(required), label: z.string().max(300).default('') })
    .default({ shown, required, label: '' });

/**
 * Le libellé d'une question de base dans une langue : sa traduction ; sinon,
 * dans la langue principale, celui écrit par le centre ; sinon celui par défaut
 * de la langue — puis, faute de mieux, celui écrit par le centre.
 */
export const expertCoreLabel = (
  form: { core: Record<ExpertCoreKey, { label: string }>; baseLang?: FormLang; texts?: Partial<Record<FormLang, Record<string, string>>> },
  key: ExpertCoreKey,
  lang: FormLang,
): string => {
  const own = form.core[key].label.trim();
  if (lang === (form.baseLang ?? 'fr')) return own || EXPERT_CORE_LABEL[key][lang];
  return form.texts?.[lang]?.[`core:${key}`]?.trim() || (own ? '' : EXPERT_CORE_LABEL[key][lang]) || own;
};

export const EXPERT_FORM_INTRO =
  'Rejoignez le réseau des experts CEED : partagez votre expertise avec les startups que nous accompagnons. Votre inscription sera relue par l’équipe avant d’apparaître dans l’annuaire.';

export const EXPERT_THANKS =
  'Votre inscription est bien reçue. L’équipe la relit, et vous écrit dès qu’elle est validée.';
export const EXPERT_WELCOME_SUBJECT = 'Bienvenue dans le réseau des experts {{centre}}';
export const EXPERT_WELCOME_BODY = [
  'Bonjour {{prenom}},',
  '',
  'Votre inscription au réseau des experts {{centre}} est validée — merci de partager votre expertise avec nos startups.',
  '',
  'Les startups des programmes où vous êtes proposé pourront vous contacter, par les moyens que vous avez acceptés ou par la messagerie de la plateforme.',
  '',
  '{{acces}}',
  '',
  'L’équipe {{centre}}',
].join('\n');

/** Ce que l'email de validation sait remplir. */
export const EXPERT_WELCOME_VARIABLES = [
  { name: 'prenom', label: 'First name' },
  { name: 'nom', label: 'Full name' },
  { name: 'centre', label: 'Centre' },
  { name: 'acces', label: 'First login (email + password) — empty for whoever already signs in' },
] as const;

export const expertFormSchema = z.object({
  /**
   * Les langues où il se lit. Les textes qui ne sont pas des questions sont
   * rangés dans `texts` sous leur clé : title, intro, thanks, core:<clé>,
   * skill:<id> — les compétences du centre, traduites pour ce formulaire.
   */
  ...formLangFields,
  title: z.string().default('Réseau des experts'),
  intro: z.string().default(EXPERT_FORM_INTRO),
  core: z
    .object({
      firstName: coreField(true, true),
      lastName: coreField(true, true),
      jobTitle: coreField(true, true),
      company: coreField(true, true),
      email: coreField(true, true),
      phone: coreField(true, false),
      linkedin: coreField(false, false),
      skills: coreField(true, true),
      bio: coreField(false, false),
      /* Obligatoire, la case ne laisse pas le choix : elle se coche pour envoyer. */
      consent: coreField(true, false),
    })
    .default({}),
  /** Ce que l'expert lit une fois son inscription envoyée. */
  thanks: z.string().max(2000).default(EXPERT_THANKS),
  /** L'email qu'il reçoit quand l'équipe le valide. `{{acces}}` : de quoi entrer dans son espace. */
  welcome: z
    .object({ subject: z.string().max(300).default(EXPERT_WELCOME_SUBJECT), body: z.string().max(5000).default(EXPERT_WELCOME_BODY) })
    .default({}),
  /** Les domaines de compétence : en plus de la liste, « Autre », que l'expert rédige. */
  skillsOther: z.boolean().default(true),
  /** Les questions que le centre ajoute — sans fichier : le formulaire est ouvert à tous. */
  layout: z.enum(['single', 'paged']).default('single'),
  pages: z.array(formPageSchema).default([]),
  fields: z.array(formFieldSchema).default([]),
  /** L'ordre des questions, celles de base et celles ajoutées mêlées (voir `orderedQuestions`). */
  order: questionOrderSchema,
});
export type ExpertForm = z.infer<typeof expertFormSchema>;

export const parseExpertForm = (raw: unknown): ExpertForm => expertFormSchema.parse(raw ?? {});

/** Ce que le formulaire envoie. */
export const expertJoinInput = z.object({
  firstName: z.string().trim().max(80).default(''),
  lastName: z.string().trim().max(80).default(''),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Une adresse email valide.')]).default(''),
  phone: z.string().trim().max(40).default(''),
  jobTitle: z.string().trim().max(120).default(''),
  company: z.string().trim().max(120).default(''),
  linkedin: z.string().trim().max(300).default(''),
  bio: z.string().trim().max(2000).default(''),
  skillIds: z.array(z.string()).max(60).default([]),
  /** Les compétences écrites à la main, hors de la liste. */
  otherSkills: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
  answers: z.record(z.unknown()).default({}),
  shareContact: z.boolean().default(false),
  /** La langue dans laquelle il a lu et rempli le formulaire. */
  lang: z.string().max(5).default(''),
  /** Un champ que personne ne voit : rempli, c'est un robot. */
  website: z.string().optional(),
});
export type ExpertJoinInput = z.infer<typeof expertJoinInput>;

export interface ExpertSkill {
  id: string;
  label: string;
  official: boolean;
  /** Les experts qui la portent, tous statuts confondus. */
  count: number;
}

export interface ExpertRow {
  id: string;
  /** Sa fiche dans l'annuaire — aucune tant qu'une inscription attend, ou a été refusée sans être gardée. */
  recordId: string | null;
  name: string;
  email: string;
  phone: string;
  linkedin: string;
  photoUrl: string | null;
  status: ExpertStatus;
  source: 'form' | 'manual';
  jobTitle: string;
  company: string;
  bio: string;
  shareContact: boolean;
  skills: { id: string; label: string; official: boolean }[];
  submittedAt: string | null;
  reviewedByName: string;
  reviewedAt: string | null;
  createdAt: string;
  /** Les startups qui l'ont contacté (distinctes). */
  contacts: number;
  hasAccount: boolean;
  /** La langue dans laquelle il a rempli le formulaire. Vide : la principale. */
  lang: string;
}

export interface ExpertDetail extends ExpertRow {
  answers: { label: string; type: string; value: unknown }[];
  contactLog: ExpertContactRow[];
}

export const EXPERT_CHANNELS = ['reveal', 'email', 'phone', 'linkedin', 'message'] as const;
export type ExpertChannel = (typeof EXPERT_CHANNELS)[number];

export const EXPERT_CHANNEL_LABEL: Record<ExpertChannel, string> = {
  reveal: 'Opened the contact details',
  email: 'Email',
  phone: 'Phone',
  linkedin: 'LinkedIn',
  message: 'Message',
};

export interface ExpertContactRow {
  id: string;
  expertId: string | null;
  expertName: string;
  orgId: string | null;
  orgName: string;
  byName: string;
  channel: ExpertChannel;
  programName: string;
  editionName: string;
  blockId: string | null;
  createdAt: string;
}

/** Ce qu'une startup lit d'un expert, avant de le contacter. */
export interface CohortExpert {
  id: string;
  name: string;
  photoUrl: string | null;
  jobTitle: string;
  company: string;
  bio: string;
  skills: string[];
}

export interface ExpertDirectory {
  blockId: string;
  editionId: string;
  programName: string;
  editionName: string;
  intro: string;
  experts: CohortExpert[];
}

/** Ce que « Contacter » révèle — et ce qui reste dans la plateforme. */
export interface ExpertReach {
  email: string;
  phone: string;
  linkedin: string;
  /** Écrire dans la messagerie : l'expert a un compte. */
  canMessage: boolean;
  recordId: string;
}

/** Le même mot, écrit autrement : sans accents, sans casse, sans ponctuation. */
export const skillKey = (label: string): string =>
  label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' et ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
