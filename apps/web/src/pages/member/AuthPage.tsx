import { type Me } from '@ceed/shared';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../../lib/api';
import { LangProvider, useLang } from '../../lib/lang';
import { Icon } from '../../ui/Icon';
import '../../ui/builder.css';

/**
 * Signing in and opening an account, on one page with two modes. An account is
 * a way into one directory record — the profile a member fills in is that
 * record, not a second copy of the same person.
 */
export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  /* Les fondateurs lisent le français : la porte aussi, l'anglais offert. */
  return (
    <LangProvider>
      <Door mode={mode} />
    </LangProvider>
  );
}

/** Une phrase dans la langue choisie. */
function useSay() {
  const { lang } = useLang();
  return (fr: string, en: string) => (lang === 'fr' ? fr : en);
}

/** FR / EN, en haut de la carte. */
function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <div className="seg" role="group" aria-label="Langue / Language" style={{ alignSelf: 'flex-end', marginBottom: -6 }}>
      <button className={lang === 'fr' ? 'on' : ''} onClick={() => setLang('fr')}>FR</button>
      <button className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
    </div>
  );
}

function Door({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup';
  const say = useSay();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [mailed, setMailed] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState(false);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  /**
   * Where the person was heading before they were asked to sign in. Absent when
   * they came here on their own — the destination then follows from who they
   * turn out to be.
   */
  const next = params.get('next') || null;
  /** Carried across the sign-in ↔ sign-up link so the destination survives it. */
  const carry = next ? `?next=${encodeURIComponent(next)}` : '';

  const set = (partial: Partial<typeof form>) => setForm((f) => ({ ...f, ...partial }));

  const submit = async () => {
    setBusy(true);
    setErrors({});
    try {
      const me = await api.post<Me | { mailed: true; email: string }>(signup ? '/api/auth/signup' : '/api/auth/login', signup ? { ...form, next } : form);
      /* Une adresse que CEED connaissait : le mot de passe est parti à cette
         adresse, pour prouver qu'elle est bien la sienne. */
      if ('mailed' in me) {
        setMailed(me.email);
        return;
      }
      // Two doors, one form. A provisional password opens neither until it has
      // been replaced, so it goes to the one screen that can do that.
      /* Un mot de passe provisoire se remplace avant tout le reste : on passe
         par l'espace, qui le demande, et qui renvoie ensuite là où l'on allait. */
      if (me.account.mustChangePassword) {
        navigate(next ? `/me?next=${encodeURIComponent(next)}` : '/me', { replace: true });
        return;
      }
      /* Inscrite d'elle-même, sans lien à suivre : l'espace l'accueille et
         lui propose de créer la page de son entreprise. */
      if (signup && !next) {
        navigate('/me?welcome=1', { replace: true });
        return;
      }
      navigate(next ?? (me.account.staffRole ? '/' : '/me'), { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setErrors({ _: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const ready = signup
    ? form.firstName.trim() && form.lastName.trim() && form.email.trim() && form.password.length >= 8
    : form.email.trim() && form.password;

  if (mailed) {
    return (
      <div className="public">
        <div className="public-card" style={{ maxWidth: 460 }}>
          <div className="public-top" />
          <div className="public-body stack" style={{ gap: 14 }}>
            <LangSwitch />
            <h1>{say('Consultez votre boîte mail', 'Check your inbox')}</h1>
            <div className="callout">
              <Icon name="send" size={15} />
              <div>
                {say(
                  `CEED connaît déjà ${mailed}. Pour s'assurer que c'est bien la vôtre, votre mot de passe a été envoyé à cette adresse. Connectez-vous avec, puis choisissez le vôtre : votre profil, vos entreprises et vos programmes vous attendent.`,
                  `CEED already knows ${mailed}. To make sure it is yours, we sent your password to that address. Sign in with it and you will choose your own — your profile, organisations and programmes will be there.`,
                )}
              </div>
            </div>
            <Link className="btn primary" to={`/login${carry}`} onClick={() => setMailed(null)}>
              {say('Se connecter', 'Sign in')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* « Mot de passe oublié » : la même page, un autre formulaire. */
  if (forgetting) {
    return (
      <Forgot
        email={form.email}
        onBack={(email) => {
          set({ email, password: '' });
          setErrors({});
          setForgetting(false);
        }}
      />
    );
  }

  return (
    <div className="public">
      <div className="public-card" style={{ maxWidth: 460 }}>
        <div className="public-top" />
        <div className="public-body stack" style={{ gap: 14 }}>
          <LangSwitch />
          <h1>{signup ? say('Créer votre compte', 'Create your account') : say('Se connecter', 'Sign in')}</h1>
          <p className="public-intro">
            {next?.startsWith('/apply')
              ? say(
                  'Une étape avant le formulaire : un compte vous permet d’y revenir et de suivre où en est votre candidature.',
                  'One step before the form: an account is what lets you pick it up again and follow where your application stands.',
                )
              : signup
                ? say(
                    'Un compte pour vous, et les pages de vos entreprises. Pas besoin d’invitation : vous pourrez ensuite candidater aux programmes ouverts.',
                    'One account for you, and the pages of your companies. No invitation needed: you can then apply to open programmes.',
                  )
                : say('Bon retour parmi nous.', 'Welcome back.')}
          </p>

          {errors._ && (
            <div className="callout warn">
              <Icon name="alert" size={15} /> {errors._}
            </div>
          )}

          {signup && (
            <div className="grid-2">
              <Field label={say('Prénom', 'First name')} autoComplete="given-name" value={form.firstName} error={errors.firstName} onChange={(v) => set({ firstName: v })} />
              <Field label={say('Nom', 'Last name')} autoComplete="family-name" value={form.lastName} error={errors.lastName} onChange={(v) => set({ lastName: v })} />
            </div>
          )}

          <Field
            label="Email"
            type="email"
            autoComplete="email"
            value={form.email}
            error={errors.email}
            onChange={(v) => set({ email: v })}
          />
          <Field
            label={say('Mot de passe', 'Password')}
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            value={form.password}
            error={errors.password}
            hint={signup ? say('Au moins 8 caractères.', 'At least 8 characters.') : undefined}
            onChange={(v) => set({ password: v })}
            onEnter={() => ready && submit()}
          />
          {!signup && (
            <button
              type="button"
              className="linkish"
              style={{ alignSelf: 'flex-end', marginTop: -6, fontSize: 12.5 }}
              onClick={() => setForgetting(true)}
            >
              {say('Mot de passe oublié ?', 'Forgot your password?')}
            </button>
          )}

          <button className="btn primary" disabled={busy || !ready} onClick={submit}>
            {busy ? say('Un instant…', 'One moment…') : signup ? say('Créer mon compte', 'Create my account') : say('Se connecter', 'Sign in')}
          </button>

          {signup ? (
            <p className="faint" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>
              {say('Déjà un compte ?', 'Already have an account?')}{' '}
              <Link to={`/login${carry}`}>{say('Se connecter', 'Sign in')}</Link>
            </p>
          ) : (
            /* Pas d'invitation nécessaire : la porte d'entrée se voit autant que celle du retour. */
            <div className="stack" style={{ gap: 10, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
              <span className="faint" style={{ fontSize: 13, textAlign: 'center' }}>
                {say('Pas encore de compte ? Pas besoin d’invitation.', 'No account yet? No invitation needed.')}
              </span>
              <Link className="btn" to={`/signup${carry}`} style={{ justifyContent: 'center' }}>
                {say('Créer un compte', 'Create an account')}
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Mot de passe oublié.
 *
 * The answer reads the same whether the address has an account or not —
 * otherwise this form would tell anyone who is registered here. What it sends
 * is a second password, for an hour, beside the first: asking for one cannot
 * lock anybody out of their own account.
 */
function Forgot({ email: initial, onBack }: { email: string; onBack: (email: string) => void }) {
  const say = useSay();
  const [email, setEmail] = useState(initial);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const send = async () => {
    setBusy(true);
    setProblem('');
    try {
      await api.post('/api/auth/forgot', { email });
      setSent(true);
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="public">
      <div className="public-card" style={{ maxWidth: 460 }}>
        <div className="public-top" />
        <div className="public-body stack" style={{ gap: 14 }}>
          <LangSwitch />
          <h1>{say('Mot de passe oublié ?', 'Forgot your password?')}</h1>
          {sent ? (
            <>
              <div className="callout">
                <Icon name="send" size={15} />
                <div>
                  {say(
                    `Consultez votre boîte mail. Si un compte existe pour ${email}, un nouveau mot de passe est en route. Il vaut une heure, et vous choisirez le vôtre une fois connecté. L'ancien marche toujours en attendant.`,
                    `Check your inbox. If an account exists for ${email}, a new password is on its way. It works for one hour, and you will choose your own once signed in. Your current password still works in the meantime.`,
                  )}
                </div>
              </div>
              <button className="btn primary" onClick={() => onBack(email)}>
                {say('Retour à la connexion', 'Back to sign in')}
              </button>
            </>
          ) : (
            <>
              <p className="public-intro">
                {say('Nous vous envoyons un nouveau mot de passe. Rien ne change tant que vous ne l’utilisez pas.', 'We will email you a new password. Nothing changes until you use it.')}
              </p>
              {problem && (
                <div className="callout warn">
                  <Icon name="alert" size={15} /> {problem}
                </div>
              )}
              <Field
                label="Email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={setEmail}
                onEnter={() => email.trim() && void send()}
              />
              <button className="btn primary" disabled={busy || !email.trim()} onClick={send}>
                {busy ? say('Un instant…', 'One moment…') : say('M’envoyer un nouveau mot de passe', 'Send me a new password')}
              </button>
              <button type="button" className="linkish" style={{ fontSize: 12.5 }} onClick={() => onBack(email)}>
                {say('Retour à la connexion', 'Back to sign in')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  onEnter,
  type,
  autoComplete,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  type?: string;
  autoComplete?: string;
  error?: string;
  hint?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      <input
        className={error ? 'input bad' : 'input'}
        type={type ?? 'text'}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
      />
      {error ? (
        <div style={{ color: 'var(--stop)', fontSize: 12 }}>{error}</div>
      ) : hint ? (
        <div className="hint">{hint}</div>
      ) : null}
    </div>
  );
}
