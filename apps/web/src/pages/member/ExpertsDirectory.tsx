/**
 * L'annuaire des experts, tel qu'une startup le lit : ceux que CEED ouvre à sa
 * cohorte. « Contacter » montre les moyens de les joindre — et le dit à CEED,
 * qui suit ainsi qui a contacté qui.
 */
import type { CohortExpert, ExpertChannel, ExpertDirectory, ExpertReach } from '@ceed/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useLang } from '../../lib/lang';
import { Icon } from '../../ui/Icon';
import { Modal, useToast } from '../../ui/Overlays';
import { SearchBox } from '../../ui/SearchBox';
import { ExpertAvatar } from '../../ui/ExpertAvatar';
import '../../ui/experts.css';

export function ExpertsDirectoryView({ directories }: { directories: ExpertDirectory[] }) {
  const { lang } = useLang();
  const say = (fr: string, en: string) => (lang === 'fr' ? fr : en);
  const [blockId, setBlockId] = useState(directories[0]?.blockId ?? '');
  const [query, setQuery] = useState('');
  const [skill, setSkill] = useState('');
  const [reaching, setReaching] = useState<CohortExpert | null>(null);
  const dir = directories.find((d) => d.blockId === blockId) ?? directories[0];

  const skills = useMemo(() => [...new Set((dir?.experts ?? []).flatMap((x) => x.skills))].sort((a, b) => a.localeCompare(b)), [dir]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (dir?.experts ?? []).filter(
      (x) => (!skill || x.skills.includes(skill)) && (!q || [x.name, x.jobTitle, x.company, x.bio, ...x.skills].some((t) => t.toLowerCase().includes(q))),
    );
  }, [dir, query, skill]);

  if (!dir) {
    return (
      <div className="empty">
        <h3>{say('Pas encore d’annuaire', 'No directory yet')}</h3>
        {say('L’annuaire des experts apparaîtra ici quand votre programme l’ouvrira.', 'The experts directory shows up here once your programme opens it.')}
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      {directories.length > 1 && (
        <div className="seg" role="group" aria-label={say('Programme', 'Programme')}>
          {directories.map((d) => (
            <button key={d.blockId} className={d.blockId === dir.blockId ? 'on' : ''} onClick={() => setBlockId(d.blockId)}>
              {d.programName}
            </button>
          ))}
        </div>
      )}
      {dir.intro && <p className="muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{dir.intro}</p>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <SearchBox value={query} onChange={setQuery} placeholder={say('Chercher un nom, une compétence', 'Search a name, a skill')} style={{ flex: 1, minWidth: 200 }} />
        {skills.length > 1 && (
          <select className="input" style={{ width: 'auto', maxWidth: 300 }} value={skill} onChange={(e) => setSkill(e.target.value)} aria-label={say('Compétence', 'Skill')}>
            <option value="">{say('Toutes les compétences', 'All skills')}</option>
            {skills.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
      </div>
      {!shown.length ? (
        <div className="empty">{dir.experts.length ? say('Aucun expert ne correspond.', 'Nobody matches.') : say('Aucun expert pour l’instant.', 'No expert yet.')}</div>
      ) : (
        <div className="xp-grid">
          {shown.map((x) => (
            <div key={x.id} className="card xp-dir-card">
              <div className="row" style={{ gap: 11 }}>
                <ExpertAvatar name={x.name} photoUrl={x.photoUrl} size={44} />
                <div style={{ minWidth: 0 }}>
                  <b style={{ display: 'block' }}>{x.name}</b>
                  <span className="muted" style={{ fontSize: 12.5 }}>{[x.jobTitle, x.company].filter(Boolean).join(' · ')}</span>
                </div>
              </div>
              {x.skills.length > 0 && (
                <div className="xp-chips">
                  {x.skills.map((s) => (
                    <span key={s} className="xp-chip">
                      {s}
                    </span>
                  ))}
                </div>
              )}
              {x.bio && <p>{x.bio}</p>}
              <button className="btn sm primary" onClick={() => setReaching(x)}>
                <Icon name="send" size={13} /> {say('Contacter', 'Contact')}
              </button>
            </div>
          ))}
        </div>
      )}
      {reaching && <ReachModal blockId={dir.blockId} expert={reaching} onClose={() => setReaching(null)} />}
    </div>
  );
}

function ReachModal({ blockId, expert, onClose }: { blockId: string; expert: CohortExpert; onClose: () => void }) {
  const { lang } = useLang();
  const say = (fr: string, en: string) => (lang === 'fr' ? fr : en);
  const [reach, setReach] = useState<ExpertReach | null>(null);
  const [error, setError] = useState('');
  const asked = useRef(false);
  const navigate = useNavigate();
  const toast = useToast();
  const url = `/api/me/experts/${blockId}/${expert.id}/contact`;

  /* Ouvrir la fenêtre, c'est demander les coordonnées : c'est ce qu'on note — une fois. */
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    api.post<ExpertReach>(url, { channel: 'reveal' }).then(setReach, (err) => setError((err as Error).message));
  }, [url]);
  const note = (channel: ExpertChannel) => void api.post(url, { channel }).catch(() => undefined);

  const message = async () => {
    if (!reach) return;
    note('message');
    try {
      const conv = await api.post<{ id: string }>('/api/me/messages/conversations', { kind: 'direct', withId: reach.recordId });
      navigate(`/me?tab=Messages&c=${conv.id}`);
    } catch (err) {
      toast((err as Error).message, true);
    }
  };

  const linkedin = reach?.linkedin && /^https?:\/\//.test(reach.linkedin) ? reach.linkedin : reach?.linkedin ? `https://${reach.linkedin}` : '';
  const none = reach && !reach.email && !reach.phone && !reach.linkedin && !reach.canMessage;
  return (
    <Modal title={say(`Contacter ${expert.name}`, `Contact ${expert.name}`)} subtitle={[expert.jobTitle, expert.company].filter(Boolean).join(' · ')} onClose={onClose}>
      {error ? (
        <div className="callout warn">{error}</div>
      ) : !reach ? (
        <div className="faint">{say('Chargement…', 'Loading…')}</div>
      ) : (
        <div className="xp-reach">
          {reach.canMessage && (
            <button onClick={message}>
              <Icon name="mail" size={16} />
              <span>
                {say('Écrire dans la messagerie', 'Write in messages')}
                <small>{say('La conversation reste dans votre espace.', 'The conversation stays in your space.')}</small>
              </span>
            </button>
          )}
          {reach.email && (
            <a href={`mailto:${reach.email}`} onClick={() => note('email')}>
              <Icon name="send" size={16} />
              <span>
                {reach.email}
                <small>Email</small>
              </span>
            </a>
          )}
          {reach.phone && (
            <a href={`tel:${reach.phone.replace(/\s+/g, '')}`} onClick={() => note('phone')}>
              <Icon name="phone" size={16} />
              <span>
                {reach.phone}
                <small>{say('Téléphone', 'Phone')}</small>
              </span>
            </a>
          )}
          {linkedin && (
            <a href={linkedin} target="_blank" rel="noreferrer" onClick={() => note('linkedin')}>
              <Icon name="link" size={16} />
              <span>
                LinkedIn
                <small>{reach.linkedin}</small>
              </span>
            </a>
          )}
          {none && (
            <div className="callout">
              {say('Cet expert n’a pas encore de moyen de contact. Passez par l’équipe CEED.', 'This expert has no way to be reached yet. Go through the CEED team.')}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
