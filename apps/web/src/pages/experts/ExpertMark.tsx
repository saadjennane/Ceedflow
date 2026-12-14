/**
 * Sur la page d'un individu : expert du centre, ou pas encore — et de quoi
 * l'ajouter au réseau sans quitter la page.
 */
import type { ExpertRow, ExpertSkill } from '@ceed/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Icon } from '../../ui/Icon';
import { AddExpertModal } from './ExpertsPage';

const WORD: Record<string, [string, string]> = {
  approved: ['ok', 'Expert'],
  pending: ['warn', 'Expert · to review'],
  rejected: ['stop', 'Expert · declined'],
};

export function ExpertMark({ recordId, canWrite }: { recordId: string; canWrite: boolean }) {
  const of = useAsync(() => api.get<{ expert: ExpertRow | null }>(`/api/experts/by-record/${recordId}`), `expert-of:${recordId}`);
  const [adding, setAdding] = useState(false);
  const skills = useAsync(async () => (adding ? api.get<ExpertSkill[]>('/api/experts/skills') : []), `expert-skills:${adding}`);
  const x = of.data?.expert;

  if (of.loading || of.error) return null;
  if (x) {
    const [tone, word] = WORD[x.status]!;
    return (
      <Link to={`/experts?open=${x.id}`} className={`badge ${tone}`} title={x.skills.map((s) => s.label).join(' · ')}>
        <Icon name="star" size={11} /> {word}
      </Link>
    );
  }
  if (!canWrite) return null;
  return (
    <>
      <button className="btn" onClick={() => setAdding(true)}>
        <Icon name="star" size={14} /> Add as expert
      </button>
      {adding && !skills.loading && (
        <AddExpertModal
          recordId={recordId}
          skills={skills.data ?? []}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            of.reload();
          }}
        />
      )}
    </>
  );
}
