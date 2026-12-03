import { useEffect, useState } from 'react';
import { WidgetDialog } from '../widgets/WidgetDialog.tsx';
import { CloseIcon } from '../../ui/index.ts';
import type { PersonalSpace, SpaceDeletionMode, UndoSpace } from '../types.ts';

const deadlineFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

export function SpaceDeletionDialog({ space, onClose, onDelete }: {
  space: PersonalSpace;
  onClose: () => void;
  onDelete: (mode: SpaceDeletionMode, password: string) => Promise<void>;
}) {
  const [step, setStep] = useState<'warning' | 'method' | 'password'>('warning');
  const [mode, setMode] = useState<SpaceDeletionMode>('delayed');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (step === 'warning') { setStep('method'); return; }
    if (step === 'method') { setStep('password'); return; }
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      await onDelete(mode, password);
    } catch (reason) {
      setError((reason as Error).message);
    } finally { setBusy(false); }
  }

  return <WidgetDialog key={step} className="workspace-space-deletion is-confirming"
    title={step === 'warning' ? 'Удалить пространство?' : step === 'method' ? 'Способ удаления' : 'Подтверждение паролем'}
    canSave={step !== 'password' || Boolean(password)} busy={busy} onClose={onClose} onSave={() => void submit()}
    saveLabel={step === 'warning' ? 'Продолжить' : step === 'method' ? 'Далее' : 'Подтвердить удаление'}>
    {step === 'warning' && <div className="workspace-space-deletion__warning">
      <p>Вместе с пространством «{space.name}» будут удалены его доски, списки, задачи, заметки, вложения, флаги и содержимое корзины.</p>
      <p>Вместо удаления пространство можно архивировать: его содержимое сохранится и будет доступно для просмотра.</p>
    </div>}
    {step === 'method' && <fieldset className="board-form-dialog__types" aria-label="Способы удаления">
      <label className="board-form-dialog__type workspace-space-deletion__recommended">
        <input type="radio" name="space-deletion" checked={mode === 'delayed'} onChange={() => setMode('delayed')} />
        <span>
          <span className="workspace-space-deletion__option-title">
            <strong>Отложенное удаление</strong><span className="workspace-space-deletion__badge">Рекомендовано</span>
          </span>
          <small>Можно отменить в течение 24 часов.</small>
        </span>
      </label>
      <label className="board-form-dialog__type">
        <input type="radio" name="space-deletion" checked={mode === 'immediate'} onChange={() => setMode('immediate')} />
        <span><strong>Форсированное удаление</strong><small>Пространство сразу исчезнет.</small></span>
      </label>
    </fieldset>}
    {step === 'password' && <>
      <label className="board-form-dialog__field">
        <span>Пароль аккаунта</span>
        <input type="password" autoFocus autoComplete="current-password" maxLength={128} value={password}
          onChange={event => { setPassword(event.target.value); setError(''); }} required />
      </label>
      {error && <p className="board-form-dialog__error" role="alert">{error}</p>}
    </>}
  </WidgetDialog>;
}

export function PendingSpaceDialog({ space, onClose, onUndo }: {
  space: PersonalSpace;
  onClose: () => void;
  onUndo: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return <WidgetDialog className="workspace-space-deletion" title="Пространство ожидает удаления" canSave busy={busy}
    onClose={onClose} saveLabel="Отменить удаление" onSave={() => {
      setBusy(true);
      setError('');
      void onUndo().catch(reason => setError((reason as Error).message)).finally(() => setBusy(false));
    }}>
    <p>«{space.name}» будет удалено {deadlineFormat.format(new Date(space.delete_at!))}. До этого времени можно отменить удаление.</p>
    {error && <p className="board-form-dialog__error" role="alert">{error}</p>}
  </WidgetDialog>;
}

export function SpaceUndoToast({ space, onUndo, onDismiss }: {
  space: UndoSpace; onUndo: () => Promise<void>; onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(tick);
  }, []);
  const remaining = Math.ceil((Date.parse(space.delete_at) - now) / 1000);
  if (remaining <= 0) return null;
  return <section className="workspace-space-undo" aria-label="Отмена удаления пространства">
    <div className="workspace-space-undo__heading"><strong>«{space.name}» удалено</strong>
      <button type="button" className="workspace-space-undo__close" aria-label="Закрыть уведомление" onClick={onDismiss}><CloseIcon /></button>
    </div>
    <p>{error || `Время для отмены: ${remaining} с`}</p>
    <button className="workspace-space-undo__action" disabled={busy} type="button" onClick={() => {
      setBusy(true);
      setError('');
      void onUndo().catch(reason => setError((reason as Error).message)).finally(() => setBusy(false));
    }}>Отменить удаление</button>
  </section>;
}
