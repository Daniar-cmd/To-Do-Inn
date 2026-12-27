import { useEffect, useId, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { CloseIcon } from '../ui/index.ts';

export function CardSettingsDialog({ title, busy, onClose, children }: {
  title: string; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const pointerStartedOutside = useRef(false);

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  function isBackdrop(event: PointerEvent<HTMLDialogElement> | MouseEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.clientX < bounds.left || event.clientX >= bounds.right
      || event.clientY < bounds.top || event.clientY >= bounds.bottom;
  }

  return <dialog ref={ref} className="board-form-dialog workspace-widget-dialog workspace-card-settings task-list-card" aria-labelledby={heading}
    onPointerDown={event => { pointerStartedOutside.current = isBackdrop(event); }}
    onClick={event => {
      event.stopPropagation();
      if (event.target === event.currentTarget) {
        event.preventDefault();
        if (pointerStartedOutside.current && isBackdrop(event) && !busy) onClose();
      }
      pointerStartedOutside.current = false;
    }}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="board-form-dialog__header">
      <h2 id={heading}>{title}</h2>
      <button type="button" className="workspace-widget-dialog__close" aria-label="Закрыть окно" disabled={busy} onClick={onClose}><CloseIcon /></button>
    </header>
    {children}
  </dialog>;
}
