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

/**
 * Des lots plutôt qu'un seul appel : un grand formulaire, en arabe surtout,
 * donne une réponse qui dépasse ce que le modèle peut écrire d'un coup — elle
 * arrive coupée, et rien n'est traduit. Un lot tient en quelques dizaines de
 * textes ; un très long texte part seul.
 */
const BATCH_KEYS = 30;
const BATCH_CHARS = 6000;
const PARALLEL = 3;

function batches(texts: Record<string, string>): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  let cur: Record<string, string> = {};
  let n = 0;
  let size = 0;
  for (const [k, v] of Object.entries(texts)) {
    if (n && (n >= BATCH_KEYS || size + v.length > BATCH_CHARS)) {
      out.push(cur);
      cur = {};
      n = 0;
      size = 0;
    }
    cur[k] = v;
    n++;
    size += v.length;
  }
  if (n) out.push(cur);
  return out;
}

/** Ce que l'équipe lit quand ça échoue : la vraie raison, pas « erreur serveur ». */
function why(err: unknown): string {
  if (err instanceof HttpError) return err.message;
  const e = err as Error;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'The AI took too long to answer.';
  if (e instanceof SyntaxError) return 'The AI answer came back cut or malformed.';
  return e?.message || 'The AI could not translate.';
}

/** Un lot, avec un second essai : une réponse coupée ou un délai passager ne se reproduit pas forcément. */
async function oneBatch(from: FormLang, to: FormLang, texts: Record<string, string>): Promise<Record<string, string>> {
  const run = forTests ?? viaModel;
  try {
    return await run(from, to, texts);
  } catch (err) {
    if (err instanceof HttpError) throw err; // réglage manquant : réessayer n'y change rien
    return run(from, to, texts);
  }
}

export interface TranslateResult {
  translations: Partial<Record<FormLang, Record<string, string>>>;
  /** Combien de textes sont restés sans traduction ; un nouvel essai ne reprend qu'eux. */
  missing: number;
  /** Pourquoi, quand des lots ont échoué. */
  problem?: string;
}

/**
 * Les textes dans chaque langue demandée. Ce qui a été traduit est rendu même
 * si un lot échoue ; si rien n'a pu l'être, l'erreur dit pourquoi.
 */
export async function translateTexts(from: FormLang, to: FormLang[], texts: Record<string, string>): Promise<TranslateResult> {
  const clean = Object.fromEntries(Object.entries(texts).filter(([, v]) => v.trim()));
  const translations: Partial<Record<FormLang, Record<string, string>>> = {};
  const total = Object.keys(clean).length;
  if (!total) return { translations, missing: 0 };
  let missing = 0;
  let problem: string | undefined;
  for (const lang of to) {
    if (lang === from) continue;
    const parts = batches(clean);
    const got: Record<string, string> = {};
    for (let i = 0; i < parts.length; i += PARALLEL) {
      const settled = await Promise.allSettled(parts.slice(i, i + PARALLEL).map((part) => oneBatch(from, lang, part)));
      for (const r of settled) {
        if (r.status === 'fulfilled') Object.assign(got, r.value);
        else {
          if (r.reason instanceof HttpError) throw r.reason;
          problem ??= why(r.reason);
        }
      }
    }
    translations[lang] = got;
    missing += Object.keys(clean).filter((k) => !got[k]).length;
  }
  if (problem && !Object.values(translations).some((t) => Object.keys(t ?? {}).length)) throw new HttpError(502, `Translation failed: ${problem}`);
  return { translations, missing, ...(problem ? { problem } : {}) };
}
