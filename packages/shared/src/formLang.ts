import { z } from 'zod';

/**
 * Un formulaire en plusieurs langues.
 *
 * Le formulaire est écrit dans sa langue principale ; chaque question porte
 * ses traductions à côté d'elle (libellé, aide, choix — les choix dans le même
 * ordre). Celui qui remplit choisit sa langue et lit les questions dans
 * celle-ci, mais ses réponses s'enregistrent toujours dans la langue
 * principale : un choix est un choix, quelle que soit la langue où on l'a lu —
 * les règles d'affichage, les filtres, les notes et les exports n'en voient
 * qu'un. Ce qui change, c'est la langue de la réponse, gardée à part.
 */

export const FORM_LANGS = ['fr', 'en', 'ar'] as const;
export type FormLang = (typeof FORM_LANGS)[number];
export const formLangSchema = z.enum(FORM_LANGS);

export const FORM_LANG_NAME: Record<FormLang, string> = { fr: 'Français', en: 'English', ar: 'العربية' };
export const FORM_LANG_SHORT: Record<FormLang, string> = { fr: 'FR', en: 'EN', ar: 'AR' };

/** L'arabe s'écrit de droite à gauche : la page aussi. */
export const isRtl = (lang: string): boolean => lang === 'ar';
export const dirOf = (lang: string): 'rtl' | 'ltr' => (isRtl(lang) ? 'rtl' : 'ltr');

export const fieldI18nSchema = z.object({
  label: z.string().default(''),
  help: z.string().default(''),
  /** Dans l'ordre des choix de la langue principale ; vide : le choix tel quel. */
  options: z.array(z.string()).default([]),
});
export type FieldI18n = z.infer<typeof fieldI18nSchema>;

export const fieldI18nMapSchema = z.record(formLangSchema, fieldI18nSchema).optional();
export const pageI18nMapSchema = z.record(formLangSchema, z.object({ name: z.string().default(''), intro: z.string().default('') })).optional();

/**
 * Ce que porte un formulaire qui se lit en plusieurs langues : lesquelles, la
 * principale, et la traduction des textes qui ne sont pas des questions — son
 * introduction, son message de fin, ses critères —, rangés par clé.
 */
export const formLangFields = {
  /** Les langues offertes en plus de la principale. Vide : une seule langue. */
  languages: z.array(formLangSchema).default([]),
  baseLang: formLangSchema.default('fr'),
  texts: z.record(formLangSchema, z.record(z.string(), z.string())).default({}),
};

export interface FormLangs {
  languages: FormLang[];
  baseLang: FormLang;
  texts: Partial<Record<FormLang, Record<string, string>>>;
}

/** Les langues où on peut le lire, la principale d'abord. */
export function langsOf(form: Pick<FormLangs, 'languages' | 'baseLang'>): FormLang[] {
  return [form.baseLang ?? 'fr', ...(form.languages ?? []).filter((l) => l !== form.baseLang)].filter((l, i, all) => all.indexOf(l) === i);
}

/** La langue où on le lira : celle demandée si le formulaire l'offre, sinon la principale. */
export function pickLang(form: Pick<FormLangs, 'languages' | 'baseLang'>, wanted: string | null | undefined): FormLang {
  const offered = langsOf(form);
  return offered.includes(wanted as FormLang) ? (wanted as FormLang) : form.baseLang;
}

/** Un texte du formulaire dans une langue — sa traduction, ou le texte d'origine quand elle manque. */
export function localText(form: Pick<FormLangs, 'baseLang' | 'texts'>, key: string, base: string, lang: FormLang): string {
  if (lang === form.baseLang) return base;
  return form.texts?.[lang]?.[key]?.trim() || base;
}

interface Localizable {
  label: string;
  help: string;
  options: string[];
  i18n?: Partial<Record<FormLang, FieldI18n>>;
}

/**
 * Une question telle qu'on la lit dans une langue. Les choix gardent leur
 * valeur d'origine — c'est elle qu'on enregistre — et reçoivent à côté le
 * texte à montrer.
 */
export function localField<F extends Localizable>(field: F, lang: FormLang, baseLang: FormLang): F & { optionLabels: string[] } {
  const t = lang === baseLang ? undefined : field.i18n?.[lang];
  return {
    ...field,
    label: t?.label?.trim() || field.label,
    help: t?.help?.trim() || field.help,
    optionLabels: field.options.map((o, i) => t?.options?.[i]?.trim() || o),
    /* Les questions d'un groupe se lisent dans la même langue. */
    ...((field as { fields?: Localizable[] }).fields ? { fields: (field as unknown as { fields: Localizable[] }).fields.map((c) => localField(c, lang, baseLang)) } : {}),
  };
}

export function localPage<P extends { name: string; intro: string; i18n?: Partial<Record<FormLang, { name: string; intro: string }>> }>(
  page: P,
  lang: FormLang,
  baseLang: FormLang,
): P {
  const t = lang === baseLang ? undefined : page.i18n?.[lang];
  return { ...page, name: t?.name?.trim() || page.name, intro: t?.intro?.trim() || page.intro };
}

/** Ce qui reste à traduire dans une langue : les libellés de questions sans traduction. */
export function missingTranslations(fields: Localizable[], lang: FormLang, baseLang: FormLang): number {
  if (lang === baseLang) return 0;
  return fields.filter((f) => f.label.trim() && !f.i18n?.[lang]?.label?.trim()).length;
}

/* ------------------------------------------------------------------ */
/* Tous les textes d'un formulaire, à plat — pour les traduire          */
/* ------------------------------------------------------------------ */

/**
 * Un formulaire vu comme une liste de textes, chacun sous une clé :
 * `f:<question>:label|help|opt:<n>`, `p:<page>:name|intro`, `t:<clé>` pour
 * un texte du formulaire lui-même. Une seule forme pour tous les formulaires —
 * candidature, experts, pièces, préparation — et un seul écran de traduction.
 */
interface FlatField extends Localizable {
  id: string;
  /** Les questions d'un groupe (une pièce faite de plusieurs réponses). */
  fields?: FlatField[];
}
interface FlatPage {
  id: string;
  name: string;
  intro: string;
  i18n?: Partial<Record<FormLang, { name: string; intro: string }>>;
}
export interface Translatable extends FormLangs {
  fields: FlatField[];
  pages?: FlatPage[];
}

const flatFields = (fields: FlatField[]): FlatField[] => fields.flatMap((f) => [f, ...flatFields(f.fields ?? [])]);

/** Les textes d'origine, sous leur clé. `extra` : ceux du formulaire lui-même (son introduction…). */
export function translatableTexts(form: Pick<Translatable, 'fields' | 'pages'>, extra: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, text] of Object.entries(extra)) if (text.trim()) out[`t:${key}`] = text;
  for (const p of form.pages ?? []) {
    if (p.name.trim()) out[`p:${p.id}:name`] = p.name;
    if (p.intro.trim()) out[`p:${p.id}:intro`] = p.intro;
  }
  for (const f of flatFields(form.fields)) {
    if (f.label.trim()) out[`f:${f.id}:label`] = f.label;
    if (f.help.trim()) out[`f:${f.id}:help`] = f.help;
    f.options.forEach((o, i) => {
      if (o.trim()) out[`f:${f.id}:opt:${i}`] = o;
    });
  }
  return out;
}

/** Ce qui est déjà traduit dans une langue, sous les mêmes clés. */
export function readTranslations(form: Translatable, lang: FormLang): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, text] of Object.entries(form.texts?.[lang] ?? {})) out[`t:${key}`] = text;
  for (const p of form.pages ?? []) {
    const t = p.i18n?.[lang];
    if (t?.name) out[`p:${p.id}:name`] = t.name;
    if (t?.intro) out[`p:${p.id}:intro`] = t.intro;
  }
  for (const f of flatFields(form.fields)) {
    const t = f.i18n?.[lang];
    if (!t) continue;
    if (t.label) out[`f:${f.id}:label`] = t.label;
    if (t.help) out[`f:${f.id}:help`] = t.help;
    t.options.forEach((o, i) => {
      if (o) out[`f:${f.id}:opt:${i}`] = o;
    });
  }
  return out;
}

/** Le formulaire avec ces traductions écrites dedans — les autres langues intactes. */
export function writeTranslations<T extends Translatable>(form: T, lang: FormLang, map: Record<string, string>): T {
  const get = (key: string) => map[key] ?? '';
  const writeField = <F extends FlatField>(f: F): F => {
    const t: FieldI18n = {
      label: get(`f:${f.id}:label`),
      help: get(`f:${f.id}:help`),
      options: f.options.map((_, i) => get(`f:${f.id}:opt:${i}`)),
    };
    return {
      ...f,
      i18n: { ...(f.i18n ?? {}), [lang]: t },
      ...(f.fields ? { fields: f.fields.map(writeField) } : {}),
    };
  };
  const texts: Record<string, string> = {};
  for (const [key, text] of Object.entries(map)) if (key.startsWith('t:') && text.trim()) texts[key.slice(2)] = text;
  return {
    ...form,
    texts: { ...(form.texts ?? {}), [lang]: texts },
    fields: form.fields.map(writeField),
    ...(form.pages ? { pages: form.pages.map((p) => ({ ...p, i18n: { ...(p.i18n ?? {}), [lang]: { name: get(`p:${p.id}:name`), intro: get(`p:${p.id}:intro`) } } })) } : {}),
  };
}
