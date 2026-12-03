import { useEffect, useId, useRef, type FormEvent, type PointerEvent, type MouseEvent, type ReactNode, type CSSProperties } from 'react';
import { CloseIcon, uiText } from '../../ui/index.ts';

export function WidgetDialog({ className, style, title, children, canSave, saveLabel = uiText.actions.save, leadingAction, busy = false, showActions = true, onClose, onSave }: {
  className?: string; style?: CSSProperties; title: string; children: ReactNode; canSave: boolean; saveLabel?: string; leadingAction?: ReactNode; busy?: boolean; showActions?: boolean; onClose: () => void; onSave: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const pointerStartedOutside = useRef(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave && !busy) onSave();
  }

  function isBackdrop(event: PointerEvent<HTMLDialogElement> | MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX >= bounds.right
      || event.clientY < bounds.top || event.clientY >= bounds.bottom;
  }

  return <dialog ref={ref} className={`board-form-dialog workspace-widget-dialog${className ? ` ${className}` : ''}`} aria-labelledby={heading} style={style}
    onPointerDown={event => { pointerStartedOutside.current = isBackdrop(event); }}
    onClick={event => {
      if (pointerStartedOutside.current && isBackdrop(event) && !busy) onClose();
      pointerStartedOutside.current = false;
    }}
    onCancel={event => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (!busy) onClose();
    }}>
    <header className="board-form-dialog__header">
      <h2 id={heading}>{title}</h2>
      <button type="button" className="workspace-widget-dialog__close" aria-label="Закрыть окно" disabled={busy} onClick={onClose}><CloseIcon /></button>
    </header>
    <form onSubmit={submit}>
      {children}
      {showActions && <div className="board-form-dialog__actions">
        {leadingAction}
        <button type="button" disabled={busy} onClick={onClose}>{uiText.actions.cancel}</button>
        <button type="submit" disabled={!canSave || busy}>{busy ? uiText.feedback.saving : saveLabel}</button>
      </div>}
    </form>
  </dialog>;
}
