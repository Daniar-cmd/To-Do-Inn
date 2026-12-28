import { useId, useRef, useState, type CSSProperties } from 'react';
import { CloseIcon, PlusIcon } from '../../ui/index.ts';
import { WidgetDialog } from '../widgets/WidgetDialog.tsx';
import { accentInk, defaultSpaceAccent, spaceAccentForTheme, spacePalette } from './personalSpaces.ts';
import type { PersonalSpace } from '../types.ts';
import { defaultSpaceIcon, SpaceIcon, spaceIcons } from './SpaceIcon.tsx';
import { SidebarIcon } from './icons.tsx';

export type SpaceDraft = {
  name: string;
  description: string;
  icon: string;
  icon_svg?: string;
  accent: string;
};

const defaultDraft: SpaceDraft = { name: '', description: '', icon: defaultSpaceIcon, accent: defaultSpaceAccent };
const svgMaxBytes = 4096;
const validHex = /^#[0-9a-f]{6}$/i;

export function CreateSpaceDialog({ space, theme = 'light', onCreate, onClose, onDelete, onArchive, canDelete }: {
  space?: PersonalSpace;
  theme?: string;
  onCreate: (space: SpaceDraft) => Promise<void>;
  onClose: () => void;
  onDelete?: () => void;
  onArchive?: () => void;
  canDelete?: boolean;
}) {
  const id = useId();
  const global = space?.icon === 'globe';
  const savedAccent = space?.accent ?? defaultSpaceAccent;
  const isCustomAccent = savedAccent !== 'monochrome' && !spacePalette.some(color => color.value === savedAccent);
  const [draft, setDraft] = useState<SpaceDraft>(() => space ? {
    name: space.name, description: space.description, icon: space.icon, icon_svg: space.icon_svg ?? undefined,
    accent: isCustomAccent ? 'custom' : savedAccent,
  } : defaultDraft);
  const [customColor, setCustomColor] = useState<string | null>(isCustomAccent ? savedAccent : null);
  const [hex, setHex] = useState(isCustomAccent ? savedAccent : defaultSpaceAccent);
  const [fileName, setFileName] = useState(space?.icon_svg ? 'Своя SVG-иконка' : '');
  const [error, setError] = useState('');
  const [nameError, setNameError] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const uploadVersion = useRef(0);
  const previousIcon = useRef(space && space.icon !== 'custom' ? space.icon : defaultDraft.icon);
  const rgb = customColor ?? defaultSpaceAccent;
  const accent = draft.accent === 'custom' ? rgb : draft.accent;
  const monochrome = accent === 'monochrome';
  const displayAccent = spaceAccentForTheme(accent, theme);
  const ink = monochrome ? undefined : accentInk(displayAccent);
  const style = {
    '--draft-space-color': monochrome ? undefined : displayAccent,
    '--draft-space-ink': ink,
    '--draft-space-shade': monochrome ? undefined : ink === '#ffffff' ? '#000000' : '#ffffff',
    '--custom-space-color': rgb,
  } as CSSProperties;
  const canSave = draft.accent !== 'custom' || validHex.test(hex);

  const iconOptions = space && space.icon !== 'custom' && !spaceIcons.some(icon => icon.id === space.icon)
    ? [...spaceIcons, { id: space.icon, label: 'Текущая иконка' }] : spaceIcons;

  function selectIcon(icon: string) {
    ++uploadVersion.current;
    previousIcon.current = icon;
    setDraft(current => ({ ...current, icon, icon_svg: undefined }));
    setFileName('');
    setError('');
  }

  function selectAccent(next: string) {
    setDraft(current => ({ ...current, accent: next }));
  }

  function changeCustomColor(value: string) {
    setHex(value);
    if (validHex.test(value)) setCustomColor(value.toLowerCase());
  }

  async function pickSvg(file?: File) {
    if (!file) return;
    const version = ++uploadVersion.current;
    if (!/\.svg$/i.test(file.name) || file.size === 0 || file.size > svgMaxBytes) {
      setError('Выберите файл .svg размером до 4 КБ.');
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (version !== uploadVersion.current) return;
      const encoded = btoa(String.fromCharCode(...bytes));
      setDraft(current => ({ ...current, icon: 'custom', icon_svg: encoded }));
      setFileName(file.name);
      setError('');
    } catch {
      if (version === uploadVersion.current) setError('Не удалось прочитать файл.');
    }
  }

  function reportMissingName() {
    setNameError(true);
    nameInput.current?.focus();
  }

  async function save() {
    if (saving) return;
    if (!draft.name.trim()) {
      reportMissingName();
      return;
    }
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      await onCreate({ ...draft, name: draft.name.trim(), description: draft.description.trim(),
        accent });
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return <WidgetDialog className={`workspace-space-dialog${monochrome ? ' is-monochrome' : ''}`}
    style={style} title={global ? 'Глобал' : space ? 'Настройки пространства' : 'Новое пространство'} canSave={!draft.name.trim() || canSave}
    saveLabel={space ? 'Сохранить' : 'Создать пространство'} busy={saving} onSave={() => void save()} onClose={onClose}
    leadingAction={onDelete && <span className="workspace-space-dialog__lifecycle-actions">
      <button className="workspace-space-dialog__lifecycle workspace-space-dialog__lifecycle--delete" type="button"
        aria-label="Удалить пространство" disabled={saving || !canDelete} onClick={onDelete}><SidebarIcon name="trash" /></button>
      <button className="workspace-space-dialog__lifecycle workspace-space-dialog__lifecycle--archive" type="button"
        aria-label="Архивировать пространство" disabled={saving || !canDelete || !onArchive} onClick={onArchive}><SidebarIcon name="archive" /></button>
    </span>}>
    {!global && <>
    <label className="board-form-dialog__field">
      <span>Название <b aria-hidden="true">*</b></span>
      <input ref={nameInput} autoFocus required maxLength={60} value={draft.name}
        aria-invalid={nameError || undefined} aria-describedby={nameError ? id + '-name-error' : undefined}
        onInvalid={event => { event.preventDefault(); reportMissingName(); }}
        onChange={event => {
          const value = event.target.value;
          setDraft(current => ({ ...current, name: value }));
          if (value.trim()) setNameError(false);
        }} />
      {nameError && <span className="workspace-space-dialog__name-error" id={id + '-name-error'} role="alert">Введите название пространства.</span>}
    </label>
    <label className="board-form-dialog__field">
      <span>Описание <small>необязательно</small></span>
      <textarea className="workspace-space-dialog__description" maxLength={240} value={draft.description}
        onChange={event => setDraft({ ...draft, description: event.target.value })} />
    </label>
    <fieldset className="workspace-space-dialog__choices" disabled={saving}>
      <legend>Иконка</legend>
      <div className="workspace-space-dialog__icons">
        {iconOptions.map(icon => <label key={icon.id} title={icon.label}>
          <input type="radio" name={id + '-icon'} aria-label={icon.label} checked={draft.icon === icon.id}
            onChange={() => selectIcon(icon.id)} />
          <SpaceIcon icon={icon.id} />
        </label>)}
      </div>
      <div className={`workspace-space-dialog__upload${fileName ? ' is-selected' : ''}`}>
        <label className="workspace-space-dialog__upload-choice">
          <span className="workspace-space-dialog__upload-icon">
            {fileName ? <SpaceIcon icon="custom" svg={draft.icon_svg} /> : <PlusIcon />}
          </span>
          <span className="workspace-space-dialog__upload-copy">
            <strong>{fileName || 'Загрузить SVG'}</strong>
            <small>{fileName ? 'Заменить файл' : 'Статичный SVG до 4 КБ'}</small>
          </span>
          <input type="file" accept=".svg,image/svg+xml" aria-label={fileName ? 'Заменить SVG' : 'Загрузить SVG'}
            onChange={event => {
              void pickSvg(event.target.files?.[0]);
              event.target.value = '';
            }} />
        </label>
        {fileName && <button className="list-option-button workspace-space-dialog__upload-remove" type="button"
          aria-label="Убрать SVG" onClick={() => selectIcon(previousIcon.current)}><CloseIcon /></button>}
      </div>
    </fieldset>
    </>}
    <fieldset className="workspace-space-dialog__choices" disabled={saving}>
      <legend>Акцентный цвет</legend>
      <div className="workspace-space-dialog__colors">
        {spacePalette.map(color => <label key={color.value} title={color.label}>
          <input type="radio" name={id + '-accent'} aria-label={color.label} checked={draft.accent === color.value}
            onChange={() => selectAccent(color.value)} />
          <span style={{ backgroundColor: spaceAccentForTheme(color.value, theme) }} />
        </label>)}
      </div>
      <div className="workspace-space-dialog__modes">
        <label className="workspace-space-dialog__mode">
          <input type="radio" name={id + '-accent'} aria-label="Monochrome" aria-describedby={id + '-mono-help'} checked={monochrome} onChange={() => selectAccent('monochrome')} />
          <span className="workspace-space-dialog__mode-swatch is-mono" aria-hidden="true" />
          <span>Monochrome<small id={id + '-mono-help'}>Чёрно-белый акцент</small></span>
        </label>
        {!global && <label className="workspace-space-dialog__mode">
          <input type="radio" name={id + '-accent'} checked={draft.accent === 'custom'} onChange={() => selectAccent('custom')} />
          <span className={`workspace-space-dialog__mode-swatch ${customColor ? 'is-custom' : 'is-rgb'}`} aria-hidden="true" />
          <span>Мой цвет</span>
        </label>}
      </div>
      {!global && draft.accent === 'custom' && <div className="workspace-space-dialog__color-field">
        <label className="workspace-space-dialog__picker">
          <span style={{ backgroundColor: rgb }} />
          <input type="color" aria-label="Открыть палитру RGB" value={rgb} onChange={event => changeCustomColor(event.target.value)} />
        </label>
        <label className="workspace-space-dialog__hex">
          <input aria-label="Код цвета" value={hex} maxLength={7} spellCheck={false} autoComplete="off"
            aria-invalid={!validHex.test(hex)} onChange={event => changeCustomColor(event.target.value)} />
        </label>
      </div>}
    </fieldset>
    {error && <p className="board-form-dialog__error" role="alert">{error}</p>}
    {onDelete && !canDelete && <small className="workspace-space-dialog__delete-note">Нельзя удалить единственное личное пространство.</small>}
  </WidgetDialog>;
}
