const {
  showFolderNameProblem, sanitizeShowFolderName, folderNameKey, defaultShowFolderName, nameStartsWith,
} = require('../showFolderNames');

const bytesOf = (text) => Buffer.byteLength(text, 'utf8');

describe('showFolderNames', () => {
  describe('defaultShowFolderName', () => {
    it('puts the channel\'s name before the show\'s name', () => {
      expect(defaultShowFolderName('Grian', 'Hermitcraft')).toBe('Grian - Hermitcraft');
    });

    it.each([
      ['Grian', 'grian\'s Island', 'grian\'s Island'],
      ['Pok\u00e9mon', 'POKEMON Journeys', 'POKEMON Journeys'],
      ['Pokemon', 'Pok\u00e9mon Journeys', 'Pok\u00e9mon Journeys'],
    ])('adds no prefix when the show\'s name already starts with the channel\'s (%p, %p)', (channel, show, expected) => {
      expect(defaultShowFolderName(channel, show)).toBe(expected);
    });

    it.each([
      ['Grian', 'Grian - Builds', 'Grian - Builds'],
      ['Grian', 'GRIAN: Live', 'GRIAN\uff1a Live'],
      ['Grian', 'Grian 2', 'Grian 2'],
    ])('adds no prefix when the channel\'s name ends a word at the show\'s start (%p, %p)', (channel, show, expected) => {
      expect(defaultShowFolderName(channel, show)).toBe(expected);
    });

    it.each([
      ['Grian', 'Grianland', 'Grian - Grianland'],
      ['Jo', 'Journey', 'Jo - Journey'],
      ['Grian', 'Grian2', 'Grian - Grian2'],
      ['Jo', 'Jo\u4e16', 'Jo - Jo\u4e16'],
    ])('adds the prefix when the show\'s name only starts inside a word with the channel\'s (%p, %p)', (channel, show, expected) => {
      expect(defaultShowFolderName(channel, show)).toBe(expected);
    });

    it('reads a letter outside the basic plane after the channel\'s name as part of the word', () => {
      expect(defaultShowFolderName('Jo', 'Jo\u{20BB7} Show')).toBe('Jo - Jo\u{20BB7} Show');
    });

    it('trims a channel name after sanitizing it', () => {
      expect(defaultShowFolderName('\u0001 Foo', 'Show')).toBe('Foo - Show');
    });

    it.each([
      ['Foobarba - Qux', 'Foobarba'],
      ['Foobarba__Qux', 'Foobarba'],
    ])('trims hyphens and underscores the cut leaves at the end of the channel part (%p)', (channel, prefix) => {
      expect(defaultShowFolderName(channel, 'B'.repeat(67))).toBe(`${prefix} - ${'B'.repeat(67)}`);
    });

    it('leaves a channel name it does not shorten as it is', () => {
      expect(defaultShowFolderName('Foo-', 'Show')).toBe('Foo- - Show');
    });

    it.each([
      ['Grian', 'Hermitcraft'],
      ['\u0001 Foo', 'Show'],
      ['Foo \u0001', 'Show'],
      ['Grian', '\u0001 Show'],
      ['Grian', 'Show \u0001'],
      [null, '\u0001 Show'],
      ['Mr. Beast.', 'Live?'],
      ['A'.repeat(50), 'B'.repeat(40)],
      ['Foobarba - Qux', 'B'.repeat(67)],
      ['\u00e9'.repeat(30), 'B'.repeat(50)],
      ['\u{1F600}'.repeat(10), 'B'.repeat(60)],
      ['AC/DC', 'Live: 12:30 Tour'],
      ['Grian', 'grian'],
    ])('answers a name the typed path keeps as it is (%p, %p)', (channel, show) => {
      const folder = defaultShowFolderName(channel, show);
      expect(sanitizeShowFolderName(folder.trim())).toBe(folder);
    });

    it('adds the prefix to a show named exactly like its channel, so it never takes the channel\'s own folder', () => {
      expect(defaultShowFolderName('Grian', 'grian')).toBe('Grian - grian');
    });

    it('sanitizes both parts like a show folder', () => {
      expect(defaultShowFolderName('AC/DC', 'Live: Tour?')).toBe('AC\u29f8DC - Live\uff1a Tour\uff1f');
    });

    it('keeps a trailing dot of a channel name it does not shorten', () => {
      expect(defaultShowFolderName('Jr.', 'Show')).toBe('Jr. - Show');
    });

    it('shortens the channel part first to stay within 80 bytes', () => {
      const result = defaultShowFolderName('A'.repeat(50), 'B'.repeat(40));
      expect(result).toBe(`${'A'.repeat(37)} - ${'B'.repeat(40)}`);
      expect(bytesOf(result)).toBe(80);
    });

    it('cuts a multi-byte channel name between characters', () => {
      expect(defaultShowFolderName('\u00e9'.repeat(30), 'B'.repeat(50))).toBe(`${'\u00e9'.repeat(13)} - ${'B'.repeat(50)}`);
      expect(defaultShowFolderName('\u{1F600}'.repeat(10), 'B'.repeat(60))).toBe(`${'\u{1F600}'.repeat(4)} - ${'B'.repeat(60)}`);
    });

    it('trims spaces and dots the cut leaves at the end of the channel part', () => {
      expect(defaultShowFolderName('Abcdefgh. Ijk', 'B'.repeat(67))).toBe(`Abcdefgh - ${'B'.repeat(67)}`);
    });

    it('adds no prefix when fewer than 8 bytes would be left for it', () => {
      expect(defaultShowFolderName('Grian', 'B'.repeat(70))).toBe('B'.repeat(70));
      expect(defaultShowFolderName('Grian', 'B'.repeat(69))).toBe(`Grian - ${'B'.repeat(69)}`);
    });

    it.each([null, undefined, '', '   '])('adds no prefix without a channel name (%p)', (channel) => {
      expect(defaultShowFolderName(channel, 'Hermitcraft')).toBe('Hermitcraft');
    });

    it('adds no prefix that would make the folder name invalid', () => {
      expect(defaultShowFolderName('.hack', 'Sign')).toBe('Sign');
    });
  });

  describe('nameStartsWith', () => {
    it('compares ignoring case and accents', () => {
      expect(nameStartsWith('POKEMON Journeys', 'Pok\u00e9mon')).toBe(true);
    });

    it('needs the prefix to end at a character that is not a letter or a digit', () => {
      expect([
        nameStartsWith('Grian', 'Grian'), nameStartsWith('Grian\'s Island', 'grian'),
        nameStartsWith('Grianland', 'Grian'), nameStartsWith('Grian2', 'Grian'), nameStartsWith('Jo\u4e16', 'Jo'),
      ]).toEqual([true, true, false, false, false]);
    });

    it('is false for an empty prefix', () => {
      expect(nameStartsWith('Hermitcraft', '')).toBe(false);
    });
  });

  describe('showFolderNameProblem', () => {
    it.each(['__kids', '.hidden', 'Season 01', 'Extras', 'a/b', ''])('flags %p', (name) => {
      expect(showFolderNameProblem(name)).not.toBeNull();
    });

    it('accepts an ordinary show name', () => {
      expect(showFolderNameProblem('Hermitcraft')).toBeNull();
    });
  });

  describe('sanitizeShowFolderName', () => {
    it('replaces characters folders can\'t hold like yt-dlp does', () => {
      expect(sanitizeShowFolderName('Life Series: Season 1?')).toBe('Life Series： Season 1？');
    });

    it('returns an empty name for nothing', () => {
      expect(sanitizeShowFolderName(null)).toBe('');
    });
  });

  describe('folderNameKey', () => {
    it('compares names ignoring case and accents', () => {
      expect(folderNameKey('TV', 'Pokémon')).toBe(folderNameKey('tv', 'POKEMON'));
    });

    it('tells library folders apart', () => {
      expect(folderNameKey('TV', 'Show')).not.toBe(folderNameKey('Anime', 'Show'));
    });
  });
});
