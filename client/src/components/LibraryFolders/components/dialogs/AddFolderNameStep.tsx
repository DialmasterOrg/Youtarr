import React, { useId } from 'react';
import { Film, Tv } from '../../../../lib/icons';
import { Button } from '../../../ui';
import { cn } from '../../../../lib/cn';
import type { LibraryLayout } from '../../../../types/tvShows';
import { folderKey } from '../../../../utils/libraryLayouts';
import { useLibraryPage } from '../../LibraryFoldersContext';
import { joinServerPath, serverLibraryType } from '../../../shared/LibraryCheck/libraryTypes';
import type { MainFolderUse } from '../../hooks/useCreateLibraryFolder';
import { countOf } from '../../folderText';

const MAX_NAME_LENGTH = 100;
const VALID_NAME = /^[a-zA-Z0-9 _-]+$/;
const IDEAS = ['Comedy', 'News', 'Podcasts', 'Science'];
const GENERIC_LIBRARY = { videos: 'Plex Other Videos, Jellyfin or Emby Movies', tv: 'Plex TV Shows, Jellyfin Shows, Emby TV shows' };
const MAX_LISTED_FOLDERS = 5;

/** The server's rules (subfolderValidation) in the dialog's words. */
export function folderNameError(raw: string, existingNames: string[]): string | null {
  const name = raw.trim();
  if (!name) return null;
  if (name.startsWith('_')) return 'Leave out the underscores: Youtarr adds __ for you.';
  if (!VALID_NAME.test(name)) return 'Use letters, numbers, spaces, hyphens and underscores only.';
  if (name.length > MAX_NAME_LENGTH) return 'Use 100 characters or fewer.';
  if (name.toLowerCase() === 'playlists') return '"playlists" is reserved for Youtarr\'s playlist files.';
  if (existingNames.some((existing) => folderKey(existing) === folderKey(name))) return `There is already a folder named __${name}.`;
  return null;
}

/** "In use by: 3 channels, the default folder, 2 folders in the downloads folder (A, B)." */
export function mainFolderUseLine(use: MainFolderUse): string {
  const parts: string[] = [];
  if (use.channels > 0) parts.push(countOf(use.channels, 'channel', 'channels'));
  if (use.playlists > 0) parts.push(countOf(use.playlists, 'playlist', 'playlists'));
  if (use.isDefault) parts.push('the default folder');
  if (use.folders.length > 0) {
    const names = use.folders.slice(0, MAX_LISTED_FOLDERS).join(', ');
    parts.push(`${countOf(use.folders.length, 'folder', 'folders')} in the downloads folder (${names})`);
  }
  return `In use by: ${parts.join(', ')}.`;
}

const CARDS = {
  videos: {
    title: 'Videos', Icon: Film, description: 'Each video is a movie in its channel\'s folder.',
    tree: (name: string) => [`__${name}/`, '`-- Channel Name/', '    `-- Channel - Title - id/', '        `-- Channel - Title [id].mp4'],
  },
  tv: {
    title: 'TV shows', Icon: Tv, description: 'Each channel a show, each upload year a season. For series you watch in order.',
    tree: (name: string) => [`__${name}/`, '`-- Channel Name/', '    `-- Season 2026/', '        `-- S2026E09281530 - Title [id].mp4'],
  },
} as const;

export interface AddFolderNameStepProps {
  name: string;
  layout: LibraryLayout;
  /** A rule or a server refusal, shown under the field */
  error: string | null;
  /** What uses the main folder, when the server refused a TV shows folder for it */
  mainFolder?: MainFolderUse | null;
  /** Review moving the main folder's videos out, offered with that refusal */
  onReviewMove?: () => void;
  onNameChange: (name: string) => void;
  onLayoutChange: (layout: LibraryLayout) => void;
  /** The name field, which the step focuses when it opens */
  inputRef?: React.Ref<HTMLInputElement>;
  /** The Review the move button, while it is shown */
  reviewMoveRef?: React.Ref<HTMLButtonElement>;
}

export function AddFolderNameStep({
  name, layout, error, mainFolder = null, onReviewMove, onNameChange, onLayoutChange, inputRef, reviewMoveRef,
}: AddFolderNameStepProps) {
  const page = useLibraryPage();
  const inputId = useId();
  const helpId = useId();
  const groupName = useId();
  const shown = name.trim() || 'Name';
  const base = page.config.youtubeOutputDirectory || '';
  const path = base ? joinServerPath(base, shown) : `__${shown}`;
  const ideas = IDEAS.filter((idea) => !page.folders.some((folder) => folderKey(folder.name) === folderKey(idea)));
  const libraryLine = (target: LibraryLayout) => (page.servers.length > 0
    ? page.servers.map((server) => serverLibraryType(server.serverType, target)).join(', ')
    : GENERIC_LIBRARY[target]);
  const help = layout === 'tv' ? `Youtarr creates ${path} now.` : `Youtarr creates ${path} with the first download into it.`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-[18px]">
      <div>
        <label htmlFor={inputId} className="text-[13px] font-semibold">Folder name</label>
        <div className={cn('mt-1 flex items-center rounded-ui border', error ? 'border-destructive' : 'border-border', page.phone ? 'h-11' : 'h-[38px]')}>
          <span aria-hidden="true" className="pl-2.5 font-mono text-muted-foreground">__</span>
          <input ref={inputRef} id={inputId} autoFocus value={name} onChange={(event) => onNameChange(event.target.value)}
            placeholder={layout === 'tv' ? 'Science Shows' : 'Cooking'} aria-invalid={error ? 'true' : undefined} aria-describedby={helpId}
            className={cn('h-full min-w-0 flex-1 bg-transparent px-1 outline-none', page.phone && 'text-base')} />
        </div>
        <div id={helpId} className={cn('mt-1 text-xs', error ? 'text-destructive' : 'text-muted-foreground')}>
          {error ? (
            <div role="alert">
              <p>{error}</p>
              {mainFolder && <p>{mainFolderUseLine(mainFolder)}</p>}
            </div>
          ) : <p>{help}</p>}
        </div>
        {error && mainFolder && onReviewMove && (
          <Button ref={reviewMoveRef} variant="outlined" size="sm" onClick={onReviewMove} className={cn('mt-1.5', page.phone && 'min-h-[44px] w-full')}>
            Review the move
          </Button>
        )}
        {ideas.length > 0 && (
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Ideas:
            {ideas.map((idea) => (
              <button key={idea} type="button" onClick={() => onNameChange(idea)}
                className={cn('rounded-ui border border-border px-2 text-foreground', page.phone ? 'min-h-[44px]' : 'h-[26px]')}>
                {idea}
              </button>
            ))}
          </p>
        )}
      </div>
      <fieldset>
        <legend className="text-[13px] font-semibold">Type</legend>
        <div className={cn('mt-1.5 grid gap-3', page.phone ? 'grid-cols-1' : 'grid-cols-2')}>
          {(['videos', 'tv'] as const).map((value) => {
            const card = CARDS[value];
            const selected = layout === value;
            return (
              <label key={value} className={cn('flex cursor-pointer flex-col gap-1.5 rounded-ui border p-3', selected ? 'border-primary bg-primary/5' : 'border-border')}>
                <span className="flex items-center gap-2">
                  <input type="radio" name={groupName} value={value} checked={selected} onChange={() => onLayoutChange(value)} className="h-4 w-4 accent-[hsl(var(--primary-raw))]" />
                  <card.Icon size={16} aria-hidden="true" />
                  <span className="font-display text-[15px] font-semibold">{card.title}</span>
                </span>
                <span className="text-[12.5px] text-muted-foreground">{card.description}</span>
                {!page.phone && (
                  <span aria-hidden="true" className="whitespace-pre font-mono text-[10.5px] leading-4 text-muted-foreground">
                    {card.tree(shown).join('\n')}
                  </span>
                )}
                <span className="border-t border-border pt-1.5 text-xs text-muted-foreground">Library: {libraryLine(value)}</span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-[12.5px] text-muted-foreground">A folder&apos;s type cannot be changed later.</p>
      </fieldset>
    </div>
  );
}
