import { act, renderHook } from '@testing-library/react';
import type {
  LibraryCheckFolder, LibraryCheckResponse, LibraryCheckServerReport, LibraryScanAnswer, MediaServerType,
} from '../../types/libraryCheck';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../types/reorganize';
import {
  editsTurnedDone, foldersTurnedOk, useScanAfterCheck, useScanAfterRunCheck,
} from '../useScanAfterCheck';

jest.mock('axios', () => ({
  post: jest.fn(),
  isAxiosError: (err: { isAxiosError?: boolean }) => Boolean(err && err.isAxiosError),
}));

const axios = require('axios');

type Status = LibraryCheckServerReport['status'];

const report = (serverType: MediaServerType, status: Status, issueCodes: string[] = []): LibraryCheckServerReport => ({
  serverType, status, libraries: [], issues: issueCodes.map((code) => ({ code, message: code, libraryId: '1' })),
});
const folder = (name: string, servers: LibraryCheckServerReport[]): LibraryCheckFolder => ({
  name, layout: 'tv', hasFiles: false, channels: 0, servers,
});
const answerOf = (folders: LibraryCheckFolder[]): LibraryCheckResponse => ({
  servers: [
    { serverType: 'plex', name: 'Plex', reachable: true, error: null },
    { serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null },
  ],
  folders,
});
const OK: LibraryScanAnswer = { serverType: 'jellyfin', ok: true, error: null };

describe('foldersTurnedOk', () => {
  test.each([
    ['no library held it', report('jellyfin', 'missing', ['noLibrary'])],
    ['a library around it hid it (nested)', report('jellyfin', 'missing', ['nestedLibrary'])],
    ['it was held with an overlap', report('jellyfin', 'warning', ['overlap'])],
  ])('a folder turns OK when %s before and is held without an overlap now', (_label, before) => {
    const turned = foldersTurnedOk(
      answerOf([folder('TV', [before])]),
      answerOf([folder('TV', [report('jellyfin', 'warning', ['nfoSaver'])])]),
    );

    expect(turned).toEqual([{ serverType: 'jellyfin', folders: ['TV'], keys: ['jellyfin:tv'] }]);
  });

  test.each([
    ['there was no earlier answer', null],
    ['the server was unreachable', answerOf([folder('TV', [report('jellyfin', 'unreachable', ['unreachable'])])])],
    ['the server was not in the answer', answerOf([folder('TV', [])])],
    ['the folder was not in the answer', answerOf([])],
    ['it was already held', answerOf([folder('TV', [report('jellyfin', 'ok')])])],
  ])('nothing turns OK when %s', (_label, before) => {
    expect(foldersTurnedOk(before, answerOf([folder('TV', [report('jellyfin', 'ok')])]))).toEqual([]);
  });

  test.each([
    ['still missing', report('jellyfin', 'missing', ['noLibrary'])],
    ['held with an overlap', report('plex', 'warning', ['overlap'])],
    ['unreachable', report('jellyfin', 'unreachable', ['unreachable'])],
  ])('nothing turns OK when the folder is %s now', (_label, after) => {
    const before = answerOf([folder('TV', [report(after.serverType, 'missing', ['noLibrary'])])]);

    expect(foldersTurnedOk(before, answerOf([folder('TV', [after])]))).toEqual([]);
  });

  test('names the Plex libraries the new answer shows holding the folder, not one inside it', () => {
    const library = (id: string, relation: 'exact' | 'covers' | 'inside') => ({ id, name: `L${id}`, type: 'tv' as const, location: '/x', relation });
    const before = answerOf([folder('TV', [report('plex', 'missing', ['noLibrary']), report('jellyfin', 'missing', ['noLibrary'])])]);
    const after = answerOf([folder('TV', [
      { ...report('plex', 'warning', ['insideFolder']), libraries: [library('41', 'exact'), library('7', 'covers'), library('9', 'inside')] },
      { ...report('jellyfin', 'ok'), libraries: [library('a1', 'exact')] },
    ])]);

    expect(foldersTurnedOk(before, after)).toEqual([
      { serverType: 'plex', folders: ['TV'], keys: ['plex:tv'], libraryIds: ['41', '7'] },
      { serverType: 'jellyfin', folders: ['TV'], keys: ['jellyfin:tv'] },
    ]);
  });

  test('groups the folders that turned OK per server, in server order', () => {
    const before = answerOf([
      folder('TV', [report('plex', 'missing'), report('jellyfin', 'missing')]),
      folder('Kids TV', [report('plex', 'ok'), report('jellyfin', 'missing')]),
    ]);
    const after = answerOf([
      folder('TV', [report('jellyfin', 'ok'), report('plex', 'ok')]),
      folder('Kids TV', [report('plex', 'ok'), report('jellyfin', 'ok')]),
    ]);

    expect(foldersTurnedOk(before, after)).toEqual([
      { serverType: 'plex', folders: ['TV'], keys: ['plex:tv'] },
      { serverType: 'jellyfin', folders: ['TV', 'Kids TV'], keys: ['jellyfin:tv', 'jellyfin:kids tv'] },
    ]);
  });
});

const edit = (over: Partial<ReorganizeLibraryEdit> = {}): ReorganizeLibraryEdit => ({
  serverType: 'jellyfin', serverName: 'Jellyfin', downloadsPath: 'Q:\\Y', libraryId: '1', libraryName: 'Youtarr',
  location: 'Q:\\Y', state: 'todo', videosFolders: ['Videos', 'Kids'], ...over,
});

describe('editsTurnedDone', () => {
  test('an edit that went from To do to Done asks its server to scan its Videos folders', () => {
    expect(editsTurnedDone([edit()], [edit({ state: 'done' })], 'Videos'))
      .toEqual([{ serverType: 'jellyfin', folders: ['Videos', 'Kids'], keys: ['jellyfin:1'] }]);
  });

  test.each([
    ['Could not check before', 'unknown' as const, 'done' as const],
    ['already Done', 'done' as const, 'done' as const],
    ['still To do', 'todo' as const, 'todo' as const],
  ])('nothing turns Done from %s', (_label, before, after) => {
    expect(editsTurnedDone([edit({ state: before })], [edit({ state: after })], 'Videos')).toEqual([]);
  });

  test('an edit that was not listed before is no transition', () => {
    expect(editsTurnedDone([], [edit({ state: 'done' })], 'Videos')).toEqual([]);
  });

  test('two edits of one server make one request with the folders of both, each once', () => {
    const before = [edit(), edit({ libraryId: '2', videosFolders: ['Videos', 'Music'] })];
    const after = before.map((entry) => ({ ...entry, state: 'done' as const }));

    expect(editsTurnedDone(before, after, 'Videos'))
      .toEqual([{ serverType: 'jellyfin', folders: ['Videos', 'Kids', 'Music'], keys: ['jellyfin:1', 'jellyfin:2'] }]);
  });

  test('a Plex edit that turned Done also names its library, the one the user edited', () => {
    const plex = (state: ReorganizeLibraryEdit['state'], libraryId: string) => edit({ serverType: 'plex', serverName: 'Plex', libraryId, state });

    expect(editsTurnedDone([plex('todo', '3'), plex('todo', '5')], [plex('done', '3'), plex('done', '5')], 'Videos'))
      .toEqual([{ serverType: 'plex', folders: ['Videos', 'Kids'], keys: ['plex:3', 'plex:5'], libraryIds: ['3', '5'] }]);
  });

  test('an edit without Videos folders asks for the target', () => {
    expect(editsTurnedDone([edit({ videosFolders: [] })], [edit({ state: 'done', videosFolders: [] })], 'Videos'))
      .toEqual([{ serverType: 'jellyfin', folders: ['Videos'], keys: ['jellyfin:1'] }]);
  });
});

describe('useScanAfterCheck', () => {
  const missing = answerOf([folder('TV', [report('plex', 'missing', ['noLibrary']), report('jellyfin', 'missing', ['noLibrary'])])]);
  const held = answerOf([folder('TV', [report('plex', 'ok'), report('jellyfin', 'ok')])]);

  function setup(after: LibraryCheckResponse | null, before: LibraryCheckResponse | null = missing) {
    const check = { data: before, refetch: jest.fn() };
    check.refetch.mockImplementation(async () => {
      check.data = after;
      return after;
    });
    const view = renderHook(() => useScanAfterCheck('token', check));
    return { check, ...view };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    axios.post.mockImplementation(async (url: string, body: { serverType: MediaServerType }) => ({
      data: { serverType: body.serverType, ok: true, error: null },
    }));
  });

  test('a step check that turns a folder OK asks each of those servers to scan once, and keeps the answers', async () => {
    const { result, rerender } = setup(held);

    await act(async () => { await result.current.checkFromStep(); });
    rerender();

    expect(axios.post).toHaveBeenCalledTimes(2);
    expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'plex', folders: ['TV'] },
      { headers: { 'x-access-token': 'token' } });
    expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'jellyfin', folders: ['TV'] },
      { headers: { 'x-access-token': 'token' } });
    expect(result.current.scanFor('TV', 'jellyfin')).toEqual(OK);
    expect(result.current.scanFor('tv', 'plex')).toEqual({ serverType: 'plex', ok: true, error: null });
  });

  test('a Plex scan request names the libraries now holding the folder, so a library mapped later is still the one refreshed', async () => {
    const plexHeld = answerOf([folder('TV', [{
      ...report('plex', 'ok'), libraries: [{ id: '41', name: 'YouTube TV', type: 'tv', location: '/yt/__TV', relation: 'exact' }],
    }])]);
    const { result } = setup(plexHeld, answerOf([folder('TV', [report('plex', 'missing', ['noLibrary'])])]));

    await act(async () => { await result.current.checkFromStep(); });

    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'plex', folders: ['TV'], libraryIds: ['41'] },
      { headers: { 'x-access-token': 'token' } });
  });

  test('a check that turns nothing OK asks no server to scan', async () => {
    const { result } = setup(missing);

    await act(async () => { await result.current.checkFromStep(); });

    expect(axios.post).not.toHaveBeenCalled();
    expect(result.current.scanFor('TV', 'jellyfin')).toBeNull();
  });

  test('a check that failed or was overtaken asks nothing, and resolves false', async () => {
    const { result } = setup(null);

    let answered: boolean | undefined;
    await act(async () => { answered = await result.current.checkFromStep(); });

    expect(axios.post).not.toHaveBeenCalled();
    expect(answered).toBe(false);
  });

  test('a check that answered resolves true', async () => {
    const { result } = setup(missing);

    let answered: boolean | undefined;
    await act(async () => { answered = await result.current.checkFromStep(); });

    expect(answered).toBe(true);
  });

  test('a failed scan request is answered as request failed', async () => {
    axios.post.mockRejectedValue({ isAxiosError: true, response: { status: 500 }, message: 'boom' });
    const error = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result, rerender } = setup(held);

    await act(async () => { await result.current.checkFromStep(); });
    rerender();

    expect(result.current.scanFor('TV', 'jellyfin')).toEqual({ serverType: 'jellyfin', ok: false, error: 'request failed' });
    expect(error).toHaveBeenCalledWith('Failed to ask a media server to scan:', expect.not.objectContaining({ config: expect.anything() }));
    error.mockRestore();
  });

  test('a second step check right after the first does not ask again for the same transition', async () => {
    const { result } = setup(held);

    await act(async () => {
      await result.current.checkFromStep();
      await result.current.checkFromStep();
    });

    expect(axios.post).toHaveBeenCalledTimes(2);
  });

  test('a later check that finds the folder without its library again hides the answer', async () => {
    const { result, rerender, check } = setup(held);
    await act(async () => { await result.current.checkFromStep(); });

    check.data = missing;
    rerender();

    expect(result.current.scanFor('TV', 'jellyfin')).toBeNull();
  });
});

describe('useScanAfterRunCheck', () => {
  const run = (edits: ReorganizeLibraryEdit[]): ReorganizeRun => ({
    id: 4, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1, failed: 0,
    error: null, startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0,
    detail: { target: 'Videos', tvFolder: 'TV Shows' }, libraryEdits: edits,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    axios.post.mockResolvedValue({ data: OK });
  });

  test('Check again asks the server of an edit that turned Done to scan its Videos folders, shown under that edit', async () => {
    const refetch = jest.fn().mockResolvedValue(run([edit({ state: 'done' }), edit({ libraryId: '2', state: 'done' })]));
    const before = run([edit(), edit({ libraryId: '2', state: 'unknown' })]);
    const { result, rerender } = renderHook(() => useScanAfterRunCheck('token', before, refetch));

    await act(async () => { await result.current.checkAgain(); });
    rerender();

    expect(refetch).toHaveBeenCalled();
    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(axios.post).toHaveBeenCalledWith('/api/library-folders/scan', { serverType: 'jellyfin', folders: ['Videos', 'Kids'] },
      { headers: { 'x-access-token': 'token' } });
    expect(result.current.scanForEdit(edit())).toEqual(OK);
    expect(result.current.scanForEdit(edit({ libraryId: '2' }))).toBeNull();
  });

  test('Check again resolves whether the run could be read', async () => {
    const before = run([edit()]);
    const { result: readable } = renderHook(() => useScanAfterRunCheck('token', before, jest.fn().mockResolvedValue(run([edit()]))));
    const { result: unreadable } = renderHook(() => useScanAfterRunCheck('token', before, jest.fn().mockResolvedValue(null)));

    let answers: boolean[] = [];
    await act(async () => { answers = [await readable.current.checkAgain(), await unreadable.current.checkAgain()]; });

    expect(answers).toEqual([true, false]);
  });

  test('Check again that finds no edit turned Done asks nothing', async () => {
    const refetch = jest.fn().mockResolvedValue(run([edit()]));
    const { result } = renderHook(() => useScanAfterRunCheck('token', run([edit()]), refetch));

    await act(async () => { await result.current.checkAgain(); });

    expect(axios.post).not.toHaveBeenCalled();
  });
});
