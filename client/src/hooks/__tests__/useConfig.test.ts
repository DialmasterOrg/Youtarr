import { act, renderHook, waitFor } from '@testing-library/react';
import { useConfig, CONFIG_PATCHED_EVENT } from '../useConfig';
import { LoggingStatus, CustomArgsCheck } from '../../components/Configuration/types';

const LOGGING: LoggingStatus = {
  envLevel: 'info',
  file: { enabled: true, directory: '/app/config/logs', maxSizeBytes: 10485760, maxFiles: 5, error: null },
};

const CUSTOM_ARGS_CHECK: CustomArgsCheck = {
  blocked: [{ given: '--exec', option: '--exec', reason: 'can run programs or load code on the server' }],
  warnings: [],
  errors: [],
};

describe('useConfig logging status', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValueOnce({ preferredResolution: '720', logLevel: 'debug', logging: LOGGING }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('exposes the logging status from the server', async () => {
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.loggingStatus).toEqual(LOGGING);
  });

  test('keeps the logging status out of the config that gets saved', async () => {
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.config).not.toHaveProperty('logging');
    expect(result.current.config.logLevel).toBe('debug');
  });
});

describe('useConfig custom args check', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValueOnce({
        preferredResolution: '720',
        customArgsCheck: CUSTOM_ARGS_CHECK,
      }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('exposes the custom args check from the server', async () => {
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.customArgsCheck).toEqual(CUSTOM_ARGS_CHECK);
  });

  test('keeps the custom args check out of the config that gets saved', async () => {
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.config).not.toHaveProperty('customArgsCheck');
  });

  test('setCustomArgsCheck replaces the check after a save', async () => {
    const { result } = renderHook(() => useConfig('tok'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.setCustomArgsCheck(null));

    expect(result.current.customArgsCheck).toBeNull();
  });
});

describe('useConfig library folders and config patches', () => {
  const originalFetch = global.fetch;

  const mockConfig = (data: Record<string, unknown>) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValueOnce(data),
    }) as unknown as typeof fetch;
  };

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('hasTvFolders is true when the server reports TV shows folders', async () => {
    mockConfig({ preferredResolution: '720', libraryFolders: { hasTvFolders: true } });
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.hasTvFolders).toBe(true);
  });

  test('hasTvFolders is false when the block is missing', async () => {
    mockConfig({ preferredResolution: '720' });
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.hasTvFolders).toBe(false);
  });

  test('keeps the libraryFolders block out of the config that gets saved', async () => {
    mockConfig({ preferredResolution: '720', libraryFolders: { hasTvFolders: true } });
    const { result } = renderHook(() => useConfig('tok'));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.config).not.toHaveProperty('libraryFolders');
  });

  test('a config patch lands in config and initialConfig and keeps other draft edits', async () => {
    mockConfig({ preferredResolution: '720' });
    const { result } = renderHook(() => useConfig('tok'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setConfig((prev) => ({ ...prev, preferredResolution: '1080' })));
    const mappings = [{ subfolder: 'TV Shows', libraryId: '54' }];

    act(() => {
      window.dispatchEvent(new CustomEvent(CONFIG_PATCHED_EVENT, { detail: { plexSubfolderLibraryMappings: mappings } }));
    });

    expect(result.current.config.plexSubfolderLibraryMappings).toEqual(mappings);
    expect(result.current.initialConfig?.plexSubfolderLibraryMappings).toEqual(mappings);
    expect(result.current.config.preferredResolution).toBe('1080');
    expect(result.current.initialConfig?.preferredResolution).toBe('720');
  });

  test('a patch carrying the libraryFolders block sets hasTvFolders and keeps the block out of the config', async () => {
    mockConfig({ preferredResolution: '720', defaultSubfolder: '' });
    const { result } = renderHook(() => useConfig('tok'));
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      window.dispatchEvent(new CustomEvent(CONFIG_PATCHED_EVENT, {
        detail: { defaultSubfolder: 'Videos', libraryFolders: { hasTvFolders: true } },
      }));
    });

    expect(result.current.hasTvFolders).toBe(true);
    expect(result.current.config.defaultSubfolder).toBe('Videos');
    expect(result.current.initialConfig?.defaultSubfolder).toBe('Videos');
    expect(result.current.config).not.toHaveProperty('libraryFolders');
    expect(result.current.initialConfig).not.toHaveProperty('libraryFolders');
  });
});
