import React from 'react';
import { RefreshCw } from '../../../lib/icons';
import { Button, CircularProgress } from '../../ui';
import type { LibraryFolder } from '../../../types/tvShows';
import { COPY_FAILED_MESSAGE } from '../../../utils/copyText';
import { useLibraryPage } from '../LibraryFoldersContext';
import { SETUP_SERVER_NAMES, ServerPath, SetupServer } from '../../shared/LibraryCheck/libraryTypes';
import { SetupRows } from '../../shared/LibraryCheck/SetupRows';
import { scanHintLine } from '../../shared/LibraryCheck/scanText';
import { notOnDiskYet } from './serverCardRules';

export const YOUR_STEP = 'Your step: Youtarr does not create media server libraries.';
export const NOT_ON_DISK = 'Youtarr creates this folder on disk with the first download into it. Add it to your library then.';
/** Under setup boxes that show Youtarr's own path because no server could be asked. */
export const OWN_PATH_CAVEAT = 'This is the path Youtarr was set up with. The path on your media server may be different.';

export interface SetupBoxProps {
  server: SetupServer;
  /** The folder the library is for: its type picks the rows, its files say whether it exists on disk yet */
  folder: LibraryFolder;
  path: ServerPath;
  /** "I added it, check again" (not for the no-server and panel variants) */
  showCheckAgain?: boolean;
  /** One of several boxes whose caller states the step and the on-disk note once, above them */
  grouped?: boolean;
}

/** The user's step on one server: the new library's settings (UI 5.7.2.4). */
export function SetupBox({ server, folder, path, showCheckAgain = true, grouped = false }: SetupBoxProps) {
  const { phone, check, checkFromStep, notify } = useLibraryPage();
  const name = SETUP_SERVER_NAMES[server];
  const notOnDisk = notOnDiskYet(folder);
  const onCopied = (ok: boolean) => {
    if (ok) notify('Copied');
    else notify(COPY_FAILED_MESSAGE, 'error');
  };
  return (
    <div className="flex flex-col gap-1.5 rounded-ui border border-border bg-card px-2.5 py-2">
      {!grouped && <p className="text-[13px] font-semibold">{YOUR_STEP}</p>}
      <SetupRows server={server} layout={folder.layout} path={path} onCopied={onCopied} />
      {/* Kodi has sources, not libraries. */}
      {folder.layout === 'tv' && server !== 'kodi' && (
        <p className="text-[12.5px]">Until this library exists, episodes download but do not appear in {name}.</p>
      )}
      {notOnDisk && !grouped && <p className="text-[12.5px] text-muted-foreground">{NOT_ON_DISK}</p>}
      {server !== 'kodi' && <p className="text-[12.5px] text-muted-foreground">{scanHintLine(server)}</p>}
      {showCheckAgain && !notOnDisk && (
        <div className="pt-0.5">
          <Button variant="outlined" size="sm" disabled={check.loading} onClick={() => { void checkFromStep(); }}
            startIcon={check.loading ? <CircularProgress size={14} /> : <RefreshCw size={14} />}
            className={phone ? 'min-h-[44px] w-full' : 'h-[30px]'}>
            I added it, check again
          </Button>
        </div>
      )}
    </div>
  );
}
