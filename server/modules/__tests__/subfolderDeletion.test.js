const { deletionBlockers, deletionBlockReason } = require('../subfolderDeletion');

const unused = { channels: 0, playlists: 0, isDefault: false, hasFiles: false, fileCount: 0 };

describe('deletionBlockers', () => {
  test('lists every blocker in order for a folder with everything', () => {
    const blockers = deletionBlockers({
      channels: 2, playlists: 1, isDefault: true, isNewChannelStart: true, hasFiles: true, fileCount: 7,
    });

    expect(blockers).toEqual([
      { code: 'channels', count: 2 },
      { code: 'playlists', count: 1 },
      { code: 'default' },
      { code: 'newChannels' },
      { code: 'files', count: 7 },
    ]);
  });

  test('the folder new channels start in blocks', () => {
    expect(deletionBlockers({ ...unused, isNewChannelStart: true })).toEqual([{ code: 'newChannels' }]);
  });

  test('has no blocker for an unused, empty folder', () => {
    expect(deletionBlockers(unused)).toEqual([]);
  });

  test('videos on record block even when the directory reads empty', () => {
    expect(deletionBlockers({ ...unused, hasFiles: false, fileCount: 3 })).toEqual([{ code: 'files', count: 3 }]);
  });

  test('files on disk with no videos on record block with a count of 0', () => {
    expect(deletionBlockers({ ...unused, hasFiles: true, fileCount: 0 })).toEqual([{ code: 'files', count: 0 }]);
  });
});

describe('deletionBlockReason', () => {
  test('is null when nothing blocks', () => {
    expect(deletionBlockReason(unused)).toBeNull();
  });

  test('names the channels first', () => {
    expect(deletionBlockReason({ channels: 2, playlists: 1, isDefault: true, hasFiles: true, fileCount: 7 }))
      .toBe('Subfolder is in use by 2 channel(s)');
  });

  test('names the playlists when no channel uses the folder', () => {
    expect(deletionBlockReason({ ...unused, playlists: 3, isDefault: true }))
      .toBe('Subfolder is in use by 3 playlist(s)');
  });

  test('names the global default before files', () => {
    expect(deletionBlockReason({ ...unused, isDefault: true, hasFiles: true }))
      .toBe('Subfolder is the global default and cannot be deleted');
  });

  test('names the folder new channels start in before files', () => {
    expect(deletionBlockReason({ ...unused, isNewChannelStart: true, hasFiles: true }))
      .toBe('New channels start as TV shows in this subfolder, so it cannot be deleted');
  });

  test('names the files last', () => {
    expect(deletionBlockReason({ ...unused, fileCount: 2 }))
      .toBe('Subfolder still contains downloaded files and cannot be deleted');
  });
});
