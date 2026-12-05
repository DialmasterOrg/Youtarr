import { MAIN_FOLDER_IN_USE_STEP, detectSetup, setupLines, tvFolderSteps } from '../tvSetupPaths';
import type { LibraryFolder } from '../../../../types/tvShows';
import type { LibraryCheckResponse } from '../../../../types/libraryCheck';

const f = (name: string, extra: Partial<LibraryFolder> = {}): LibraryFolder => ({
  name, layout: 'videos', isDefault: false, hasFiles: false, channels: 0, ...extra,
});
const servers = [{ serverType: 'jellyfin' as const, name: 'Jellyfin' }];
const check = (mainExact: boolean, downloadsPath = '/yt', location = '/yt'): LibraryCheckResponse => ({
  servers: [{ serverType: 'jellyfin', name: 'Jellyfin', reachable: true, error: null, downloadsPath }],
  folders: [
    { name: '', layout: 'videos', hasFiles: true, channels: 3, servers: [{ serverType: 'jellyfin', status: mainExact ? 'ok' : 'missing', issues: [],
      libraries: mainExact ? [{ id: '1', name: 'YouTube', type: 'videos', location, relation: 'exact' }] : [] }] },
  ],
});
const folders = [f('', { channels: 3, channelsChosen: 3, fileCount: 10 }), f('Kids', { channels: 2, fileCount: 5 })];

describe('tvSetupPaths', () => {
  test('detects a whole-folder library with channels in the main folder', () => {
    const setup = detectSetup(folders, check(true), servers);
    expect(setup.servers[0]).toMatchObject({ kind: 'whole', whole: { name: 'YouTube', location: '/yt' } });
    expect(setupLines(setup)).toEqual([
      '1 Videos folder in use: __Kids.',
      '3 channels download straight into the main folder.',
      'Jellyfin: YouTube (Movies) shows your whole downloads folder.',
    ]);
  });

  test('names the TV shows folders already there', () => {
    const setup = detectSetup([f('Kids', { channels: 1 }), f('Shows', { layout: 'tv' })], null, []);
    expect(setupLines(setup)).toContain('1 TV shows folder: __Shows.');
  });

  test('main folder in use gives the single step that starts with the move, keeping the Add TV shows folder button', () => {
    const steps = tvFolderSteps(detectSetup(folders, check(true), servers));
    expect(steps.youtarr).toEqual([{ text: MAIN_FOLDER_IN_USE_STEP, action: 'addTvFolder', actionLabel: 'Add TV shows folder' }]);
    expect(MAIN_FOLDER_IN_USE_STEP).toBe('Videos are still saved directly in the downloads folder. Adding a TV shows folder starts with '
      + 'moving them into a Videos folder; you review the move first.');
  });

  test('main folder in use lists no media server steps, only when they will appear', () => {
    const steps = tvFolderSteps(detectSetup(folders, check(true), servers));
    expect(steps.servers).toEqual([]);
    expect(steps.serversLater).toBe('The steps for your media servers are shown when the move has finished.');
  });

  test('a TV shows folder that can be added gets the media server steps and no later note', () => {
    const steps = tvFolderSteps(detectSetup([f('', { isDefault: false }), f('Kids', { channels: 1 })], check(false), servers));
    expect(steps.servers.map((group) => group.name)).toEqual(['Jellyfin']);
    expect(steps.serversLater).toBeNull();
  });

  test('otherwise Youtarr has two steps, the first adds a TV shows folder and the second says a switch moves downloads', () => {
    const steps = tvFolderSteps(detectSetup([f('', { isDefault: false }), f('Kids', { channels: 1 })], null, []));
    expect(steps.youtarr.map((step) => step.text)).toEqual([
      'Add a TV shows folder.',
      'Switch the channels you want as shows: Channel Settings > TV Show > TV show.',
    ]);
    expect(steps.youtarr[1].note).toBe('A channel that already has downloaded videos moves them when it switches; you review the move first.');
    expect(steps.youtarr[0].note).toBeUndefined();
    expect(steps.youtarr[0]).toMatchObject({ action: 'addTvFolder', actionLabel: 'Add TV shows folder' });
  });

  test('a whole-folder Jellyfin library gets the edit step with the server paths of both Videos folders', () => {
    const setup = detectSetup([f(''), f('Kids', { channels: 1 }), f('Videos', { channels: 2 })],
      check(true, 'Q:\\Youtube_test', 'Q:\\Youtube_test'), servers);
    const [edit, add] = tvFolderSteps(setup).servers[0].steps;
    expect(edit).toMatchObject({
      text: 'Edit YouTube: remove Q:\\Youtube_test and add your Videos folders:',
      paths: [{ text: 'Q:\\Youtube_test\\__Kids', copyable: true }, { text: 'Q:\\Youtube_test\\__Videos', copyable: true }],
      after: 'It keeps its type.',
    });
    expect(add.text).toBe('Add a Shows library for the new TV shows folder only:');
    expect(add.setup?.path).toEqual({ text: 'the new TV shows folder, as Jellyfin sees it', copyable: false });
  });

  test('a whole-folder library with no Videos folder in use says so in one sentence', () => {
    const [edit] = tvFolderSteps(detectSetup([f('')], check(true), servers)).servers[0].steps;
    expect(edit.text).toBe('Edit YouTube: remove /yt and add your Videos folders instead. It keeps its type.');
  });

  test('a server with no library found also needs one for the Videos folders', () => {
    const steps = tvFolderSteps(detectSetup([f('Kids', { channels: 1 })], check(false), servers)).servers[0].steps;
    expect(steps.map((step) => step.text)).toEqual([
      'Add a Shows library for the new TV shows folder only:',
      'Your Videos folders need a Movies library too.',
    ]);
  });

  test('without servers the steps cover each server type', () => {
    const steps = tvFolderSteps(detectSetup([f(''), f('Kids', { channels: 1 })], null, []));
    expect(steps.servers.map((group) => group.name)).toEqual(['Plex', 'Jellyfin', 'Emby']);
  });
});
