import type { LibraryCheckServerReport } from '../../../../types/libraryCheck';
import { STEP_STATE_LABELS, combinedState, serverTabLabel, stepLabel, tvLibraryFound, tvLibraryState } from '../stepState';

const TV_LIBRARY = { id: '2', name: 'Shows', type: 'tv' as const, location: '/yt/__TV Shows', relation: 'exact' as const };
const ROOT_LIBRARY = { id: '1', name: 'YouTube', type: 'videos' as const, location: '/yt', relation: 'covers' as const };
const report = (over: Partial<LibraryCheckServerReport> = {}): LibraryCheckServerReport => ({
  serverType: 'jellyfin', status: 'ok', issues: [], libraries: [TV_LIBRARY], ...over,
});
const done = { state: 'done' as const, issues: 0 };
const todo = { state: 'todo' as const, issues: 0 };
const unknown = { state: 'unknown' as const, issues: 0 };

describe('tvLibraryState', () => {
  test('a TV library on the folder itself with no issue is Done', () => {
    expect(tvLibraryState(report(), false)).toEqual(done);
  });

  test('a library of the wrong type on the folder is To do: a TV library is still to add', () => {
    const wrongType = report({
      status: 'warning', issues: [{ code: 'wrongType', message: 'x', libraryId: '3' }],
      libraries: [{ id: '3', name: 'Clips', type: 'videos', location: '/yt/__TV Shows', relation: 'exact' }],
    });
    expect(tvLibraryState(wrongType, false)).toEqual(todo);
    expect(tvLibraryFound(wrongType)).toBe(false);
  });

  test('no library on the folder is To do, even one shown through a library on a parent folder', () => {
    expect(tvLibraryState(report({ status: 'missing', libraries: [] }), false)).toEqual(todo);
    expect(tvLibraryState(report({
      status: 'warning', issues: [{ code: 'overlap', message: 'x', libraryId: '1' }], libraries: [ROOT_LIBRARY],
    }), false)).toEqual(todo);
  });

  test('a TV library with issues counts them instead of reading Done', () => {
    expect(tvLibraryState(report({ status: 'warning', issues: [{ code: 'nfoSaver', message: 'x', libraryId: '2' }] }), false))
      .toEqual({ state: 'issues', issues: 1 });
    expect(tvLibraryState(report({
      status: 'warning', libraries: [ROOT_LIBRARY, TV_LIBRARY],
      issues: [{ code: 'overlap', message: 'x', libraryId: '1' }, { code: 'plexMappingMissing', message: 'y', libraryId: '2' }],
    }), false)).toEqual({ state: 'issues', issues: 2 });
  });

  test('a TV library a root library hides is found, with its issue', () => {
    const hidden = report({
      status: 'missing', issues: [{ code: 'nestedLibrary', message: 'x', libraryId: '1' }], libraries: [ROOT_LIBRARY, TV_LIBRARY],
    });
    expect(tvLibraryState(hidden, false)).toEqual({ state: 'issues', issues: 1 });
    expect(tvLibraryFound(hidden)).toBe(true);
  });

  test('a server that could not be asked reads Could not check; no answer yet reads nothing while the check runs', () => {
    expect(tvLibraryState(report({ status: 'unreachable', libraries: [] }), false)).toEqual(unknown);
    expect(tvLibraryState(null, false)).toEqual(unknown);
    expect(tvLibraryState(null, true)).toBeNull();
  });
});

describe('combinedState', () => {
  test('To do wins, then a step still checking, then issues, then Could not check; nothing left is Done', () => {
    expect(combinedState([done, todo, unknown])).toEqual(todo);
    expect(combinedState([done, null, unknown])).toBeNull();
    expect(combinedState([unknown, { state: 'issues', issues: 2 }])).toEqual({ state: 'issues', issues: 2 });
    expect(combinedState([done, unknown])).toEqual(unknown);
    expect(combinedState([done, done])).toEqual(done);
    expect(combinedState([])).toEqual(done);
  });
});

describe('labels', () => {
  test('a step reads its state, or its issue count in the Library folders words', () => {
    expect(stepLabel(todo)).toBe('To do');
    expect(stepLabel({ state: 'issues', issues: 1 })).toBe('1 issue');
    expect(stepLabel({ state: 'issues', issues: 3 })).toBe('3 issues');
  });

  test('a tab names the server and its state, or the server alone while a step still checks', () => {
    expect(serverTabLabel('Plex', todo)).toBe('Plex - To do');
    expect(serverTabLabel('Plex', done)).toBe('Plex - Done');
    expect(serverTabLabel('Plex', unknown)).toBe('Plex - Could not check');
    expect(serverTabLabel('Plex', { state: 'issues', issues: 1 })).toBe('Plex - 1 issue');
    expect(serverTabLabel('Plex', null)).toBe('Plex');
  });

  test('the labels are the existing chip words', () => {
    expect(STEP_STATE_LABELS).toEqual({ todo: 'To do', done: 'Done', unknown: 'Could not check' });
  });
});
