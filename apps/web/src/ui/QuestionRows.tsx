/**
 * Les questions d'un formulaire en tableau (experts, recrutement), qu'on
 * réordonne en les glissant — celles de base et celles ajoutées mêlées.
 *
 * L'ordre est gardé dans `order` ; `fields` est rangé dans le même ordre, pour
 * que ce qui lit les questions ajoutées seules (réponses, conditions) suive.
 */
import { FIELD_TYPE_LABEL, GROUP_CHILD_TYPES, orderedQuestions, type FieldType, type FormField } from '@ceed/shared';
import { useState, type ReactNode } from 'react';
import { TagField } from './Field';
import { Icon } from './Icon';
import { ShowIfSetting } from './ShowIfSetting';
import { TemplateSetting } from './TemplateSetting';
import { GroupSetting, groupEnd, groupStart } from './GroupSetting';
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

  /** Ce qu'une ligne du tableau reçoit pour que le glisser la reconnaisse. */
  const rowProps = (id: string) => ({ ...drag.row(id), className: undefined as string | undefined });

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

/**
 * Une question ajoutée, dans un formulaire en tableau : sa ligne (libellé,
 * type, obligatoire), puis, dessous, ce qui la précise — ses choix, et sa
 * condition (« Show only if ») quand on en pose une.
 */
export function AddedFieldRows({
  field: f,
  all,
  types,
  row,
  grip,
  onChange,
  onRemove,
}: {
  field: FormField;
  /** Les questions ajoutées, dans l'ordre du formulaire : une condition regarde l'une d'elles, placée avant. */
  all: FormField[];
  types: readonly FieldType[];
  row: Record<string, unknown>;
  grip: ReactNode;
  onChange: (partial: Partial<FormField>) => void;
  onRemove: () => void;
}) {
  const [ruling, setRuling] = useState(false);
  const choices = f.type === 'select' || f.type === 'multiselect';
  const ruled = ruling || Boolean(f.showIf);
  const { className: _ignored, ...attrs } = row as { className?: string };
  void _ignored;
  return (
    <>
      <tr {...attrs} className="xp-core-has-choices">
        <td>
          <div className="q-cell">
            {grip}
            <input className="input" value={f.label} placeholder="Your question" onChange={(e) => onChange({ label: e.target.value })} aria-label="Question" autoFocus={!f.label} />
          </div>
        </td>
        <td>
          <select
            className="input"
            value={f.type}
            onChange={(e) => {
              const type = e.target.value as FieldType;
              onChange({
                type,
                options: type === 'select' || type === 'multiselect' ? (f.options.length ? f.options : ['Choice 1']) : [],
                ...(type === 'file' ? {} : { template: undefined, templateFormatOnly: undefined }),
                ...(type === 'group' ? groupStart(f) : groupEnd),
              });
            }}
            aria-label="Answer type"
          >
            {types.map((t) => (
              <option key={t} value={t}>
                {FIELD_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </td>
        <td>
          {f.showIf ? (
            <span className="badge info" title="Asked only when its condition holds">
              If…
            </span>
          ) : (
            <input type="checkbox" checked disabled aria-label="Asked" />
          )}
        </td>
        <td>
          <input type="checkbox" checked={f.required} onChange={(e) => onChange({ required: e.target.checked })} aria-label="Required" />
        </td>
        <td>
          <div className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
            <button
              className={ruled ? 'btn ghost icon sm on' : 'btn ghost icon sm'}
              title={ruled ? 'Condition' : 'Ask it only if… (a condition)'}
              aria-label="Condition"
              onClick={() => {
                if (ruled) {
                  setRuling(false);
                  onChange({ showIf: undefined });
                } else setRuling(true);
              }}
            >
              <Icon name="filter" size={13} />
            </button>
            <button className="btn ghost icon sm" aria-label="Remove question" onClick={onRemove}>
              <Icon name="trash" size={13} />
            </button>
          </div>
        </td>
      </tr>
      {/* Dessous, ce qui la précise : son aide, ses choix, son modèle, sa condition. */}
      <tr {...attrs} className="xp-core-choices">
        <td colSpan={5}>
          <div className="stack" style={{ gap: 8 }}>
            <input
              className="input"
              value={f.help}
              placeholder={f.type === 'consent' ? 'Help text, optional — a link to the full policy, for instance' : 'Help text, optional — shown under the question'}
              aria-label="Help text"
              onChange={(e) => onChange({ help: e.target.value })}
            />
            {choices && <TagField label="Choices" values={f.options} onChange={(options) => onChange({ options })} placeholder="Type a choice and press Enter" />}
            {f.type === 'file' && <TemplateSetting field={f} onChange={onChange} />}
            {f.type === 'group' && <GroupSetting field={f} types={GROUP_CHILD_TYPES.filter((t) => types.includes(t))} onChange={onChange} />}
            {ruled && <ShowIfSetting field={f} all={all} onChange={(p) => onChange({ showIf: p.showIf })} />}
          </div>
        </td>
      </tr>
    </>
  );
}
