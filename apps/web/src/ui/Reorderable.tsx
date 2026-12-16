/**
 * Une liste qu'on réordonne : poignée, glisser, et deux flèches.
 *
 * The drag reorders on hover rather than on drop, so the list moves under the
 * cursor and you see the result before letting go — the same behaviour the
 * application form already has, because learning it once should be enough.
 *
 * The arrows are not a decoration. Native drag works with neither a finger nor
 * a keyboard, so without them a list can be built on a laptop and never
 * rearranged again from anywhere else. For a one-step move they are also
 * simply quicker than aiming.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Icon } from './Icon';

/** Moves `from` to where `to` sits, and gives back the new order. */
export function moved<T extends { id: string }>(list: T[], fromId: string, toId: string): T[] {
  if (fromId === toId) return list;
  const next = [...list];
  const from = next.findIndex((x) => x.id === fromId);
  const to = next.findIndex((x) => x.id === toId);
  if (from === -1 || to === -1) return list;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/** One step up or down, which is what most reordering actually is. */
export function nudged<T extends { id: string }>(list: T[], id: string, by: -1 | 1): T[] {
  const at = list.findIndex((x) => x.id === id);
  const to = at + by;
  if (at === -1 || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

export interface Dragging {
  /** La ligne soulevée, le temps du glisser. */
  id: string | null;
  /** Sur la poignée : la prendre soulève sa ligne. */
  handle: (id: string) => (e: ReactPointerEvent) => void;
  /** Sur chaque élément d'une ligne (une ligne de tableau peut en compter deux). */
  row: (id: string) => Record<string, string>;
  /** Sur une zone où l'on peut poser une ligne hors de toute autre (une page vide). */
  zone: (zoneId: string) => Record<string, string>;
}

/** Où un élément se trouve sans ce qu'une animation ou un soulèvement lui ajoute. */
function layoutTop(el: HTMLElement): number {
  const t = getComputedStyle(el).transform;
  const shift = t && t !== 'none' ? new DOMMatrixReadOnly(t).m42 : 0;
  return el.getBoundingClientRect().top - shift;
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

const SETTLE = 'transform 170ms cubic-bezier(.2,.7,.3,1)';

/**
 * Le glisser d'une liste : on prend la poignée, la ligne se soulève — ombre,
 * légèrement agrandie — et suit le pointeur ; les autres s'écartent en douceur
 * pour lui faire place ; au lâcher, elle se pose dans son emplacement.
 *
 * Au pointeur plutôt qu'au glisser natif du navigateur : celui-ci ne transporte
 * qu'un fantôme pâle de la poignée, ne se dessine pas, et ne marche pas au doigt.
 *
 * L'ordre change pendant le glisser (`onMove`), comme avant ; `onEnd` dit quand
 * on lâche, pour qui n'enregistre qu'à ce moment-là. `onZone` reçoit une ligne
 * lâchée sur une zone vide (une page sans question).
 *
 * Un état par liste : les champs d'un groupe et la liste qui tient le groupe
 * sont deux listes, et glisser un champ ne doit pas emporter le groupe.
 */
export function useDragging(
  onMove: (fromId: string, toId: string) => void,
  opts: { onEnd?: () => void; onZone?: (fromId: string, zoneId: string) => void } = {},
): Dragging {
  const scope = useId();
  const [id, setId] = useState<string | null>(null);
  const cb = useRef({ onMove, ...opts });
  cb.current = { onMove, ...opts };
  const live = useRef<{ id: string; grab: number; y: number; x: number; scroller: HTMLElement | null; frame: number } | null>(null);
  const before = useRef<Map<HTMLElement, number> | null>(null);

  const sel = `[data-reorder-scope="${typeof CSS !== 'undefined' ? CSS.escape(scope) : scope}"]`;
  const rowsOf = (rid?: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(`${sel}[data-reorder-id]`)).filter((el) => !rid || el.dataset.reorderId === rid);

  /* La ligne soulevée, collée au pointeur. */
  const place = () => {
    const l = live.current;
    if (!l) return;
    const mine = rowsOf(l.id);
    if (!mine[0]) return;
    const dy = l.y - l.grab - layoutTop(mine[0]);
    for (const el of mine) el.style.transform = `translateY(${dy}px) scale(1.012)`;
  };

  /* Les autres : de là où elles étaient à leur nouvelle place, en glissant. */
  useLayoutEffect(() => {
    const old = before.current;
    if (!old) return;
    before.current = null;
    for (const [el, top] of old) {
      if (!el.isConnected) continue;
      el.style.transition = 'none';
      el.style.transform = '';
      const delta = top - el.getBoundingClientRect().top;
      if (!delta) continue;
      el.style.transform = `translateY(${delta}px)`;
      void el.offsetHeight;
      el.style.transition = SETTLE;
      el.style.transform = '';
    }
    place();
  });

  const tick = () => {
    const l = live.current;
    if (!l) return;
    /* Près d'un bord, la liste défile toute seule. */
    if (l.scroller) {
      const r = l.scroller.getBoundingClientRect();
      const edge = 56;
      if (l.y < r.top + edge) l.scroller.scrollTop -= Math.ceil((r.top + edge - l.y) / 4);
      else if (l.y > r.bottom - edge) l.scroller.scrollTop += Math.ceil((l.y - (r.bottom - edge)) / 4);
    }
    place();

    /* Passer le milieu d'une voisine, c'est prendre sa place — dans le sens où l'on va. */
    const mine = rowsOf(l.id);
    if (mine[0]) {
      const myTop = layoutTop(mine[0]);
      const groups = new Map<string, { top: number; bottom: number }>();
      for (const el of rowsOf()) {
        const rid = el.dataset.reorderId!;
        if (rid === l.id) continue;
        const top = layoutTop(el);
        const bottom = top + el.offsetHeight;
        const g = groups.get(rid);
        groups.set(rid, g ? { top: Math.min(g.top, top), bottom: Math.max(g.bottom, bottom) } : { top, bottom });
      }
      let target: string | null = null;
      let best = 0;
      for (const [rid, g] of groups) {
        const mid = (g.top + g.bottom) / 2;
        const below = g.top > myTop;
        if (below ? l.y > mid : l.y < mid) {
          const far = Math.abs(mid - myTop);
          if (far > best) {
            best = far;
            target = rid;
          }
        }
      }
      if (target) {
        const snap = new Map<HTMLElement, number>();
        for (const el of rowsOf()) if (el.dataset.reorderId !== l.id) snap.set(el, layoutTop(el));
        before.current = snap;
        cb.current.onMove(l.id, target);
      }
    }
    l.frame = requestAnimationFrame(tick);
  };

  const end = () => {
    const l = live.current;
    if (!l) return;
    cancelAnimationFrame(l.frame);
    live.current = null;
    window.removeEventListener('pointermove', stable.current!.move);
    window.removeEventListener('pointerup', stable.current!.end);
    window.removeEventListener('pointercancel', stable.current!.end);
    document.body.classList.remove('reordering');

    /* Lâchée sur une zone vide, hors de toute ligne : elle y va. */
    const over = document.elementsFromPoint(l.x, l.y);
    const onRow = over.some((el) => el instanceof HTMLElement && el.matches(`${sel}[data-reorder-id]`) && el.dataset.reorderId !== l.id);
    const zone = over.find((el): el is HTMLElement => el instanceof HTMLElement && el.matches(`${sel}[data-reorder-zone]`));

    for (const el of rowsOf(l.id)) {
      el.style.transition = SETTLE;
      el.style.transform = '';
      const done = () => {
        el.removeAttribute('data-lifted');
        el.style.transition = '';
      };
      el.addEventListener('transitionend', done, { once: true });
      setTimeout(done, 250);
    }
    setId(null);
    if (zone && !onRow && cb.current.onZone) cb.current.onZone(l.id, zone.dataset.reorderZone!);
    cb.current.onEnd?.();
  };
  function move(e: PointerEvent) {
    if (!live.current) return;
    live.current.y = e.clientY;
    live.current.x = e.clientX;
  }

  /* Les mêmes fonctions d'un rendu à l'autre : on retire de la fenêtre celles qu'on y a mises.
     Elles ne lisent que des refs et l'identifiant de la liste, qui ne changent pas. */
  const stable = useRef<{ move: (e: PointerEvent) => void; end: () => void } | null>(null);
  if (!stable.current) stable.current = { move, end };

  useEffect(() => () => stable.current!.end(), []);

  return {
    id,
    handle: (rid) => (e) => {
      if (e.button !== 0 || live.current) return;
      const mine = rowsOf(rid);
      if (!mine[0]) return;
      e.preventDefault();
      e.stopPropagation();
      for (const el of mine) {
        el.setAttribute('data-lifted', '');
        el.style.transition = 'box-shadow 150ms ease';
      }
      live.current = {
        id: rid,
        grab: e.clientY - layoutTop(mine[0]),
        y: e.clientY,
        x: e.clientX,
        scroller: scrollParent(mine[0]),
        frame: 0,
      };
      document.body.classList.add('reordering');
      window.addEventListener('pointermove', stable.current!.move);
      window.addEventListener('pointerup', stable.current!.end);
      window.addEventListener('pointercancel', stable.current!.end);
      setId(rid);
      live.current.frame = requestAnimationFrame(tick);
    },
    row: (rid) => ({ 'data-reorder-scope': scope, 'data-reorder-id': rid }),
    zone: (zid) => ({ 'data-reorder-scope': scope, 'data-reorder-zone': zid }),
  };
}

/**
 * The handle, and the two arrows beside it.
 *
 * `onNudge` is given null at either end so the button can be disabled rather
 * than silently doing nothing — a control that looks pressable and is not is
 * how somebody decides the feature is broken.
 */
export function Grip({
  id,
  drag,
  onUp,
  onDown,
  label,
}: {
  id: string;
  drag: Dragging;
  onUp: (() => void) | null;
  onDown: (() => void) | null;
  label: string;
}) {
  return (
    <span className="row" style={{ gap: 2, flexShrink: 0 }}>
      <span className="grip" onPointerDown={drag.handle(id)} title={`Drag to reorder ${label}`}>
        <Icon name="drag" size={15} />
      </span>
      <span className="nudge">
        <button className="btn ghost icon sm" aria-label={`Move ${label} up`} disabled={!onUp} onClick={() => onUp?.()}>
          <Icon name="chevronUp" size={12} />
        </button>
        <button
          className="btn ghost icon sm"
          aria-label={`Move ${label} down`}
          disabled={!onDown}
          onClick={() => onDown?.()}
        >
          <Icon name="chevronDown" size={12} />
        </button>
      </span>
    </span>
  );
}

/** Une ligne de la liste : ce que le glisser reconnaît et déplace. */
export function DropRow({
  id,
  drag,
  className,
  children,
}: {
  id: string;
  drag: Dragging;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className} {...drag.row(id)}>
      {children}
    </div>
  );
}
