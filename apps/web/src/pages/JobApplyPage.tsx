/**
 * Postuler à un poste du centre, par son lien. Sans compte : le CV se dépose
 * sur le poste lui-même, et la candidature arrive à la première étape du
 * pipeline de l'équipe.
 */
import {
  HR_CORE_KEYS,
  HR_TEXT_KEYS,
  HR_THANKS,
  dirOf,
  hrCoreLabel,
  langsOf,
  localField,
  localText,
  orderedQuestions,
  missingRequired,
  pendingConsents,
  shownFieldIds,
  type FormField,
  type FormLang,
  type HrCoreKey,
  type HrFile,
  type HrTextKey,
  type PublicJob,
} from '@ceed/shared';
import { Fragment, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { FormFieldInput } from '../ui/FormField';
import { Icon } from '../ui/Icon';
import { LangPicker, say3, useFormLang } from '../ui/LangPicker';
import { Markdown } from '../ui/Markdown';
import { inPairs } from '../ui/QuestionRows';
import '../ui/builder.css';
import '../ui/experts.css';

/** Deux questions qui partagent une ligne quand elles se suivent. */
const PAIRS = [
  ['firstName', 'lastName'],
  ['email', 'phone'],
] as const;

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

export function JobApplyPage() {
  const { token = '' } = useParams();
  const page = useAsync(() => api.get<PublicJob>(`/api/public/jobs/${token}`), token);
  const raw = page.data?.form;
  const [lang, setLang] = useFormLang(raw ? { languages: langsOf(raw), baseLang: raw.baseLang } : null);
  const say = say3(lang);
  const [core, setCore] = useState({ firstName: '', lastName: '', email: '', phone: '', linkedin: '', motivation: '' });
  const [cv, setCv] = useState<HrFile | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [trap, setTrap] = useState('');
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
        <p className="public-intro">{say('Demandez le lien à jour à l’équipe.', 'Ask the team for the current one.', 'اطلب الرابط الحالي من الفريق.')}</p>
      </Card>
    );
  }
  const job = page.data;
  const { form } = job;
  const base = form.baseLang;
  const t = (key: string, text: string) => localText(form, key, text, lang);
  const picker = <LangPicker languages={langsOf(form)} value={lang} onChange={setLang} />;
  const uploadUrl = `/api/public/jobs/${token}/upload`;

  const head = (
    <>
      {picker}
      <span className="eyebrow">{job.centerName}</span>
      <h1>{t('title', job.title)}</h1>
      {(job.location || job.contract) && (
        <div className="row wrap" style={{ gap: 6 }}>
          {job.contract && <span className="badge">{job.contract}</span>}
          {job.location && (
            <span className="badge">
              <Icon name="pin" size={11} /> {job.location}
            </span>
          )}
        </div>
      )}
    </>
  );

  if (done) {
    return (
      <Card lang={lang}>
        {head}
        <div className="callout">
          <Icon name="check" size={15} />
          <div style={{ whiteSpace: 'pre-wrap' }}>
            {/* Le message du centre, traduit ; le message par défaut, dans la langue choisie. */}
            {form.thanks.trim() && (lang === base || form.texts?.[lang]?.thanks || form.thanks.trim() !== HR_THANKS)
              ? t('thanks', form.thanks)
              : say(HR_THANKS, 'Your application has been received. We will read it carefully and get back to you soon.', 'تم استلام طلبك. سنقرؤه بعناية ونعود إليك قريبًا.')}
          </div>
        </div>
      </Card>
    );
  }

  if (!job.open) {
    return (
      <Card lang={lang}>
        {head}
        <div className="callout">
          <Icon name="info" size={15} />
          <div>{say('Ce poste n’est plus ouvert aux candidatures.', 'This role is no longer open to applications.', 'هذا المنصب لم يعد مفتوحًا للترشح.')}</div>
        </div>
      </Card>
    );
  }

  const label = (key: HrCoreKey) => hrCoreLabel(form, key, lang);
  const on = (key: HrCoreKey) => form.core[key].shown;
  const fields = form.fields.map((f) => localField(f, lang, base));
  const shown = shownFieldIds(form.fields, answers);
  const put = (key: HrTextKey, value: string) => setCore((c) => ({ ...c, [key]: value }));
  const cvField: FormField = { id: 'cv', type: 'file', label: label('cv'), help: '', required: form.core.cv.required, options: [], showInTable: false, pageId: '' };

  const slots = orderedQuestions(form.order, HR_CORE_KEYS, fields).filter((slot) => (slot.core ? on(slot.core) : shown.has(slot.id)));
  const question = (slot: (typeof slots)[number]) => {
    if (slot.field) {
      const f = slot.field;
      return <FormFieldInput field={f} value={answers[f.id]} onChange={(v) => setAnswers((a) => ({ ...a, [f.id]: v }))} error={errors[f.id]} uploadUrl={uploadUrl} />;
    }
    const key = slot.core;
    if (key === 'cv') return <FormFieldInput field={cvField} value={cv ?? undefined} onChange={(v) => setCv((v as HrFile | undefined) ?? null)} error={errors.cv} uploadUrl={uploadUrl} />;
    return input(key, key === 'email' ? 'email' : key === 'phone' ? 'tel' : key === 'linkedin' ? 'url' : 'text');
  };

  /* Les acceptations obligatoires : tant qu'une n'est pas cochée, le bouton attend. */
  const waiting = pendingConsents(form.fields, answers);

  const send = async () => {
    const problems: Record<string, string> = {};
    const required = say('Obligatoire.', 'Required.', 'مطلوب.');
    for (const key of HR_TEXT_KEYS) if (on(key) && form.core[key].required && !core[key].trim()) problems[key] = required;
    if (on('email') && core.email.trim() && !/^\S+@\S+\.\S+$/.test(core.email.trim())) problems.email = say('Une adresse email valide.', 'A valid email address.', 'عنوان بريد إلكتروني صالح.');
    if (on('cv') && form.core.cv.required && !cv) problems.cv = required;
    /* La même règle que le serveur : questions cachées exclues, groupes vérifiés entrée par entrée. */
    for (const f of missingRequired(form.fields, answers)) problems[f.id] = required;
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setSending(true);
    try {
      await api.post(`/api/public/jobs/${token}`, { ...core, cv, answers, website: trap, lang });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setErrors({ form: (err as Error).message });
    } finally {
      setSending(false);
    }
  };

  const input = (key: HrTextKey, type = 'text') =>
    !on(key) ? null : (
      <div className="field">
        <label>
          {label(key)}
          {form.core[key].required && <span style={{ color: 'var(--stop)' }}> *</span>}
        </label>
        {key === 'motivation' ? (
          <textarea className={errors[key] ? 'textarea bad' : 'textarea'} rows={5} value={core[key]} onChange={(e) => put(key, e.target.value)} />
        ) : (
          <input className={errors[key] ? 'input bad' : 'input'} type={type} value={core[key]} onChange={(e) => put(key, e.target.value)} />
        )}
        {errors[key] && <div className="err">{errors[key]}</div>}
      </div>
    );

  return (
    <Card lang={lang}>
      {head}
      {job.description.trim() && (
        <div className="public-intro">
          <Markdown text={t('description', job.description)} />
        </div>
      )}
      <h2 style={{ fontSize: 16, margin: '6px 0 0' }}>{say('Postuler', 'Apply', 'الترشح')}</h2>

      {inPairs(slots, PAIRS).map((group) => {
        const items = group.map((slot) => <Fragment key={slot.id}>{question(slot)}</Fragment>);
        return group.length === 2 ? (
          <div className="grid-2" key={group[0]!.id}>
            {items}
          </div>
        ) : (
          items[0]
        );
      })}

      <input aria-hidden tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} />

      {errors.form && <div className="callout warn">{errors.form}</div>}
      {Object.keys(errors).length > 0 && !errors.form && <div className="err">{say('Quelques réponses manquent ci-dessus.', 'A few answers are missing above.', 'بعض الإجابات ناقصة أعلاه.')}</div>}
      {waiting.length > 0 && <div className="hint">{say('Cochez les cases obligatoires pour envoyer.', 'Tick the required boxes to send.', 'ضع علامة على الخانات المطلوبة للإرسال.')}</div>}
      <button className="btn primary" disabled={sending || waiting.length > 0} onClick={send} style={{ alignSelf: 'flex-start' }}>
        {sending ? say('Envoi…', 'Sending…', 'جارٍ الإرسال…') : say('Envoyer ma candidature', 'Send my application', 'إرسال طلبي')}
      </button>
    </Card>
  );
}
