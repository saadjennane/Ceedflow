
import { missingRequired, pendingConsents } from '@ceed/shared';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { useAccount } from '../lib/account';
import { formatDate } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { ApplyCard, formShape, localForm, type PublicForm } from '../ui/ApplyCard';
import { LangPicker, say3, useFormLang } from '../ui/LangPicker';
import { dirOf, localText } from '@ceed/shared';
import { Icon } from '../ui/Icon';
import '../ui/builder.css';
import '../ui/directory.css';


/** « Une autre organisation » : celle qu'on nomme dans le formulaire. */
const NEW = '__new';

export function ApplyPage() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  /** The channel the link came through. Empty means we have to ask. */
  const via = params.get('via') ?? '';
  const form = useAsync(() => api.get<PublicForm>(`/api/public/forms/${token}`), token);
  const { me, loading: checkingAccount } = useAccount();
  /* Celles de mes organisations qui ont déjà postulé : su en ouvrant le
     formulaire, et non au moment de l'envoyer, après la dernière question. */
  const applied = useAsync(
    async () => (me ? api.get<string[]>(`/api/public/forms/${token}/applied`) : []),
    `${token}:${me?.account.id ?? 'anonymous'}`,
  );

  /* L'organisation choisie parmi les siennes, ou NEW pour celle qu'on nomme ici. */
  const [orgId, setOrgId] = useState<string>('');
  const [newOrg, setNewOrg] = useState({ name: '', website: '' });
  const [ticked, setTicked] = useState<string[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  /* L'organisation nommée existait déjà : la candidature est déposée, et la
     demande pour la rejoindre attend la réponse de son équipe ou de CEED. */
  const [pending, setPending] = useState(false);
  const [heardFrom, setHeardFrom] = useState('');
  /* L'organisation dont on reprend la candidature déjà envoyée, quand l'appel le permet. */
  const [editing, setEditing] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);
  const [reopening, setReopening] = useState(false);
  /* La langue où on le lit : il en offre une ou plusieurs. */
  const [lang, setLang] = useFormLang(form.data ?? null);
  const say = say3(lang);

  /* La fiche de l'organisation qui postule, pour les questions reliées : celle
     qu'on a choisie, sinon la première des siennes qui n'a pas encore postulé. */
  const linked = (form.data?.pages ?? []).flatMap((pg) => pg.fields).filter((f) => f.fromProfile);
  const alreadyApplied = new Set(applied.data ?? []);
  const sheetOrg =
    orgId === NEW
      ? null
      : (me?.organisations.find((o) => o.record.id === orgId && !alreadyApplied.has(o.record.id)) ??
          me?.organisations.find((o) => !alreadyApplied.has(o.record.id)))?.record.id ?? null;
  const sheet = useAsync(
    async () =>
      sheetOrg && linked.length
        ? { orgId: sheetOrg, values: await api.post<Record<string, unknown>>('/api/me/prefill', { orgId: sheetOrg, fields: linked }) }
        : null,
    `sheet:${sheetOrg ?? ''}:${linked.length}`,
  );

  if (form.loading || checkingAccount || (me && applied.loading)) {
    return (
      <div className="public">
        <div className="public-card">
          <div className="public-body">Loading…</div>
        </div>
      </div>
    );
  }

  if (form.error || !form.data) {
    return (
      <Shell>
        <h1>This form is not available</h1>
        <p className="public-intro">{form.error ?? 'The link may be wrong, or the call may have closed.'}</p>
      </Shell>
    );
  }

  const raw = form.data;
  const data = localForm(raw, lang);
  const picker = <LangPicker languages={raw.languages ?? []} value={lang} onChange={setLang} />;

  /* A call that is shut says so here rather than at the end of a form somebody
     has already filled in. The state was being sent and never read: the page
     rendered the questions, and the refusal only arrived on submit. */
  if (data.state !== 'open') {
    return (
      <Shell colour={data.colour} lang={lang}>
        {picker}
        <h1>{data.programName}</h1>
        <p className="public-intro">
          {data.state === 'not_open'
            ? data.opensAt
              ? say(`Les candidatures ouvrent le ${formatDate(data.opensAt)}.`, `Applications open on ${formatDate(data.opensAt)}.`, `يُفتح باب الترشح في ${formatDate(data.opensAt)}.`)
              : say('Les candidatures ne sont pas encore ouvertes.', 'Applications are not open yet.', 'لم يُفتح باب الترشح بعد.')
            : data.closedMessage ||
              (data.closesAt
                ? say(`Les candidatures ont fermé le ${formatDate(data.closesAt)}.`, `Applications closed on ${formatDate(data.closesAt)}.`, `أُغلق باب الترشح في ${formatDate(data.closesAt)}.`)
                : say('Les candidatures sont closes.', 'Applications are closed.', 'باب الترشح مغلق.'))}
        </p>
        <div className="callout">
          <Icon name="clock" size={15} />
          <div>
            {data.state === 'not_open'
              ? data.opensAt
                ? say('Revenez à cette date : le formulaire sera là.', 'Come back on that date — the form will be here.', 'عد في ذلك التاريخ، سيكون النموذج هنا.')
                : say('L’équipe n’a pas encore ouvert cet appel. Il sera ici dès qu’elle le fera.', 'The team has not opened this call yet. It will be here when they do.', 'لم يفتح الفريق هذه الدعوة بعد. ستكون هنا عندما يفعل.')
              : say('Si vous deviez candidater et arrivez en retard, contactez l’équipe.', 'If you were meant to apply and arrived late, get in touch with the team.', 'إذا كان عليك التقدّم ووصلت متأخرًا، تواصل مع الفريق.')}
          </div>
        </div>
      </Shell>
    );
  }

  /* Applying is done signed in, so the form knows who is filling it — and the
     channel has to survive that detour, or the link stops counting. Every
     detour carries it: the account, the password, the organisation page. */
  const here = via ? `/apply/${token}?via=${encodeURIComponent(via)}` : `/apply/${token}`;
  const detour = `/me?next=${encodeURIComponent(here)}`;
  if (!me) {
    return (
      <Shell colour={data.colour} lang={lang}>
        {picker}
        <h1>{data.programName}</h1>
        <p className="public-intro">{data.intro}</p>
        <div className="callout">
          <Icon name="alert" size={15} />
          <div>
            {say(
              'On candidate avec un compte : il permet de suivre où en est sa candidature, et de candidater l’an prochain sans tout retaper.',
              'You apply with an account. It is what lets you see where your application stands, and apply again next year without retyping anything.',
              'يتم التقديم بحساب: يتيح لك متابعة حالة طلبك، والتقديم في العام المقبل دون إعادة كتابة كل شيء.',
            )}
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Link className="btn primary" to={`/signup?next=${encodeURIComponent(here)}`}>
            {say('Créer un compte', 'Create an account', 'إنشاء حساب')}
          </Link>
          <Link className="btn" to={`/login?next=${encodeURIComponent(here)}`}>
            {say('J’ai déjà un compte', 'I already have one', 'لدي حساب بالفعل')}
          </Link>
        </div>
      </Shell>
    );
  }

  if (done) {
    return (
      <Shell colour={data.colour} lang={lang}>
        <span className="badge ok">
          <Icon name="check" size={13} /> {updated ? say('Modifications enregistrées', 'Changes saved', 'تم حفظ التعديلات') : say('Candidature reçue', 'Application received', 'تم استلام الطلب')}
        </span>
        <h1>{data.programName}</h1>
        <p className="public-intro">{localText({ baseLang: raw.baseLang ?? 'fr', texts: raw.texts ?? {} }, 'confirmation', done, lang)}</p>
        {pending && (
          <div className="callout">
            <Icon name="users" size={15} />
            <div>
              {say(
                'Cette organisation était déjà connue de CEED : votre demande pour rejoindre sa page a été envoyée à ses administrateurs (ou à CEED). Vous verrez l’organisation et cette candidature dans votre espace une fois acceptée.',
                'This organisation was already known to CEED, so your request to join its page has been sent to its administrators (or to CEED). You will see the organisation and this application in your space once it is accepted.',
                'هذه المؤسسة معروفة لدى CEED، لذلك أُرسل طلب انضمامك إلى صفحتها إلى مسؤوليها (أو إلى CEED). ستظهر المؤسسة وهذا الطلب في مساحتك بعد قبوله.',
              )}
            </div>
          </div>
        )}
        <Link className="btn" to="/me">
          {say('Retour à mon espace', 'Back to my space', 'العودة إلى مساحتي')}
        </Link>
      </Shell>
    );
  }

  /* A provisional password has to be replaced before anything is sent. */
  if (me.account.mustChangePassword) {
    return (
      <Shell colour={data.colour} lang={lang}>
        <h1>{data.programName}</h1>
        <div className="callout warn">
          <Icon name="alert" size={15} />
          <div>
            <strong>Choose your own password first.</strong> The one you signed in with was set by CEED.
            Replace it and you will come straight back here.
          </div>
        </div>
        <Link className="btn primary" to={detour}>
          Choose my password
        </Link>
      </Shell>
    );
  }

  /* Une organisation postule — mais on ne renvoie plus personne en créer une
     ailleurs. Celles qu'on tient sont proposées, la première déjà choisie ;
     sinon, ou pour une autre, on la nomme ici et elle est créée à l'envoi.
     Le compte individuel est le seul passage obligé. */
  const already = new Set(applied.data ?? []);
  const open = me.organisations.filter((o) => !already.has(o.record.id));
  const notHere = me.organisations.filter((o) => already.has(o.record.id));
  const editingOrg = editing ? notHere.find((o) => o.record.id === editing) ?? null : null;
  const applyingAs = editingOrg
    ? editingOrg.record.id
    : orgId === NEW
      ? NEW
      : open.some((o) => o.record.id === orgId)
        ? orgId
        : (open[0]?.record.id ?? NEW);
  const naming = applyingAs === NEW;

  /* Rouvrir ce qu'une organisation a envoyé : ses réponses reviennent dans le formulaire. */
  const reopen = async (id: string) => {
    setReopening(true);
    try {
      const sent = await api.get<{ answers: Record<string, unknown> }>(`/api/public/forms/${token}/mine/${id}`);
      setValues(sent.answers ?? {});
      setErrors({});
      setStep(0);
      setEditing(id);
    } catch (err) {
      setErrors({ _: (err as Error).message });
    } finally {
      setReopening(false);
    }
  };
  const stopEditing = () => {
    setEditing(null);
    setValues({});
    setErrors({});
    setStep(0);
  };

  /* Ce que la fiche de l'organisation choisie dit déjà, pour les questions que
     le builder a reliées. Affiché tant que la personne n'y a pas touché : dès
     qu'elle écrit — ou vide la case —, sa réponse gagne. Changer d'organisation
     change ce qui est repris, sans effacer ce qu'elle a tapé. */
  const chosen = naming ? null : me.organisations.find((o) => o.record.id === applyingAs)?.record ?? null;
  /* Lu au serveur : la fiche, ses attributs ajoutés et ses KPI. */
  const prefilled: Record<string, unknown> = chosen && sheet.data?.orgId === chosen.id ? sheet.data.values : {};
  const answers = { ...prefilled, ...values };
  /* Les acceptations obligatoires : tant qu'une n'est pas cochée, le bouton d'envoi attend. */
  const waiting = pendingConsents(data.pages.flatMap((p) => p.fields), answers);
  const notes = Object.fromEntries(
    Object.keys(prefilled)
      .filter((id) => !(id in values))
      .map((id) => [id, say(`Repris de la fiche de ${chosen!.name} — modifiez-le si cet appel demande autre chose.`, `From ${chosen!.name}’s profile — change it if this call needs something else.`, `مأخوذ من ملف ${chosen!.name} — عدّله إذا كانت هذه الدعوة تطلب شيئًا آخر.`)]),
  );
  const { blockedByGate, paged, steps } = formShape(data, ticked, lang);
  const currentPage = paged ? (step === 0 ? null : data.pages[step - 1]) : null;
  const last = !paged || step === steps.length - 1;

  const setAnswer = (id: string, value: unknown) => {
    setValues((v) => ({ ...v, [id]: value }));
    setErrors((e) => {
      if (!e[`answers.${id}`]) return e;
      const { [`answers.${id}`]: _removed, ...rest } = e;
      return rest;
    });
  };

  const checkStep = (): Record<string, string> => {
    const found: Record<string, string> = {};
    /* « Qui postule » est en tête du formulaire : c'est là qu'on le vérifie. */
    if (naming && (!paged || step === 0) && !newOrg.name.trim()) found.orgName = say('Dites-nous quelle organisation candidate.', 'Tell us which organisation is applying.', 'أخبرنا أي مؤسسة تتقدّم.');
    const fields = paged ? (currentPage?.fields ?? []) : data.pages.flatMap((p) => p.fields);
    /* Une question que sa règle cache n'est jamais obligatoire. */
    const here = new Set(fields.map((f) => f.id));
    for (const field of missingRequired(data.pages.flatMap((p) => p.fields), answers)) {
      if (here.has(field.id)) found[`answers.${field.id}`] = say('Cette réponse est obligatoire.', 'This answer is required.', 'هذه الإجابة مطلوبة.');
    }
    return found;
  };

  const next = () => {
    const found = checkStep();
    setErrors(found);
    if (Object.keys(found).length) return;
    setStep((s) => s + 1);
    window.scrollTo({ top: 0 });
  };

  const submit = async () => {
    const found = checkStep();
    setErrors(found);
    if (Object.keys(found).length) return;
    setSending(true);
    try {
      const result = await api.post<{ confirmation: string; pending?: boolean }>(`/api/public/forms/${token}`, {
        orgId: naming ? '' : applyingAs,
        newOrg: naming ? newOrg : null,
        edit: Boolean(editingOrg),
        source: via || heardFrom,
        acknowledged: ticked,
        answers,
        lang,
      });
      setPending(Boolean(result.pending));
      setUpdated(Boolean(editingOrg));
      setDone(result.confirmation);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setErrors(err.fields);
        if (paged) {
          const bad = Object.keys(err.fields)
            .filter((k) => k.startsWith('answers.'))
            .map((k) => k.slice('answers.'.length));
          const at = data.pages.findIndex((p) => p.fields.some((f) => bad.includes(f.id)));
          /* L'organisation est sur la première étape, avant toute question. */
          if (err.fields.orgName) setStep(0);
          else if (at >= 0) setStep(at + 1);
        }
      } else {
        setErrors({ _: (err as Error).message });
      }
    } finally {
      setSending(false);
    }
  };

  const applicantCard = (
    <div className="stack" style={{ gap: 8 }}>
      {editingOrg && (
        <div className="callout">
          <Icon name="edit" size={15} />
          <div className="grow">
            {say(`Vous modifiez la candidature déjà envoyée par ${editingOrg.record.name}. Vos changements remplacent les réponses précédentes.`, `You are changing the application ${editingOrg.record.name} already sent. Your changes replace the previous answers.`, `أنت تعدّل الطلب الذي أرسلته ${editingOrg.record.name}. تحلّ تعديلاتك محلّ الإجابات السابقة.`)}{' '}
            <button className="btn sm ghost" onClick={stopEditing}>
              {say('Annuler', 'Cancel', 'إلغاء')}
            </button>
          </div>
        </div>
      )}
      {!editingOrg && open.length > 0 && (
        <div className="field">
          <label htmlFor="apply-org">{say('Organisation', 'Organisation', 'المؤسسة')}</label>
          <select id="apply-org" className="input" value={applyingAs} onChange={(e) => setOrgId(e.target.value)}>
            {open.map((o) => (
              <option key={o.record.id} value={o.record.id}>
                {o.record.name}
              </option>
            ))}
            <option value={NEW}>{say('Une autre organisation…', 'Another organisation…', 'مؤسسة أخرى…')}</option>
          </select>
        </div>
      )}
      {!editingOrg && naming && (
        <>
          <div className="field">
            <label htmlFor="apply-org-name">
              {open.length ? say('Son nom', 'Its name', 'اسمها') : say('Votre organisation', 'Your organisation', 'مؤسستك')}
              <span style={{ color: 'var(--stop)' }}> *</span>
            </label>
            <input
              id="apply-org-name"
              className="input"
              value={newOrg.name}
              aria-invalid={Boolean(errors.orgName)}
              placeholder="Nom de votre startup"
              onChange={(e) => {
                setNewOrg((o) => ({ ...o, name: e.target.value }));
                setErrors(({ orgName: _gone, ...rest }) => rest);
              }}
            />
            {errors.orgName && <div className="err">{errors.orgName}</div>}
          </div>
          <div className="field">
            <label htmlFor="apply-org-site">
              {say('Site web', 'Website', 'الموقع الإلكتروني')} <span className="faint" style={{ fontWeight: 400 }}>· {say('facultatif', 'optional', 'اختياري')}</span>
            </label>
            <input
              id="apply-org-site"
              className="input"
              value={newOrg.website}
              placeholder="votre-site.ma"
              onChange={(e) => setNewOrg((o) => ({ ...o, website: e.target.value }))}
            />
            <div className="hint">{say('Sa page est créée avec votre candidature. Vous la compléterez plus tard, dans votre espace.', 'Its page is created with your application. You can complete it later, in your space.', 'تُنشأ صفحتها مع طلبك. يمكنك إكمالها لاحقًا في مساحتك.')}</div>
          </div>
        </>
      )}
      <p className="faint" style={{ margin: 0, fontSize: 12 }}>
        {me.record.name} · {me.account.email}
      </p>
      {/* Nommées, pas cachées : une organisation absente de la liste sans
          explication passe pour un bug. */}
      {!editingOrg && notHere.length > 0 && (
        <div className="hint">
          {notHere.map((o) => o.record.name).join(', ')}{' '}
          {say('a déjà candidaté à cet appel.', notHere.length === 1 ? 'has already applied to this call.' : 'have already applied to this call.', 'سبق أن تقدّمت إلى هذه الدعوة.')}
          {data.editable && (
            <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
              {notHere.map((o) => (
                <button key={o.record.id} className="btn sm" disabled={reopening} onClick={() => void reopen(o.record.id)}>
                  <Icon name="edit" size={13} /> {say(`Modifier la candidature de ${o.record.name}`, `Change ${o.record.name}’s application`, `تعديل طلب ${o.record.name}`)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <ApplyCard
      data={data}
      values={answers}
      notes={notes}
      errors={errors}
      ticked={ticked}
      step={step}
      onAnswer={setAnswer}
      onTick={setTicked}
      heardFrom={heardFrom}
      /* Un lien étiqueté a déjà répondu : on ne le redemande pas. */
      onHeardFrom={via ? undefined : setHeardFrom}
      applicant={applicantCard}
      lang={lang}
      langPicker={picker}
      actions={
        <>
          {paged && step > 0 && (
            <button className="btn" onClick={() => setStep((s) => s - 1)}>
              {say('Retour', 'Back', 'رجوع')}
            </button>
          )}
          <div className="spacer" />
          {last && waiting.length > 0 && <span className="hint">{say('Cochez les cases obligatoires pour envoyer.', 'Tick the required boxes to send.', 'ضع علامة على الخانات المطلوبة للإرسال.')}</span>}
          {last ? (
            <button className="btn primary" disabled={sending || blockedByGate || waiting.length > 0} title={waiting.length ? say('Cochez les cases obligatoires pour envoyer.', 'Tick the required boxes to send.', 'ضع علامة على الخانات المطلوبة للإرسال.') : undefined} onClick={submit}>
              {sending
                ? say('Envoi…', 'Sending…', 'جارٍ الإرسال…')
                : editingOrg
                  ? say('Enregistrer mes modifications', 'Save my changes', 'حفظ تعديلاتي')
                  : say('Envoyer ma candidature', 'Send my application', 'إرسال طلبي')}
            </button>
          ) : (
            /* A gate holds the form shut: there is no way past this step. */
            !blockedByGate && (
              <button className="btn primary" onClick={next}>
                {say('Continuer', 'Continue', 'متابعة')} <Icon name="arrowRight" size={14} />
              </button>
            )
          )}
        </>
      }
    />
  );
}

function Shell({ children, colour, lang = 'fr' }: { children: React.ReactNode; colour?: string; lang?: string }) {
  return (
    <div className="public" dir={dirOf(lang)} lang={lang}>
      <div className="public-card">
        <div className="public-top" style={colour ? { background: colour } : undefined} />
        <div className="public-body stack" style={{ gap: 14 }}>
          {children}
        </div>
      </div>
    </div>
  );
}

