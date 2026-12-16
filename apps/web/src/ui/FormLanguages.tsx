/**
 * Les langues d'un formulaire, pour l'équipe : lesquelles il offre, sa langue
 * principale, et ses traductions — proposées par l'IA, relues à la main.
 *
 * Un seul écran pour tous les formulaires : chacun se présente comme une liste
 * de textes (voir `translatableTexts`), et ce panneau ne connaît que celle-ci.
 */
import {
  FORM_LANGS,
  FORM_LANG_NAME,
  dirOf,
  readTranslations,
  translatableTexts,
  writeTranslations,
  type FormLang,
  type Translatable,
} from '@ceed/shared';
import { useState } from 'react';
import { api } from '../lib/api';
import { Icon } from './Icon';
import { useToast } from './Overlays';
import './experts.css';

export function FormLanguages<T extends Translatable>({
  value,
  onChange,
  extra = {},
  extraLabels = {},
}: {
  value: T;
  onChange: (next: T) => void;
  /** Les textes du formulaire qui ne sont pas des questions : son introduction, son message de fin… */
  extra?: Record<string, string>;
  /** Comment nommer ces textes dans le tableau. */
  extraLabels?: Record<string, string>;
}) {
  const [open, setOpen] = useState<FormLang | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const base = value.baseLang;
  const others = value.languages.filter((l) => l !== base);
  const originals = translatableTexts(value, extra);
  const keys = Object.keys(originals);

  const setLangs = (languages: FormLang[], baseLang = base) => onChange({ ...value, languages: languages.filter((l) => l !== baseLang), baseLang });
  const done = (lang: FormLang) => {
    const t = readTranslations(value, lang);
    return keys.filter((k) => t[k]?.trim()).length;
  };

  const translate = async () => {
    setBusy(true);
    try {
      /* Seulement ce qui manque : une traduction relue à la main n'est pas écrasée. */
      let next = value;
      let left = 0;
      let problem = '';
      for (const lang of others) {
        const have = readTranslations(next, lang);
        const missing = Object.fromEntries(keys.filter((k) => !have[k]?.trim()).map((k) => [k, originals[k]!]));
        if (!Object.keys(missing).length) continue;
        const res = await api.post<{ translations: Partial<Record<FormLang, Record<string, string>>>; missing?: number; problem?: string }>('/api/forms/translate', {
          from: base,
          to: [lang],
          texts: missing,
        });
        next = writeTranslations(next, lang, { ...have, ...(res.translations[lang] ?? {}) });
        /* Ce qui est traduit reste, même si la langue suivante échoue. */
        onChange(next);
        left += res.missing ?? 0;
        problem ||= res.problem ?? '';
      }
      onChange(next);
      toast(
        left
          ? `${left} text${left === 1 ? '' : 's'} could not be translated${problem ? ` (${problem})` : ''} — click Translate again to finish.`
          : 'Translated — read it over, then save.',
        left > 0,
      );
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  };

  const label = (key: string) => {
    if (key.startsWith('t:')) return extraLabels[key.slice(2)] ?? key.slice(2);
    if (key.startsWith('p:')) return key.endsWith(':name') ? 'Page name' : 'Page intro';
    if (key.includes(':opt:')) return 'Choice';
    return key.endsWith(':help') ? 'Help' : 'Question';
  };

  return (
    <div className="rowcard card-pad stack" style={{ gap: 10 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ flex: 1 }}>Languages</strong>
        <label className="row" style={{ gap: 6, fontSize: 12.5 }}>
          Main
          <select className="input" style={{ width: 'auto', height: 30 }} value={base} onChange={(e) => setLangs([...others, base], e.target.value as FormLang)}>
            {FORM_LANGS.map((l) => (
              <option key={l} value={l}>
                {FORM_LANG_NAME[l]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="help" style={{ marginTop: -4 }}>
        Whoever fills it in picks their language and reads the questions in it. Answers are kept in the main language, with
        the language they were given in — you can filter on it.
      </div>
      <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
        {FORM_LANGS.filter((l) => l !== base).map((l) => (
          <label key={l} className="check">
            <input type="checkbox" checked={others.includes(l)} onChange={(e) => setLangs(e.target.checked ? [...others, l] : others.filter((x) => x !== l))} />
            <span>{FORM_LANG_NAME[l]}</span>
          </label>
        ))}
      </div>
      {others.length > 0 && (
        <>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {others.map((l) => (
              <button key={l} className={open === l ? 'btn sm primary' : 'btn sm'} onClick={() => setOpen(open === l ? null : l)}>
                {FORM_LANG_NAME[l]} · {done(l)}/{keys.length}
              </button>
            ))}
            <div className="spacer" />
            <button className="btn sm" disabled={busy || !keys.length} onClick={translate}>
              <Icon name="refresh" size={13} /> {busy ? 'Translating…' : 'Translate automatically'}
            </button>
          </div>
          {open && (
            <TranslationTable
              lang={open}
              keys={keys}
              originals={originals}
              values={readTranslations(value, open)}
              label={label}
              onChange={(map) => onChange(writeTranslations(value, open, map))}
            />
          )}
        </>
      )}
    </div>
  );
}

function TranslationTable({
  lang,
  keys,
  originals,
  values,
  label,
  onChange,
}: {
  lang: FormLang;
  keys: string[];
  originals: Record<string, string>;
  values: Record<string, string>;
  label: (key: string) => string;
  onChange: (map: Record<string, string>) => void;
}) {
  if (!keys.length) return <div className="faint">Nothing to translate yet.</div>;
  return (
    <table className="data xp-translate">
      <thead>
        <tr>
          <th>Original</th>
          <th>{FORM_LANG_NAME[lang]}</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((key) => {
          const long = originals[key]!.length > 80 || originals[key]!.includes('\n');
          return (
            <tr key={key}>
              <td>
                <span className="faint" style={{ fontSize: 11 }}>{label(key)}</span>
                <div style={{ whiteSpace: 'pre-wrap' }}>{originals[key]}</div>
              </td>
              <td dir={dirOf(lang)}>
                {long ? (
                  <textarea className="textarea" rows={3} value={values[key] ?? ''} onChange={(e) => onChange({ ...values, [key]: e.target.value })} />
                ) : (
                  <input className="input" value={values[key] ?? ''} onChange={(e) => onChange({ ...values, [key]: e.target.value })} />
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
