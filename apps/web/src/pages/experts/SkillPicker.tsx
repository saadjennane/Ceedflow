/**
 * Choisir les compétences d'un expert : celles de la liste du centre, et un
 * mot écrit à la main quand aucune ne convient.
 */
import type { ExpertSkill } from '@ceed/shared';
import { useState } from 'react';

export function SkillPicker({
  skills,
  value,
  onChange,
  others,
  onOthers,
}: {
  skills: Pick<ExpertSkill, 'id' | 'label' | 'official'>[];
  value: string[];
  onChange: (ids: string[]) => void;
  others: string[];
  onOthers: (words: string[]) => void;
}) {
  const [word, setWord] = useState('');
  /* La liste, et celles hors liste que l'expert porte déjà. */
  const shown = skills.filter((s) => s.official || value.includes(s.id));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const add = () => {
    const w = word.trim();
    if (w && !others.includes(w)) onOthers([...others, w]);
    setWord('');
  };
  return (
    <div className="xp-skillpick">
      {shown.map((s) => (
        <label key={s.id} className={value.includes(s.id) ? 'xp-skillopt on' : 'xp-skillopt'}>
          <input type="checkbox" checked={value.includes(s.id)} onChange={() => toggle(s.id)} />
          <span>{s.label}</span>
          {!s.official && <span className="badge warn">New</span>}
        </label>
      ))}
      {others.map((w) => (
        <span key={w} className="xp-skillopt on">
          <span>{w}</span>
          <button type="button" className="btn ghost icon sm" aria-label={`Remove ${w}`} onClick={() => onOthers(others.filter((x) => x !== w))}>
            ×
          </button>
        </span>
      ))}
      <div className="row" style={{ gap: 6 }}>
        <input
          className="input"
          placeholder="Another skill…"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn sm" disabled={!word.trim()} onClick={add}>
          Add
        </button>
      </div>
    </div>
  );
}
