import { useState } from 'react';
import { initials } from '../lib/format';

/** La photo d'un expert, ou ses initiales quand il n'en a pas — ou qu'elle ne s'ouvre pas. */
export function ExpertAvatar({ name, photoUrl, size = 40 }: { name: string; photoUrl: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  return photoUrl && !broken ? (
    <img className="xp-avatar" src={photoUrl} alt="" style={{ width: size, height: size }} onError={() => setBroken(true)} />
  ) : (
    <span className="xp-avatar" style={{ width: size, height: size, fontSize: size * 0.34 }}>
      {initials(name)}
    </span>
  );
}
