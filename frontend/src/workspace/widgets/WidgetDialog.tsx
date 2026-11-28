import { useEffect, useId, useRef, type FormEvent, type PointerEvent, type MouseEvent, type ReactNode } from 'react';
import { CloseIcon, uiText } from '../../ui/index.ts';

export function WidgetDialog({ className, title, children, canSave, onClose, onSave }: {
  className?: string; title: string; children: ReactNode; canSave: boolean; onClose: () => void; onSave: () => void;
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
    if (canSave) onSave();
  }

  function isBackdrop(event: PointerEvent<HTMLDialogElement> | MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX >= bounds.right
      || event.clientY < bounds.top || event.clientY >= bounds.bottom;
  }

  return <dialog ref={ref} className={`board-form-dialog workspace-widget-dialog${className ? ` ${className}` : ''}`} aria-labelledby={heading}
    onPointerDown={event => { pointerStartedOutside.current = isBackdrop(event); }}
    onClick={event => {
      if (pointerStartedOutside.current && isBackdrop(event)) onClose();
      pointerStartedOutside.current = false;
    }}
    onCancel={event => {
    event.preventDefault();
    onClose();
  }}>
    <header className="board-form-dialog__header">
      <h2 id={heading}>{title}</h2>
      <button type="button" className="workspace-widget-dialog__close" aria-label="Закрыть окно" onClick={onClose}><CloseIcon /></button>
    </header>
    <form onSubmit={submit}>
      {children}
      <div className="board-form-dialog__actions">
        <button type="button" onClick={onClose}>{uiText.actions.cancel}</button>
        <button type="submit" disabled={!canSave}>{uiText.actions.save}</button>
      </div>
    </form>
  </dialog>;
}
