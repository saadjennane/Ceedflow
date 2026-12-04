/**
 * « Me prévenir par mail des messages non lus » : oui par défaut, un mail au
 * plus par conversation et par jour. Pour l'équipe comme pour les membres.
 */
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useToast } from './Overlays';

export function MessageEmailSetting({ lang = 'en' }: { lang?: 'fr' | 'en' }) {
  const [on, setOn] = useState<boolean | null>(null);
  const toast = useToast();
  const fr = lang === 'fr';

  useEffect(() => {
    void api
      .get<{ value: unknown }>('/api/me/prefs/message-emails')
      .then((r) => setOn(r.value !== false))
      .catch(() => setOn(true));
  }, []);

  const set = async (next: boolean) => {
    setOn(next);
    try {
      /* Oui est la valeur par défaut : on ne garde que le non. */
      await api.put('/api/me/prefs/message-emails', { value: next ? null : false });
    } catch (err) {
      setOn(!next);
      toast((err as Error).message, true);
    }
  };

  return (
    <section className="card card-pad stack" style={{ gap: 8 }}>
      <h2 style={{ fontSize: 16 }}>{fr ? 'Messages' : 'Messages'}</h2>
      <label className="row" style={{ gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
        <input type="checkbox" checked={on ?? true} disabled={on === null} onChange={(e) => void set(e.target.checked)} style={{ marginTop: 3 }} />
        <span className="stack" style={{ gap: 2 }}>
          <strong style={{ fontSize: 13.5 }}>{fr ? 'Me prévenir par mail des messages non lus' : 'Email me about unread messages'}</strong>
          <span className="faint" style={{ fontSize: 12.5 }}>
            {fr
              ? 'Trente minutes après un message resté sans lecture, au plus un mail par conversation et par jour.'
              : 'Thirty minutes after a message stays unread, at most one email per conversation a day.'}
          </span>
        </span>
      </label>
    </section>
  );
}
