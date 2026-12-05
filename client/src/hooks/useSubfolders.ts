import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { describeRequestError, serverErrorMessage } from '../utils/requestError';
import { DeleteFolderResult, FolderDeletionBlocker, LibraryLayout } from '../types/tvShows';
import { CONFIG_PATCHED_EVENT } from './useConfig';

export const SUBFOLDERS_UPDATED_EVENT = 'subfolders-updated';

/** A refused delete: the server's message and every reason it named. */
export class DeleteBlockedError extends Error {
  blockers: FolderDeletionBlocker[];

  constructor(message: string, blockers: FolderDeletionBlocker[]) {
    super(message);
    this.name = 'DeleteBlockedError';
    this.blockers = blockers;
  }
}

/** A refused create: the server's message and its code (MAIN_FOLDER_IN_USE, ...) when it sent one. */
export class SubfolderCreateError extends Error {
  code: string | null;

  constructor(message: string, code: string | null) {
    super(message);
    this.name = 'SubfolderCreateError';
    this.code = code;
  }
}

function refusalCodeOf(err: unknown): string | null {
  const code = (err as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return typeof code === 'string' ? code : null;
}

function blockersOf(err: unknown): FolderDeletionBlocker[] | null {
  if (!axios.isAxiosError(err)) return null;
  const blockers = (err.response?.data as { blockers?: unknown } | undefined)?.blockers;
  return Array.isArray(blockers) ? (blockers as FolderDeletionBlocker[]) : null;
}

interface UseSubfoldersResult {
  subfolders: string[];
  tvSubfolders: string[];
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
  createSubfolder: (name: string, layout?: LibraryLayout) => Promise<void>;
  deleteSubfolder: (name: string) => Promise<DeleteFolderResult>;
}

// A failed layouts request must not break the folder list: the pickers then behave as before.
async function fetchTvSubfolders(token: string): Promise<string[]> {
  try {
    const response = await axios.get<{ tv?: string[] }>('/api/subfolders/layouts', {
      headers: { 'x-access-token': token },
    });
    return Array.isArray(response.data?.tv) ? response.data.tv : [];
  } catch (err: unknown) {
    console.warn('Failed to fetch subfolder layouts:', describeRequestError(err));
    return [];
  }
}

export function useSubfolders(token: string | null): UseSubfoldersResult {
  const [subfolders, setSubfolders] = useState<string[]>([]);
  const [tvSubfolders, setTvSubfolders] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<Error | null>(null);

  const fetchSubfolders = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [response, tv] = await Promise.all([
        axios.get<string[]>('/api/channels/subfolders', {
          headers: { 'x-access-token': token },
        }),
        fetchTvSubfolders(token),
      ]);
      setSubfolders(Array.isArray(response.data) ? response.data : []);
      setTvSubfolders(tv);
    } catch (err) {
      console.error('Failed to fetch subfolders:', err);
      setError(err instanceof Error ? err : new Error('Unknown error'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  const createSubfolder = useCallback(async (name: string, layout?: LibraryLayout) => {
    if (!token) return;
    try {
      await axios.post('/api/subfolders', layout ? { name, layout } : { name }, { headers: { 'x-access-token': token } });
    } catch (err) {
      throw new SubfolderCreateError(serverErrorMessage(err, 'Failed to create subfolder'), refusalCodeOf(err));
    }
    window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
  }, [token]);

  const deleteSubfolder = useCallback(async (name: string): Promise<DeleteFolderResult> => {
    if (!token) throw new Error('Not signed in');
    let result: DeleteFolderResult;
    try {
      const response = await axios.delete<DeleteFolderResult>(`/api/subfolders/${encodeURIComponent(name)}`, {
        headers: { 'x-access-token': token },
      });
      result = response.data;
    } catch (err) {
      const message = serverErrorMessage(err, 'Failed to delete subfolder');
      const blockers = blockersOf(err);
      throw blockers ? new DeleteBlockedError(message, blockers) : new Error(message);
    }
    // A Settings form open elsewhere holds the old mapping list; a later Save would bring the removed entry back.
    if (result.plexSubfolderLibraryMappings) {
      const patch = { plexSubfolderLibraryMappings: result.plexSubfolderLibraryMappings };
      window.dispatchEvent(new CustomEvent(CONFIG_PATCHED_EVENT, { detail: patch }));
    }
    window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
    return result;
  }, [token]);

  useEffect(() => {
    fetchSubfolders();
  }, [fetchSubfolders]);

  useEffect(() => {
    const handler = () => { fetchSubfolders(); };
    window.addEventListener(SUBFOLDERS_UPDATED_EVENT, handler);
    return () => window.removeEventListener(SUBFOLDERS_UPDATED_EVENT, handler);
  }, [fetchSubfolders]);

  return { subfolders, tvSubfolders, loading, error, refetch: fetchSubfolders, createSubfolder, deleteSubfolder };
}
