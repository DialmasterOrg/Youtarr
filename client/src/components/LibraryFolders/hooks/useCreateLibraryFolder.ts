import { useCallback, useState } from 'react';
import axios from 'axios';
import type { LibraryLayout } from '../../../types/tvShows';
import { LIBRARY_FOLDERS_UPDATED_EVENT } from '../../../hooks/useLibraryFolders';
import { SUBFOLDERS_UPDATED_EVENT } from '../../../hooks/useSubfolders';
import { serverErrorMessage } from '../../../utils/requestError';

const CREATE_FAILED_MESSAGE = 'Failed to create the folder';

export interface CreateLibraryFolderResult {
  name: string;
  layout: LibraryLayout;
  created: boolean;
}

/** What keeps the main folder from giving way to a TV shows folder (409 MAIN_FOLDER_IN_USE). */
export interface MainFolderUse {
  inUse: boolean;
  channels: number;
  playlists: number;
  isDefault: boolean;
  folders: string[];
}

/** A refused create: the server's message, with its code and, for MAIN_FOLDER_IN_USE, what uses the main folder. */
export class CreateFolderError extends Error {
  code?: string;

  mainFolder?: MainFolderUse;

  constructor(message: string, code?: string, mainFolder?: MainFolderUse) {
    super(message);
    this.name = 'CreateFolderError';
    this.code = code;
    this.mainFolder = mainFolder;
  }
}

function parseMainFolder(raw: unknown): MainFolderUse | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { inUse, channels, playlists, isDefault, folders } = raw as Record<string, unknown>;
  if (typeof channels !== 'number' || typeof playlists !== 'number') return undefined;
  if (!Array.isArray(folders) || !folders.every((entry) => typeof entry === 'string')) return undefined;
  return { inUse: inUse === true, channels, playlists, isDefault: isDefault === true, folders: folders as string[] };
}

function toCreateError(err: unknown): CreateFolderError {
  const body = (err as { response?: { data?: { code?: unknown; mainFolder?: unknown } } } | null)?.response?.data;
  return new CreateFolderError(
    serverErrorMessage(err, CREATE_FAILED_MESSAGE),
    typeof body?.code === 'string' ? body.code : undefined,
    parseMainFolder(body?.mainFolder),
  );
}

/** POST /api/subfolders { name, layout }: creates the directory and registers the folder. */
export function useCreateLibraryFolder(token: string | null) {
  const [creating, setCreating] = useState(false);

  const createFolder = useCallback(async (name: string, layout: LibraryLayout): Promise<CreateLibraryFolderResult> => {
    setCreating(true);
    try {
      const response = await axios.post<CreateLibraryFolderResult>('/api/subfolders', { name, layout }, {
        headers: { 'x-access-token': token || '' },
      });
      window.dispatchEvent(new Event(SUBFOLDERS_UPDATED_EVENT));
      window.dispatchEvent(new Event(LIBRARY_FOLDERS_UPDATED_EVENT));
      return response.data;
    } catch (err: unknown) {
      throw toCreateError(err);
    } finally {
      setCreating(false);
    }
  }, [token]);

  return { creating, createFolder };
}
