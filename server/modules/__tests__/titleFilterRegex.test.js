// Runs the real Python script: the point of this module is matching Python's
// re semantics exactly, which a mocked child process could not verify.
const titleFilterRegex = require('../titleFilterRegex');
const { compilePattern } = require('../tvShows/patternCompiler');

const PATTERN_TIMEOUT_MESSAGE = 'A title pattern took too long to check (over 15 seconds). Simplify the pattern.';

describe('titleFilterRegex', () => {
  describe('checkSyntax', () => {
    test('accepts a valid pattern', () => {
      expect(titleFilterRegex.checkSyntax('Episode \\d+')).toEqual({ valid: true });
    });

    test('accepts Python-only named groups', () => {
      expect(titleFilterRegex.checkSyntax('(?P<num>\\d+)')).toEqual({ valid: true });
    });

    test('rejects a pattern that does not compile', () => {
      const result = titleFilterRegex.checkSyntax('[unclosed');
      expect(result.valid).toBe(false);
    });

    test('reports the Python compile error', () => {
      const result = titleFilterRegex.checkSyntax('[unclosed');
      expect(result.error).toMatch(/Invalid regex pattern/);
    });

    test.each(['a{4294967295}', '(?a)(?u)x'])(
      'answers %s, which Python refuses with an overflow or a value error, as an invalid pattern without a traceback',
      (pattern) => {
        const result = titleFilterRegex.checkSyntax(pattern);
        expect(result.valid).toBe(false);
        expect(result.error).toMatch(/^Invalid regex pattern:/);
        expect(result.error).not.toMatch(/Traceback|\/usr\/|\.py/);
      }
    );
  });

  describe('matchTitles', () => {
    test('returns one result per title in order', async () => {
      await expect(titleFilterRegex.matchTitles('Episode \\d+', ['Episode 12', 'Trailer', 'Episode 3']))
        .resolves.toEqual([true, false, true]);
    });

    test('matches case-sensitively like yt-dlp', async () => {
      await expect(titleFilterRegex.matchTitles('review', ['REVIEW'])).resolves.toEqual([false]);
    });

    test('honors an inline (?i) flag', async () => {
      await expect(titleFilterRegex.matchTitles('(?i)review', ['REVIEW'])).resolves.toEqual([true]);
    });

    test('handles non-ASCII titles', async () => {
      await expect(titleFilterRegex.matchTitles('Café', ['Le Café 🎬'])).resolves.toEqual([true]);
    });

    test('resolves an empty list without spawning Python', async () => {
      await expect(titleFilterRegex.matchTitles('[unclosed', [])).resolves.toEqual([]);
    });

    test('rejects when the pattern does not compile', async () => {
      await expect(titleFilterRegex.matchTitles('[unclosed', ['x'])).rejects.toThrow(/Invalid regex pattern/);
    });

    test.each(['a{4294967295}', '(?a)(?u)x'])(
      'rejects %s, which Python refuses with an overflow or a value error, as an invalid pattern without a traceback',
      async (pattern) => {
        const err = await titleFilterRegex.matchTitles(pattern, ['x']).catch((error) => error);
        expect(err.message).toMatch(/^Invalid regex pattern:/);
        expect(err.message).not.toMatch(/Traceback|\/usr\/|\.py/);
      }
    );
  });

  describe('checkPatterns', () => {
    test('reports null for each pattern that compiles', async () => {
      await expect(titleFilterRegex.checkPatterns(['(?i)Ep(?P<episode>[0-9]+)', '(?i:Ep(?:[0-9]+))']))
        .resolves.toEqual([null, null]);
    });

    test('reports the compile error of a pattern that does not', async () => {
      const [error] = await titleFilterRegex.checkPatterns(['[unclosed']);
      expect(error).toMatch(/unterminated character set/);
    });

    test('resolves an empty list without spawning Python', async () => {
      await expect(titleFilterRegex.checkPatterns([])).resolves.toEqual([]);
    });

    test('answers a pattern that is not text as an invalid request', async () => {
      await expect(titleFilterRegex.checkPatterns([5])).rejects.toThrow(/Invalid request/);
    });

    test('reports the error of a pattern Python refuses with an overflow or a value error', async () => {
      await expect(titleFilterRegex.checkPatterns(['a{4294967295}', '(?a)(?u)x', 'ok']))
        .resolves.toEqual([expect.any(String), expect.any(String), null]);
    });
  });

  describe('classifyTitles', () => {
    const patterns = [
      { regex: '(?i)Episode (?P<episode>[0-9]+): (?P<title>.+)$', excludes: ['(?i:official clip)'] },
      { regex: '(?i)(?P<title>.+?) \\| Official Clip' },
    ];

    test('returns the first matching pattern with its named groups', async () => {
      const [result] = await titleFilterRegex.classifyTitles(patterns, ['Episode 20: It\'s All Relative']);
      expect(result).toEqual({ index: 0, groups: { episode: '20', title: 'It\'s All Relative' } });
    });

    test('passes a title an exclude term rejects on to the next pattern', async () => {
      const [result] = await titleFilterRegex.classifyTitles(patterns, ['Episode 1: Bel battles Quadra | Official Clip']);
      expect(result.index).toBe(1);
    });

    test('returns null for a title no pattern matches', async () => {
      await expect(titleFilterRegex.classifyTitles(patterns, ['Behind the scenes'])).resolves.toEqual([null]);
    });

    test('returns null for a group that did not take part in the match', async () => {
      const [result] = await titleFilterRegex.classifyTitles(
        [{ regex: 'Ep(?P<episode>[0-9]+)(?: Part (?P<part>[0-9]+))?' }],
        ['Ep4']
      );
      expect(result.groups).toEqual({ episode: '4', part: null });
    });

    test('does not read non-ASCII digits as numbers', async () => {
      await expect(titleFilterRegex.classifyTitles(patterns, ['Episode \u{ff12}\u{ff10}: Title'])).resolves.toEqual([null]);
    });

    test('does not read full-width digits as the episode of a simple pattern', async () => {
      const { compiledRegex } = compilePattern({ text: 'Episode {episode}', kind: 'simple' });
      await expect(titleFilterRegex.classifyTitles([{ regex: compiledRegex }], ['Episode \u{ff12}\u{ff10}', 'Episode 20']))
        .resolves.toEqual([null, { index: 0, groups: { episode: '20' } }]);
    });

    test('rejects when a pattern does not compile', async () => {
      await expect(titleFilterRegex.classifyTitles([{ regex: '[unclosed' }], ['x'])).rejects.toThrow(/Invalid regex pattern/);
    });

    test('answers a pattern that is not text as an invalid request', async () => {
      await expect(titleFilterRegex.classifyTitles([{ regex: 5 }], ['x'])).rejects.toThrow(/Invalid request/);
    });

    test('answers a pattern Python refuses with an overflow as an invalid pattern, without a traceback', async () => {
      const err = await titleFilterRegex.classifyTitles([{ regex: 'a{4294967295}' }], ['x']).catch((error) => error);
      expect(err.message).toMatch(/^Invalid regex pattern:/);
      expect(err.message).not.toMatch(/Traceback|\.py/);
    });

    test('resolves an empty title list without spawning Python', async () => {
      await expect(titleFilterRegex.classifyTitles(patterns, [])).resolves.toEqual([]);
    });

    test('answers null for every title when there are no patterns', async () => {
      await expect(titleFilterRegex.classifyTitles([], ['a', 'b'])).resolves.toEqual([null, null]);
    });
  });
});

describe('titleFilterRegex with a mocked Python process', () => {
  let child;
  let spawn;
  let mocked;

  beforeEach(() => {
    const { EventEmitter } = require('events');
    child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: { end: jest.fn(), on: jest.fn() }, kill: jest.fn(),
    });
    spawn = jest.fn(() => child);
    jest.isolateModules(() => {
      jest.doMock('child_process', () => ({ spawn, execFileSync: jest.fn() }));
      mocked = require('../titleFilterRegex');
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.dontMock('child_process');
  });

  it('sends the request as JSON on stdin, never as a command-line argument', async () => {
    const result = mocked.classifyTitles([{ regex: '(?P<episode>[0-9]+)' }], ['Ep 1']);
    child.stdout.emit('data', JSON.stringify({ results: [{ index: 0, groups: { episode: '1' } }] }));
    child.emit('close', 0);
    await expect(result).resolves.toEqual([{ index: 0, groups: { episode: '1' } }]);
    expect(spawn).toHaveBeenCalledWith('python3', [expect.stringMatching(/title-filter-regex\.py$/)]);
    expect(JSON.parse(child.stdin.end.mock.calls[0][0])).toEqual({
      mode: 'classify', patterns: [{ regex: '(?P<episode>[0-9]+)', excludes: [] }], titles: ['Ep 1'],
    });
  });

  it('rejects a response with the wrong number of results', async () => {
    const result = mocked.classifyTitles([{ regex: 'a' }], ['a', 'b']);
    child.stdout.emit('data', JSON.stringify({ results: [null] }));
    child.emit('close', 0);
    await expect(result).rejects.toThrow('Title filter regex check returned an unexpected result');
  });

  it('refuses a classification that runs too long as a bad request, without the stderr text', async () => {
    jest.useFakeTimers();
    const result = mocked.classifyTitles([{ regex: '(a+)+$' }], ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!']);
    child.stderr.emit('data', 'Traceback: /app/server/utils/title-filter-regex.py line 60');
    jest.advanceTimersByTime(15000);
    await expect(result).rejects.toMatchObject({ status: 400, message: PATTERN_TIMEOUT_MESSAGE });
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('refuses a compile check that runs too long as a bad request', async () => {
    jest.useFakeTimers();
    const result = mocked.checkPatterns(['(a+)+$']);
    jest.advanceTimersByTime(15000);
    await expect(result).rejects.toMatchObject({ status: 400, message: PATTERN_TIMEOUT_MESSAGE });
  });

  it('keeps the title filter timeout message for matchTitles', async () => {
    jest.useFakeTimers();
    const result = mocked.matchTitles('(a+)+$', ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!']);
    jest.advanceTimersByTime(15000);
    const err = await result.catch((error) => error);
    expect(err.message).toBe('Title filter regex timed out after 15000 ms');
    expect(err.status).toBeUndefined();
  });
});
