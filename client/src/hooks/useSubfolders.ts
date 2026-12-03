import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { describeRequestError, serverErrorMessage } from '../utils/requestError';
import { LibraryLayout } from '../types/tvShows';

export const SUBFOLDERS_UPDATED_EVENT = 'subfolders-updated';

interface UseSubfoldersResult {
  subfolders: string[];
  tvSubfolders: string[];
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
  createSubfolder: (name: string, layout?: LibraryLayout) => Promise<void>;
  deleteSubfolder: (name: string) => Promise<void>;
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
      throw new Error(serverErrorMessage(err, 'Failed to create subfolder'));
    }
    window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
  }, [token]);

  const deleteSubfolder = useCallback(async (name: string) => {
    if (!token) return;
    try {
      await axios.delete(`/api/subfolders/${encodeURIComponent(name)}`, {
        headers: { 'x-access-token': token },
      });
    } catch (err) {
      throw new Error(serverErrorMessage(err, 'Failed to delete subfolder'));
    }
    window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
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
