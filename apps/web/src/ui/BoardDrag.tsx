/**
 * Glisser une carte d'une colonne à l'autre d'un kanban.
 *
 * On prend la carte n'importe où : elle se soulève — légèrement inclinée,
 * ombrée — et suit le pointeur ; à sa place reste un emplacement en pointillés,
 * et la colonne survolée s'éclaire. Lâchée sur une autre colonne, elle y va ;
 * ailleurs, elle revient à sa place.
 *
 * Ce qu'on voit voler est une copie posée sur la page : le tableau défile de
 * côté, et une carte déplacée dedans serait coupée à son bord. Un clic sans
 * mouvement reste un clic — ouvrir la carte ; un lien ou un bouton de la carte
 * ne commence jamais de glisser.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

const THRESHOLD = 5;

interface Live {
  id: string;
  from: string;
  card: HTMLElement;
  startX: number;
  startY: number;
  x: number;
  y: number;
  offX: number;
  offY: number;
  ghost: HTMLElement | null;
  board: HTMLElement | null;
  frame: number;
  over: string | null;
}

export function useBoardDrag(onDrop: (cardId: string, colId: string) => void, enabled = true) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const live = useRef<Live | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  const colAt = (x: number, y: number): string | null => {
    for (const el of document.elementsFromPoint(x, y)) {
      const col = (el as HTMLElement).closest?.<HTMLElement>('[data-board-col]');
      if (col) return col.dataset.boardCol!;
    }
    return null;
  };

  const lift = (l: Live) => {
    const r = l.card.getBoundingClientRect();
    const ghost = l.card.cloneNode(true) as HTMLElement;
    ghost.classList.add('board-ghost');
    Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
    document.body.appendChild(ghost);
    /* Le temps d'une image : la copie part de la carte, puis se soulève. */
    requestAnimationFrame(() => ghost.classList.add('up'));
    l.ghost = ghost;
    l.offX = l.startX - r.left;
    l.offY = l.startY - r.top;
    let b: HTMLElement | null = l.card.parentElement;
    while (b && !(b.scrollWidth > b.clientWidth && /auto|scroll/.test(getComputedStyle(b).overflowX))) b = b.parentElement;
    l.board = b;
    document.body.classList.add('reordering');
    setDragging(l.id);
  };

  const tick = () => {
    const l = live.current;
    if (!l) return;
    if (l.ghost) {
      l.ghost.style.transform = `translate(${l.x - l.offX - parseFloat(l.ghost.style.left)}px, ${l.y - l.offY - parseFloat(l.ghost.style.top)}px)`;
      /* Près d'un bord du tableau, il défile de côté. */
      if (l.board) {
        const r = l.board.getBoundingClientRect();
        const edge = 64;
        if (l.x < r.left + edge) l.board.scrollLeft -= Math.ceil((r.left + edge - l.x) / 4);
        else if (l.x > r.right - edge) l.board.scrollLeft += Math.ceil((l.x - (r.right - edge)) / 4);
      }
      const col = colAt(l.x, l.y);
      if (col !== l.over) {
        l.over = col;
        setOver(col);
      }
    }
    l.frame = requestAnimationFrame(tick);
  };

  const handlers = useRef<{ move: (e: PointerEvent) => void; up: () => void } | null>(null);
  if (!handlers.current) {
    const move = (e: PointerEvent) => {
      const l = live.current;
      if (!l) return;
      l.x = e.clientX;
      l.y = e.clientY;
      if (!l.ghost && Math.hypot(l.x - l.startX, l.y - l.startY) > THRESHOLD) lift(l);
    };
    const up = () => {
      const l = live.current;
      if (!l) return;
      live.current = null;
      cancelAnimationFrame(l.frame);
      window.removeEventListener('pointermove', handlers.current!.move);
      window.removeEventListener('pointerup', handlers.current!.up);
      window.removeEventListener('pointercancel', handlers.current!.up);
      document.body.classList.remove('reordering');
      setOver(null);
      if (!l.ghost) return; // un clic : rien à faire
      /* Ce n'était pas un clic : celui qui suit le lâcher n'ouvre pas la carte. */
      const swallow = (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);

      const ghost = l.ghost;
      const target = l.over;
      if (target && target !== l.from) {
        /* Elle se pose dans sa nouvelle colonne. */
        ghost.classList.add('drop');
        setTimeout(() => ghost.remove(), 180);
        setDragging(null);
        drop.current(l.id, target);
      } else {
        /* Elle revient à sa place. */
        const r = l.card.getBoundingClientRect();
        ghost.classList.remove('up');
        ghost.classList.add('back');
        ghost.style.transform = `translate(${r.left - parseFloat(ghost.style.left)}px, ${r.top - parseFloat(ghost.style.top)}px)`;
        setTimeout(() => {
          ghost.remove();
          setDragging(null);
        }, 200);
      }
    };
    handlers.current = { move, up };
  }

  useEffect(
    () => () => {
      const l = live.current;
      if (l) {
        cancelAnimationFrame(l.frame);
        l.ghost?.remove();
        live.current = null;
        window.removeEventListener('pointermove', handlers.current!.move);
        window.removeEventListener('pointerup', handlers.current!.up);
        window.removeEventListener('pointercancel', handlers.current!.up);
        document.body.classList.remove('reordering');
      }
    },
    [],
  );

  return {
    dragging,
    over,
    /** Sur une carte. */
    card: (id: string, colId: string) => ({
      'data-board-card': id,
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (!enabled || e.button !== 0 || live.current) return;
        if ((e.target as HTMLElement).closest('a, .btn, input, select, textarea')) return;
        live.current = {
          id,
          from: colId,
          card: e.currentTarget,
          startX: e.clientX,
          startY: e.clientY,
          x: e.clientX,
          y: e.clientY,
          offX: 0,
          offY: 0,
          ghost: null,
          board: null,
          frame: 0,
          over: null,
        };
        window.addEventListener('pointermove', handlers.current!.move);
        window.addEventListener('pointerup', handlers.current!.up);
        window.addEventListener('pointercancel', handlers.current!.up);
        live.current.frame = requestAnimationFrame(tick);
      },
    }),
    /** Sur une colonne. */
    col: (colId: string) => ({ 'data-board-col': colId }),
  };
}
