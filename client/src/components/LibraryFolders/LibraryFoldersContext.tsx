import { createContext, useContext } from 'react';
import type { LibraryFolder, LibraryFolderDetail, LibraryLayout } from '../../types/tvShows';
import type { MediaServerType } from '../../types/libraryCheck';
import type { PlexLibrary } from '../../utils/plexLibraries';
import type { LibraryCheckState, ServerRef } from '../../utils/libraryAttention';
import type { ConfigState, PlatformManagedState, SnackbarState } from '../Configuration/types';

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
    refetch: () => Promise<void>;
    applyPlexMapping: (folder: string, libraryId: string) => Promise<void>;
  };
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
}

const LibraryPageContext = createContext<LibraryPageValue | null>(null);

export const LibraryPageProvider = LibraryPageContext.Provider;

export function useLibraryPage(): LibraryPageValue {
  const value = useContext(LibraryPageContext);
  if (!value) throw new Error('useLibraryPage must be used inside the Library folders page');
  return value;
}
