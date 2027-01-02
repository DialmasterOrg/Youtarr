jest.mock('../../titleFilterRegex', () => ({ checkPatterns: jest.fn() }));

const titleFilterRegex = require('../../titleFilterRegex');
const {
  normalizeDrafts, idsKeepingFolder, assertDraftsCompile, posterProblem, MAX_PATTERNS_PER_SHOW, POSTER_MESSAGES,
} = require('../titleShowDrafts');
const { PatternError } = require('../patternCompiler');

const context = { libraryFolder: 'TV Shows' };

function draft(overrides = {}) {
  return {
    name: 'Beyblade',
    patterns: [{ text: 'BEYBLADE EN Episode {episode}: {title}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
    ...overrides,
  };
}

describe('titleShowDrafts', () => {
  describe('normalizeDrafts', () => {
    it('keys a new show by its position and an existing one by its id', () => {
      const [created, existing] = normalizeDrafts([draft(), draft({ id: 4, name: 'V-Force' })], context);
      expect([created.key, existing.key]).toEqual(['new:0', 'title:4']);
    });

    it('defaults the folder name to the sanitized show name', () => {
      const [show] = normalizeDrafts([draft({ name: 'Beyblade: V-Force?' })], context);
      expect(show.folderName).toBe('Beyblade\u{ff1a} V-Force\u{ff1f}');
    });

    describe('folder names', () => {
      const channelContext = { libraryFolder: 'TV Shows', channelName: 'BEYBLADE Official', storedFolderNames: new Map([[4, 'Beyblade Classic']]) };

      it('starts a new show\'s default folder with the channel\'s name', () => {
        const [show] = normalizeDrafts([draft()], channelContext);
        expect(show.folderName).toBe('BEYBLADE Official - Beyblade');
      });

      it('uses a new show\'s typed folder name as typed', () => {
        const [show] = normalizeDrafts([draft({ folderName: ' Beyblade: 2001 ' })], channelContext);
        expect(show.folderName).toBe('Beyblade\u{ff1a} 2001');
      });

      it.each([undefined, '', '   '])('keeps an existing show\'s stored folder when its draft has no folder name (%p)', (folderName) => {
        const [show] = normalizeDrafts([draft({ id: 4, folderName })], channelContext);
        expect(show.folderName).toBe('Beyblade Classic');
      });

      it('renames an existing show\'s folder only to a typed name', () => {
        const [show] = normalizeDrafts([draft({ id: 4, folderName: 'Beyblade Burst' })], channelContext);
        expect(show.folderName).toBe('Beyblade Burst');
      });

      it('gives two channels\' shows of one name different folders', () => {
        const [grian] = normalizeDrafts([draft({ name: 'Hermitcraft' })], { libraryFolder: 'TV Shows', channelName: 'Grian' });
        const [mumbo] = normalizeDrafts([draft({ name: 'Hermitcraft' })], { libraryFolder: 'TV Shows', channelName: 'Mumbo Jumbo' });
        expect([grian.folderName, mumbo.folderName]).toEqual(['Grian - Hermitcraft', 'Mumbo Jumbo - Hermitcraft']);
      });
    });

    describe('idsKeepingFolder', () => {
      it('lists the existing shows whose drafts type no folder name', () => {
        const raw = [draft(), draft({ id: 4 }), draft({ id: 5, folderName: ' ' }), draft({ id: 6, folderName: 'Typed' }), null];
        expect(idsKeepingFolder(raw)).toEqual([4, 5]);
      });

      it('answers none for something that is not a list', () => {
        expect(idsKeepingFolder({ id: 4 })).toEqual([]);
      });
    });

    it('gives every show the channel\'s TV shows folder', () => {
      const shows = normalizeDrafts([draft(), draft({ id: 4, name: 'V-Force' })], context);
      expect(shows.map((show) => show.libraryFolder)).toEqual(['TV Shows', 'TV Shows']);
    });

    it('ignores a library folder the draft names itself', () => {
      const [show] = normalizeDrafts([draft({ name: 'A', libraryFolder: 'Other' })], { libraryFolder: 'TV Shows' });
      expect(show.libraryFolder).toBe('TV Shows');
    });

    it('refuses a folder name media servers treat as extras', () => {
      expect(() => normalizeDrafts([draft({ folderName: 'Extras' })], context)).toThrow('extras');
    });

    it('refuses two shows with the same folder in one library folder', () => {
      expect(() => normalizeDrafts([draft(), draft({ name: 'beyblade' })], context)).toThrow('same folder');
    });

    it('refuses the same show twice', () => {
      expect(() => normalizeDrafts([draft({ id: 4 }), draft({ id: 4, name: 'Other' })], context)).toThrow('more than once');
    });

    it('compiles each pattern', () => {
      const [show] = normalizeDrafts([draft()], context);
      expect(show.patterns[0]).toMatchObject({
        key: 'new:0#0',
        compiledRegex: '(?i)BEYBLADE\\s+EN\\s+Episode\\s+(?P<episode>[0-9]+):\\s+(?P<title>.+)$',
        seasonFixed: 1,
      });
    });

    it('names the show and pattern a pattern error belongs to', () => {
      const bad = draft({ patterns: [draft().patterns[0], { text: 'Ep {ep}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'order' }] });
      expect(() => normalizeDrafts([bad], context)).toThrow('Beyblade, pattern 2: Unknown placeholder {ep}');
    });

    it('refuses sources that do not fit the pattern', () => {
      const bad = draft({ patterns: [{ text: 'Episode {episode}', kind: 'simple', seasonSource: 'title', episodeSource: 'title' }] });
      expect(() => normalizeDrafts([bad], context)).toThrow('{season}');
    });

    it('needs at least one pattern', () => {
      expect(() => normalizeDrafts([draft({ patterns: [] })], context)).toThrow('at least one pattern');
    });

    it('limits the number of patterns', () => {
      const patterns = Array.from({ length: MAX_PATTERNS_PER_SHOW + 1 }, () => draft().patterns[0]);
      expect(() => normalizeDrafts([draft({ patterns })], context)).toThrow(`${MAX_PATTERNS_PER_SHOW}`);
    });

    it('trims exclude terms and drops empty and repeated ones', () => {
      const [show] = normalizeDrafts([draft({ excludeTerms: [' Official Clip ', '', 'official clip', 'Dub'] })], context);
      expect(show.excludeTerms).toEqual(['Official Clip', 'Dub']);
    });

    it('keeps named seasons and drops empty names', () => {
      const [show] = normalizeDrafts([draft({ seasonNames: { 1: ' Beyblade ', 2: '', 3: 'G-Revolution' } })], context);
      expect(show.seasonNames).toEqual({ 1: 'Beyblade', 3: 'G-Revolution' });
    });

    it('refuses a season name for a season out of range', () => {
      expect(() => normalizeDrafts([draft({ seasonNames: { 200: 'Too far' } })], context)).toThrow('0 to 199');
    });

    it('names an upload-year season', () => {
      const [show] = normalizeDrafts([draft({ seasonNames: { 2024: 'The first year' } })], context);
      expect(show.seasonNames).toEqual({ 2024: 'The first year' });
    });

    it('refuses a season name beyond the years media servers read as seasons', () => {
      expect(() => normalizeDrafts([draft({ seasonNames: { 2501: 'Far future' } })], context)).toThrow('1928 to 2500');
    });

    it('refuses a show without a name', () => {
      expect(() => normalizeDrafts([draft({ name: '  ' })], context)).toThrow('needs a name');
    });

    // NFO files are XML 1.0, which forbids most control characters.
    describe('control characters in names', () => {
      it('saves a show name with a line break and U+0001 as spaces', () => {
        const [show] = normalizeDrafts([draft({ name: '\u{a}Sh\u{1}ow\u{a}X\u{1}' })], context);
        expect(show.name).toBe('Sh ow X');
      });

      it('replaces tab, DEL, C1 and the line and paragraph separators too', () => {
        const [show] = normalizeDrafts([draft({ name: 'A\u{9}B\u{7f}C\u{85}D\u{2028}E\u{2029}F\u{9f}G' })], context);
        expect(show.name).toBe('A B C D E F G');
      });

      it('refuses a name of only control characters as a show without a name', () => {
        expect(() => normalizeDrafts([draft({ name: '\u{1}\u{a}\u{2028}\u{85}' })], context)).toThrow('Every show needs a name.');
      });

      it('saves season names with spaces and drops one of only control characters', () => {
        const [show] = normalizeDrafts([draft({ seasonNames: { 1: 'Sea\u{2}son\u{a}One\u{d}', 2: '\u{1}\u{7f}\u{2029}' } })], context);
        expect(show.seasonNames).toEqual({ 1: 'Sea son One' });
      });

      it('keeps accents and CJK unchanged', () => {
        const name = 'P\u{e9}k\u{e9}mon \u{30dd}\u{30b1}\u{30e2}\u{30f3}';
        const [show] = normalizeDrafts([draft({ name, seasonNames: { 1: '\u{c9}t\u{e9} \u{7b2c}\u{4e00}\u{671f}' } })], context);
        expect([show.name, show.seasonNames]).toEqual([name, { 1: '\u{c9}t\u{e9} \u{7b2c}\u{4e00}\u{671f}' }]);
      });
    });

    it('refuses an input that is not a list', () => {
      expect(() => normalizeDrafts({ name: 'x' }, context)).toThrow('list');
    });

    describe('poster', () => {
      it('leaves the poster out when the draft has none, so an update keeps the stored choice', () => {
        const [show] = normalizeDrafts([draft()], context);
        expect(show.poster).toBeUndefined();
      });

      it.each(['first', 'channel'])('keeps the %s source without a video id', (source) => {
        const [show] = normalizeDrafts([draft({ poster: { source, youtubeId: 'dQw4w9WgXcQ' } })], context);
        expect(show.poster).toEqual({ source, youtubeId: null });
      });

      it('keeps the chosen episode\'s video id', () => {
        const [show] = normalizeDrafts([draft({ poster: { source: 'episode', youtubeId: 'dQw4w9WgXcQ' } })], context);
        expect(show.poster).toEqual({ source: 'episode', youtubeId: 'dQw4w9WgXcQ' });
      });

      it.each([
        ['not an object', 'first', POSTER_MESSAGES.source],
        ['an unknown source', { source: 'upload' }, POSTER_MESSAGES.source],
        ['no source', { youtubeId: 'dQw4w9WgXcQ' }, POSTER_MESSAGES.source],
        ['an episode without a video id', { source: 'episode' }, POSTER_MESSAGES.youtubeId],
        ['an episode with a malformed video id', { source: 'episode', youtubeId: '../../etc' }, POSTER_MESSAGES.youtubeId],
      ])('refuses %s with status 400', (label, poster, message) => {
        let error;
        try {
          normalizeDrafts([draft({ poster })], context);
        } catch (err) {
          error = err;
        }
        expect(error).toBeInstanceOf(PatternError);
        expect([error.status, error.message]).toEqual([400, message]);
      });

      it('accepts a null poster as absent', () => {
        const [show] = normalizeDrafts([draft({ poster: null })], context);
        expect(show.poster).toBeUndefined();
      });

      it('answers no problem for a valid poster and the sentence for a bad one', () => {
        expect(posterProblem({ source: 'episode', youtubeId: 'dQw4w9WgXcQ' })).toBeNull();
        expect(posterProblem({ source: 'episode', youtubeId: 'short' })).toBe(POSTER_MESSAGES.youtubeId);
      });
    });
  });

  describe('assertDraftsCompile', () => {
    beforeEach(() => jest.clearAllMocks());

    it('checks every pattern, filter and exclude term in Python', async () => {
      titleFilterRegex.checkPatterns.mockImplementation(async (list) => list.map(() => null));
      const shows = normalizeDrafts([draft({ excludeTerms: ['Official Clip'] })], context);
      await assertDraftsCompile(shows);
      expect(titleFilterRegex.checkPatterns.mock.calls[0][0]).toEqual([
        shows[0].patterns[0].compiledRegex,
        shows[0].patterns[0].filterRegex,
        '(?i:Official\\s+Clip)',
      ]);
    });

    it('refuses a pattern Python can\'t compile, naming it', async () => {
      titleFilterRegex.checkPatterns.mockImplementation(async (list) => list.map((_, index) => (index === 0 ? 'bad escape' : null)));
      const shows = normalizeDrafts([draft()], context);
      await expect(assertDraftsCompile(shows)).rejects.toThrow('Beyblade, pattern 1: bad escape');
    });

    it('checks the joined download filter of a show with several patterns, naming it when Python refuses it', async () => {
      const second = { text: 'Metal Fusion Episode {episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 2, episodeSource: 'title' };
      const shows = normalizeDrafts([draft({ patterns: [draft().patterns[0], second], excludeTerms: ['Official Clip'] })], context);
      const [first, next] = shows[0].patterns;
      const joined = `${first.filterRegex}|${next.filterRegex}`;
      titleFilterRegex.checkPatterns.mockImplementation(async (list) => list.map((regex) => (regex === joined ? 'multiple repeat' : null)));

      const result = assertDraftsCompile(shows);
      await expect(result).rejects.toBeInstanceOf(PatternError);
      await expect(result).rejects.toThrow('Beyblade, download filter: multiple repeat');
      expect(titleFilterRegex.checkPatterns.mock.calls[0][0]).toEqual([
        first.compiledRegex, first.filterRegex, next.compiledRegex, next.filterRegex, joined, '(?i:Official\\s+Clip)',
      ]);
    });

    it('passes a failed check on as it is', async () => {
      const failure = new Error('spawn python3 ENOENT');
      titleFilterRegex.checkPatterns.mockRejectedValue(failure);
      const shows = normalizeDrafts([draft()], context);

      const result = assertDraftsCompile(shows);
      await expect(result).rejects.toBe(failure);
      await expect(result).rejects.not.toHaveProperty('status');
    });
  });
});
