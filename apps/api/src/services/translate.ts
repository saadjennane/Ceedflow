/**
 * Traduire les textes d'un formulaire, d'un coup : ses questions, leurs aides,
 * leurs choix, son introduction. Par l'IA réglée dans Settings → Knowledge Base.
 * Une proposition : l'équipe relit et corrige avant de publier.
 */
import { FORM_LANG_NAME, type FormLang } from '@ceed/shared';
import { HttpError } from '../routes/util.js';
import { askJson } from './ai.js';
import { kbSettings } from './knowledge.js';

type Translator = (from: FormLang, to: FormLang, texts: Record<string, string>) => Promise<Record<string, string>>;
let forTests: Translator | null = null;
/** Les tests n'appellent pas de modèle. */
export const translateWith = (t: Translator | null) => {
  forTests = t;
};

const SYSTEM = (from: FormLang, to: FormLang) =>
  [
    `You translate the texts of a form from ${FORM_LANG_NAME[from]} to ${FORM_LANG_NAME[to]}.`,
    'The form is published by CEED, a network of startup incubators and accelerators, for founders, startups and experts.',
    'Keep the tone clear and friendly, and keep each text about as long as the original.',
    'Keep placeholders such as {{prenom}} exactly as they are, and keep line breaks.',
    'Do not translate proper names, brand names, laws or acronyms (CNDP, B2G, MVP…) — keep them as written.',
    'Answer with JSON only: {"translations": {"<key>": "<translated text>", …}}, with exactly the keys you were given.',
  ].join('\n');

async function viaModel(from: FormLang, to: FormLang, texts: Record<string, string>): Promise<Record<string, string>> {
  const { provider, model } = await kbSettings();
  if (!provider || !model) throw new HttpError(422, 'Choose an AI provider and a model in Settings → Knowledge Base to translate automatically.');
  const answer = (await askJson(provider, model, SYSTEM(from, to), JSON.stringify(texts), { timeoutMs: 180_000 })) as { translations?: Record<string, unknown> };
  const out: Record<string, string> = {};
  for (const key of Object.keys(texts)) {
    const value = answer.translations?.[key];
    if (typeof value === 'string') out[key] = value;
  }
  return out;
}

/** Les textes dans chaque langue demandée ; une clé que le modèle a oubliée reste absente. */
export async function translateTexts(from: FormLang, to: FormLang[], texts: Record<string, string>): Promise<Partial<Record<FormLang, Record<string, string>>>> {
  const clean = Object.fromEntries(Object.entries(texts).filter(([, v]) => v.trim()));
  const out: Partial<Record<FormLang, Record<string, string>>> = {};
  if (!Object.keys(clean).length) return out;
  for (const lang of to) {
    if (lang === from) continue;
    out[lang] = await (forTests ?? viaModel)(from, lang, clean);
  }
  return out;
}
