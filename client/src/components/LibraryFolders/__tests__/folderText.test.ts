import { deleteReasons, rowSummary, showsCount } from '../folderText';
import type { LibraryFolder } from '../../../types/tvShows';

const f = (name: string, extra: Partial<LibraryFolder> = {}): LibraryFolder => ({
  name, layout: 'videos', isDefault: false, hasFiles: false, channels: 0, deleteBlockers: [], deletable: true, ...extra,
});

describe('folderText', () => {
  test('row summaries per state', () => {
    expect(rowSummary(f('Kids', { isDefault: true, channels: 24, channelsChosen: 3, channelsFollowing: 21, playlists: 1, fileCount: 1208 })))
      .toBe('3 chose this folder, 21 follow the default - 1 playlist - 1,208 videos on disk');
    expect(rowSummary(f('TV', { layout: 'tv', channels: 4, fileCount: 233 })))
      .toBe('4 channels - 233 episodes on disk');
    expect(rowSummary(f('Old', { fileCount: 31, hasFiles: true })))
      .toBe('Nothing downloads here now - 31 videos on disk');
    expect(rowSummary(f('Raw', { hasFiles: true, fileCount: 0 })))
      .toBe("Nothing downloads here now - Holds files Youtarr doesn't track");
    expect(rowSummary(f(''))).toBe('Nothing saved here - Downloads go to subfolders');
    expect(rowSummary(f('New', { isDefault: true }))).toBe('Nothing downloaded yet');
    expect(rowSummary(f('Gone', { deletable: false, deleteBlockers: [{ code: 'playlists', count: 1 }] })))
      .toBe('Unused - Empty - 1 playlist saves here');
    expect(rowSummary(f('Spare'))).toBe('Unused - Empty');
  });

  test('delete reasons for a TV shows folder name the channels and the episodes', () => {
    const folder = f('TV', {
      layout: 'tv', deletable: false, fileCount: 58, channels: 2,
      deleteBlockers: [{ code: 'channels', count: 2 }, { code: 'files', count: 58 }],
    });
    expect(deleteReasons(folder)).toEqual(['2 channels download here', 'it holds 58 downloaded episodes']);
  });

  test('delete reasons cover one channel, playlists, the default folder and untracked files', () => {
    expect(deleteReasons(f('A', { deleteBlockers: [{ code: 'channels', count: 1 }] }))).toEqual(['1 channel downloads here']);
    expect(deleteReasons(f('A', { deleteBlockers: [{ code: 'playlists', count: 3 }] }))).toEqual(['3 playlists save here']);
    expect(deleteReasons(f('A', { deleteBlockers: [{ code: 'playlists', count: 1 }] }))).toEqual(['1 playlist saves here']);
    expect(deleteReasons(f('A', { deleteBlockers: [{ code: 'default' }] }))).toEqual(["it's the default folder"]);
    expect(deleteReasons(f('A', { deleteBlockers: [{ code: 'files' }] }))).toEqual(['it still holds files on disk']);
  });

  test('delete reasons name the folder new channels start in, after the default folder', () => {
    expect(deleteReasons(f('A', { deleteBlockers: [{ code: 'default' }, { code: 'newChannels' }] })))
      .toEqual(["it's the default folder", 'new channels start in it']);
  });

  test('counts a TV channel\'s shows, and says nothing for none', () => {
    expect(showsCount(1)).toBe('1 show');
    expect(showsCount(2)).toBe('2 shows');
    expect(showsCount(1200)).toBe('1,200 shows');
    expect(showsCount(0)).toBeNull();
  });
});
