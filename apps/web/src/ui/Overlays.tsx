import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

type Toast = { id: number; text: string; bad?: boolean };
const ToastContext = createContext<(text: string, bad?: boolean) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const push = useCallback((text: string, bad?: boolean) => {
    const id = nextId.current++;
    setToasts((list) => [...list, { id, text, bad }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 3200);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={t.bad ? 'toast bad' : 'toast'}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/* ------------------------------------------------------------------ */
/* Escape handling, shared by modal and drawer                         */
/* ------------------------------------------------------------------ */

/*
 * Une pile : Échap ne ferme que ce qui est au-dessus — la question « enregistrer ? »
 * et non le panneau dessous, une fenêtre ouverte depuis un panneau et non les deux.
 */
const escapeStack: { current: () => void }[] = [];
let escapeListening = false;
function onEscapeKey(e: KeyboardEvent) {
  if (e.key === 'Escape') escapeStack[escapeStack.length - 1]?.current();
}

function useEscape(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    const entry = { current: () => ref.current() };
    escapeStack.push(entry);
    if (!escapeListening) {
      document.addEventListener('keydown', onEscapeKey);
      escapeListening = true;
    }
    return () => {
      const at = escapeStack.indexOf(entry);
      if (at !== -1) escapeStack.splice(at, 1);
    };
  }, []);
}

/* ------------------------------------------------------------------ */
/* Unsaved changes                                                     */
/* ------------------------------------------------------------------ */

/**
 * Fermer un panneau ou une fenêtre où l'on a écrit sans enregistrer demande
 * d'abord : enregistrer, abandonner, ou continuer.
 *
 * Ce qu'on a changé, le panneau le sait de deux façons :
 * - `dirty`, quand l'écran tient lui-même le compte (une brique, un
 *   formulaire) — c'est alors lui qui fait foi ;
 * - sinon, dès qu'on tape ou coche quelque chose dedans, pourvu qu'il ait un
 *   bouton principal pour enregistrer. Un champ de recherche n'y compte pas, ni
 *   ce qui est dans un `[data-no-dirty]` (ce qui s'enregistre aussitôt).
 *
 * « Enregistrer » appelle `onSave` s'il est donné — et ferme s'il réussit —,
 * sinon appuie sur le bouton principal du pied, comme on l'aurait fait.
 * Les boutons « Close » et « Cancel » du pied passent par la même question.
 */
type SaveFn = () => Promise<boolean | void> | boolean | void;
/** false : la question ne propose pas d'enregistrer — le bouton principal agit (envoie, publie), il n'enregistre pas. */
type SaveProp = SaveFn | false;

const FOOT = '.modal-foot, .drawer-foot';

function useUnsavedGuard(onClose: () => void, dirty: boolean | undefined, onSave: SaveProp | undefined, enabled: boolean) {
  const root = useRef<HTMLElement | null>(null);
  const [touched, setTouched] = useState(false);
  const [asking, setAsking] = useState<{ saveLabel: string | null } | null>(null);

  const primary = () => {
    const buttons = root.current?.querySelectorAll<HTMLButtonElement>(`${FOOT.split(', ').map((f) => `${f} .btn.primary`).join(', ')}`);
    const last = buttons?.[buttons.length - 1];
    /* Un bouton principal qui ne fait que fermer (« Done ») n'enregistre rien. */
    if (!last || last.disabled || /^(done|ok|close|got it)$/i.test(last.textContent?.trim() ?? '')) return null;
    return last;
  };
  const isDirty = () => {
    if (!enabled) return false;
    if (dirty !== undefined) return dirty;
    return touched && (onSave === false || !!primary());
  };
  const request = () => {
    if (!isDirty()) return onClose();
    if (onSave === false) return setAsking({ saveLabel: null });
    const label = (onSave ? '' : primary()?.textContent?.trim()) || 'Save';
    setAsking({ saveLabel: /…$/.test(label) ? 'Save' : label });
  };

  const mark = (e: { target: EventTarget }) => {
    const el = e.target as HTMLElement;
    if (!(el instanceof HTMLElement)) return;
    if (el.closest('[data-no-dirty]') || (el instanceof HTMLInputElement && el.type === 'search')) return;
    if (el.closest(FOOT)) return;
    setTouched(true);
  };
  /* « Close » et « Cancel » du pied : la même question que la croix. */
  const footClick = (e: React.MouseEvent) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn || !btn.closest(FOOT) || btn.classList.contains('primary') || btn.classList.contains('danger')) return;
    const text = btn.textContent?.trim() ?? '';
    if ((text === 'Close' || text === 'Cancel') && isDirty()) {
      e.preventDefault();
      e.stopPropagation();
      request();
    }
  };

  const bind = {
    ref: (el: HTMLElement | null) => {
      root.current = el;
    },
    onInputCapture: mark,
    onChangeCapture: mark,
    onClickCapture: footClick,
  };

  const save = async () => {
    setAsking(null);
    if (onSave) {
      const ok = await onSave();
      if (ok !== false) onClose();
    } else primary()?.click();
  };

  const dialog = asking && (
    <Modal
      title="Unsaved changes"
      guard={false}
      onClose={() => setAsking(null)}
      footer={
        <>
          <button className="btn ghost" onClick={() => setAsking(null)}>
            Keep editing
          </button>
          <div className="spacer" />
          <button
            className="btn danger"
            onClick={() => {
              setAsking(null);
              onClose();
            }}
          >
            Discard
          </button>
          {asking.saveLabel && (
            <button className="btn primary" onClick={() => void save()} autoFocus>
              {asking.saveLabel}
            </button>
          )}
        </>
      }
    >
      <p style={{ margin: 0 }} className="muted">
        {asking.saveLabel ? 'What you changed here is not saved yet. Save it before closing, or discard it?' : 'What you wrote here will be lost if you close.'}
      </p>
    </Modal>
  );

  return { request, bind, dialog };
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

export function Modal({
  title,
  subtitle,
  onBack,
  onClose,
  children,
  footer,
  wide,
  full,
  dirty,
  onSave,
  guard = true,
}: {
  title: string;
  subtitle?: string;
  /** A step back inside the same window, where there was a step before. */
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  /** Wider still, for the one screen that holds a letter and its editor. */
  full?: boolean;
  /** Ce qui n'est pas enregistré, quand l'écran le sait (voir `useUnsavedGuard`). */
  dirty?: boolean;
  onSave?: SaveProp;
  /** false : jamais de question en fermant. */
  guard?: boolean;
}) {
  const unsaved = useUnsavedGuard(onClose, dirty, onSave, guard);
  useEscape(unsaved.request);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && unsaved.request()}>
      <div
        {...unsaved.bind}
        className={full ? 'modal full' : wide ? 'modal wide' : 'modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="modal-head">
          {onBack && (
            <button className="btn ghost icon sm" onClick={onBack} aria-label="Back" style={{ marginRight: 2 }}>
              <Icon name="chevronLeft" />
            </button>
          )}
          <div style={{ flex: 1 }}>
            <h2>{title}</h2>
            {subtitle && <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{subtitle}</p>}
          </div>
          <button className="btn ghost icon sm" onClick={unsaved.request} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
      {unsaved.dialog}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Drawer                                                              */
/* ------------------------------------------------------------------ */

export function Drawer({
  title,
  subtitle,
  onClose,
  children,
  footer,
  wide,
  headerExtra,
  tabs,
  dirty,
  onSave,
  guard = true,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  headerExtra?: ReactNode;
  /** Sits between the header and the body, so it never scrolls away. */
  tabs?: ReactNode;
  /** Ce qui n'est pas enregistré, quand l'écran le sait (voir `useUnsavedGuard`). */
  dirty?: boolean;
  onSave?: SaveProp;
  /** false : jamais de question en fermant. */
  guard?: boolean;
}) {
  const unsaved = useUnsavedGuard(onClose, dirty, onSave, guard);
  useEscape(unsaved.request);
  return (
    <>
      <div className="drawer-scrim" onMouseDown={unsaved.request} />
      <aside {...unsaved.bind} className={wide ? 'drawer wide' : 'drawer'} role="dialog" aria-modal="true">
        <div className="drawer-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2>{title}</h2>
            {subtitle && <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>{subtitle}</div>}
          </div>
          {headerExtra}
          <button className="btn ghost icon sm" onClick={unsaved.request} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {tabs && <nav className="drawer-tabs">{tabs}</nav>}
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </aside>
      {unsaved.dialog}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm                                                             */
/* ------------------------------------------------------------------ */

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  destructive,
  onConfirm,
  onClose,
}: {
  title: string;
  /** Rich enough to name what a removal will actually take with it. */
  body: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title={title}
      guard={false}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className={destructive ? 'btn danger' : 'btn primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }} className="muted">
        {body}
      </p>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

type Theme = 'system' | 'light' | 'dark';

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('ceed.theme') as Theme) ?? 'system');
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', theme);
    localStorage.setItem('ceed.theme', theme);
  }, [theme]);
  return useMemo(() => [theme, setTheme], [theme]);
}

/**
 * Whether the sidebar is folded down to its icons.
 *
 * Kept per browser rather than per account: it answers "how much room does
 * this screen have", which is a property of where you are sitting and not of
 * who you are. Somebody on a laptop beside a projector folds it and does not
 * want that decision following them home.
 */
export function useSidebar(): [boolean, (v: boolean) => void] {
  const [folded, setFolded] = useState<boolean>(() => localStorage.getItem('ceed.sidebar') === 'folded');
  useEffect(() => {
    localStorage.setItem('ceed.sidebar', folded ? 'folded' : 'open');
  }, [folded]);
  return useMemo(() => [folded, setFolded], [folded]);
}
