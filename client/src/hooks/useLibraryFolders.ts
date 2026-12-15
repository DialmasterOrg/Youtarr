import { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import { LibraryFolder, LibraryFolderInclude, LibraryFoldersResponse } from '../types/tvShows';
import { serverErrorMessage } from '../utils/requestError';

/** The Library folders page's one "folders changed" event; the pickers' own is SUBFOLDERS_UPDATED_EVENT. */
export const LIBRARY_FOLDERS_UPDATED_EVENT = 'library-folders-updated';

/** The event's detail after a delete, so nothing asks for the deleted folder again. */
export interface LibraryFoldersUpdatedDetail {
  deleted?: string;
}

export interface UseLibraryFoldersOptions {
  /** Ask for usage fields and/or the downloaded video count (the Library folders page, the Core card) */
  include?: LibraryFolderInclude[];
}

export interface UseLibraryFoldersResult {
  folders: LibraryFolder[];
  loading: boolean;
  /** The first answer (or failure) has arrived */
  loaded: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

/** Library folders (main folder and subfolders) with their types. */
export function useLibraryFolders(
  token: string | null,
  { include }: UseLibraryFoldersOptions = {}
): UseLibraryFoldersResult {
  const [folders, setFolders] = useState<LibraryFolder[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const includeKey = include && include.length > 0 ? include.join(',') : '';
  // Only the latest request answers: overlapping refetches can finish out of order.
  const requestSeq = useRef(0);

  const fetchFolders = useCallback(async () => {
    if (!token) return;
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const response = await axios.get<LibraryFoldersResponse>('/api/library-folders', {
        headers: { 'x-access-token': token },
        ...(includeKey ? { params: { include: includeKey } } : {}),
      });
      if (seq === requestSeq.current) setFolders(Array.isArray(response.data?.folders) ? response.data.folders : []);
    } catch (err) {
      if (seq === requestSeq.current) setError(serverErrorMessage(err, 'Failed to load library folders'));
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false);
        setLoaded(true);
      }
    }
  }, [token, includeKey]);

  useEffect(() => {
    fetchFolders();
    return () => { requestSeq.current += 1; };
  }, [fetchFolders]);

  useEffect(() => {
    const handler = () => { fetchFolders(); };
    window.addEventListener(LIBRARY_FOLDERS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(LIBRARY_FOLDERS_UPDATED_EVENT, handler);
  }, [fetchFolders]);

  return { folders, loading, loaded, error, refetch: fetchFolders };
}

export default useLibraryFolders;
