/**
 * Rejoindre le réseau des experts d'un centre, par son lien. Sans compte : un
 * expert remplit, l'équipe relit et valide — c'est à ce moment-là que son
 * compte s'ouvre.
 */
import { EXPERT_TEXT_KEYS, expertCoreLabel, formPages, shownFieldIds, type ExpertCoreKey, type ExpertForm, type ExpertTextKey } from '@ceed/shared';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { LangProvider, useLang } from '../lib/lang';
import { useAsync } from '../lib/useAsync';
import { FormFieldInput } from '../ui/FormField';
import { Icon } from '../ui/Icon';
import { LangSwitch, useSay } from '../ui/Say';
import '../ui/builder.css';
import '../ui/experts.css';

interface PublicExpertForm {
  centerName: string;
  logoUploadId: string | null;
  form: ExpertForm;
  skills: { id: string; label: string }[];
}

export function ExpertJoinPage() {
  return (
    <LangProvider>
      <Join />
    </LangProvider>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="public">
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
  const say = useSay();
  const { lang } = useLang();
  const page = useAsync(() => api.get<PublicExpertForm>(`/api/public/experts/${token}`), token);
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
        <div className="faint">{say('Chargement…', 'Loading…')}</div>
      </Card>
    );
  }
  if (page.error || !page.data) {
    return (
      <Card>
        <LangSwitch />
        <h1>{say('Ce lien ne fonctionne plus', 'This link no longer works')}</h1>
        <p className="public-intro">{say('Demandez le lien à jour à l’équipe CEED.', 'Ask the CEED team for the current one.')}</p>
      </Card>
    );
  }
  const { form, skills, centerName } = page.data;

  if (done) {
    return (
      <Card>
        <LangSwitch />
        <h1>{done === 'already' ? say('Vous êtes déjà dans le réseau', 'You are already in the network') : say('Merci !', 'Thank you!')}</h1>
        <div className="callout">
          <Icon name="check" size={15} />
          <div>
            {done === 'already'
              ? say(`Votre profil fait déjà partie du réseau des experts ${centerName}.`, `Your profile is already part of the ${centerName} expert network.`)
              : say(
                  `Votre inscription est bien reçue. L’équipe ${centerName} la relit, et vous écrit dès qu’elle est validée.`,
                  `Your sign-up has been received. The ${centerName} team will review it and write to you once it is approved.`,
                )}
          </div>
        </div>
      </Card>
    );
  }

  const label = (key: ExpertCoreKey) => expertCoreLabel(form, key, lang === 'fr' ? 'fr' : 'en');
  const on = (key: ExpertCoreKey) => form.core[key].shown;
  const shown = shownFieldIds(form.fields, answers);
  const put = (key: keyof typeof core, value: string) => setCore((c) => ({ ...c, [key]: value }));
  const addWord = () => {
    const w = word.trim();
    if (w && !others.includes(w)) setOthers([...others, w]);
    setWord('');
  };

  const send = async () => {
    const problems: Record<string, string> = {};
    const required = say('Obligatoire.', 'Required.');
    for (const key of EXPERT_TEXT_KEYS) if (on(key) && form.core[key].required && !core[key].trim()) problems[key] = required;
    if (on('email') && core.email.trim() && !/^\S+@\S+\.\S+$/.test(core.email.trim())) problems.email = say('Une adresse email valide.', 'A valid email address.');
    const pending = word.trim() ? [...others, word.trim()] : others;
    if (on('skills') && form.core.skills.required && !skillIds.length && !pending.length) problems.skills = say('Choisissez au moins un domaine.', 'Pick at least one area.');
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

  return (
    <Card>
      <LangSwitch />
      <span className="eyebrow">{centerName}</span>
      <h1>{form.title}</h1>
      {form.intro && <p className="public-intro" style={{ whiteSpace: 'pre-wrap' }}>{form.intro}</p>}

      {/* Deux par ligne quand les deux sont posées ; seule, une question prend la ligne. */}
      {([['firstName', 'lastName'], ['jobTitle', 'company'], ['email', 'phone']] as const).map(([a, b]) =>
        on(a) && on(b) ? (
          <div className="grid-2" key={a}>
            {input(a, a === 'email' ? 'email' : 'text')}
            {input(b, b === 'phone' ? 'tel' : 'text')}
          </div>
        ) : (
          <div key={a}>
            {input(a, a === 'email' ? 'email' : 'text')}
            {input(b, b === 'phone' ? 'tel' : 'text')}
          </div>
        ),
      )}
      {input('linkedin', 'url')}

      {on('skills') && (
      <div className="field">
        <label>
          {label('skills')}
          {form.core.skills.required && <span style={{ color: 'var(--stop)' }}> *</span>}
        </label>
        <div className="hint" style={{ marginBottom: 6 }}>{say('Plusieurs choix possibles. Il manque le vôtre ? Ajoutez-le en dessous.', 'Pick as many as apply. Yours is missing? Add it below.')}</div>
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
              <button type="button" className="btn ghost icon sm" aria-label={say(`Retirer ${w}`, `Remove ${w}`)} onClick={() => setOthers(others.filter((x) => x !== w))}>
                ×
              </button>
            </span>
          ))}
          <div className="row" style={{ gap: 6 }}>
            <input
              className="input"
              placeholder={say('Autre domaine…', 'Another area…')}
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
              {say('Ajouter', 'Add')}
            </button>
          </div>
        </div>
        {errors.skills && <div className="err">{errors.skills}</div>}
      </div>
      )}

      {input('bio')}

      {formPages(form).flatMap((pg) =>
        pg.fields
          .filter((f) => shown.has(f.id))
          .map((f) => <FormFieldInput key={f.id} field={f} value={answers[f.id]} onChange={(v) => setAnswers((a) => ({ ...a, [f.id]: v }))} error={errors[f.id]} />),
      )}

      {on('consent') && (
        <div className="field">
          <label className="check">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
            <span>
              {label('consent')}
              {form.core.consent.required && <span style={{ color: 'var(--stop)' }}> *</span>}
              <div className="hint">{say('Sinon, elles vous contacteront par la messagerie de la plateforme.', 'Otherwise they will reach you through the platform’s messages.')}</div>
            </span>
          </label>
          {errors.consent && <div className="err">{errors.consent}</div>}
        </div>
      )}
      <input aria-hidden tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} />

      {errors.form && <div className="callout warn">{errors.form}</div>}
      {Object.keys(errors).length > 0 && !errors.form && <div className="err">{say('Quelques réponses manquent ci-dessus.', 'A few answers are missing above.')}</div>}
      <button className="btn primary" disabled={sending} onClick={send} style={{ alignSelf: 'flex-start' }}>
        {sending ? say('Envoi…', 'Sending…') : say('Envoyer mon inscription', 'Send my sign-up')}
      </button>
    </Card>
  );
}
