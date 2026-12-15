/** Une fiche de poste : la créer, la modifier, la supprimer. */
import { HR_CONTRACTS, type HrJob } from '@ceed/shared';
import { useState } from 'react';
import { api } from '../../lib/api';
import { NumberField, TextArea, TextField } from '../../ui/Field';
import { ConfirmDialog, Modal, useToast } from '../../ui/Overlays';

export function JobModal({ job, onClose, onSaved, onDeleted }: { job?: HrJob; onClose: () => void; onSaved: (j: HrJob) => void; onDeleted?: () => void }) {
  const [d, setD] = useState({
    title: job?.title ?? '',
    description: job?.description ?? '',
    location: job?.location ?? '',
    contract: job?.contract ?? '',
    openings: job?.openings ?? 1,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  const toast = useToast();

  const save = async () => {
    if (!d.title.trim()) {
      setError('Name the role.');
      return;
    }
    setSaving(true);
    try {
      const body = { ...d, openings: Math.max(1, Math.round(d.openings || 1)) };
      const saved = job ? await api.patch<HrJob>(`/api/recruitment/jobs/${job.id}`, body) : await api.post<HrJob>('/api/recruitment/jobs', body);
      toast(job ? 'Role saved.' : 'Role created — its form and link are ready.');
      onSaved(saved);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!job) return;
    try {
      await api.del(`/api/recruitment/jobs/${job.id}`);
      toast('Role deleted.');
      onDeleted?.();
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  return (
    <>
      <Modal
        wide
        title={job ? 'Role' : 'New role'}
        subtitle="The job description candidates read on the application page."
        onClose={onClose}
        footer={
          <>
            {job && (
              <button className="btn ghost danger" onClick={() => setRemoving(true)}>
                Delete
              </button>
            )}
            <div className="spacer" />
            <button className="btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn primary" disabled={saving} onClick={save}>
              {saving ? 'Saving…' : job ? 'Save' : 'Create role'}
            </button>
          </>
        }
      >
        <div className="stack" style={{ gap: 12 }}>
          <TextField label="Title" value={d.title} onChange={(v) => setD({ ...d, title: v })} error={error} autoFocus={!job} />
          <div className="grid-2">
            <div className="field">
              <label htmlFor="hr-contract">Contract</label>
              <input id="hr-contract" className="input" list="hr-contracts" value={d.contract} onChange={(e) => setD({ ...d, contract: e.target.value })} />
              <datalist id="hr-contracts">
                {HR_CONTRACTS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <TextField label="Location" value={d.location} onChange={(v) => setD({ ...d, location: v })} />
          </div>
          <NumberField label="Openings" help="How many people you expect to hire — indicative." min={1} value={d.openings} onChange={(v) => setD({ ...d, openings: v })} />
          <TextArea
            label="Job description"
            rows={12}
            help="The role, the missions, the profile. Markdown works: **bold**, lists with “- ”."
            value={d.description}
            onChange={(v) => setD({ ...d, description: v })}
          />
        </div>
      </Modal>
      {removing && job && (
        <ConfirmDialog
          title={`Delete “${job.title}”?`}
          body={
            job.total
              ? `Its ${job.total} candidate${job.total === 1 ? '' : 's'} go with it, and the link stops working. Whoever was hired stays in Individuals.`
              : 'The link stops working.'
          }
          confirmLabel="Delete"
          destructive
          onConfirm={remove}
          onClose={() => setRemoving(false)}
        />
      )}
    </>
  );
}
