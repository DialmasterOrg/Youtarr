import { useEffect, useRef, useState } from 'react';
import type { LibraryCheckResponse } from '../../../types/libraryCheck';
import { plexMappingChoice, reportFor } from '../../../utils/libraryAttention';
import { describeRequestError } from '../../../utils/requestError';

export const MAPPING_FAILED_PREFIX = 'Youtarr could not set which Plex library refreshes after downloads here:';
const MAPPING_FAILED_FALLBACK = 'the request failed';

/** What the automatic Plex mapping did: the library it set, or why it failed. */
export interface PlexMappingNote {
  mappedTo: string | null;
  error: string | null;
}

/**
 * When the check finds exactly one Plex TV library holding a new TV shows folder that has no refresh mapping yet,
 * the mapping is added at once, once per folder and library; a failure is not retried (the issue's button is the retry).
 */
export function usePlexMappingSuggestion(
  data: LibraryCheckResponse | null,
  applyPlexMapping: (folder: string, libraryId: string) => Promise<void>,
  folder: string,
  enabled = true,
): PlexMappingNote {
  const [mappedTo, setMappedTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const attempted = useRef<string | null>(null);
  const plex = reportFor(data, folder)?.servers.find((entry) => entry.serverType === 'plex');
  const suggestion = plex?.plexMapping?.suggestedLibraryId ?? null;
  const needed = enabled && Boolean(suggestion) && plexMappingChoice(plex?.plexMapping) === 'none';
  const libraryName = plex?.libraries.find((library) => library.id === suggestion)?.name ?? null;

  useEffect(() => {
    if (!needed || !suggestion) return;
    const key = `${folder}:${suggestion}`;
    if (attempted.current === key) return;
    attempted.current = key;
    applyPlexMapping(folder, suggestion).then(() => setMappedTo(libraryName)).catch((err: unknown) => {
      console.error('Failed to apply the Plex library suggestion:', describeRequestError(err));
      setError(err instanceof Error && err.message ? err.message : MAPPING_FAILED_FALLBACK);
    });
  }, [needed, suggestion, libraryName, folder, applyPlexMapping]);

  return { mappedTo, error };
}
