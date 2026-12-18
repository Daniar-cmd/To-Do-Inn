import { useState } from 'react';
import { SidebarIcon } from './navigation/icons.tsx';
import { releaseNotes } from './releaseNotes.ts';
import { WidgetDialog } from './widgets/WidgetDialog.tsx';

const releaseDateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });

export function ReleaseNotesDialog({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const release = releaseNotes[index]!;

  return <WidgetDialog className="workspace-release-notes" title="История версий" canSave={false}
    showActions={false} onClose={onClose} onSave={onClose}>
    <div className="workspace-home__calendar-nav workspace-release-notes__nav">
      <button type="button" className="list-option-button workspace-home__previous" aria-label="Более старая версия"
        disabled={index === releaseNotes.length - 1} onClick={() => setIndex(index + 1)}><SidebarIcon name="chevron" /></button>
      <div className="workspace-release-notes__release" aria-live="polite" aria-atomic="true">
        <h3>Версия {release.version}</h3>
        {release.date
          ? <time className="workspace-release-notes__date" dateTime={release.date}>{releaseDateFormat.format(new Date(release.date))}</time>
          : <span className="workspace-release-notes__date">Дата выхода неизвестна</span>}
      </div>
      <button type="button" className="list-option-button workspace-home__next" aria-label="Более новая версия"
        disabled={index === 0} onClick={() => setIndex(index - 1)}><SidebarIcon name="chevron" /></button>
    </div>
    <ul className="workspace-release-notes__changes">
      {release.changes.map(change => <li key={change}>{change}</li>)}
    </ul>
  </WidgetDialog>;
}
