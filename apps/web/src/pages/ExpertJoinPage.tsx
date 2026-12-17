/**
 * Rejoindre le réseau des experts d'un centre, par son lien. Sans compte : un
 * expert remplit, l'équipe relit et valide — c'est à ce moment-là que son
 * compte s'ouvre.
 */
import {
  EXPERT_CORE_KEYS,
  EXPERT_TEXT_KEYS,
  EXPERT_THANKS,
  dirOf,
  expertCoreLabel,
  langsOf,
  localField,
  localText,
  orderedQuestions,
  pendingConsents,
  shownFieldIds,
  type ExpertCoreKey,
  type ExpertForm,
  type ExpertTextKey,
  type FormLang,
} from '@ceed/shared';
import { Fragment, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { FormFieldInput } from '../ui/FormField';
import { Icon } from '../ui/Icon';
import { LangPicker, say3, useFormLang } from '../ui/LangPicker';
import { inPairs } from '../ui/QuestionRows';
import '../ui/builder.css';
import '../ui/experts.css';

interface PublicExpertForm {
  centerName: string;
  logoUploadId: string | null;
  form: ExpertForm;
  skills: { id: string; label: string }[];
}

/** Deux questions qui partagent une ligne quand elles se suivent. */
const PAIRS = [
  ['firstName', 'lastName'],
  ['jobTitle', 'company'],
  ['email', 'phone'],
] as const;

export function ExpertJoinPage() {
  return <Join />;
}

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

function Join() {
  const { token = '' } = useParams();
  const page = useAsync(() => api.get<PublicExpertForm>(`/api/public/experts/${token}`), token);
  const raw = page.data?.form;
  const [lang, setLang] = useFormLang(raw ? { languages: langsOf(raw), baseLang: raw.baseLang } : null);
  const say = say3(lang);
  const [core, setCore] = useState({ firstName: '', lastName: '', email: '', jobTitle: '', company: '', phone: '', linkedin: '', bio: '' });
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [others, setOthers] = useState<string[]>([]);
  const [word, setWord] = useState('');
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [share, setShare] = useState(false);
  const [trap, setTrap] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<'pending' | 'already' | null>(null);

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
        <p className="public-intro">{say('Demandez le lien à jour à l’équipe CEED.', 'Ask the CEED team for the current one.', 'اطلب الرابط الحالي من فريق CEED.')}</p>
      </Card>
    );
  }
  const { form, centerName } = page.data;
  const base = form.baseLang;
  const t = (key: string, text: string) => localText(form, key, text, lang);
  const skills = page.data.skills.map((s) => ({ ...s, label: t(`skill:${s.id}`, s.label) }));
  const fields = form.fields.map((f) => localField(f, lang, base));
  const picker = <LangPicker languages={langsOf(form)} value={lang} onChange={setLang} />;

  if (done) {
    return (
      <Card lang={lang}>
        <h1>{done === 'already' ? say('Vous êtes déjà dans le réseau', 'You are already in the network', 'أنت بالفعل ضمن الشبكة') : say('Merci !', 'Thank you!', 'شكرًا!')}</h1>
        <div className="callout">
          <Icon name="check" size={15} />
          <div>
            {done === 'already'
              ? say(`Votre profil fait déjà partie du réseau des experts ${centerName}.`, `Your profile is already part of the ${centerName} expert network.`, `ملفك جزء بالفعل من شبكة خبراء ${centerName}.`)
              : /* Le message du centre, traduit ; le message par défaut, dans la langue choisie. */
                form.thanks.trim() && (lang === base || form.texts?.[lang]?.thanks || form.thanks.trim() !== EXPERT_THANKS)
                ? <span style={{ whiteSpace: 'pre-wrap' }}>{t('thanks', form.thanks)}</span>
                : say(EXPERT_THANKS, `Your sign-up has been received. The ${centerName} team will review it and write to you once it is approved.`, `تم استلام تسجيلك. سيراجعه فريق ${centerName} ويراسلك فور الموافقة عليه.`)}
          </div>
        </div>
      </Card>
    );
  }

  const label = (key: ExpertCoreKey) => expertCoreLabel(form, key, lang);
  const on = (key: ExpertCoreKey) => form.core[key].shown;
  const shown = shownFieldIds(form.fields, answers);
  const put = (key: keyof typeof core, value: string) => setCore((c) => ({ ...c, [key]: value }));
  const addWord = () => {
    const w = word.trim();
    if (w && !others.includes(w)) setOthers([...others, w]);
    setWord('');
  };

  /* Les acceptations obligatoires : tant qu'une n'est pas cochée, le bouton attend. */
  /* La case de base « partager mes coordonnées », quand elle est obligatoire, attend comme les autres. */
  const waiting = [...pendingConsents(form.fields, answers), ...(on('consent') && form.core.consent.required && !share ? ['consent'] : [])];

  const send = async () => {
    const problems: Record<string, string> = {};
    const required = say('Obligatoire.', 'Required.', 'مطلوب.');
    for (const key of EXPERT_TEXT_KEYS) if (on(key) && form.core[key].required && !core[key].trim()) problems[key] = required;
    if (on('email') && core.email.trim() && !/^\S+@\S+\.\S+$/.test(core.email.trim())) problems.email = say('Une adresse email valide.', 'A valid email address.', 'عنوان بريد إلكتروني صالح.');
    const pending = word.trim() ? [...others, word.trim()] : others;
    if (on('skills') && form.core.skills.required && !skillIds.length && !pending.length) problems.skills = say('Choisissez au moins un domaine.', 'Pick at least one area.', 'اختر مجالًا واحدًا على الأقل.');
    if (on('consent') && form.core.consent.required && !share) problems.consent = required;
    for (const f of form.fields) if (f.required && shown.has(f.id) && (answers[f.id] === undefined || answers[f.id] === '' || (Array.isArray(answers[f.id]) && !(answers[f.id] as unknown[]).length))) problems[f.id] = required;
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setSending(true);
    try {
      const res = await api.post<{ status: 'pending' | 'already' }>(`/api/public/experts/${token}`, {
        ...core,
        skillIds,
        otherSkills: pending,
        answers,
        shareContact: share,
        website: trap,
        lang,
      });
      setDone(res.status);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setErrors({ form: (err as Error).message });
    } finally {
      setSending(false);
    }
  };

  const input = (key: ExpertTextKey, type = 'text') => !on(key) ? null : (
    <div className="field">
      <label>
        {label(key)}
        {form.core[key].required && <span style={{ color: 'var(--stop)' }}> *</span>}
      </label>
      {key === 'bio' ? (
        <textarea className={errors[key] ? 'textarea bad' : 'textarea'} rows={4} value={core[key]} onChange={(e) => put(key, e.target.value)} />
      ) : (
        <input className={errors[key] ? 'input bad' : 'input'} type={type} value={core[key]} onChange={(e) => put(key, e.target.value)} />
      )}
      {errors[key] && <div className="err">{errors[key]}</div>}
    </div>
  );

  const skillsBlock = (
      <div className="field">
        <label>
          {label('skills')}
          {form.core.skills.required && <span style={{ color: 'var(--stop)' }}> *</span>}
        </label>
        <div className="hint" style={{ marginBottom: 6 }}>{form.skillsOther ? say('Plusieurs choix possibles. Il manque le vôtre ? Écrivez-le dans « Autre ».', 'Pick as many as apply. Yours is missing? Write it under “Other”.', 'يمكنك اختيار أكثر من مجال. مجالك غير موجود؟ اكتبه في «أخرى».') : say('Plusieurs choix possibles.', 'Pick as many as apply.', 'يمكنك اختيار أكثر من مجال.')}</div>
        <div className="xp-skillpick">
          {skills.map((s) => (
            <label key={s.id} className={skillIds.includes(s.id) ? 'xp-skillopt on' : 'xp-skillopt'}>
              <input
                type="checkbox"
                checked={skillIds.includes(s.id)}
                onChange={() => setSkillIds(skillIds.includes(s.id) ? skillIds.filter((x) => x !== s.id) : [...skillIds, s.id])}
              />
              <span>{s.label}</span>
            </label>
          ))}
          {others.map((w) => (
            <span key={w} className="xp-skillopt on">
              <span>{w}</span>
              <button type="button" className="btn ghost icon sm" aria-label={say(`Retirer ${w}`, `Remove ${w}`, `إزالة ${w}`)} onClick={() => setOthers(others.filter((x) => x !== w))}>
                ×
              </button>
            </span>
          ))}
          {form.skillsOther && (
          <div className="row" style={{ gap: 6 }}>
            <input
              className="input"
              placeholder={say('Autre : précisez…', 'Other: say which…', 'أخرى: حدّد…')}
              value={word}
              onChange={(e) => setWord(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addWord();
                }
              }}
            />
            <button type="button" className="btn sm" disabled={!word.trim()} onClick={addWord}>
              {say('Ajouter', 'Add', 'إضافة')}
            </button>
          </div>
          )}
        </div>
        {errors.skills && <div className="err">{errors.skills}</div>}
      </div>
  );
  const consentBlock = (
        <div className="field">
          <label className="check">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
            <span>
              {label('consent')}
              {form.core.consent.required && <span style={{ color: 'var(--stop)' }}> *</span>}
              <div className="hint">{say('Sinon, elles vous contacteront par la messagerie de la plateforme.', 'Otherwise they will reach you through the platform’s messages.', 'وإلا فستتواصل معك عبر رسائل المنصة.')}</div>
            </span>
          </label>
          {errors.consent && <div className="err">{errors.consent}</div>}
        </div>
  );
  const slots = orderedQuestions(form.order, EXPERT_CORE_KEYS, fields).filter((slot) => (slot.core ? on(slot.core) : shown.has(slot.id)));
  const question = (slot: (typeof slots)[number]) => {
    if (slot.field) {
      const f = slot.field;
      return <FormFieldInput field={f} value={answers[f.id]} onChange={(v) => setAnswers((a) => ({ ...a, [f.id]: v }))} error={errors[f.id]} />;
    }
    const key = slot.core;
    if (key === 'skills') return skillsBlock;
    if (key === 'consent') return consentBlock;
    return input(key, key === 'email' ? 'email' : key === 'phone' ? 'tel' : key === 'linkedin' ? 'url' : 'text');
  };

  return (
    <Card lang={lang}>
      {picker}
      <span className="eyebrow">{centerName}</span>
      <h1>{t('title', form.title)}</h1>
      {form.intro && <p className="public-intro" style={{ whiteSpace: 'pre-wrap' }}>{t('intro', form.intro)}</p>}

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
        {sending ? say('Envoi…', 'Sending…', 'جارٍ الإرسال…') : say('Envoyer mon inscription', 'Send my sign-up', 'إرسال تسجيلي')}
      </button>
    </Card>
  );
}
