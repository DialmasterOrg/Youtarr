import { createContext, useContext } from 'react';
import type { LibraryFolder, LibraryFolderDetail, LibraryLayout } from '../../types/tvShows';
import type { LibraryCheckResponse, LibraryScanAnswer, MediaServerType } from '../../types/libraryCheck';
import type { ReorganizeRun } from '../../types/reorganize';
import type { PlexLibrary } from '../../utils/plexLibraries';
import type { LibraryCheckState, ServerRef } from '../../utils/libraryAttention';
import type { ConfigState, PlatformManagedState, SnackbarState } from '../Configuration/types';
import type { ReorganizeSummary } from './hooks/useReorganizeSummary';

export interface ReviewMoveOptions {
  /** A run the review started (or its retry) reached a final status */
  onFinished?: (run: ReorganizeRun) => void;
  /** The dialog was closed while the move it started still runs; the move goes on */
  onClosedWhileRunning?: () => void;
  /** Where focus goes once the move dialog has closed, for a dialog under it whose own focus target is gone */
  onCloseAutoFocus?: (event: Event) => void;
}

export interface MainFolderMoveOptions extends ReviewMoveOptions {
  /**
   * The move created the TV shows folder, already selected on the page: the caller shows its media server step.
   * Without it, the page opens Add folder on that step once the move dialog closes.
   */
  onTvFolderCreated?: (name: string) => void;
}
/** What every section of the Library folders page reads, so props don't drill through the inspector. */
export interface LibraryPageValue {
  token: string | null;
  config: ConfigState;
  isPlatformManaged: PlatformManagedState;
  timeZone: string | null;
  phone: boolean;
  /** Shelves and inspector side by side (content >= 1012px); else list and detail screens */
  twoColumn: boolean;
  folders: LibraryFolder[];
  /** Whether the guide starts open, decided once when the folders first load (null until then) */
  guideDefaultOpen: boolean | null;
  /** The main folder's detail, loaded once for every section that lists its channels */
  mainDetail: LibraryFolderDetail | null;
  check: LibraryCheckState & {
    refetch: () => Promise<LibraryCheckResponse | null>;
    applyPlexMapping: (folder: string, libraryId: string) => Promise<void>;
  };
  /** The check again of a library step: a folder it turns OK on a server has that server asked to scan */
  checkFromStep: () => Promise<void>;
  /** Youtarr's scan request for a folder on a server after a step's check, while the folder stays held there */
  scanFor: (folder: string, serverType: MediaServerType) => LibraryScanAnswer | null;
  configuredServers: MediaServerType[];
  /** The media server status or the check has answered; until then nothing says no server is connected */
  serversKnown: boolean;
  /** The check's servers, else the configured ones */
  servers: ServerRef[];
  plexLibraries: PlexLibrary[];
  selectFolder: (name: string) => void;
  openAddFolder: (layout: LibraryLayout) => void;
  openStartTv: () => void;
  openDelete: (folder: LibraryFolder) => void;
  /** Select a folder from the attention list; the inspector then scrolls to the server's card and takes focus */
  jumpTo: (folder: string, serverType?: MediaServerType) => void;
  focusTarget: { folder: string; serverType?: MediaServerType } | null;
  clearFocusTarget: () => void;
  /** A toast; success unless told otherwise */
  notify: (message: string, severity?: SnackbarState['severity']) => void;
  /** The last main folder move and the watch state restores still pending; null until loaded */
  summary: ReorganizeSummary | null;
  /** Review the main folder move into a Videos folder, creating the TV shows folder `tvFolder` after it (null: none) */
  reviewMainFolderMove: (tvFolder: string | null, options?: MainFolderMoveOptions) => void;
  /** Show a move in the page's move dialog */
  openRun: (runId: number) => void;
}

const LibraryPageContext = createContext<LibraryPageValue | null>(null);

export const LibraryPageProvider = LibraryPageContext.Provider;

export function useLibraryPage(): LibraryPageValue {
  const value = useContext(LibraryPageContext);
  if (!value) throw new Error('useLibraryPage must be used inside the Library folders page');
  return value;
}
