import {
  applyLabel, cannotMoveHeading, channelLines, countOf, dialogTitle, failureLine, folderLabel, genericEditLine, libraryEditLine, mainFolderLines,
  MAIN_FOLDER_FIRST_STEP, NO_UNDO, nothingMovedLine, notMovedLine, problemLine, problemReason, progressLine, resultLines, scanLine,
  staysLine, staysNote, watchRestoreLine, watchStateLines, bannerMovingLine,
} from '../reorganizeText';
import type {
  ChannelReorganizePreview, MainFolderReorganizePreview, ReorganizeRun,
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
});
