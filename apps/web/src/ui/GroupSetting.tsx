/**
 * Le réglage d'une question « groupe » : ses questions à elle, et s'il se
 * répète — un fondateur (nom, rôle, LinkedIn), autant de fois qu'il y a de
 * fondateurs.
 *
 * Le même réglage dans les cartes du builder et dans les formulaires en
 * tableau (CV, Experts) : un groupe se construit partout de la même façon.
 */
import { FIELD_TYPE_LABEL, GROUP_CHILD_TYPES, idOf, type FieldType, type FormField } from '@ceed/shared';
import { TagField } from './Field';
import { Icon } from './Icon';

type Child = NonNullable<FormField['fields']>[number];

/** Une question neuve dans un groupe. */
export const newGroupChild = (label = ''): Child => ({
  id: idOf.field(),
  type: 'short_text',
  label,
  help: '',
  required: false,
  options: [],
  showInTable: false,
  pageId: '',
});

/** Ce qu'une question devenue groupe reçoit pour commencer. */
export const groupStart = (field: FormField): Partial<FormField> => ({
  fields: field.fields?.length ? field.fields : [newGroupChild('Name')],
  repeatable: field.repeatable ?? true,
  each: field.each ?? '',
});

/** Ce qu'une question qui cesse d'être un groupe laisse derrière elle. */
export const groupEnd: Partial<FormField> = { fields: undefined, repeatable: undefined, each: undefined };

export function GroupSetting({
  field,
  types = GROUP_CHILD_TYPES,
  onChange,
}: {
  field: FormField;
  /** Les types qu'une question du groupe peut prendre ici (pas de fichier sur un formulaire sans compte). */
  types?: readonly FieldType[];
  onChange: (partial: Partial<FormField>) => void;
}) {
  const children = field.fields ?? [];
  const set = (next: Child[]) => onChange({ fields: next });
  const put = (id: string, partial: Partial<Child>) => set(children.map((c) => (c.id === id ? { ...c, ...partial } : c)));
  const move = (at: number, by: -1 | 1) => {
    const next = [...children];
    const [c] = next.splice(at, 1);
    next.splice(at + by, 0, c!);
    set(next);
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <label className="check">
        <input type="checkbox" checked={Boolean(field.repeatable)} onChange={(e) => onChange({ repeatable: e.target.checked })} />
        <span>Repeatable — they add as many as they need (founders, associés…)</span>
      </label>
      {field.repeatable && (
        <div className="field">
          <label>Each one is called</label>
          <input className="input" value={field.each ?? ''} placeholder="Founder" onChange={(e) => onChange({ each: e.target.value })} />
          <div className="help">Read as “Founder 1”, “Founder 2”.</div>
        </div>
      )}

      <div className="field">
        <label>Questions in the group</label>
        <div className="stack" style={{ gap: 6 }}>
          {children.map((c, at) => (
            <div key={c.id} className="rowcard card-pad stack" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 6 }}>
                <div className="stack" style={{ gap: 0 }}>
                  <button className="btn ghost icon sm" aria-label="Move up" disabled={at === 0} onClick={() => move(at, -1)}>
                    <Icon name="chevronUp" size={12} />
                  </button>
                  <button className="btn ghost icon sm" aria-label="Move down" disabled={at === children.length - 1} onClick={() => move(at, 1)}>
                    <Icon name="chevronDown" size={12} />
                  </button>
                </div>
                <input
                  className="input"
                  style={{ flex: 2 }}
                  value={c.label}
                  placeholder="Question"
                  aria-label="Question"
                  aria-invalid={!c.label.trim()}
                  onChange={(e) => put(c.id, { label: e.target.value })}
                />
                <select
                  className="input"
                  style={{ flex: 1 }}
                  value={c.type}
                  aria-label="Answer type"
                  onChange={(e) => {
                    const type = e.target.value as FieldType;
                    put(c.id, { type, options: type === 'select' || type === 'multiselect' ? (c.options.length ? c.options : ['Choice 1']) : [] });
                  }}
                >
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {FIELD_TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
                <label className="check" style={{ flexShrink: 0 }}>
                  <input type="checkbox" checked={c.required} onChange={(e) => put(c.id, { required: e.target.checked })} />
                  <span>Required</span>
                </label>
                <button className="btn ghost icon sm" aria-label="Remove question" disabled={children.length === 1} onClick={() => set(children.filter((x) => x.id !== c.id))}>
                  <Icon name="trash" size={13} />
                </button>
              </div>
              {(c.type === 'select' || c.type === 'multiselect') && (
                <TagField label="Choices" values={c.options} onChange={(options) => put(c.id, { options })} placeholder="Type a choice and press Enter" />
              )}
            </div>
          ))}
        </div>
        {children.some((c) => !c.label.trim()) && <div className="err">Every question of the group needs a label.</div>}
        <button className="btn sm" style={{ alignSelf: 'flex-start', marginTop: 6 }} onClick={() => set([...children, newGroupChild()])}>
          <Icon name="plus" size={13} /> Add a question to the group
        </button>
      </div>
    </div>
  );
}
