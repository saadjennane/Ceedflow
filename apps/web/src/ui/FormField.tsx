import { MAX_UPLOAD_BYTES, acceptedExtensions, answerText, contactProblem, extensionOf, type DeliverableItem, type FormField } from '@ceed/shared';
import { useState } from 'react';
import { useLang } from '../lib/lang';
import { DeliverableItemInput } from './DeliverableItemInput';
import { Icon } from './Icon';

/* ------------------------------------------------------------------ */
/* One question, rendered once                                         */
/* ------------------------------------------------------------------ */

/**
 * The renderer for a question of an application form, shared by the public
 * form and by the team adding a candidacy that arrived by other means.
 *
 * One renderer because it is one form: the manual path used to offer only the
 * multiple-choice questions, so everything an applicant would have written —
 * the description, the figures, the stage — was silently dropped.
 */
export function FormFieldInput({
  field,
  value,
  onChange,
  error,
  readOnly = false,
  uploadUrl,
}: {
  field: FormField;
  value: unknown;
  onChange: (v: unknown) => void;
  error?: string;
  /** Où déposer un fichier sans compte (le formulaire d'un poste). Le fichier déposé ne se rouvre pas d'ici. */
  uploadUrl?: string;
  /**
   * The list is shut. What was sent is still worth reading — it is the startup's
   * own record of what it handed over — so the answers stay on screen and stop
   * inviting a change that the server would refuse anyway.
   */
  readOnly?: boolean;
}) {
  const { t } = useLang();
  /* Dit en écrivant, pas à l'envoi : une adresse qu'on corrige est une adresse
     qu'on a encore sous les yeux. Rien tant que le champ est vide — « non
     renseigné » n'est pas une faute. */
  const problem = readOnly ? '' : contactProblem(field.type, value);
  /* Lue dans une autre langue, une question montre ses choix traduits ; la valeur gardée reste celle d'origine. */
  const shownAs = (o: string) => {
    const labels = (field as { optionLabels?: string[] }).optionLabels;
    const at = field.options.indexOf(o);
    return labels && at >= 0 ? (labels[at] ?? o) : o;
  };

  /* Un groupe de questions, répétable ou non : les mêmes cartes que les pièces demandées. */
  if (field.type === 'group') {
    return (
      <DeliverableItemInput
        item={{ ...field, kind: 'group', fields: field.fields ?? [], repeatable: Boolean(field.repeatable), each: field.each ?? '' } as DeliverableItem}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        error={error}
        uploadUrl={uploadUrl}
      />
    );
  }

  /* Une acceptation : la case et son texte sur une ligne — le texte est la question. */
  if (field.type === 'consent') {
    return (
      <div className="field">
        <label className={error ? 'check consent bad' : 'check consent'}>
          <input type="checkbox" checked={value === true} disabled={readOnly} onChange={(e) => onChange(e.target.checked)} />
          <span>
            <LinkedText text={field.label} />
            {field.required && <span style={{ color: 'var(--stop)' }}> *</span>}
            {field.help && <span className="hint" style={{ display: 'block', marginTop: 2 }}><LinkedText text={field.help} /></span>}
          </span>
        </label>
        {error && <div style={{ color: 'var(--stop)', fontSize: 12 }}>{error}</div>}
      </div>
    );
  }

  const label = (
    <label>
      {field.label}
      {field.required && <span style={{ color: 'var(--stop)' }}> *</span>}
    </label>
  );

  return (
    <div className="field">
      {label}
      {field.help && <div className="hint" style={{ marginTop: -2, marginBottom: 5 }}>{field.help}</div>}

      {/* Lu, pas rempli.
          A read-only field drawn as an input is a box that invites typing and
          refuses it, and on a list of ten nothing-sent lines it is also ten
          empty boxes. So what was answered is shown as what it is — a value —
          and what was not is one mark. A file keeps its own rendering: it has
          a name and a link, which are worth more than its text. */}
      {readOnly && field.type !== 'file' ? (
        <ReadValue field={field} value={Array.isArray(value) ? value.map((v) => shownAs(String(v))) : typeof value === 'string' && field.options.length ? shownAs(value) : value} />
      ) : field.type === 'long_text' ? (
        <textarea
          className={error ? 'textarea bad' : 'textarea'}
          rows={4}
          readOnly={readOnly}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : field.type === 'select' ? (
        <select
          className={error ? 'input bad' : 'input'}
          disabled={readOnly}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('field.choose')}</option>
          {field.options.map((o) => (
            <option key={o} value={o}>
              {shownAs(o)}
            </option>
          ))}
        </select>
      ) : field.type === 'multiselect' ? (
        <div className={error ? 'rows bad-group' : 'rows'}>
          {field.options.map((o) => {
            const chosen = Array.isArray(value) ? (value as string[]) : [];
            return (
              <label className="check rowcard" style={{ padding: '8px 11px' }} key={o}>
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={chosen.includes(o)}
                  onChange={(e) => onChange(e.target.checked ? [...chosen, o] : chosen.filter((x) => x !== o))}
                />
                <span style={{ fontSize: 13 }}>{shownAs(o)}</span>
              </label>
            );
          })}
        </div>
      ) : field.type === 'file' ? (
        <div className={error ? 'bad-group' : undefined}>
          <FileField field={field} value={value} onChange={onChange} readOnly={readOnly} uploadUrl={uploadUrl} />
        </div>
      ) : (
        <input
          className={error || problem ? 'input bad' : 'input'}
          type={
            field.type === 'email'
              ? 'email'
              : field.type === 'number'
                ? 'number'
                : field.type === 'date'
                  ? 'date'
                  : field.type === 'url'
                    ? 'url'
                    : field.type === 'phone'
                      ? 'tel'
                      : 'text'
          }
          readOnly={readOnly}
          value={String(value ?? '')}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {(error || problem) && (
        <div style={{ color: 'var(--stop)', fontSize: 12 }}>
          {error || t(problem === 'email' ? 'bad.email' : 'bad.phone')}
        </div>
      )}
    </div>
  );
}

/** An attachment is sent as soon as it is chosen; submitting claims it. */
/**
 * Ce qui a été répondu, tel quel.
 *
 * One dash where nothing was: a sentence repeated down a page says less than a
 * column of dashes, because the eye reads the shape rather than the words.
 */
function ReadValue({ field, value }: { field: FormField; value: unknown }) {
  const text = answerText(value);

  if (!text.trim()) return <div className="faint" style={{ fontSize: 13 }}>—</div>;
  return (
    <div style={{ fontSize: 13, whiteSpace: field.type === 'long_text' ? 'pre-wrap' : undefined }}>{text}</div>
  );
}

function FileField({
  field,
  value,
  onChange,
  readOnly = false,
  uploadUrl,
}: {
  field: FormField;
  value: unknown;
  onChange: (v: unknown) => void;
  readOnly?: boolean;
  uploadUrl?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const { t } = useLang();
  const current = value as { uploadId: string; filename: string; size?: number } | undefined;

  /* Le format du modèle exigé : un Excel pour un Excel. */
  const accepted = acceptedExtensions(field);
  const upload = async (file: File) => {
    setProblem('');
    if (accepted && !accepted.includes(extensionOf(file.name))) {
      setProblem(`${t('file.onlyFormat')} (${accepted.map((e) => `.${e}`).join(', ')}).`);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setProblem(`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB — the limit is 10 MB.`);
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('fieldId', field.id);
      body.append('file', file);
      const res = await fetch(uploadUrl ?? '/api/public/uploads', { method: 'POST', body });
      if (!res.ok) throw new Error((await res.json())?.error ?? 'Upload failed.');
      const saved = (await res.json()) as { id: string; filename: string; size: number };
      onChange({ uploadId: saved.id, filename: saved.filename, size: saved.size });
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (current) {
    return (
      <div className="rowcard link-row">
        <Icon name="file" size={15} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <strong style={{ fontSize: 13 }}>{current.filename}</strong>
          {/* A file recorded without its size — handed over at a meeting and
              typed in by CEED, or saved by an older version — showed "NaN KB",
              which reads as a broken file rather than a missing figure. */}
          {typeof current.size === 'number' && Number.isFinite(current.size) && (
            <span className="faint num" style={{ display: 'block', fontSize: 12 }}>
              {(current.size / 1024).toFixed(0)} KB
            </span>
          )}
        </span>
        {/* Shut, the file is still there to open — only the way to change it
            goes. */}
        {readOnly ? (
          <a className="btn ghost sm" href={`/api/uploads/${current.uploadId}`} target="_blank" rel="noreferrer">
            {t('file.open')}
          </a>
        ) : (
          <button className="btn ghost sm" onClick={() => onChange(undefined)}>
            {t('file.replace')}
          </button>
        )}
      </div>
    );
  }

  // Nothing sent and nothing to be done about it. Said with the same mark as
  // every other empty answer: ten sentences down a page read as a fault.
  if (readOnly) return <div className="faint" style={{ fontSize: 13 }}>—</div>;

  return (
    <>
      {/* Le modèle d'abord : on le prend, on le remplit, on le renvoie juste en dessous. */}
      {field.template && (
        <div className="rowcard link-row">
          <Icon name="file" size={15} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{field.template.filename}</strong>
            <span className="faint" style={{ display: 'block', fontSize: 12 }}>{t('file.templateHow')}</span>
          </span>
          <a className="btn sm" href={`/api/public/templates/${field.template.uploadId}`}>
            <Icon name="download" size={12} /> {t('file.template')}
          </a>
        </div>
      )}
      <label className="dropzone">
        <input
          type="file"
          disabled={busy}
          accept={accepted ? accepted.map((e) => `.${e}`).join(',') : undefined}
          onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
        />
        <Icon name="file" size={16} />
        <span>{busy ? t('file.sending') : t('file.choose')}</span>
      </label>
      {problem && <div style={{ color: 'var(--stop)', fontSize: 12 }}>{problem}</div>}
    </>
  );
}

/** Un texte où une adresse web devient un lien (la politique de confidentialité d'une acceptation). */
function LinkedText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s)]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </>
  );
}
