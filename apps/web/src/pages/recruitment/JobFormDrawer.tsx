/**
 * Le formulaire de candidature d'un poste : chaque question sur une ligne —
 * renommée, posée ou non, obligatoire ou non —, les questions qu'on ajoute en
 * dessous, le message après l'envoi, et ses langues.
 */
import { FIELD_TYPES, FIELD_TYPE_LABEL, HR_CORE_KEYS, HR_CORE_KIND, HR_CORE_LABEL, idOf, type FieldType, type FormField, type HrForm, type HrJob } from '@ceed/shared';
import { Fragment, useState } from 'react';
import { api } from '../../lib/api';
import { TagField, TextArea } from '../../ui/Field';
import { FormLanguages } from '../../ui/FormLanguages';
import { Icon } from '../../ui/Icon';
import { useQuestionRows } from '../../ui/QuestionRows';
import { ConfirmDialog, Drawer, useToast } from '../../ui/Overlays';
import { applyUrl } from './RecruitmentPage';

export function JobFormDrawer({ job, onClose, onSaved }: { job: HrJob; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<HrForm>(job.form);
  const [token, setToken] = useState(job.token);
  const [saving, setSaving] = useState(false);
  const [renewing, setRenewing] = useState(false);
  const toast = useToast();
  const dirty = JSON.stringify(form) !== JSON.stringify(job.form);
  const link = applyUrl(token);
  const rows = useQuestionRows(form, setForm, HR_CORE_KEYS);

  const save = async () => {
    if (form.fields.some((f) => !f.label.trim())) {
      toast('Every question you add needs a label.', true);
      return;
    }
    setSaving(true);
    try {
      await api.put(`/api/recruitment/jobs/${job.id}/form`, form);
      toast('Form saved.');
      onSaved();
      onClose();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };
  const renew = async () => {
    try {
      const res = await api.post<HrJob>(`/api/recruitment/jobs/${job.id}/token`, {});
      setToken(res.token);
      onSaved();
      toast('New link ready — the old one no longer works.');
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  return (
    <>
      <Drawer
        wide
        onClose={onClose}
        dirty={dirty}
        title="Application form"
        subtitle={job.title}
        footer={
          <>
            <a className="btn ghost" href={link} target="_blank" rel="noreferrer">
              <Icon name="eye" size={13} /> Preview
            </a>
            <div className="spacer" />
            {dirty && <span className="faint" style={{ fontSize: 12 }}>Unsaved changes</span>}
            <button className="btn ghost" onClick={onClose}>
              Close
            </button>
            <button className="btn primary" disabled={!dirty || saving} onClick={save}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="stack" style={{ gap: 16 }}>
          <div className="field">
            <label>Link</label>
            <div className="copy-line">
              <a className="copy-line-text" href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
              <button className="btn sm" onClick={() => navigator.clipboard.writeText(link).then(() => toast('Copied.'), () => undefined)}>
                <Icon name="copy" size={13} /> Copy
              </button>
              <button className="btn sm ghost" onClick={() => setRenewing(true)}>
                <Icon name="refresh" size={13} /> New link
              </button>
            </div>
            {job.status === 'closed' && <div className="help">The role is closed: the link shows it, and takes no application.</div>}
          </div>

          <div className="field">
            <label>Questions</label>
            <div className="help">
              The job description sits above the form. One line per question: drag it to change the order, rename it,
              whether it is asked and whether it is required. An empty label keeps the default one, in the language of whoever fills it in.
            </div>
            <table className="data xp-core">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Kind</th>
                  <th>Asked</th>
                  <th>Required</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slots.map((slot) => {
                  if (slot.core) {
                    const key = slot.core;
                    const rule = form.core[key];
                    const put = (partial: Partial<typeof rule>) => setForm({ ...form, core: { ...form.core, [key]: { ...rule, ...partial } } });
                    const row = rows.rowProps(slot.id);
                    return (
                      <tr key={slot.id} {...row} className={[row.className, rule.shown ? '' : 'xp-core-off'].filter(Boolean).join(' ') || undefined}>
                        <td>
                          <div className="q-cell">
                            {rows.grip(slot.id, HR_CORE_LABEL[key].en)}
                            <input className="input" value={rule.label} placeholder={HR_CORE_LABEL[key].fr} onChange={(e) => put({ label: e.target.value })} aria-label={`Label of ${HR_CORE_LABEL[key].en}`} />
                          </div>
                        </td>
                        <td className="faint">{HR_CORE_KIND[key]}</td>
                        <td>
                          <input type="checkbox" checked={rule.shown} onChange={(e) => put({ shown: e.target.checked, required: e.target.checked && rule.required })} aria-label={`Ask ${HR_CORE_LABEL[key].en}`} />
                        </td>
                        <td>
                          <input type="checkbox" checked={rule.required} disabled={!rule.shown} onChange={(e) => put({ required: e.target.checked })} aria-label={`Require ${HR_CORE_LABEL[key].en}`} />
                        </td>
                        <td />
                      </tr>
                    );
                  }
                  const f = slot.field;
                  const put = (partial: Partial<FormField>) => setForm({ ...form, fields: form.fields.map((x) => (x.id === f.id ? { ...x, ...partial } : x)) });
                  const choices = f.type === 'select' || f.type === 'multiselect';
                  const row = rows.rowProps(slot.id);
                  return (
                    <Fragment key={f.id}>
                      <tr {...row} className={[row.className, choices ? 'xp-core-has-choices' : ''].filter(Boolean).join(' ') || undefined}>
                        <td>
                          <div className="q-cell">
                            {rows.grip(slot.id, f.label)}
                            <input className="input" value={f.label} placeholder="Your question" onChange={(e) => put({ label: e.target.value })} aria-label="Question" autoFocus={!f.label} />
                          </div>
                        </td>
                        <td>
                          <select
                            className="input"
                            value={f.type}
                            onChange={(e) => {
                              const type = e.target.value as FieldType;
                              put({ type, options: type === 'select' || type === 'multiselect' ? (f.options.length ? f.options : ['Choice 1']) : [] });
                            }}
                            aria-label="Kind"
                          >
                            {FIELD_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {FIELD_TYPE_LABEL[t]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input type="checkbox" checked disabled aria-label="Asked" />
                        </td>
                        <td>
                          <input type="checkbox" checked={f.required} onChange={(e) => put({ required: e.target.checked })} aria-label="Required" />
                        </td>
                        <td>
                          <button className="btn ghost icon sm" aria-label="Delete question" onClick={() => setForm({ ...form, fields: form.fields.filter((x) => x.id !== f.id), order: form.order.filter((x) => x !== f.id) })}>
                            <Icon name="trash" size={13} />
                          </button>
                        </td>
                      </tr>
                      {choices && (
                        <tr {...row} className={['xp-core-choices', row.className].filter(Boolean).join(' ')}>
                          <td colSpan={5}>
                            <TagField label="Choices" values={f.options} onChange={(options) => put({ options })} placeholder="Type a choice and press Enter" />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <button
              className="btn sm"
              style={{ marginTop: 8, alignSelf: 'flex-start' }}
              onClick={() => setForm({ ...form, fields: [...form.fields, { id: idOf.field(), type: 'short_text', label: '', help: '', required: false, options: [], showInTable: false, pageId: '' }] })}
            >
              <Icon name="plus" size={13} /> Add question
            </button>
            {(!form.core.email.shown || !form.core.email.required) && (
              <div className="callout warn" style={{ marginTop: 8 }}>
                <Icon name="alert" size={15} />
                <div>Without an email you cannot write back, and someone applying twice makes two candidates.</div>
              </div>
            )}
          </div>

          <FormLanguages
            value={form}
            onChange={setForm}
            extra={{
              title: job.title,
              description: job.description,
              thanks: form.thanks,
              ...Object.fromEntries(HR_CORE_KEYS.filter((k) => form.core[k].shown).map((k) => [`core:${k}`, form.core[k].label.trim() || HR_CORE_LABEL[k][form.baseLang]])),
            }}
            extraLabels={{
              title: 'Title',
              description: 'Job description',
              thanks: 'After sending',
              ...Object.fromEntries(HR_CORE_KEYS.map((k) => [`core:${k}`, 'Question'])),
            }}
          />

          <h3 className="section-title" style={{ marginBottom: -6 }}>Messages</h3>
          <TextArea label="After sending" help="What the candidate reads on screen once the application is sent." value={form.thanks} onChange={(v) => setForm({ ...form, thanks: v })} />
        </div>
      </Drawer>
      {renewing && (
        <ConfirmDialog
          title="Make a new link?"
          body="The current link stops working at once. Anybody you sent it to will need the new one."
          confirmLabel="New link"
          destructive
          onConfirm={renew}
          onClose={() => setRenewing(false)}
        />
      )}
    </>
  );
}
