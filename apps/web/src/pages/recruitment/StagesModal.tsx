/**
 * Les étapes du pipeline, pour tous les postes du centre : leur nom, leur
 * ordre, ce qu'elles veulent dire. La première reçoit les candidatures ; une
 * étape « Hired » crée la fiche dans Individuals.
 */
import { HR_STAGE_KINDS, HR_STAGE_KIND_LABEL, type HrStage, type HrStageKind } from '@ceed/shared';
import { useState } from 'react';
import { api } from '../../lib/api';
import { Icon } from '../../ui/Icon';
import { Modal, useToast } from '../../ui/Overlays';

const slug = (label: string) =>
  (label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'stage') + `-${Math.random().toString(36).slice(2, 6)}`;

export function StagesModal({ stages, counts, onClose, onSaved }: { stages: HrStage[]; counts: Record<string, number>; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState<HrStage[]>(stages);
  /* Une étape retirée qui a des candidats : où ils vont. */
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const removed = stages.filter((s) => !rows.some((r) => r.id === s.id) && (counts[s.id] ?? 0) > 0);

  const put = (i: number, partial: Partial<HrStage>) => setRows(rows.map((r, at) => (at === i ? { ...r, ...partial } : r)));
  const swap = (i: number, j: number) => {
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setRows(next);
  };

  const problem =
    rows.length < 2
      ? 'Keep at least two stages.'
      : rows.some((r) => !r.label.trim())
        ? 'Every stage needs a name.'
        : rows[0]!.kind !== 'open'
          ? 'The first stage receives new applications: it must be “In progress”.'
          : '';

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/api/recruitment/stages', { stages: rows.map((r) => ({ ...r, label: r.label.trim() })), moves });
      toast('Pipeline saved.');
      onSaved();
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      wide
      dirty={JSON.stringify(rows) !== JSON.stringify(stages) || Object.keys(moves).length > 0}
      title="Pipeline"
      subtitle="The stages every candidate goes through, the same for every role."
      onClose={onClose}
      footer={
        <>
          {problem && <span className="err" style={{ fontSize: 12 }}>{problem}</span>}
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!!problem || saving} onClick={save}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="stack" style={{ gap: 10 }}>
        <div className="help">
          New applications land in the first stage. Moving someone to a <strong>Hired</strong> stage adds them to
          Individuals — or links them to whoever already has their email.
        </div>
        <table className="data xp-core">
          <thead>
            <tr>
              <th>Stage</th>
              <th>Meaning</th>
              <th>Candidates</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                <td>
                  <input className="input" value={r.label} onChange={(e) => put(i, { label: e.target.value })} aria-label="Stage name" autoFocus={!r.label} />
                </td>
                <td>
                  <select className="input" value={r.kind} onChange={(e) => put(i, { kind: e.target.value as HrStageKind })} aria-label="Meaning">
                    {HR_STAGE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {HR_STAGE_KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="faint num">{counts[r.id] ?? 0}</td>
                <td>
                  <div className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
                    <button className="btn ghost icon sm" disabled={i === 0} onClick={() => swap(i, i - 1)} aria-label="Move up">
                      <Icon name="chevronUp" size={12} />
                    </button>
                    <button className="btn ghost icon sm" disabled={i === rows.length - 1} onClick={() => swap(i, i + 1)} aria-label="Move down">
                      <Icon name="chevronDown" size={12} />
                    </button>
                    <button className="btn ghost icon sm" onClick={() => setRows(rows.filter((_, at) => at !== i))} aria-label="Remove stage">
                      <Icon name="trash" size={12} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setRows([...rows, { id: slug('stage'), label: '', kind: 'open' }])}>
          <Icon name="plus" size={13} /> Add stage
        </button>
        {removed.map((s) => (
          <div key={s.id} className="callout warn">
            <Icon name="alert" size={15} />
            <div className="row wrap" style={{ gap: 8 }}>
              <span>
                “{s.label}” still has {counts[s.id]} candidate{counts[s.id] === 1 ? '' : 's'}. Move them to
              </span>
              <select className="input" style={{ width: 'auto', height: 30 }} value={moves[s.id] ?? rows[0]?.id ?? ''} onChange={(e) => setMoves({ ...moves, [s.id]: e.target.value })}>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label || 'Unnamed stage'}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
