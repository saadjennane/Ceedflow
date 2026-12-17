/**
 * La page de candidature, telle qu'elle se présente.
 *
 * Deux écrans la dessinent : celui où l'on candidate pour de vrai, et l'aperçu
 * du builder où l'on se relit. Un aperçu qui redessine la page à sa façon finit
 * par mentir — sur l'ordre des questions, sur un libellé, sur ce qu'une liste
 * de critères annonce — c'est-à-dire exactement sur ce qu'on venait vérifier.
 * D'où une seule page, ici, et deux appelants.
 *
 * Ce qui change entre eux ne tient qu'à deux endroits, passés en morceaux :
 * qui candidate, et les boutons du bas. Le reste est la même page.
 */
import { dirOf, localField, localPage, localText, type Eligibility, type FormField, type FormLang } from '@ceed/shared';
import { type ReactNode } from 'react';
import { formatDate } from '../lib/format';
import { FormPageBody, FormSteps } from './FormPages';
import { Icon } from './Icon';
import { say3 } from './LangPicker';

export interface PublicPage {
  id: string;
  name: string;
  intro: string;
  fields: FormField[];
  i18n?: Partial<Record<FormLang, { name: string; intro: string }>>;
}

export interface PublicForm {
  programName: string;
  editionName: string;
  colour: string;
  blockName: string;
  intro: string;
  eligibility: Eligibility;
  channels: { id: string; label: string }[];
  layout: 'single' | 'paged';
  pages: PublicPage[];
  opensAt: string | null;
  closesAt: string | null;
  /** What a latecomer is told, when the team wrote something. */
  closedMessage: string;
  state: 'open' | 'closed' | 'not_open';
  /** Les langues où il se lit, la principale d'abord. */
  languages: FormLang[];
  baseLang: FormLang;
  texts: Partial<Record<FormLang, Record<string, string>>>;
  /** Une organisation qui a déjà candidaté peut revenir changer ses réponses tant que l'appel est ouvert. */
  editable?: boolean;
}

/**
 * Le formulaire tel qu'on le lit dans une langue : ses textes, ses pages, ses
 * questions. Les identifiants et les valeurs des choix ne bougent pas — ce qui
 * est répondu reste ce qu'on garde.
 */
export function localForm(data: PublicForm, lang: FormLang): PublicForm {
  const base = data.baseLang ?? 'fr';
  if (lang === base) return data;
  const form = { baseLang: base, texts: data.texts ?? {} };
  return {
    ...data,
    intro: localText(form, 'intro', data.intro, lang),
    closedMessage: localText(form, 'closedMessage', data.closedMessage, lang),
    eligibility: {
      ...data.eligibility,
      criteria: data.eligibility.criteria.map((c) => ({ ...c, label: localText(form, `criterion:${c.id}`, c.label, lang) })),
    },
    pages: data.pages.map((p) => ({ ...localPage(p, lang, base), fields: p.fields.map((f) => localField(f, lang, base)) })),
  };
}

/**
 * Ce que le formulaire déduit de lui-même.
 *
 * Lu par la page — qui en a besoin pour savoir si le bouton d'envoi est permis
 * et où s'arrête la dernière étape — et par l'aperçu, pour se promener dedans.
 * Deux calculs séparés, c'est une barre d'étapes qui compte autrement que les
 * pages qu'elle annonce.
 */
export function formShape(data: PublicForm, ticked: string[], lang: FormLang = 'fr') {
  const say = say3(lang);
  const gate = data.eligibility.mode === 'gate';
  const allTicked = data.eligibility.criteria.every((c) => ticked.includes(c.id));
  const paged = data.layout === 'paged' && data.pages.length > 0;
  return {
    gate,
    blockedByGate: gate && !allTicked,
    hasEligibility: data.eligibility.criteria.length > 0,
    paged,
    // Step 0 is who is applying, plus the eligibility list when there is one.
    steps: paged ? [say('Avant de commencer', 'Before you start', 'قبل أن تبدأ'), ...data.pages.map((p) => p.name)] : [],
  };
}

export function ApplyCard({
  data,
  values,
  errors,
  ticked,
  step,
  onAnswer,
  onTick,
  heardFrom,
  onHeardFrom,
  /** La carte « qui candidate » : la vraie société, ou un exemple en aperçu. */
  applicant,
  /** La rangée du bas : envoyer, continuer, fermer. */
  actions,
  notes,
  lang = 'fr',
  langPicker,
}: {
  /** La langue où on le lit — le formulaire arrive déjà traduit. */
  lang?: FormLang;
  /** Le choix de la langue, en haut de la page. */
  langPicker?: ReactNode;
  data: PublicForm;
  values: Record<string, unknown>;
  errors: Record<string, string>;
  ticked: string[];
  step: number;
  onAnswer: (fieldId: string, value: unknown) => void;
  onTick: (ids: string[]) => void;
  heardFrom: string;
  /** Absent quand le lien a déjà répondu, ou quand on ne fait que relire. */
  onHeardFrom?: (id: string) => void;
  applicant: ReactNode;
  actions: ReactNode;
  /** Une ligne sous certaines questions — celles reprises de la fiche. */
  notes?: Record<string, string>;
}) {
  const say = say3(lang);
  const { gate, blockedByGate, hasEligibility, paged, steps } = formShape(data, ticked, lang);
  const currentPage = paged ? (step === 0 ? null : data.pages[step - 1]) : null;

  const start = (
    <>
      <h3 className="section-title">{say('Qui candidate', 'Who is applying', 'من يقدّم الطلب')}</h3>
      {applicant}

      {/* A tagged link already answered this. Only the bare one has to ask. */}
      {onHeardFrom && data.channels.length > 0 && (
        <div className="field">
          <label>{say(`Comment avez-vous connu ${data.programName} ?`, `How did you hear about ${data.programName}?`, `كيف عرفت ${data.programName}؟`)}</label>
          <div className="pick-list">
            {data.channels.map((channel) => (
              <button
                type="button"
                key={channel.id}
                className={heardFrom === channel.id ? 'pick on' : 'pick'}
                onClick={() => onHeardFrom(heardFrom === channel.id ? '' : channel.id)}
              >
                <Icon name={heardFrom === channel.id ? 'check' : 'square'} />
                <div>
                  <strong>{channel.label}</strong>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {hasEligibility && (
        <>
          <h3 className="section-title">{say('Avant de commencer', 'Before you start', 'قبل أن تبدأ')}</h3>
          <p className="faint" style={{ margin: '0 0 8px', fontSize: 12.5 }}>
            {gate
              ? say('Chaque ligne doit être vraie pour candidater à cet appel.', 'Every line has to be true to apply to this call.', 'يجب أن يكون كل سطر صحيحًا للتقدّم إلى هذه الدعوة.')
              : say('Ce que cet appel recherche. Cochez ce qui vous correspond.', 'What this call is looking for. Tick what applies to you.', 'ما تبحث عنه هذه الدعوة. ضع علامة على ما ينطبق عليك.')}
          </p>
          <div className="rows">
            {data.eligibility.criteria.map((c) => (
              <label className="check rowcard" style={{ padding: '10px 12px' }} key={c.id}>
                <input
                  type="checkbox"
                  checked={ticked.includes(c.id)}
                  onChange={(e) => onTick(e.target.checked ? [...ticked, c.id] : ticked.filter((x) => x !== c.id))}
                />
                <span style={{ fontSize: 13 }}>{c.label}</span>
              </label>
            ))}
          </div>
          {blockedByGate && (
            <div className="callout warn">
              <Icon name="alert" size={15} />
              {say(
                'Cet appel est réservé aux organisations qui remplissent tous les critères ci-dessus.',
                'This call is only open to organisations that meet every criterion above.',
                'هذه الدعوة مفتوحة فقط للمؤسسات التي تستوفي جميع المعايير أعلاه.',
              )}
            </div>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="public" dir={dirOf(lang)} lang={lang}>
      <div className="public-card">
        <div className="public-top" style={{ background: `linear-gradient(90deg, ${data.colour}, ${data.colour}55)` }} />
        <div className="public-body">
          {langPicker}
          <div className="eyebrow">{data.editionName}</div>
          <h1>{data.programName}</h1>
          {data.intro && <p className="public-intro">{data.intro}</p>}

          {data.closesAt && (
            <span className="badge warn">
              <Icon name="clock" size={13} /> {say('Clôture le', 'Closes', 'يُغلق في')} {formatDate(data.closesAt)}
            </span>
          )}

          {paged && <FormSteps names={steps} step={step} />}

          {errors._ && (
            <div className="callout warn">
              <Icon name="alert" size={15} /> {errors._}
            </div>
          )}

          {paged ? (
            step === 0 ? (
              start
            ) : (
              <FormPageBody heading page={currentPage!} values={values} errors={errors} onAnswer={onAnswer} notes={notes} all={data.pages.flatMap((p) => p.fields)} />
            )
          ) : (
            <>
              {start}
              {data.pages.map((page) => (
                <div key={page.id}>
                  <FormPageBody page={page} values={values} errors={errors} onAnswer={onAnswer} notes={notes} all={data.pages.flatMap((p) => p.fields)} />
                </div>
              ))}
            </>
          )}

          <div className="row" style={{ marginTop: 16 }}>{actions}</div>
        </div>
      </div>
    </div>
  );
}
