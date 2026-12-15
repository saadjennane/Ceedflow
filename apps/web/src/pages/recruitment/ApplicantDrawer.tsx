/** Un candidat : ce qu'il a envoyé, son étape, la note de l'équipe, son parcours. */
import { FORM_LANG_NAME, type FormField, type FormLang, type HrApplicant, type HrApplicantDetail, type HrFile, type HrJob, type HrStage } from '@ceed/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { SelectField, TextArea, TextField } from '../../ui/Field';
import { FormFieldInput } from '../../ui/FormField';
import { Icon } from '../../ui/Icon';
import { ConfirmDialog, Drawer, Modal, useToast } from '../../ui/Overlays';

const cvField = (required = false): FormField => ({ id: 'cv', type: 'file', label: 'CV', help: '', required, options: [], showInTable: false, pageId: '' });

function shown(value: unknown): React.ReactNode {
  if (value === null || value === undefined || value === '') return <span className="faint">—</span>;
  if (Array.isArray(value)) return value.join(', ') || <span className="faint">—</span>;
  if (typeof value === 'object' && 'uploadId' in (value as object)) {
    const f = value as HrFile;
    return (
      <a href={`/api/uploads/${f.uploadId}`} target="_blank" rel="noreferrer">
        <Icon name="file" size={12} /> {f.filename}
      </a>
    );
  }
  return <span style={{ whiteSpace: 'pre-wrap' }}>{String(value)}</span>;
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
    if (!d) return;
    setSaving(true);
    try {
      await api.patch(`/api/recruitment/applicants/${id}`, d);
      toast('Saved.');
      setDraft(null);
      detail.reload();
      onChanged();
    } catch (err) {
      toast((err as Error).message, true);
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

export function AddApplicantModal({ job, stages, onClose, onAdded }: { job: HrJob; stages: HrStage[]; onClose: () => void; onAdded: (a: HrApplicant) => void }) {
  const [d, setD] = useState({ firstName: '', lastName: '', email: '', phone: '', linkedin: '', note: '', stageId: stages[0]?.id ?? '' });
  const [cv, setCv] = useState<HrFile | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const hired = stages.find((s) => s.id === d.stageId)?.kind === 'hired';

  const save = async () => {
    if (!`${d.firstName}${d.lastName}${d.email}`.trim()) {
      setError('Their name or email.');
      return;
    }
    setSaving(true);
    try {
      const a = await api.post<HrApplicant>(`/api/recruitment/jobs/${job.id}/applicants`, { ...d, cv });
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
      title="Add candidate"
      subtitle={job.title}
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
        <div className="grid-2">
          <TextField label="First name" value={d.firstName} onChange={(v) => setD({ ...d, firstName: v })} error={error} autoFocus />
          <TextField label="Last name" value={d.lastName} onChange={(v) => setD({ ...d, lastName: v })} />
        </div>
        <div className="grid-2">
          <TextField label="Email" type="email" value={d.email} onChange={(v) => setD({ ...d, email: v })} />
          <TextField label="Phone" value={d.phone} onChange={(v) => setD({ ...d, phone: v })} />
        </div>
        <TextField label="LinkedIn" value={d.linkedin} onChange={(v) => setD({ ...d, linkedin: v })} />
        <FormFieldInput field={cvField()} value={cv ?? undefined} onChange={(v) => setCv((v as HrFile | undefined) ?? null)} />
        <SelectField label="Stage" value={d.stageId} onChange={(v) => setD({ ...d, stageId: v })} options={stages.map((s) => ({ value: s.id, label: s.label }))} />
        {hired && <div className="help">Hired: they are added to Individuals too.</div>}
        <TextArea label="Team note" rows={3} value={d.note} onChange={(v) => setD({ ...d, note: v })} />
      </div>
    </Modal>
  );
}
