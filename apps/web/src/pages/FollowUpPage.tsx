/**
 * La page d'une relance, ouverte par le lien personnel de l'email.
 *
 * Seulement les questions ajoutées au formulaire depuis l'envoi de la réponse
 * et restées vides, ou modifiées depuis — celles-là avec la réponse d'alors,
 * à confirmer ou à changer. Ce qu'on y écrit s'ajoute à la réponse déjà envoyée — pas
 * de deuxième dossier, rien à ressaisir. Sans compte : le lien suffit.
 */
import {
  dirOf,
  langsOf,
  localField,
  missingRequired,
  pendingConsents,
  shownFieldIds,
  type FollowUpPage as Page,
  type FormLang,
} from '@ceed/shared';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { FormFieldInput } from '../ui/FormField';
import { Icon } from '../ui/Icon';
import { LangPicker, say3, useFormLang } from '../ui/LangPicker';
import '../ui/builder.css';
import '../ui/experts.css';

function Card({ children, lang = 'fr' }: { children: React.ReactNode; lang?: FormLang }) {
  return (
    <div className="public" dir={dirOf(lang)} lang={lang}>
      <div className="public-card">
        <div className="public-top" />
        <div className="public-body stack" style={{ gap: 14 }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function FollowUpPage() {
  const { token = '' } = useParams();
  const page = useAsync(() => api.get<Page>(`/api/public/follow-ups/${token}`), token);
  const [lang, setLang] = useFormLang(page.data ? { languages: langsOf(page.data), baseLang: page.data.baseLang } : null);
  const say = say3(lang);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  if (page.loading) {
    return (
      <Card>
        <div className="faint">{say('Chargement…', 'Loading…', 'جارٍ التحميل…')}</div>
      </Card>
    );
  }
  if (page.error || !page.data) {
    return (
      <Card>
        <h1>{say('Ce lien ne fonctionne plus', 'This link no longer works', 'هذا الرابط لم يعد يعمل')}</h1>
        <p className="public-intro">{say('Demandez un nouveau lien à l’équipe.', 'Ask the team for a new one.', 'اطلب رابطًا جديدًا من الفريق.')}</p>
      </Card>
    );
  }

  const data = page.data;
  const head = (
    <>
      <LangPicker languages={langsOf(data)} value={lang} onChange={setLang} />
      <span className="eyebrow">{data.from}</span>
      <h1>{data.title}</h1>
    </>
  );

  if (done || data.completedAt) {
    return (
      <Card lang={lang}>
        {head}
        <div className="callout">
          <Icon name="check" size={15} />
          <div>{say('Merci, vos réponses ont été ajoutées.', 'Thank you, your answers have been added.', 'شكرًا، تمت إضافة إجاباتك.')}</div>
        </div>
      </Card>
    );
  }

  const merged = { ...data.answers, ...answers };
  const fresh = new Set(data.newIds);
  const shown = shownFieldIds(data.fields, merged);
  const asked = data.fields.filter((f) => fresh.has(f.id) && shown.has(f.id)).map((f) => localField(f, lang, data.baseLang));
  /* Les questions modifiées parmi celles posées : on le dit, et la réponse d'alors est reprise. */
  const changed = new Set((data.changedIds ?? []).filter((id) => asked.some((f) => f.id === id)));
  const allChanged = changed.size === asked.length;
  const waiting = pendingConsents(data.fields, merged).filter((f) => fresh.has(f.id));
  const uploadUrl = data.files ? `/api/public/follow-ups/${token}/upload` : undefined;

  const send = async () => {
    const required = say('Obligatoire.', 'Required.', 'مطلوب.');
    const problems: Record<string, string> = {};
    for (const f of missingRequired(data.fields, merged)) if (fresh.has(f.id)) problems[`answers.${f.id}`] = required;
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setSending(true);
    try {
      await api.post(`/api/public/follow-ups/${token}`, { answers });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setErrors({ form: (err as Error).message });
    } finally {
      setSending(false);
    }
  };

  return (
    <Card lang={lang}>
      {head}
      <p className="public-intro">
        {changed.size === 0
          ? say(
              `Bonjour${data.name ? ` ${data.name}` : ''}, nous avons ajouté ${asked.length > 1 ? 'des questions' : 'une question'} depuis votre réponse. Vos réponses s’ajoutent à celles que vous avez déjà envoyées.`,
              `Hello${data.name ? ` ${data.name}` : ''}, we added ${asked.length > 1 ? 'questions' : 'a question'} since you answered. Your answers are added to what you already sent.`,
              `مرحبًا${data.name ? ` ${data.name}` : ''}، أضفنا ${asked.length > 1 ? 'أسئلة' : 'سؤالًا'} منذ إجابتك. تُضاف إجاباتك إلى ما أرسلته سابقًا.`,
            )
          : say(
              `Bonjour${data.name ? ` ${data.name}` : ''}, nous avons ${allChanged ? 'modifié' : 'ajouté ou modifié'} ${asked.length > 1 ? 'des questions' : 'une question'} depuis votre réponse. Votre réponse d’alors est reprise quand il y en a une : confirmez-la ou changez-la. Le reste de ce que vous avez envoyé ne change pas.`,
              `Hello${data.name ? ` ${data.name}` : ''}, we ${allChanged ? 'changed' : 'added or changed'} ${asked.length > 1 ? 'questions' : 'a question'} since you answered. Your earlier answer is filled in where there is one: confirm it or change it. Nothing else you sent changes.`,
              `مرحبًا${data.name ? ` ${data.name}` : ''}، ${allChanged ? 'عدّلنا' : 'أضفنا أو عدّلنا'} ${asked.length > 1 ? 'أسئلة' : 'سؤالًا'} منذ إجابتك. إجابتك السابقة معروضة إن وُجدت: أكّدها أو غيّرها. لا يتغير باقي ما أرسلته.`,
            )}
      </p>

      {asked.map((f) => (
        <FormFieldInput
          key={f.id}
          field={f}
          value={merged[f.id]}
          onChange={(v) => setAnswers((a) => ({ ...a, [f.id]: v }))}
          error={errors[`answers.${f.id}`]}
          uploadUrl={uploadUrl}
        />
      ))}

      {errors.form && <div className="callout warn">{errors.form}</div>}
      {Object.keys(errors).length > 0 && !errors.form && (
        <div className="err">{say('Quelques réponses manquent ci-dessus.', 'A few answers are missing above.', 'بعض الإجابات ناقصة أعلاه.')}</div>
      )}
      {waiting.length > 0 && (
        <div className="hint">{say('Cochez les cases obligatoires pour envoyer.', 'Tick the required boxes to send.', 'ضع علامة على الخانات المطلوبة للإرسال.')}</div>
      )}
      <button className="btn primary" disabled={sending || waiting.length > 0} onClick={send} style={{ alignSelf: 'flex-start' }}>
        {sending ? say('Envoi…', 'Sending…', 'جارٍ الإرسال…') : say('Envoyer', 'Send', 'إرسال')}
      </button>
    </Card>
  );
}
