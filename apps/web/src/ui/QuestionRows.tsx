/**
 * Les questions d'un formulaire en tableau (experts, recrutement), qu'on
 * réordonne en les glissant — celles de base et celles ajoutées mêlées.
 *
 * L'ordre est gardé dans `order` ; `fields` est rangé dans le même ordre, pour
 * que ce qui lit les questions ajoutées seules (réponses, conditions) suive.
 */
import { orderedQuestions, type FormField } from '@ceed/shared';
import type { DragEvent } from 'react';
import { Grip, moved, nudged, useDragging } from './Reorderable';

interface Ordered {
  order: string[];
  fields: FormField[];
}

export function useQuestionRows<K extends string, T extends Ordered>(form: T, setForm: (f: T) => void, coreKeys: readonly K[]) {
  const slots = orderedQuestions(form.order, coreKeys, form.fields);
  const ids = slots.map((s) => s.id);
  const defaults = orderedQuestions([], coreKeys, form.fields).map((s) => s.id);

  const apply = (next: string[]) => {
    if (next.join('|') === ids.join('|')) return;
    setForm({
      ...form,
      // L'ordre par défaut ne s'écrit pas : le formulaire reste « inchangé ».
      order: next.join('|') === defaults.join('|') ? [] : next,
      fields: next.flatMap((id) => form.fields.filter((f) => f.id === id)),
    });
  };
  const asItems = ids.map((id) => ({ id }));
  const drag = useDragging((from, to) => apply(moved(asItems, from, to).map((x) => x.id)));

  /** Ce qu'une ligne du tableau reçoit pour accepter qu'on la survole. */
  const rowProps = (id: string) => ({
    className: drag.id === id ? 'q-dragging' : undefined,
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      drag.over(id);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      drag.stop();
    },
  });

  const grip = (id: string, label: string) => {
    const at = ids.indexOf(id);
    return (
      <Grip
        id={id}
        drag={drag}
        label={label || 'question'}
        onUp={at > 0 ? () => apply(nudged(asItems, id, -1).map((x) => x.id)) : null}
        onDown={at < ids.length - 1 ? () => apply(nudged(asItems, id, 1).map((x) => x.id)) : null}
      />
    );
  };

  return { slots, rowProps, grip };
}

/**
 * Sur le formulaire rempli : deux questions de base qui vont ensemble (prénom
 * et nom, email et téléphone) partagent une ligne quand elles se suivent.
 */
export function inPairs<S extends { id: string; core?: string }>(slots: readonly S[], pairs: readonly (readonly [string, string])[]): S[][] {
  const out: S[][] = [];
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i]!;
    const b = slots[i + 1];
    if (a.core && b?.core && pairs.some(([x, y]) => x === a.core && y === b.core)) {
      out.push([a, b]);
      i++;
    } else out.push([a]);
  }
  return out;
}
