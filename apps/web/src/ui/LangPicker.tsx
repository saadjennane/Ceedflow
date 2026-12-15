/**
 * Choisir la langue d'un formulaire, en haut de la page — seulement quand il en
 * offre plusieurs. Le choix est gardé pour la visite suivante.
 */
import { FORM_LANG_NAME, pickLang, type FormLang } from '@ceed/shared';
import { useState } from 'react';

const KEY = 'ceed.formLang';

const remembered = (): string | null => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** La langue d'un formulaire : celle choisie avant si elle est offerte, sinon celle du navigateur, sinon la principale. */
export function useFormLang(form: { languages: FormLang[]; baseLang: FormLang } | null | undefined): [FormLang, (l: FormLang) => void] {
  const [chosen, setChosen] = useState<string | null>(() => remembered() ?? (typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : null));
  const lang = form ? pickLang({ languages: form.languages, baseLang: form.baseLang }, chosen) : 'fr';
  const set = (l: FormLang) => {
    setChosen(l);
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* rien : le choix vaut pour cette visite */
    }
  };
  return [lang, set];
}

export function LangPicker({ languages, value, onChange }: { languages: FormLang[]; value: FormLang; onChange: (l: FormLang) => void }) {
  if (languages.length < 2) return null;
  return (
    <div className="seg" role="group" aria-label="Langue / Language / اللغة" style={{ alignSelf: 'flex-end' }}>
      {languages.map((l) => (
        <button key={l} className={l === value ? 'on' : ''} onClick={() => onChange(l)} lang={l}>
          {FORM_LANG_NAME[l]}
        </button>
      ))}
    </div>
  );
}

/** Une phrase de la page dans la langue du formulaire. */
export const say3 = (lang: FormLang) => (fr: string, en: string, ar: string) => (lang === 'ar' ? ar : lang === 'en' ? en : fr);
