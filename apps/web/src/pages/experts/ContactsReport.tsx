/**
 * Qui a contacté qui : les demandes de coordonnées et les moyens choisis, par
 * expert et par startup. Pour tout le centre, ou pour une brique.
 */
import { EXPERT_CHANNEL_LABEL, type ExpertContactRow } from '@ceed/shared';
import { useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';

export function ContactsReport({ blockId, compact = false }: { blockId?: string; compact?: boolean }) {
  const log = useAsync(() => api.get<ExpertContactRow[]>(`/api/experts/contacts${blockId ? `?blockId=${blockId}` : ''}`), `xp-contacts:${blockId ?? ''}`);
  const [expert, setExpert] = useState('');
  const rows = log.data ?? [];

  /* Une startup qui a contacté un expert, une fois — quel que soit le nombre de clics. */
  const pairs = useMemo(() => {
    const seen = new Map<string, { expert: string; org: string; first: string; channels: Set<string> }>();
    for (const r of rows) {
      const key = `${r.expertId ?? r.expertName}|${r.orgId ?? r.byName}`;
      const hit = seen.get(key) ?? { expert: r.expertName, org: r.orgName || r.byName, first: r.createdAt, channels: new Set<string>() };
      if (r.createdAt < hit.first) hit.first = r.createdAt;
      if (r.channel !== 'reveal') hit.channels.add(EXPERT_CHANNEL_LABEL[r.channel]);
      seen.set(key, hit);
    }
    return [...seen.values()];
  }, [rows]);

  const byExpert = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of pairs) m.set(p.expert, (m.get(p.expert) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [pairs]);

  if (log.loading) return <div className="faint">Loading…</div>;
  if (log.error) return <div className="callout warn">{log.error}</div>;
  if (!rows.length) {
    return (
      <div className="empty">
        <h3>No contact yet</h3>
        Each time a startup opens an expert’s contact details, it shows up here.
      </div>
    );
  }

  const startups = new Set(pairs.map((p) => p.org)).size;
  const shown = pairs.filter((p) => !expert || p.expert === expert).sort((a, b) => (a.first < b.first ? 1 : -1));

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="xp-figures">
        <div className="card card-pad">
          <b>{pairs.length}</b>
          <span>Contacts</span>
        </div>
        <div className="card card-pad">
          <b>{startups}</b>
          <span>Startups</span>
        </div>
        <div className="card card-pad">
          <b>{byExpert.length}</b>
          <span>Experts reached</span>
        </div>
      </div>

      {!compact && byExpert.length > 0 && (
        <div className="card card-pad">
          <div className="eyebrow" style={{ marginBottom: 8 }}>Most contacted</div>
          <div className="stack" style={{ gap: 6 }}>
            {byExpert.slice(0, 8).map(([name, n]) => (
              <button key={name} className={expert === name ? 'xp-bar on' : 'xp-bar'} onClick={() => setExpert(expert === name ? '' : name)}>
                <span>{name}</span>
                <span className="xp-bar-track">
                  <span style={{ width: `${(n / byExpert[0]![1]) * 100}%` }} />
                </span>
                <b>{n}</b>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>Startup</th>
              <th>Expert</th>
              <th>How</th>
              <th>First contact</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={`${p.expert}|${p.org}`}>
                <td>{p.org}</td>
                <td>{p.expert}</td>
                <td className="muted">{p.channels.size ? [...p.channels].join(', ') : 'Opened the details'}</td>
                <td className="muted">{formatDate(p.first)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {expert && (
        <button className="btn sm ghost" onClick={() => setExpert('')}>
          Show every expert
        </button>
      )}
    </div>
  );
}
