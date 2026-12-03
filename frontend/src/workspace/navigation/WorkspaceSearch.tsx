import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { SidebarIcon, type SidebarIconName } from './icons.tsx';
import { matchWorkspaceNavigation } from './sidebarSettings.ts';

export type NavigationSuggestion = {
  key: string;
  label: string;
  kind: string;
  icon: SidebarIconName;
  open: () => void;
};

function SearchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
}

export function WorkspaceSearch({ query, onQuery, onSubmit, entries }: {
  query: string;
  onQuery: (query: string) => void;
  onSubmit: (query: string) => void;
  entries: NavigationSuggestion[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const term = query.trim();
  const suggestions = term ? [
    ...matchWorkspaceNavigation(entries, term),
    { key: 'search', label: `Искать «${term}» по всем доскам`, open: () => onSubmit(term) },
  ] : [];
  const expanded = open && suggestions.length > 0;
  const active = expanded && activeIndex >= 0 ? suggestions[activeIndex] : undefined;
  const activeId = active ? listId + '-' + activeIndex : undefined;

  useEffect(() => {
    function openSearch(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || document.querySelector('dialog:modal, [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')) return;
      const chord = (event.metaKey || event.ctrlKey) && (event.code === 'KeyK' || event.key.toLowerCase() === 'k');
      const typing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]');
      const slash = !event.metaKey && !event.ctrlKey && event.key === '/' && !typing;
      if (!chord && !slash) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
      setOpen(true);
    }
    window.addEventListener('keydown', openSearch);
    return () => window.removeEventListener('keydown', openSearch);
  }, []);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function select(suggestion: (typeof suggestions)[number]) {
    setOpen(false);
    setActiveIndex(-1);
    input.current?.blur();
    suggestion.open();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActiveIndex(-1);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const start = expanded && active ? activeIndex : step === 1 ? -1 : 0;
      setActiveIndex((start + step + suggestions.length) % suggestions.length);
    } else if (event.key === 'Enter' && term) {
      event.preventDefault();
      select((expanded ? active ?? suggestions[0] : undefined) ?? suggestions[suggestions.length - 1]);
    }
  }

  return <div onBlur={event => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    setOpen(false);
    setActiveIndex(-1);
  }}>
    <label className="workspace-search">
      <SearchIcon />
      <input ref={input} type="search" role="combobox" placeholder="Поиск по всем доскам" aria-label="Поиск по доскам и разделам"
        aria-keyshortcuts="Control+K Meta+K /" aria-autocomplete="list" aria-expanded={expanded} aria-controls={listId}
        aria-activedescendant={activeId} enterKeyHint="search" autoComplete="off" value={query} onKeyDown={onKeyDown}
        onFocus={() => setOpen(true)} onChange={event => {
          setActiveIndex(-1);
          setOpen(true);
          onQuery(event.target.value);
        }} />
    </label>
    <ul id={listId} className="workspace-search-suggestions" role="listbox" aria-label="Быстрые переходы" hidden={!expanded}>
      {suggestions.map((suggestion, index) => <li key={suggestion.key} id={listId + '-' + index} role="option"
        aria-selected={index === activeIndex} className="workspace-navigation__row"
        onMouseDown={event => event.preventDefault()} onClick={() => select(suggestion)}>
        {'icon' in suggestion ? <SidebarIcon name={suggestion.icon} />
          : <span className="workspace-navigation__icon"><SearchIcon /></span>}
        <span className="workspace-navigation__row-label">{suggestion.label}</span>
        {'kind' in suggestion && <small>{suggestion.kind}</small>}
      </li>)}
    </ul>
  </div>;
}
