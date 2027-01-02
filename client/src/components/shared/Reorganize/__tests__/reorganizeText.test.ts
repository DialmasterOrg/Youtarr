import {
  applyLabel, cannotMoveHeading, channelLines, countOf, dialogTitle, duplicatesLine, failureLine, folderLabel, genericEditLine, libraryEditLine, mainFolderLines,
  MAIN_FOLDER_FIRST_STEP, NO_UNDO, nothingMovedLine, notMovedLine, problemLine, problemReason, progressLine, resultLines, scanLine,
  runTitle, staysLine, staysNote, titleShowLines, watchRestoreLine, watchStateLines, bannerMovingLine,
} from '../reorganizeText';
import type {
  ChannelReorganizePreview, MainFolderReorganizePreview, ReorganizeRun, TitleShowsReorganizePreview,
} from '../../../../types/reorganize';

const channelPreview = (over: Partial<ChannelReorganizePreview> = {}): ChannelReorganizePreview => ({
  kind: 'channel',
  label: 'Rick Astley',
  needed: true,
  change: { kind: 'channel', channelId: 'UC1', subFolder: 'TV Shows' },
  channel: {
    channelId: 'UC1',
    name: 'Rick Astley',
    from: { layout: 'videos', libraryFolder: 'Videos' },
    to: { layout: 'tv', libraryFolder: 'TV Shows' },
    show: { action: 'create', id: null, name: 'Rick Astley', libraryFolder: 'TV Shows', folderName: 'Rick Astley', from: null },
    showFolderMove: null,
  },
  totals: {
    videos: 12, toTv: 10, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, moving: 10, unchanged: 0, problems: 0,
  },
  items: [],
  itemsMore: 0,
  problems: [],
  problemsMore: 0,
  watchState: [],
  blocked: null,
  ...over,
});

// The same move without a TV shows folder: the server answers null in the change and the plan.
const withoutTvFolder = (preview: MainFolderReorganizePreview): MainFolderReorganizePreview => ({
  ...preview, change: { kind: 'mainFolder', tvFolder: null }, mainFolder: { ...preview.mainFolder, tvFolder: null },
});

const mainPreview = (plan: Partial<MainFolderReorganizePreview['mainFolder']> = {}): MainFolderReorganizePreview => ({
  kind: 'mainFolder',
  label: 'the main folder',
  needed: true,
  change: { kind: 'mainFolder', tvFolder: 'TV Shows' },
  totals: { directories: 3, videos: 40 },
  items: [],
  itemsMore: 0,
  problems: [],
  problemsMore: 0,
  watchState: [],
  blocked: null,
  videosFolders: ['Videos'],
  mainFolder: {
    target: 'Videos',
    targetExists: false,
    tvFolder: 'TV Shows',
    settings: { channels: 0, playlists: 0, isDefault: false },
    directories: [
      { name: 'A', destination: 'Videos', channelId: 'UCa', channelName: 'A', videos: 30, merge: false },
      { name: 'B', destination: 'Videos', channelId: null, channelName: null, videos: 8, merge: false },
    ],
    rootFiles: 0,
    joins: [],
    stays: [],
    staysMore: 0,
    totals: { directories: 2, videos: 38 },
    ...plan,
  },
});

const TV = { layout: 'tv' as const, libraryFolder: 'TV Shows' };
const titlePreview = (over: Partial<TitleShowsReorganizePreview> = {}): TitleShowsReorganizePreview => ({
  kind: 'titleShows',
  label: 'Hermitcraft',
  needed: true,
  change: { kind: 'titleShows', channelId: 'UC2', shows: [], overrides: [] },
  channel: { channelId: 'UC2', name: 'Hermitcraft', from: TV, to: TV },
  shows: [{ key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 3 }],
  totals: {
    videos: 9, toTv: 5, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, toShows: 3, duplicates: 0,
    moving: 5, unchanged: 4, problems: 0,
  },
  items: [],
  itemsMore: 0,
  problems: [],
  problemsMore: 0,
  watchState: [],
  blocked: null,
  ...over,
});

const run = (over: Partial<ReorganizeRun> = {}): ReorganizeRun => ({
  id: 4,
  kind: 'channel',
  scope: 'UC1',
  label: 'Rick Astley',
  status: 'completed',
  total: 12,
  moved: 12,
  failed: 0,
  error: null,
  startedAt: null,
  finishedAt: null,
  failures: [],
  failuresOmitted: 0,
  detail: {},
  ...over,
});

describe('reorganizeText', () => {
  test('counts agree with their noun', () => {
    expect(countOf(1, 'video')).toBe('1 video');
    expect(countOf(3, 'video')).toBe('3 videos');
    expect(countOf(2, 'MP3 file')).toBe('2 MP3 files');
  });

  test('labels a folder, and the main folder', () => {
    expect(folderLabel('TV Shows')).toBe('__TV Shows');
    expect(folderLabel('')).toBe('the main folder');
  });

  test('gives each problem its reason', () => {
    expect(problemReason('missing', null)).toBe('Its file is not where Youtarr recorded it.');
    expect(problemReason('collision', '__TV Shows/A/x.mp4')).toBe('Another file is already at __TV Shows/A/x.mp4.');
    expect(problemReason('unreadable', null)).toBe('Youtarr could not read its folder.');
    expect(problemReason('incomplete', null)).toBe('Youtarr could not find all of its files.');
    expect(problemReason('no-name', null)).toBe('Youtarr could not work out its file name.');
    expect(problemReason('no-date', null)).toBe('It has no upload or download date to number it by.');
    expect(problemReason('unsafe-name', null)).toBe('Its name would leave the downloads folder.');
    expect(problemLine({ youtubeId: 'abc', title: null, problem: 'missing', detail: null }))
      .toBe('abc: Its file is not where Youtarr recorded it.');
    expect(cannotMoveHeading(2)).toBe('2 videos cannot move:');
  });

  describe('dialog title', () => {
    test('a Videos channel moves to TV show', () => {
      expect(dialogTitle(channelPreview())).toBe('Move Rick Astley to TV show?');
    });

    test('a TV channel moves back to Videos', () => {
      const preview = channelPreview();
      preview.channel = { ...preview.channel, from: { layout: 'tv', libraryFolder: 'TV Shows' }, to: { layout: 'videos', libraryFolder: 'Videos' } };
      expect(dialogTitle(preview)).toBe('Move Rick Astley back to Videos?');
    });

    test('a TV channel moves to another TV shows folder', () => {
      const preview = channelPreview();
      preview.channel = { ...preview.channel, from: { layout: 'tv', libraryFolder: 'TV Shows' }, to: { layout: 'tv', libraryFolder: 'Kids TV' } };
      expect(dialogTitle(preview)).toBe('Move Rick Astley to __Kids TV?');
    });

    test('the main folder move', () => {
      expect(dialogTitle(mainPreview())).toBe('Move videos out of the main folder?');
    });
  });

  describe('apply button', () => {
    test('counts the videos that move', () => {
      expect(applyLabel(channelPreview())).toBe('Move 10 videos');
    });

    test('names the TV shows folder of a main folder move', () => {
      expect(applyLabel(mainPreview())).toBe('Move and add __TV Shows');
    });

    test('says Switch when nothing of a channel has to move', () => {
      expect(applyLabel(channelPreview({ needed: false }))).toBe('Switch');
    });

    test('never says Switch for a main folder move', () => {
      expect(applyLabel({ ...mainPreview(), needed: false })).toBe('Move and add __TV Shows');
    });

    test('counts the videos of a main folder move without a TV shows folder, in the singular for one', () => {
      expect(applyLabel(withoutTvFolder(mainPreview()))).toBe('Move 40 videos');
      expect(applyLabel({ ...withoutTvFolder(mainPreview()), totals: { directories: 1, videos: 1 } })).toBe('Move 1 video');
    });

    test('names the Videos folder of a main folder move without a TV shows folder that moves no video', () => {
      expect(applyLabel({ ...withoutTvFolder(mainPreview()), totals: { directories: 0, videos: 0 } })).toBe('Switch to __Videos');
      expect(applyLabel({ ...withoutTvFolder(mainPreview({ target: 'Media' })), totals: { directories: 0, videos: 0 } })).toBe('Switch to __Media');
    });
  });

  test('a channel moving to TV leads with where its videos go and lists the notes that apply', () => {
    const preview = channelPreview({
      totals: {
        videos: 12, toTv: 10, toVideos: 0, otherFolders: 2, adopted: 4, downloadTime: 3, audioToTv: 1, moving: 10, unchanged: 2, problems: 0,
      },
    });
    expect(channelLines(preview)).toEqual([
      '10 downloaded videos move to __TV Shows/Rick Astley/ and are renamed as episodes: a season per upload year, numbered by upload time.',
      '2 of them are saved in other folders today and move too.',
      '2 are already in place.',
      '4 keep the episode number in their file name.',
      '1 MP3 file moves too; TV libraries do not show it.',
      '3 have no upload time and are numbered by download time.',
    ]);
  });

  test('a TV channel moving back to Videos gets its regular file names back', () => {
    const preview = channelPreview({
      items: [{ youtubeId: 'a', title: 'A', from: '__TV Shows/Rick/Season 2024/x.mp4', to: '__Videos/RickAstleyYT/A [a]/A [a].mp4', episode: null, flags: [] }],
    });
    preview.channel = { ...preview.channel, from: { layout: 'tv', libraryFolder: 'TV Shows' }, to: { layout: 'videos', libraryFolder: 'Videos' }, show: null };
    expect(channelLines(preview)[0]).toBe('10 downloaded episodes move to __Videos/RickAstleyYT/ and get their regular file names back. '
      + 'Their episode numbers are kept for later.');
  });

  test('a show folder moving between TV shows folders moves as it is', () => {
    const preview = channelPreview();
    preview.channel = {
      ...preview.channel,
      from: { layout: 'tv', libraryFolder: 'TV Shows' },
      to: { layout: 'tv', libraryFolder: 'Kids TV' },
      show: { action: 'move', id: 3, name: 'Rick', libraryFolder: 'Kids TV', folderName: 'Rick', from: { libraryFolder: 'TV Shows', folderName: 'Rick' } },
      showFolderMove: { from: '__TV Shows/Rick', to: '__Kids TV/Rick', videos: 12 },
    };
    expect(channelLines(preview)[0]).toBe('The show folder Rick moves from __TV Shows to __Kids TV as it is. Nothing is renamed.');
  });

  test('a show folder that takes another name in the destination says so', () => {
    const preview = channelPreview();
    preview.channel = {
      ...preview.channel,
      from: { layout: 'tv', libraryFolder: 'TV Shows' },
      to: { layout: 'tv', libraryFolder: 'Kids TV' },
      show: { action: 'move', id: 3, name: 'Rick', libraryFolder: 'Kids TV', folderName: 'Rick (2)', from: { libraryFolder: 'TV Shows', folderName: 'Rick' } },
      showFolderMove: { from: '__TV Shows/Rick', to: '__Kids TV/Rick (2)', videos: 12 },
    };
    expect(channelLines(preview)[0])
      .toBe('The show folder Rick moves from __TV Shows to __Kids TV and is named Rick (2) there. No episode file is renamed.');
  });

  test('the lead counts what moves, the number the apply button shows', () => {
    const preview = channelPreview({
      totals: {
        videos: 12, toTv: 7, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, moving: 7, unchanged: 3, problems: 2,
      },
    });
    expect(channelLines(preview)[0]).toMatch(/^7 downloaded videos move to /);
    expect(applyLabel(preview)).toBe('Move 7 videos');
  });

  test('a channel review with nothing to move says so, then what is in place', () => {
    const preview = channelPreview({
      needed: false,
      totals: {
        videos: 4, toTv: 0, toVideos: 0, otherFolders: 0, adopted: 0, downloadTime: 0, audioToTv: 0, moving: 0, unchanged: 4, problems: 0,
      },
    });
    expect(channelLines(preview)).toEqual(['Nothing has to move.', '4 are already in place.']);
  });

  test('says that only videos that fail to move are listed afterwards', () => {
    expect(NO_UNDO).toBe('There is no automatic undo. Videos that fail to move are listed afterwards with Retry.');
  });

  describe('main folder move', () => {
    test('starts with the required first step, then what moves into a new Videos folder', () => {
      expect(mainFolderLines(mainPreview({ settings: { channels: 3, playlists: 2, isDefault: true } }))).toEqual([
        MAIN_FOLDER_FIRST_STEP,
        '2 folders (38 videos) move into __Videos, keeping their names.',
        'Youtarr creates __Videos.',
        '3 channels and 2 playlists that save to the main folder switch to __Videos.',
        'The default folder becomes __Videos.',
        'When the move is complete, Youtarr creates the TV shows folder __TV Shows.',
      ]);
      expect(MAIN_FOLDER_FIRST_STEP).toBe('This is a required first step. A TV shows folder cannot sit beside videos saved directly in the '
        + "downloads folder: Jellyfin and Emby leave a library empty when its folder is inside another library's folder.");
    });

    test('merges into an existing Videos folder, and names root videos and joins', () => {
      const lines = mainFolderLines(mainPreview({
        targetExists: true,
        rootFiles: 2,
        directories: [
          { name: 'A', destination: 'Videos', channelId: 'UCa', channelName: 'A', videos: 30, merge: true },
          { name: 'K', destination: 'Kids', channelId: 'UCk', channelName: 'Kids Channel', videos: 3, merge: true },
        ],
        joins: [{ channelName: 'Kids Channel', destination: 'Kids', videos: 3 }],
      }));
      expect(lines).toContain('1 folder (30 videos) moves into __Videos, keeping its name.');
      expect(lines).toContain('__Videos already exists; folders are merged into it and nothing is overwritten.');
      expect(lines).toContain('2 videos saved directly in the downloads folder move into __Videos too.');
      expect(lines).toContain("1 channel's older videos join its own folder: Kids Channel to __Kids (3).");
    });

    test('without a TV shows folder: its own introduction, and no TV shows folder created', () => {
      expect(mainFolderLines(withoutTvFolder(mainPreview({ settings: { channels: 3, playlists: 0, isDefault: true } })))).toEqual([
        'Your videos move out of the downloads folder itself into a Videos folder. It is also the first step before a TV shows '
          + 'folder can be added.',
        '2 folders (38 videos) move into __Videos, keeping their names.',
        'Youtarr creates __Videos.',
        '3 channels that save to the main folder switch to __Videos.',
        'The default folder becomes __Videos.',
      ]);
    });

    test('without a TV shows folder and no video to move: nothing has to move, and the settings that switch', () => {
      const preview = withoutTvFolder(mainPreview({
        directories: [], rootFiles: 0, settings: { channels: 2, playlists: 0, isDefault: true }, totals: { directories: 0, videos: 0 },
      }));
      expect(mainFolderLines({ ...preview, needed: false, totals: { directories: 0, videos: 0 } })).toEqual([
        'Your videos move out of the downloads folder itself into a Videos folder. It is also the first step before a TV shows '
          + 'folder can be added.',
        'Nothing has to move.',
        'Youtarr creates __Videos.',
        '2 channels that save to the main folder switch to __Videos.',
        'The default folder becomes __Videos.',
      ]);
    });

    test('a named Videos folder is the one every line names', () => {
      const lines = mainFolderLines(mainPreview({
        target: 'Media', settings: { channels: 1, playlists: 0, isDefault: true },
        directories: [{ name: 'A', destination: 'Media', channelId: 'UCa', channelName: 'A', videos: 3, merge: false }],
      }));
      expect(lines).toContain('1 folder (3 videos) moves into __Media, keeping its name.');
      expect(lines).toContain('Youtarr creates __Media.');
      expect(lines).toContain('The default folder becomes __Media.');
    });

    test('names what stays, and where it will no longer appear', () => {
      expect(staysLine(['Stray', 'Old'], 0)).toBe('These stay in the main folder: Stray, Old');
      expect(staysLine(['Stray'], 4)).toBe('These stay in the main folder: Stray and 4 more');
      expect(staysNote(['Plex', 'Jellyfin'])).toBe('Youtarr has no videos in them. After you narrow your library they will no longer appear in Plex and Jellyfin.');
      expect(staysNote([])).toBe('Youtarr has no videos in them.');
      expect(staysNote(null)).toBe('Youtarr has no videos in them. After you narrow your library they will no longer appear in your media server.');
    });
  });

  describe('watch state', () => {
    test('a server that shows moved files as new', () => {
      const preview = channelPreview({ watchState: [{ serverType: 'jellyfin', videos: 5, users: 2, restores: 'push' }] });
      expect(watchStateLines(preview)).toEqual([
        '5 watched or in-progress videos on Jellyfin: Jellyfin will show the moved files as new. Youtarr restores their watch state '
          + 'after Jellyfin scans them; this can take a few minutes.',
      ]);
    });

    test('Plex in a channel move restores only the owner', () => {
      const preview = channelPreview({ watchState: [{ serverType: 'plex', videos: 1, users: 1, restores: 'push' }] });
      expect(watchStateLines(preview)).toContain("Only the Plex owner's watch state is restored on Plex.");
    });

    test('Plex keeps it through a main folder move', () => {
      const preview = { ...mainPreview(), watchState: [{ serverType: 'plex' as const, videos: 7, users: 1, restores: 'kept' as const }] };
      expect(watchStateLines(preview)).toEqual(['Plex keeps watch state through this move.']);
    });

    test('a run waiting for the scan, a server that still lists the old place, and a finished restore', () => {
      expect(watchRestoreLine({ serverType: 'jellyfin', held: 40, restored: 31, pending: 9, unchanged: 0 }))
        .toBe('Watch state: 31 of 40 restored on Jellyfin; waiting for Jellyfin to scan the new files.');
      expect(watchRestoreLine({ serverType: 'jellyfin', held: 40, restored: 31, pending: 9, unchanged: 9 }))
        .toBe('Watch state: 31 of 40 restored on Jellyfin; Jellyfin still lists the other 9 at their old place, with their watch state.');
      expect(watchRestoreLine({ serverType: 'emby', held: 5, restored: 5, pending: 0, unchanged: 0 }))
        .toBe('Watch state restored on Emby (5 videos).');
    });

    test('one video still listed at its old place', () => {
      expect(watchRestoreLine({ serverType: 'jellyfin', held: 3, restored: 2, pending: 1, unchanged: 1 }))
        .toBe('Watch state: 2 of 3 restored on Jellyfin; Jellyfin still lists the other 1 at its old place, with its watch state.');
    });
  });

  test('progress counts videos, or folders in a main folder move', () => {
    expect(progressLine('channel', 3, 10)).toBe('Moving 3 of 10 videos...');
    expect(progressLine('mainFolder', 2, 5)).toBe('Moving folder 2 of 5...');
    expect(bannerMovingLine({ runId: 1, kind: 'channel', scope: 'UC1', label: 'X', status: 'running', total: 10, moved: 3, failed: 1 }))
      .toBe('Moving videos: 4 of 10');
    expect(notMovedLine(1)).toBe('1 video not moved yet');
  });

  test('the banner counts folders for a main folder move', () => {
    expect(bannerMovingLine({ runId: 1, kind: 'mainFolder', scope: '', label: 'the main folder', status: 'running', total: 10, moved: 3, failed: 1 }))
      .toBe('Moving folders: 4 of 10');
    expect(notMovedLine(2, 'mainFolder')).toBe('2 folders not moved yet');
    expect(notMovedLine(1, 'mainFolder')).toBe('1 folder not moved yet');
    expect(notMovedLine(2, 'channel')).toBe('2 videos not moved yet');
  });

  describe('result', () => {
    test('a completed channel move', () => {
      expect(resultLines(run())).toEqual(['Youtarr moved 12 videos.']);
    });

    test('a partial channel move', () => {
      expect(resultLines(run({ status: 'partial', moved: 10, failed: 2 }))).toEqual(['2 videos not moved yet']);
    });

    test('a channel move that moved nothing says, from the run, where its videos still are', () => {
      const detail = { from: { layout: 'videos' as const, libraryFolder: 'Videos' }, to: { layout: 'tv' as const, libraryFolder: 'TV Shows' } };
      expect(resultLines(run({ status: 'failed', moved: 0, failed: 12, detail }))).toEqual([
        'This channel is set to TV show, but its existing videos are still in __Videos. Retry, or switch it back to Videos.',
      ]);
      expect(nothingMovedLine('videos', 'TV Shows'))
        .toBe('This channel is set to Videos, but its existing videos are still in __TV Shows. Retry, or switch it back to TV show.');
    });

    test('a retry that moved nothing after earlier runs of the move moved videos counts what did not move', () => {
      const detail = {
        from: { layout: 'videos' as const, libraryFolder: 'Videos' }, to: { layout: 'tv' as const, libraryFolder: 'TV Shows' }, movedBefore: 95,
      };
      expect(resultLines(run({ status: 'failed', moved: 0, failed: 5, detail }))).toEqual(['5 videos not moved yet']);
      expect(resultLines(run({ status: 'failed', moved: 0, failed: 5, detail: { ...detail, movedBefore: 0 } }))).toEqual([
        'This channel is set to TV show, but its existing videos are still in __Videos. Retry, or switch it back to Videos.',
      ]);
    });

    test('a run that moved nothing without its folders on record counts what did not move', () => {
      expect(resultLines(run({ status: 'failed', moved: 0, failed: 12 }))).toEqual(['12 videos not moved yet']);
    });

    test('a move between two TV shows folders that moved nothing counts what did not move', () => {
      const detail = { from: { layout: 'tv' as const, libraryFolder: 'TV Shows' }, to: { layout: 'tv' as const, libraryFolder: 'Kids TV' } };
      expect(resultLines(run({ status: 'failed', moved: 0, failed: 12, detail }))).toEqual(['12 videos not moved yet']);
    });

    describe('a main folder move', () => {
      const base = { target: 'Videos', tvFolder: 'TV Shows', tvFolderCreated: true };
      const mainRun = (overrides: Partial<ReorganizeRun>) => run({ kind: 'mainFolder', scope: '', ...overrides });
      // Chan A into __Videos, Chan K into __Issue1100, 3 videos saved directly in the downloads folder.
      const detail = {
        ...base,
        videos: 8,
        destinations: [{ folder: 'Issue1100', folders: 1, videos: 2 }, { folder: 'Videos', folders: 1, videos: 3 }],
        looseVideos: 3,
      };

      test('names each place things went, the target first, then the videos saved directly in the downloads folder', () => {
        expect(resultLines(mainRun({ total: 5, moved: 5, detail }))).toEqual([
          'Youtarr moved 1 folder (3 videos) into __Videos.',
          'Youtarr moved 1 folder (2 videos) into __Issue1100.',
          'Youtarr moved 3 videos saved directly in the downloads folder into __Videos.',
          'Youtarr created the TV shows folder __TV Shows.',
        ]);
      });

      test('sorts the other Videos folders by name and counts in the plural', () => {
        const destinations = [
          { folder: 'Kids', folders: 2, videos: 7 }, { folder: 'Videos', folders: 12, videos: 340 }, { folder: 'Archive', folders: 1, videos: 1 },
        ];
        expect(resultLines(mainRun({ total: 15, moved: 15, detail: { ...base, videos: 348, destinations, looseVideos: 0 } }))).toEqual([
          'Youtarr moved 12 folders (340 videos) into __Videos.',
          'Youtarr moved 1 folder (1 video) into __Archive.',
          'Youtarr moved 2 folders (7 videos) into __Kids.',
          'Youtarr created the TV shows folder __TV Shows.',
        ]);
      });

      test('names the videos a folder that failed part way left in a Videos folder without counting it as a folder', () => {
        const destinations = [{ folder: 'Videos', folders: 0, videos: 2 }];
        expect(resultLines(mainRun({
          status: 'partial', total: 1, moved: 0, failed: 1, detail: { ...base, videos: 2, destinations, looseVideos: 0 },
        }))).toEqual([
          'Youtarr moved 2 videos into __Videos.',
          'Youtarr created the TV shows folder __TV Shows.',
          'Not moved yet:',
        ]);
      });

      test('says only that the TV shows folder was created when nothing moved', () => {
        expect(resultLines(mainRun({ total: 0, moved: 0, detail: { ...base, videos: 0, destinations: [], looseVideos: 0 } })))
          .toEqual(['Youtarr created the TV shows folder __TV Shows.']);
        expect(resultLines(mainRun({ total: 0, moved: 0, detail: { ...base, videos: 0 } })))
          .toEqual(['Youtarr created the TV shows folder __TV Shows.']);
      });

      test('names what did not move once the TV shows folder was created', () => {
        expect(resultLines(mainRun({
          status: 'partial', total: 6, moved: 5, failed: 1, detail,
        }))).toEqual([
          'Youtarr moved 1 folder (3 videos) into __Videos.',
          'Youtarr moved 1 folder (2 videos) into __Issue1100.',
          'Youtarr moved 3 videos saved directly in the downloads folder into __Videos.',
          'Youtarr created the TV shows folder __TV Shows.',
          'Not moved yet:',
        ]);
      });

      test('says why the TV shows folder was not created while something did not move', () => {
        expect(resultLines(mainRun({ status: 'partial', total: 7, moved: 5, failed: 2, detail: { ...detail, tvFolderCreated: false } })))
          .toEqual(['2 folders not moved yet, so __TV Shows was not created. Retry finishes the move.']);
      });

      test('names where things went without the TV shows folder line when it was not created', () => {
        expect(resultLines(mainRun({ status: 'partial', total: 5, moved: 5, detail: { ...detail, tvFolderCreated: false } }))).toEqual([
          'Youtarr moved 1 folder (3 videos) into __Videos.',
          'Youtarr moved 1 folder (2 videos) into __Issue1100.',
          'Youtarr moved 3 videos saved directly in the downloads folder into __Videos.',
        ]);
      });

      test('counts out of the main folder when the breakdown does not add up to the run, as after a restart', () => {
        expect(resultLines(mainRun({ total: 7, moved: 7, detail: { ...detail, videos: 12 } }))).toEqual([
          'Youtarr moved 7 folders (12 videos) out of the main folder.',
          'Youtarr created the TV shows folder __TV Shows.',
        ]);
        expect(resultLines(mainRun({ total: 7, moved: 7, detail }))).toEqual([
          'Youtarr moved 7 folders (8 videos) out of the main folder.',
          'Youtarr created the TV shows folder __TV Shows.',
        ]);
      });

      describe('without a TV shows folder', () => {
        const noTv = { ...detail, tvFolder: null, tvFolderCreated: false };

        test('a completed move names where things went and no TV shows folder', () => {
          expect(resultLines(mainRun({ total: 5, moved: 5, detail: noTv }))).toEqual([
            'Youtarr moved 1 folder (3 videos) into __Videos.',
            'Youtarr moved 1 folder (2 videos) into __Issue1100.',
            'Youtarr moved 3 videos saved directly in the downloads folder into __Videos.',
          ]);
        });

        test('a partial move heads what did not move instead of saying a TV shows folder was not created', () => {
          expect(resultLines(mainRun({ status: 'partial', total: 6, moved: 5, failed: 1, detail: noTv }))).toEqual([
            'Youtarr moved 1 folder (3 videos) into __Videos.',
            'Youtarr moved 1 folder (2 videos) into __Issue1100.',
            'Youtarr moved 3 videos saved directly in the downloads folder into __Videos.',
            'Not moved yet:',
          ]);
        });

        test('a move that moved nothing counts what did not move', () => {
          expect(resultLines(mainRun({ status: 'failed', total: 2, moved: 0, failed: 2, detail: { target: 'Videos', tvFolder: null, tvFolderCreated: false } })))
            .toEqual(['2 folders not moved yet.']);
          expect(resultLines(mainRun({
            status: 'failed', total: 1, moved: 0, failed: 1,
            detail: { target: 'Videos', tvFolder: null, tvFolderCreated: false, videos: 0, destinations: [], looseVideos: 0 },
          }))).toEqual(['1 folder not moved yet.']);
        });

        test('a completed move with nothing to move says so', () => {
          expect(resultLines(mainRun({
            total: 0, moved: 0, detail: { target: 'Videos', tvFolder: null, tvFolderCreated: false, videos: 0, destinations: [], looseVideos: 0 },
          }))).toEqual(['Nothing has to move.']);
          expect(resultLines(mainRun({ total: 0, moved: 0, detail: { target: 'Videos', tvFolder: null, tvFolderCreated: false } })))
            .toEqual(['Nothing has to move.']);
        });
      });

      test('counts out of the main folder for an older run without a breakdown', () => {
        expect(resultLines(mainRun({ total: 2, moved: 2, detail: { ...base, videos: 5 } }))).toEqual([
          'Youtarr moved 2 folders (5 videos) out of the main folder.',
          'Youtarr created the TV shows folder __TV Shows.',
        ]);
        expect(resultLines(mainRun({ total: 1, moved: 1, detail: { ...base, videos: 1 } })))
          .toEqual(['Youtarr moved 1 folder (1 video) out of the main folder.', 'Youtarr created the TV shows folder __TV Shows.']);
      });

      test('leaves the video count out for an older run without one', () => {
        expect(resultLines(mainRun({ total: 3, moved: 3, detail: base })))
          .toEqual(['Youtarr moved 3 folders out of the main folder.', 'Youtarr created the TV shows folder __TV Shows.']);
        expect(resultLines(mainRun({ status: 'partial', total: 3, moved: 3, detail: { ...base, tvFolderCreated: false } })))
          .toEqual(['Youtarr moved 3 folders out of the main folder.']);
      });
    });

    test('a failure names its video or folder', () => {
      expect(failureLine({ youtubeId: 'a', title: 'First', reason: 'Busy.' })).toBe('First: Busy.');
      expect(failureLine({ name: 'Chan', title: null, reason: 'Busy.' })).toBe('Chan: Busy.');
    });

    test('scan requests', () => {
      expect(scanLine({ serverType: 'jellyfin', ok: true, error: null })).toBe('Youtarr asked Jellyfin to scan.');
      expect(scanLine({ serverType: 'emby', ok: false, error: 'HTTP 401' })).toBe('Youtarr could not ask Emby to scan (HTTP 401). '
        + 'Your step: right-click the library card and choose Scan Library Files.');
    });

    describe('the title', () => {
      const finished = (kind: ReorganizeRun['kind'], status: ReorganizeRun['status']) => (kind === 'mainFolder'
        ? run({ kind, scope: '', label: 'the main folder', status })
        : run({ kind, status }));

      test('a completed main folder move says the videos moved out of it', () => {
        expect(runTitle(finished('mainFolder', 'completed'))).toBe('Videos moved out of the main folder');
      });

      test('a completed main folder move that moved nothing keeps its title', () => {
        expect(runTitle({ ...finished('mainFolder', 'completed'), moved: 0, total: 0 })).toBe('Move of the main folder');
      });

      test.each(['running', 'partial', 'failed'] as const)('a %s main folder move keeps its title', (status) => {
        expect(runTitle(finished('mainFolder', status))).toBe('Move of the main folder');
      });

      test("a channel move's title is unchanged", () => {
        expect(runTitle(finished('channel', 'completed'))).toBe('Move of Rick Astley');
        expect(runTitle(null)).toBe('Move');
      });
    });
  });

  describe('a library edit after a main folder move', () => {
    const edit = { serverType: 'jellyfin' as const, serverName: 'Jellyfin', libraryName: 'Youtarr', location: 'Q:\\Youtube_test' };

    test('names the edit control and the one folder to add', () => {
      expect(libraryEditLine(edit, 1)).toEqual({
        lead: 'In Jellyfin: Dashboard > Libraries, Youtarr > Manage library. Add the folder ',
        tail: ', then remove Q:\\Youtube_test.',
      });
    });

    test('introduces several folders, listed after it', () => {
      expect(libraryEditLine(edit, 2)).toEqual({
        lead: 'In Jellyfin: Dashboard > Libraries, Youtarr > Manage library. Add these folders, then remove Q:\\Youtube_test:',
        tail: '',
      });
    });

    test('uses the menu pieces of each server', () => {
      expect(libraryEditLine({ ...edit, serverType: 'plex', serverName: 'Plex' }, 1).lead)
        .toBe('In Plex: Settings > Manage > Libraries, Youtarr > Edit Library > Add folders. Add the folder ');
      expect(libraryEditLine({ ...edit, serverType: 'emby', serverName: 'Emby' }, 1).lead)
        .toBe('In Emby: Settings > Library, Youtarr > Edit. Add the folder ');
    });

    test('has a conditional generic form on Youtarr\'s own paths', () => {
      expect(genericEditLine('/data/youtube', 1)).toEqual({
        lead: 'If a library on your media server shows your whole downloads folder, edit it: add the folder ',
        tail: ', then remove /data/youtube.',
      });
      expect(genericEditLine('/data/youtube', 2)).toEqual({
        lead: 'If a library on your media server shows your whole downloads folder, edit it. Add these folders, then remove /data/youtube:',
        tail: '',
      });
    });
  });

  describe("a change to a channel's shows", () => {
    test("asks whether to move the channel's videos to match its shows", () => {
      expect(dialogTitle(titlePreview())).toBe("Move Hermitcraft's videos to match its shows?");
    });

    test('the button counts the videos that move', () => {
      expect(applyLabel(titlePreview())).toBe('Move 5 videos');
    });

    test('the button saves the shows when no video can move', () => {
      const preview = titlePreview({ totals: { ...titlePreview().totals, toShows: 0, moving: 0, problems: 2 } });
      expect(applyLabel(preview)).toBe('Save the shows');
    });

    test('says per show what moves into it, what it renumbers and what goes back, then the notes', () => {
      const preview = titlePreview({
        shows: [
          { key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 3, arriving: 3, renumbered: 0, leaving: 0, folderChanged: false },
          { key: 'title:2', name: 'Life Series', folderName: 'Life Series', action: 'keep', items: 2, arriving: 0, renumbered: 2, leaving: 0, folderChanged: false },
          { key: 'title:3', name: 'Decked Out', folderName: 'Decked Out 2', action: 'rename', items: 5, arriving: 1, renumbered: 4, leaving: 1, folderChanged: true },
          { key: 'title:4', name: 'Old Show', folderName: 'Old Show', action: 'remove', items: 0, arriving: 0, renumbered: 0, leaving: 2, folderChanged: false },
        ],
        totals: { ...titlePreview().totals, downloadTime: 1, uploadDateOnly: 2, duplicates: 1, unchanged: 4 },
      });
      expect(titleShowLines(preview)).toEqual([
        '3 downloaded videos move into Recaps (__TV Shows/Recaps/) and are renamed as its episodes.',
        '2 downloaded episodes of Life Series get new episode numbers and file names.',
        "Decked Out's folder becomes __TV Shows/Decked Out 2/; its 4 downloaded episodes move there.",
        '1 downloaded video moves into Decked Out (__TV Shows/Decked Out 2/) and is renamed as its episode.',
        "1 downloaded episode of Decked Out goes back to Hermitcraft's own show, numbered by upload time.",
        "2 downloaded episodes of Old Show go back to Hermitcraft's own show, numbered by upload time.",
        '4 are already in place.',
        '1 has no upload time and is numbered by download time.',
        '2 have only an upload day on record and are numbered from it.',
        '1 downloaded video holds an episode number another video already has. '
          + "It goes to Hermitcraft's own show and is listed as a duplicate.",
      ]);
    });

    test('singular and plural forms of the lines per show', () => {
      const preview = titlePreview({
        shows: [
          { key: 'title:2', name: 'Life Series', folderName: 'Life', action: 'rename', items: 1, arriving: 0, renumbered: 1, leaving: 0, folderChanged: true },
          { key: 'title:3', name: 'Recaps', folderName: 'Recaps', action: 'keep', items: 3, arriving: 2, renumbered: 1, leaving: 3, folderChanged: false },
        ],
        totals: { ...titlePreview().totals, unchanged: 1, uploadDateOnly: 1 },
      });
      expect(titleShowLines(preview)).toEqual([
        "Life Series's folder becomes __TV Shows/Life/; its 1 downloaded episode moves there.",
        '1 downloaded episode of Recaps gets a new episode number and file name.',
        '2 downloaded videos move into Recaps (__TV Shows/Recaps/) and are renamed as its episodes.',
        "3 downloaded episodes of Recaps go back to Hermitcraft's own show, numbered by upload time.",
        '1 is already in place.',
        '1 has only an upload day on record and is numbered from it.',
      ]);
    });

    test('a removed show only sends its episodes back', () => {
      const preview = titlePreview({
        shows: [{ key: 'title:4', name: 'Old Show', folderName: 'Old Show', action: 'remove', items: 1, arriving: 1, renumbered: 1, leaving: 1, folderChanged: true }],
        totals: { ...titlePreview().totals, moving: 1, unchanged: 0 },
      });
      expect(titleShowLines(preview)).toEqual([
        "1 downloaded episode of Old Show goes back to Hermitcraft's own show, numbered by upload time.",
      ]);
    });

    test('a show without its counts on record says nothing of it', () => {
      const preview = titlePreview({ totals: { ...titlePreview().totals, moving: 0, unchanged: 0 } });
      expect(titleShowLines(preview)).toEqual([]);
    });

    test('names the moves no show line covers, then the notes the channel review gives for the same totals', () => {
      const preview = titlePreview({
        shows: [{ key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 3, arriving: 3, renumbered: 0, leaving: 0, folderChanged: false }],
        totals: { ...titlePreview().totals, moving: 4, otherFolders: 1, unchanged: 5 },
      });
      expect(titleShowLines(preview)).toEqual([
        '3 downloaded videos move into Recaps (__TV Shows/Recaps/) and are renamed as its episodes.',
        "1 more downloaded video moves into Hermitcraft's own show.",
        '1 of them is saved in another folder today and moves too.',
        '5 are already in place.',
      ]);
      expect(applyLabel(preview)).toBe('Move 4 videos');
    });

    test('counts the other moves in the plural, with the file name and MP3 notes', () => {
      const preview = titlePreview({
        shows: [{ key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 3, arriving: 3, renumbered: 0, leaving: 0, folderChanged: false }],
        totals: { ...titlePreview().totals, moving: 7, otherFolders: 2, unchanged: 0, adopted: 2, audioToTv: 1 },
      });
      expect(titleShowLines(preview)).toEqual([
        '3 downloaded videos move into Recaps (__TV Shows/Recaps/) and are renamed as its episodes.',
        "4 more downloaded videos move into Hermitcraft's own show.",
        '2 of them are saved in other folders today and move too.',
        '2 keep the episode number in their file name.',
        '1 MP3 file moves too; TV libraries do not show it.',
      ]);
    });

    test('names no other moves when the show lines and the duplicates cover them all', () => {
      const preview = titlePreview({
        shows: [
          { key: 'new:0', name: 'Recaps', folderName: 'Recaps', action: 'create', items: 3, arriving: 3, renumbered: 0, leaving: 0, folderChanged: false },
          { key: 'title:4', name: 'Old Show', folderName: 'Old Show', action: 'remove', items: 0, arriving: 0, renumbered: 0, leaving: 2, folderChanged: false },
        ],
        totals: { ...titlePreview().totals, moving: 6, duplicates: 1, unchanged: 0 },
      });
      expect(titleShowLines(preview).join(' ')).not.toMatch(/more downloaded/);
    });

    test('progress and the banner count videos', () => {
      expect(progressLine('titleShows', 3, 10)).toBe('Moving 3 of 10 videos...');
      expect(bannerMovingLine({ runId: 2, kind: 'titleShows', scope: 'UC2', label: 'Hermitcraft', status: 'running', total: 10, moved: 3, failed: 1 }))
        .toBe('Moving videos: 4 of 10');
      expect(notMovedLine(2, 'titleShows')).toBe('2 videos not moved yet');
    });

    test("says which downloaded videos lose their episode number and go to the channel's own show", () => {
      expect(duplicatesLine(2, 'Hermitcraft')).toBe('2 downloaded videos hold an episode number another video already has. '
        + "They go to Hermitcraft's own show and are listed as duplicates.");
      expect(duplicatesLine(1, 'Hermitcraft')).toBe('1 downloaded video holds an episode number another video already has. '
        + "It goes to Hermitcraft's own show and is listed as a duplicate.");
    });

    describe('a channel with shows switching layout', () => {
      const SHOWS = [{ name: 'Recaps', items: 2 }, { name: 'Builds', items: 0 }, { name: 'Decked Out', items: 1 }];
      const toVideos = (titleShows: Array<{ name: string; items: number }>, fromLayout: 'tv' | 'videos' = 'tv') => {
        const preview = channelPreview({ titleShows });
        preview.channel = {
          ...preview.channel, from: { layout: fromLayout, libraryFolder: fromLayout === 'tv' ? 'TV Shows' : 'Old' },
          to: { layout: 'videos', libraryFolder: 'Videos' }, show: null,
        };
        return preview;
      };

      test('back to Videos: says right after the lead that the show episodes become regular videos, and the shows are kept', () => {
        expect(channelLines(toVideos(SHOWS))[1]).toBe("3 of them are episodes of this channel's shows (Recaps, Decked Out). "
          + 'They become regular videos too. The shows and their episode numbers are kept for when the channel is a TV show again.');
        expect(channelLines(toVideos([{ name: 'Recaps', items: 1 }]))[1]).toBe("1 of them is an episode of one of this channel's shows (Recaps). "
          + 'It becomes a regular video too. The shows and their episode numbers are kept for when the channel is a TV show again.');
      });

      test('to TV show: says right after the lead which shows the videos go into', () => {
        expect(channelLines(channelPreview({ titleShows: SHOWS }))[1])
          .toBe("3 downloaded videos go into this channel's shows (Recaps, Decked Out). Episodes that already had a number keep it.");
        expect(channelLines(channelPreview({ titleShows: [{ name: 'Recaps', items: 1 }] }))[1])
          .toBe("1 downloaded video goes into this channel's shows (Recaps). An episode that already had a number keeps it.");
      });

      test('to another TV shows folder: the show folder moves as it is, then the videos that go into the shows', () => {
        const preview = channelPreview({ titleShows: SHOWS });
        preview.channel = {
          ...preview.channel,
          from: { layout: 'tv', libraryFolder: 'TV Shows' },
          to: { layout: 'tv', libraryFolder: 'Kids TV' },
          show: { action: 'move', id: 3, name: 'Rick', libraryFolder: 'Kids TV', folderName: 'Rick', from: { libraryFolder: 'TV Shows', folderName: 'Rick' } },
          showFolderMove: { from: '__TV Shows/Rick', to: '__Kids TV/Rick', videos: 12 },
        };
        expect(channelLines(preview).slice(0, 2)).toEqual([
          'The show folder Rick moves from __TV Shows to __Kids TV as it is. Nothing is renamed.',
          "3 downloaded videos go into this channel's shows (Recaps, Decked Out). Episodes that already had a number keep it.",
        ]);
      });

      test('a channel already saved as Videos moving to another Videos folder says nothing of shows', () => {
        expect(channelLines(toVideos(SHOWS, 'videos')).join(' ')).not.toMatch(/shows/);
      });

      test('says nothing of shows when none of the moves is a show episode', () => {
        expect(channelLines(toVideos([{ name: 'Recaps', items: 0 }]))).toHaveLength(1);
        expect(channelLines(channelPreview({ titleShows: [] }))).toHaveLength(1);
      });
    });

    test('a channel review says which episodes are numbered from their upload day only', () => {
      const preview = channelPreview({ totals: { ...channelPreview().totals, uploadDateOnly: 2 } });
      expect(channelLines(preview)).toContain('2 have only an upload day on record and are numbered from it.');
    });

    test('a channel review names its duplicates too', () => {
      const preview = channelPreview({ totals: { ...channelPreview().totals, toShows: 4, duplicates: 2 } });
      expect(channelLines(preview)).toContain('2 downloaded videos hold an episode number another video already has. '
        + "They go to Rick Astley's own show and are listed as duplicates.");
    });

    test('Plex restores only the owner, as in a channel move', () => {
      const preview = titlePreview({ watchState: [{ serverType: 'plex', videos: 1, users: 1, restores: 'push' }] });
      expect(watchStateLines(preview)).toContain("Only the Plex owner's watch state is restored on Plex.");
    });

    describe('result', () => {
      const titleRun = (over: Partial<ReorganizeRun> = {}) => run({ kind: 'titleShows', scope: 'UC2', label: 'Hermitcraft', detail: { from: TV, to: TV }, ...over });

      test('a completed move', () => {
        expect(resultLines(titleRun())).toEqual(['Youtarr moved 12 videos.']);
      });

      test('a completed move with nothing to move says the shows are saved', () => {
        expect(resultLines(titleRun({ total: 0, moved: 0, failed: 0 }))).toEqual(['The shows are saved. No video moved.']);
      });

      test('a completed channel move with nothing to move still counts its videos', () => {
        expect(resultLines(run({ total: 0, moved: 0, failed: 0 }))).toEqual(['Youtarr moved 0 videos.']);
      });

      test('a move that moved nothing says the shows are saved and never advises switching back', () => {
        expect(resultLines(titleRun({ status: 'partial', moved: 0, failed: 12 }))).toEqual([
          'The shows are saved, but 12 videos are still where they were. Retry to move them.',
        ]);
        expect(resultLines(titleRun({ status: 'failed', moved: 0, failed: 1 }))).toEqual([
          'The shows are saved, but 1 video is still where it was. Retry to move it.',
        ]);
      });

      test('a move that moved some counts what did not move', () => {
        expect(resultLines(titleRun({ status: 'partial', moved: 10, failed: 2 }))).toEqual(['2 videos not moved yet']);
      });

      test('a retry that moved nothing after earlier runs of the move moved videos counts what did not move', () => {
        const detail = { from: TV, to: TV, movedBefore: 3 };
        expect(resultLines(titleRun({ status: 'failed', moved: 0, failed: 5, detail }))).toEqual(['5 videos not moved yet']);
      });

      test('a refused save, which saved nothing, says nothing of saved shows', () => {
        const detail = { from: TV, to: TV, saveRefused: true };
        expect(resultLines(titleRun({ status: 'failed', total: 0, moved: 0, failed: 0, detail }))).toEqual([]);
      });
    });
  });
});
