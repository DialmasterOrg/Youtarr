import type { LibraryCheckResponse } from '../../../../types/libraryCheck';
import type { ReorganizeLibraryEdit, ReorganizeRun } from '../../../../types/reorganize';
import { editsState, mainFolderServers } from '../mainFolderSteps';

const edit = (over: Partial<ReorganizeLibraryEdit> = {}): ReorganizeLibraryEdit => ({
  serverType: 'jellyfin', serverName: 'Jellyfin', downloadsPath: '/jf', libraryId: '1', libraryName: 'YouTube',
  location: '/jf', state: 'todo', videosFolders: ['Videos'], ...over,
});
const recorded = (serverType: 'plex' | 'jellyfin' | 'emby', name: string, downloadsPath: string | null = null) => ({
  serverType, name, downloadsPath, rootLibraries: [],
});
const run = (detail: ReorganizeRun['detail'], libraryEdits: ReorganizeLibraryEdit[] = []): ReorganizeRun => ({
  id: 1, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'completed', total: 1, moved: 1, failed: 0, error: null,
  startedAt: null, finishedAt: null, failures: [], failuresOmitted: 0, detail, libraryEdits,
});
const checkWith = (...servers: Array<'plex' | 'jellyfin' | 'emby'>): LibraryCheckResponse => ({
  servers: servers.map((serverType) => ({ serverType, name: `${serverType} now`, reachable: true, error: null, downloadsPath: `/${serverType}` })),
  folders: [],
});

describe('mainFolderServers', () => {
  test("the run's servers in its order, with their edits; a server the check adds comes after them", () => {
    const servers = mainFolderServers(run(
      { servers: [recorded('emby', 'Emby', '/em'), recorded('jellyfin', 'Jellyfin', '/jf')] },
      [edit()],
    ), checkWith('plex', 'jellyfin'));

    expect(servers.map((server) => server.serverType)).toEqual(['emby', 'jellyfin', 'plex']);
    expect(servers.map((server) => server.recorded)).toEqual([true, true, false]);
    expect(servers[1].edits).toHaveLength(1);
    expect(servers[0].edits).toHaveLength(0);
  });

  test("names come from the run, paths from the check when it knows one, else the run's", () => {
    const [jellyfin, emby] = mainFolderServers(run({ servers: [recorded('jellyfin', 'Jellyfin', '/jf'), recorded('emby', 'Emby', '/em')] }),
      checkWith('jellyfin'));

    expect(jellyfin).toMatchObject({ name: 'Jellyfin', downloadsPath: '/jellyfin' });
    expect(emby).toMatchObject({ name: 'Emby', downloadsPath: '/em' });
  });

  test('an edit of a server missing from the recorded list still gives it a tab', () => {
    const [server] = mainFolderServers(run({ servers: [] }, [edit({ serverType: 'plex', serverName: 'My Plex' })]), null);

    expect(server).toMatchObject({ serverType: 'plex', name: 'My Plex', recorded: true });
  });
});

describe('editsState', () => {
  const server = (edits: ReorganizeLibraryEdit[], isRecorded = true) => ({
    serverType: 'jellyfin' as const, name: 'Jellyfin', downloadsPath: null, recorded: isRecorded, edits,
  });

  test('no library on the whole downloads folder is Done', () => {
    expect(editsState(server([]))).toEqual({ state: 'done', issues: 0 });
  });

  test('several edits: To do when any is, Could not check when any could not be and none is To do, else Done', () => {
    expect(editsState(server([edit({ state: 'done' }), edit({ state: 'todo' }), edit({ state: 'unknown' })]))).toEqual({ state: 'todo', issues: 0 });
    expect(editsState(server([edit({ state: 'done' }), edit({ state: 'unknown' })]))).toEqual({ state: 'unknown', issues: 0 });
    expect(editsState(server([edit({ state: 'done' }), edit({ state: 'done' })]))).toEqual({ state: 'done', issues: 0 });
  });

  test('a server the move did not record could not be checked', () => {
    expect(editsState(server([], false))).toEqual({ state: 'unknown', issues: 0 });
  });
});
