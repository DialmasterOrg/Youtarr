import { renderHook, waitFor } from '@testing-library/react';
import type { LibraryCheckResponse, PlexMappingState } from '../../../../types/libraryCheck';
import { usePlexMappingSuggestion } from '../usePlexMappingSuggestion';

const check = (plexMapping: PlexMappingState): LibraryCheckResponse => ({
  servers: [{ serverType: 'plex', name: 'Plex', reachable: true, error: null, downloadsPath: '/yt' }],
  folders: [{
    name: 'Shows', layout: 'tv', hasFiles: false, channels: 0,
    servers: [{
      serverType: 'plex', status: 'ok', issues: [], plexMapping,
      libraries: [{ id: '7', name: 'Science Shows', type: 'tv', location: '/yt/__Shows', relation: 'exact' }],
    }],
  }],
});
const SUGGESTED = check({ mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' });

type Props = { data: LibraryCheckResponse | null; enabled: boolean };

function renderSuggestion(apply: jest.Mock, initialProps: Props = { data: SUGGESTED, enabled: true }) {
  return renderHook(({ data, enabled }: Props) => usePlexMappingSuggestion(data, apply, 'Shows', enabled), { initialProps });
}

describe('usePlexMappingSuggestion', () => {
  test('applies the suggestion once and names the library it set', async () => {
    const apply = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderSuggestion(apply);

    await waitFor(() => expect(result.current.mappedTo).toBe('Science Shows'));
    rerender({ data: { ...SUGGESTED }, enabled: true });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith('Shows', '7');
  });

  test('once applied, a later answer still without a mapping, with a new apply function, applies nothing again', async () => {
    type ApplyProps = { data: LibraryCheckResponse | null; apply: jest.Mock };
    const first = jest.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(({ data, apply }: ApplyProps) => usePlexMappingSuggestion(data, apply, 'Shows'), {
      initialProps: { data: SUGGESTED, apply: first },
    });
    await waitFor(() => expect(result.current.mappedTo).toBe('Science Shows'));

    const second = jest.fn().mockResolvedValue(undefined);
    rerender({ data: check({ mappedLibraryId: null, suggestedLibraryId: '7', choice: 'none' }), apply: second });

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  test('a failure is kept as the reason, logged, and not retried', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const apply = jest.fn().mockRejectedValue(new Error('Plex refused the mapping.'));
    const { result, rerender } = renderSuggestion(apply);

    await waitFor(() => expect(result.current.error).toBe('Plex refused the mapping.'));
    expect(error).toHaveBeenCalledWith('Failed to apply the Plex library suggestion:', { message: 'Plex refused the mapping.' });
    rerender({ data: { ...SUGGESTED }, enabled: true });
    expect(apply).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  test('applies nothing for a folder with a mapping, or when disabled', () => {
    const apply = jest.fn().mockResolvedValue(undefined);
    renderSuggestion(apply, { data: check({ mappedLibraryId: '7', suggestedLibraryId: '7', choice: 'library' }), enabled: true });
    renderSuggestion(apply, { data: SUGGESTED, enabled: false });

    expect(apply).not.toHaveBeenCalled();
  });
});
