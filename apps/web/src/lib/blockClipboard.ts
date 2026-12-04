/**
 * Le presse-papiers des briques : une brique copiée dans une édition se colle
 * dans n'importe quelle phase d'une édition du même centre — un autre onglet,
 * un autre programme. Gardé dans ce navigateur ; le serveur refait le contrôle
 * du centre de toute façon.
 */
import type { BlockType } from '@ceed/shared';
import { useEffect, useState } from 'react';
import { CENTER_KEY } from './api';

const KEY = 'ceed.blockClipboard';
const EVENT = 'ceed:block-clipboard';

export interface CopiedBlock {
  blockId: string;
  name: string;
  type: BlockType;
  /** Where it was copied from, to say so on the paste button. */
  from: string;
  centerId: string;
}

const centerNow = () => {
  try {
    return localStorage.getItem(CENTER_KEY) ?? '';
  } catch {
    return '';
  }
};

function read(): CopiedBlock | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const copied = JSON.parse(raw) as CopiedBlock;
    /* Une brique d'un autre centre ne se colle pas ici. */
    return copied.centerId === centerNow() ? copied : null;
  } catch {
    return null;
  }
}

export function copyBlock(block: Omit<CopiedBlock, 'centerId'>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...block, centerId: centerNow() }));
  } catch {
    /* Sans stockage, le copier reste valable le temps de la page. */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function clearCopiedBlock() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* rien à faire */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** The brick waiting to be pasted, kept in step across tabs. */
export function useCopiedBlock(): CopiedBlock | null {
  const [copied, setCopied] = useState(read);
  useEffect(() => {
    const sync = () => setCopied(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return copied;
}
