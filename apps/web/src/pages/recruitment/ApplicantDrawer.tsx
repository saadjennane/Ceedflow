/** Un candidat : ce qu'il a envoyé, son étape, la note de l'équipe, son parcours. */
import { FORM_LANG_NAME, HR_CORE_KEYS, answerText, hrCoreLabel, orderedQuestions, shownFieldIds, type FormField, type HrCoreKey, type FormLang, type HrApplicant, type HrApplicantDetail, type HrFile, type HrJob, type HrStage } from '@ceed/shared';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { SelectField, TextArea, TextField } from '../../ui/Field';
import { FormFieldInput } from '../../ui/FormField';
import { Icon } from '../../ui/Icon';
import { ConfirmDialog, Drawer, Modal, useToast } from '../../ui/Overlays';
import { inPairs } from '../../ui/QuestionRows';

const PAIRS = [
  ['firstName', 'lastName'],
  ['email', 'phone'],
] as const;

const cvField = (required = false): FormField => ({ id: 'cv', type: 'file', label: 'CV', help: '', required, options: [], showInTable: false, pageId: '' });

function shown(value: unknown): React.ReactNode {
  if (value === null || value === undefined || value === '' || value === false) return <span className="faint">—</span>;
  if (value === true) return answerText(value);
  if (Array.isArray(value)) return answerText(value) || <span className="faint">—</span>;
  if (typeof value === 'object' && 'uploadId' in (value as object)) {
    const f = value as HrFile;
    return (
      <a href={`/api/uploads/${f.uploadId}`} target="_blank" rel="noreferrer">
        <Icon name="file" size={12} /> {f.filename}
      </a>
    );
  }
  return <span style={{ whiteSpace: 'pre-wrap' }}>{answerText(value)}</span>;
}

export function ApplicantDrawer({ id, stages, canWrite, onClose, onChanged }: { id: string; stages: HrStage[]; canWrite: boolean; onClose: () => void; onChanged: () => void }) {
  const detail = useAsync(() => api.get<HrApplicantDetail>(`/api/recruitment/applicants/${id}`), `hr-applicant:${id}`);
  const [draft, setDraft] = useState<{ firstName: string; lastName: string; email: string; phone: string; linkedin: string; note: string; cv: HrFile | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const toast = useToast();
  const a = detail.data;
  const d = draft ?? (a ? { firstName: a.firstName, lastName: a.lastName, email: a.email, phone: a.phone, linkedin: a.linkedin, note: a.note, cv: a.cv } : null);
  const set = (partial: Partial<NonNullable<typeof d>>) => d && setDraft({ ...d, ...partial });
  const stageLabel = (sid: string) => stages.find((s) => s.id === sid)?.label ?? sid;

  const save = async () => {
    if (!d) return false;
    setSaving(true);
    try {
      await api.patch(`/api/recruitment/applicants/${id}`, d);
      toast('Saved.');
      setDraft(null);
      detail.reload();
      onChanged();
      return true;
    } catch (err) {
      toast((err as Error).message, true);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const move = async (stageId: string) => {
    if (!a) return;
    try {
      const after = await api.post<HrApplicant>(`/api/recruitment/applicants/${id}/move`, { stageId });
      if (after.recordId && !a.recordId) toast(`${after.name} is hired — now in Individuals.`);
      detail.reload();
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };
  const remove = async () => {
    try {
      await api.del(`/api/recruitment/applicants/${id}`);
      toast('Candidate removed.');
      onChanged();
      onClose();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  return (
    <>
      <Drawer
        onClose={onClose}
        dirty={!!draft}
        onSave={save}
        title={a?.name ?? 'Candidate'}
        subtitle={a ? `${a.jobTitle} · ${a.source === 'manual' ? `added by ${a.createdByName || 'the team'}` : 'applied'} on ${formatDate(a.createdAt)}` : undefined}
        footer={
          canWrite && a ? (
            <>
              <button className="btn ghost danger" onClick={() => setRemoving(true)}>
                Remove
              </button>
              <div className="spacer" />
              {draft && <span className="faint" style={{ fontSize: 12 }}>Unsaved changes</span>}
              <button className="btn primary" disabled={!draft || saving} onClick={save}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </>
          ) : undefined
        }
      >
        {detail.loading ? (
          <div className="faint">Loading…</div>
        ) : detail.error || !a || !d ? (
          <div className="callout warn">{detail.error ?? 'Not found.'}</div>
        ) : (
          <div className="stack" style={{ gap: 16 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              {canWrite ? (
                <SelectField label="Stage" value={a.stageId} onChange={move} options={stages.map((s) => ({ value: s.id, label: s.label }))} />
              ) : (
                <span className="badge">{stageLabel(a.stageId)}</span>
              )}
            </div>
            {a.recordId ? (
              <div className="callout">
                <Icon name="users" size={15} />
                <div>
                  Hired — in Individuals. <Link to={`/directory/${a.recordId}`}>Open their record</Link>
                </div>
              </div>
            ) : null}

            <div className="grid-2">
              <TextField label="First name" value={d.firstName} onChange={(v) => set({ firstName: v })} />
              <TextField label="Last name" value={d.lastName} onChange={(v) => set({ lastName: v })} />
            </div>
            <div className="grid-2">
              <TextField label="Email" type="email" value={d.email} onChange={(v) => set({ email: v })} />
              <TextField label="Phone" value={d.phone} onChange={(v) => set({ phone: v })} />
            </div>
            <TextField label="LinkedIn" value={d.linkedin} onChange={(v) => set({ linkedin: v })} />
            <FormFieldInput field={cvField()} value={d.cv ?? undefined} onChange={(v) => set({ cv: (v as HrFile | undefined) ?? null })} readOnly={!canWrite} />
            {d.cv && canWrite && (
              <a className="btn ghost sm" style={{ alignSelf: 'flex-start', marginTop: -8 }} href={`/api/uploads/${d.cv.uploadId}`} target="_blank" rel="noreferrer">
                <Icon name="eye" size={13} /> Open the CV
              </a>
            )}
            {a.motivation && (
              <div className="field">
                <label>Motivation</label>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{a.motivation}</div>
              </div>
            )}
            {a.answers.map((x, i) => (
              <div className="field" key={i}>
                <label>{x.label}</label>
                <div style={{ fontSize: 13.5 }}>{shown(x.value)}</div>
              </div>
            ))}
            {a.lang && (
              <div className="faint" style={{ fontSize: 12.5 }}>
                Filled in {FORM_LANG_NAME[a.lang as FormLang] ?? a.lang}.
              </div>
            )}

            <TextArea label="Team note" help="Only the team reads it." rows={4} value={d.note} onChange={(v) => set({ note: v })} />

            <div className="field">
              <label>History</label>
              <div className="stack" style={{ gap: 4 }}>
                {a.history.map((h) => (
                  <div key={h.id} className="faint" style={{ fontSize: 12.5 }}>
                    {formatDate(h.createdAt)} · {h.fromStage ? `${stageLabel(h.fromStage)} → ${stageLabel(h.toStage)}` : `In ${stageLabel(h.toStage)}`}
                    {h.byName ? ` · ${h.byName}` : ''}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>
      {removing && a && (
        <ConfirmDialog
          title={`Remove ${a.name}?`}
          body={a.recordId ? 'Their application goes. Their record stays in Individuals.' : 'Their application and what they sent go for good.'}
          confirmLabel="Remove"
          destructive
          onConfirm={remove}
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}

/**
 * Ajouter un candidat à la main : les mêmes questions que son formulaire, dans
 * le même ordre. Rien n'y est obligatoire sauf un nom ou un email — l'équipe
 * n'a pas toujours tout sous la main, et complète ensuite.
 */
export function AddApplicantModal({ job, stages, onClose, onAdded }: { job: HrJob; stages: HrStage[]; onClose: () => void; onAdded: (a: HrApplicant) => void }) {
  const [d, setD] = useState({ firstName: '', lastName: '', email: '', phone: '', linkedin: '', motivation: '', note: '', stageId: stages[0]?.id ?? '' });
  const [cv, setCv] = useState<HrFile | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const hired = stages.find((s) => s.id === d.stageId)?.kind === 'hired';
  const { form } = job;
  const label = (key: HrCoreKey) => hrCoreLabel(form, key, form.baseLang);
  const shown = shownFieldIds(form.fields, answers);
  const slots = orderedQuestions(form.order, HR_CORE_KEYS, form.fields).filter((slot) => (slot.core ? form.core[slot.core].shown : shown.has(slot.id)));
  /* Le nom et l'email servent toujours : posés ou non par le formulaire, on peut les saisir. */
  const always = ['firstName', 'lastName', 'email'] as const;
  const head = always.filter((k) => !form.core[k].shown);

  const question = (slot: (typeof slots)[number]) => {
    if (slot.field) {
      const f = { ...slot.field, required: false };
      return <FormFieldInput field={f} value={answers[f.id]} onChange={(v) => setAnswers((a) => ({ ...a, [f.id]: v }))} />;
    }
    const key = slot.core;
    if (key === 'cv') return <FormFieldInput field={cvField()} value={cv ?? undefined} onChange={(v) => setCv((v as HrFile | undefined) ?? null)} />;
    if (key === 'motivation') return <TextArea label={label(key)} rows={4} value={d.motivation} onChange={(v) => setD({ ...d, motivation: v })} />;
    return (
      <TextField
        label={label(key)}
        type={key === 'email' ? 'email' : undefined}
        value={d[key]}
        onChange={(v) => setD({ ...d, [key]: v })}
        error={key === 'firstName' ? error : undefined}
        autoFocus={slot.id === slots[0]?.id}
      />
    );
  };

  const save = async () => {
    if (!`${d.firstName}${d.lastName}${d.email}`.trim()) {
      setError('Their name or email.');
      return;
    }
    setSaving(true);
    try {
      const a = await api.post<HrApplicant>(`/api/recruitment/jobs/${job.id}/applicants`, { ...d, cv, answers });
      toast(`${a.name} added.`);
      onAdded(a);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      wide
      title="Add candidate"
      subtitle={`${job.title} — the questions of its form, nothing required but a name or an email.`}
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={saving} onClick={save}>
            {saving ? 'Adding…' : 'Add'}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        {head.map((key) => (
          <TextField key={key} label={label(key)} type={key === 'email' ? 'email' : undefined} value={d[key]} onChange={(v) => setD({ ...d, [key]: v })} error={key === 'firstName' ? error : undefined} />
        ))}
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
        <h3 className="section-title" style={{ marginBottom: -4 }}>Team</h3>
        <SelectField label="Stage" value={d.stageId} onChange={(v) => setD({ ...d, stageId: v })} options={stages.map((s) => ({ value: s.id, label: s.label }))} />
        {hired && <div className="help">Hired: they are added to Individuals too.</div>}
        <TextArea label="Team note" rows={3} value={d.note} onChange={(v) => setD({ ...d, note: v })} />
      </div>
    </Modal>
  );
}
