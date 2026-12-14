/** Les pages publiques en deux langues : le français d'abord, l'anglais offert. */
import { useLang } from '../lib/lang';

/** Une phrase dans la langue choisie. */
export function useSay() {
  const { lang } = useLang();
  return (fr: string, en: string) => (lang === 'fr' ? fr : en);
}

/** FR / EN, en haut de la carte. */
export function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <div className="seg" role="group" aria-label="Langue / Language" style={{ alignSelf: 'flex-end', marginBottom: -6 }}>
      <button className={lang === 'fr' ? 'on' : ''} onClick={() => setLang('fr')}>FR</button>
      <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
    </div>
  );
}

