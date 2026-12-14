/**
 * La brique Experts : l'annuaire qu'elle ouvre à la cohorte — tout le réseau du
 * centre, ou les experts choisis — et qui, de la cohorte, les a contactés.
 */
import type { ExpertRow, ExpertsConfig } from '@ceed/shared';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import { useAsync } from '../../../lib/useAsync';
import { DateField, TextArea } from '../../../ui/Field';
import { Icon } from '../../../ui/Icon';
import { SearchBox } from '../../../ui/SearchBox';
import { ContactsReport } from '../../experts/ContactsReport';
import '../../../ui/experts.css';

export const EXPERTS_TABS = ['Overview', 'Experts', 'Contacts'] as const;
export type ExpertsTab = (typeof EXPERTS_TABS)[number];

export function ExpertsSetup({
  blockId,
  config,
  patch,
  tab,
}: {
  blockId: string;
  config: ExpertsConfig;
  patch: (partial: Partial<ExpertsConfig>) => void;
  tab: ExpertsTab;
}) {
  if (tab === 'Contacts') return <ContactsReport blockId={blockId} compact />;
  if (tab === 'Experts') return <Pick config={config} patch={patch} />;
  return (
    <>
      <div className="callout">
        <Icon name="compass" size={15} />
        <div>
          While this block is open, the startups selected in this cohort find an <strong>Experts</strong> directory in
          their space. Contact details are only shown when they press <em>Contact</em> — and each time, it is noted.
        </div>
      </div>
      <div className="grid-2">
        <DateField label="Opens on" value={config.opensAt} onChange={(v) => patch({ opensAt: v })} />
        <DateField label="Closes on" value={config.closesAt} onChange={(v) => patch({ closesAt: v })} />
      </div>
      <TextArea
        label="What they read above the directory"
        value={config.intro}
        onChange={(v) => patch({ intro: v })}
        placeholder="Nos experts répondent à vos questions : présentez-vous et dites ce que vous attendez d’eux."
      />
    </>
  );
}

function Pick({ config, patch }: { config: ExpertsConfig; patch: (partial: Partial<ExpertsConfig>) => void }) {
  const experts = useAsync(() => api.get<ExpertRow[]>('/api/experts'), 'experts-pick');
  const [query, setQuery] = useState('');
  const approved = (experts.data ?? []).filter((x) => x.status === 'approved');
  const picked = new Set(config.expertIds);
  const all = config.mode === 'all';
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return approved.filter((x) => !q || [x.name, x.jobTitle, x.company, ...x.skills.map((s) => s.label)].some((t) => t.toLowerCase().includes(q)));
  }, [approved, query]);

  /* Décocher « tous » part de tout le réseau : on retire, plutôt que de tout recocher. */
  const toggleAll = (on: boolean) => patch(on ? { mode: 'all' } : { mode: 'pick', expertIds: approved.map((x) => x.id) });
  const toggle = (id: string) => {
    const base = all ? approved.map((x) => x.id) : config.expertIds;
    const next = base.includes(id) ? base.filter((x) => x !== id) : [...base, id];
    patch({ mode: 'pick', expertIds: next });
  };

  if (experts.loading) return <div className="faint">Loading…</div>;
  if (!approved.length) {
    return (
      <div className="empty">
        <h3>No expert in the network yet</h3>
        Add experts, or share the sign-up link, from the <Link to="/experts">Experts</Link> page.
      </div>
    );
  }
  const count = all ? approved.length : approved.filter((x) => picked.has(x.id)).length;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <label className="check rowcard card-pad">
        <input type="checkbox" checked={all} onChange={(e) => toggleAll(e.target.checked)} />
        <span>
          <strong>Every expert of the network</strong>
          <div className="hint">Experts approved later join this directory on their own.</div>
        </span>
      </label>
      <div className="row" style={{ gap: 8 }}>
        <SearchBox value={query} onChange={setQuery} placeholder="Search a name or a skill" style={{ flex: 1 }} />
        <span className="badge num">
          {count} / {approved.length}
        </span>
      </div>
      <div className="xp-skillpick">
        {shown.map((x) => {
          const on = all || picked.has(x.id);
          return (
            <label key={x.id} className={on ? 'xp-skillopt on' : 'xp-skillopt'}>
              <input type="checkbox" checked={on} onChange={() => toggle(x.id)} />
              <span>
                <b>{x.name}</b>{' '}
                <span className="muted">{[x.jobTitle, x.company].filter(Boolean).join(' · ')}</span>
                {x.skills.length > 0 && <div className="faint" style={{ fontSize: 12 }}>{x.skills.map((s) => s.label).join(' · ')}</div>}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
