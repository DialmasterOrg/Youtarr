import { renderHook, act } from '@testing-library/react';
import { EditablePattern, EMPTY_PATTERN, TitleShowForm, useTitleShowForm } from '../useTitleShowForm';
import { TitleShow } from '../../../../../types/titleShows';

const SHOW: TitleShow = {
  id: 3, name: 'Beyblade', folderName: 'Beyblade', libraryFolder: 'TV', position: 0, retired: false, excludeTerms: [],
  seasonNames: {}, counts: null,
  patterns: [{ text: 'Ep {episode}', kind: 'simple', seasonSource: 'title', seasonFixed: 4, episodeSource: 'title', compiledRegex: 'x' }],
};

describe('useTitleShowForm', () => {
  test('starts a new show with one empty pattern', () => {
    const { result } = renderHook(() => useTitleShowForm(true, null));
    expect(result.current.form.patterns).toHaveLength(1);
    expect(result.current.valid).toBe(false);
  });

  test('builds the draft of an existing show without the compiled regex', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    expect(result.current.draft.patterns).toEqual([
      { text: 'Ep {episode}', kind: 'simple', seasonSource: 'title', seasonFixed: null, episodeSource: 'title' },
    ]);
  });

  test('sends no folder choice: a show lives in its channel\'s TV shows folder', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    expect('libraryFolder' in result.current.draft).toBe(false);
  });

  test('sends exclude terms one per line and drops empty lines', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    act(() => result.current.update({ excludeText: 'Official Clip\n\n Dub ' }));
    expect(result.current.draft.excludeTerms).toEqual(['Official Clip', 'Dub']);
  });

  test('cannot save while a season is named twice, and says so', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    act(() => result.current.update({ seasonRows: [{ season: '1', name: 'A' }, { season: '1', name: 'B' }] }));
    expect([result.current.valid, result.current.problem]).toEqual([false, 'Fix the season names.']);
  });

  test('leaves the folder name to the server when it is empty', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    act(() => result.current.update({ folderName: '  ' }));
    expect('folderName' in result.current.draft).toBe(false);
  });

  test('asks for the name first when several things are missing', () => {
    const { result } = renderHook(() => useTitleShowForm(true, null));
    expect(result.current.problem).toBe('Name the show.');
  });

  test('asks for a pattern once the show has a name', () => {
    const { result } = renderHook(() => useTitleShowForm(true, null));
    act(() => result.current.update({ name: 'Beyblade' }));
    expect(result.current.problem).toBe('Write a pattern.');
  });

  test('asks for a pattern when every pattern was removed', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    act(() => result.current.update({ patterns: [] }));
    expect(result.current.problem).toBe('Write a pattern.');
  });

  test('can be previewed with a name and patterns, even while a season name is wrong', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    act(() => result.current.update({ seasonRows: [{ season: '250', name: 'Too far' }] }));
    expect([result.current.previewable, result.current.valid]).toEqual([true, false]);
  });

  test('cannot be previewed without a name', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    act(() => result.current.update({ name: ' ' }));
    expect(result.current.previewable).toBe(false);
  });

  test('has no problem for a complete show', () => {
    const { result } = renderHook(() => useTitleShowForm(true, SHOW));
    expect([result.current.valid, result.current.problem]).toEqual([true, null]);
  });

  describe('a kept draft', () => {
    const KEPT: TitleShowForm = {
      name: 'Beyblade Metal',
      folderName: 'Metal',
      patterns: [
        { text: '(?i)Metal (?P<episode>\\d+)', kind: 'regex', seasonSource: 'year', seasonFixed: null, episodeSource: 'title', simpleText: 'Metal {episode}' },
        { text: 'Recap', kind: 'simple', seasonSource: 'fixed', seasonFixed: 0, episodeSource: 'order', regexText: '(?i)Recap' },
      ],
      excludeText: 'Clip\n\nDub',
      seasonRows: [{ season: '2', name: 'Fury' }, { season: '3', name: '' }],
      poster: { source: 'channel', youtubeId: null },
    };

    test('starts from every field as typed instead of the stored show', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW, KEPT));
      expect(result.current.form).toEqual(KEPT);
    });

    test('saves the kept draft as the show it was typed for', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW, KEPT));
      expect(result.current.draft).toEqual({
        id: 3,
        name: 'Beyblade Metal',
        folderName: 'Metal',
        excludeTerms: ['Clip', 'Dub'],
        seasonNames: { 2: 'Fury' },
        patterns: [
          { text: '(?i)Metal (?P<episode>\\d+)', kind: 'regex', seasonSource: 'year', seasonFixed: null, episodeSource: 'title' },
          { text: 'Recap', kind: 'simple', seasonSource: 'fixed', seasonFixed: 0, episodeSource: 'order' },
        ],
        poster: { source: 'channel', youtubeId: null },
      });
    });

    test('starts from the stored show again once no draft is kept', () => {
      const { result, rerender } = renderHook(
        ({ open, kept }: { open: boolean; kept: TitleShowForm | null }) => useTitleShowForm(open, SHOW, kept),
        { initialProps: { open: true, kept: KEPT as TitleShowForm | null } }
      );
      rerender({ open: false, kept: null });
      rerender({ open: true, kept: null });
      expect(result.current.form.name).toBe('Beyblade');
    });
  });

  describe('a season captured from the title', () => {
    const SEASON_SHOW: TitleShow = {
      ...SHOW,
      patterns: [{ text: 'S{season}E{episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title', compiledRegex: 'x' }],
    };
    const typeInto = (result: { current: ReturnType<typeof useTitleShowForm> }, text: string) => {
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], text }));
    };

    test('typing {season} into a pattern at the default Fixed season 1 takes the season from the title', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      typeInto(result, 'S{seaso');
      expect(result.current.form.patterns[0].seasonSource).toBe('fixed');
      typeInto(result, 'S{season}');
      expect(result.current.form.patterns[0].seasonSource).toBe('title');
      expect(result.current.draft.patterns[0]).toEqual(expect.objectContaining({ seasonSource: 'title', seasonFixed: null }));
    });

    test('pasting a whole pattern with {season} into an empty default pattern takes the season from the title', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      typeInto(result, 'Beyblade S{season}E{episode}: {title}');
      expect(result.current.form.patterns[0].seasonSource).toBe('title');
    });

    test('a stored pattern with {season} and Fixed season loads unchanged', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SEASON_SHOW));
      expect(result.current.form.patterns[0]).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 1 }));
    });

    test('a stored pattern with {season} and Fixed season stays as it is while more is typed', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SEASON_SHOW));
      typeInto(result, 'S{season}E{episode} ');
      expect(result.current.form.patterns[0].seasonSource).toBe('fixed');
    });

    test('a pattern set to Fixed season 3 is not switched', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], seasonFixed: 3 }));
      typeInto(result, 'S{season}');
      expect(result.current.form.patterns[0]).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 3 }));
    });

    test('a pattern set to Upload year is not switched', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], seasonSource: 'year' }));
      typeInto(result, 'S{season}');
      expect(result.current.form.patterns[0].seasonSource).toBe('year');
    });

    test('set back to Fixed season by hand, more typing does not switch it again', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      typeInto(result, 'S{season}');
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], seasonSource: 'fixed' }));
      typeInto(result, 'S{season}E{episode}');
      expect(result.current.form.patterns[0]).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 1 }));
    });

    test('{season} removed and typed again switches again', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      typeInto(result, 'S{season}');
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], seasonSource: 'fixed' }));
      typeInto(result, 'S');
      typeInto(result, 'S{season}');
      expect(result.current.form.patterns[0].seasonSource).toBe('title');
    });

    test('a regex pattern at the default takes the season from the title once its season group appears', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], kind: 'regex', text: '(?i)S' }));
      typeInto(result, '(?i)S(?P<season>[0-9]+)');
      expect(result.current.form.patterns[0].seasonSource).toBe('title');
    });

    test('an escaped parenthesis is not a season group', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      act(() => result.current.setPattern(0, { ...result.current.form.patterns[0], kind: 'regex', text: '' }));
      typeInto(result, '\\(?P<season>');
      expect(result.current.form.patterns[0].seasonSource).toBe('fixed');
    });

    test('switching between the simple syntax and a regular expression switches nothing', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SEASON_SHOW));
      act(() => result.current.setPattern(0, {
        ...result.current.form.patterns[0], kind: 'regex', text: '(?i)S(?P<season>[0-9]+)E(?P<episode>[0-9]+)', simpleText: 'S{season}E{episode}',
      }));
      expect(result.current.form.patterns[0]).toEqual(expect.objectContaining({ kind: 'regex', seasonSource: 'fixed' }));
    });

    test('reordering patterns switches nothing', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SEASON_SHOW));
      act(() => result.current.update({ patterns: [{ ...EMPTY_PATTERN, text: 'Recap' }, ...result.current.form.patterns] }));
      act(() => result.current.update({ patterns: [...result.current.form.patterns].reverse() }));
      expect(result.current.form.patterns[0]).toEqual(expect.objectContaining({ text: 'S{season}E{episode}', seasonSource: 'fixed' }));
    });

    describe('undone when the capture goes again', () => {
      const pattern0 = (result: { current: ReturnType<typeof useTitleShowForm> }) => result.current.form.patterns[0];
      const choose = (result: { current: ReturnType<typeof useTitleShowForm> }, choice: Partial<EditablePattern>) => {
        act(() => result.current.setPattern(0, { ...pattern0(result), ...choice }));
      };

      test('{season} typed then deleted: Season is Fixed season 1 again', () => {
        const { result } = renderHook(() => useTitleShowForm(true, null));
        typeInto(result, 'S{season}E{episode}');
        typeInto(result, 'SE{episode}');
        expect(pattern0(result)).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 1 }));
      });

      test('typed, deleted, typed again: switches again', () => {
        const { result } = renderHook(() => useTitleShowForm(true, null));
        typeInto(result, 'S{season}');
        typeInto(result, 'S');
        typeInto(result, 'S{season}');
        expect(pattern0(result).seasonSource).toBe('title');
      });

      test('From the title chosen by hand stays when {season} is deleted', () => {
        const { result } = renderHook(() => useTitleShowForm(true, null));
        typeInto(result, 'S{season}');
        choose(result, { seasonSource: 'fixed' });
        choose(result, { seasonSource: 'title' });
        typeInto(result, 'S');
        expect(pattern0(result).seasonSource).toBe('title');
      });

      test('Upload year chosen by hand stays when {season} is deleted', () => {
        const { result } = renderHook(() => useTitleShowForm(true, null));
        typeInto(result, 'S{season}');
        choose(result, { seasonSource: 'year' });
        typeInto(result, 'S');
        expect(pattern0(result).seasonSource).toBe('year');
      });

      test('a regex season group added and dropped by Use the simple syntax: Season is Fixed season 1 again', () => {
        const { result } = renderHook(() => useTitleShowForm(true, null));
        typeInto(result, 'Ep {episode}');
        // Edit as regular expression, as PatternRow does it: the compiled text, the simple text kept for the way back.
        choose(result, { kind: 'regex', text: '(?i)Ep\\s+(?P<episode>[0-9]+)', simpleText: 'Ep {episode}' });
        typeInto(result, '(?i)S(?P<season>[0-9]+)\\s+Ep\\s+(?P<episode>[0-9]+)');
        expect(pattern0(result).seasonSource).toBe('title');
        // Use the simple syntax, as PatternRow does it.
        choose(result, { kind: 'simple', text: 'Ep {episode}', simpleText: undefined, regexText: undefined });
        expect(pattern0(result)).toEqual(expect.objectContaining({ kind: 'simple', text: 'Ep {episode}', seasonSource: 'fixed', seasonFixed: 1 }));
      });

      test('a stored From the title pattern stays when {season} is deleted', () => {
        const stored: TitleShow = { ...SEASON_SHOW, patterns: [{ ...SEASON_SHOW.patterns[0], seasonSource: 'title', seasonFixed: null }] };
        const { result } = renderHook(() => useTitleShowForm(true, stored));
        typeInto(result, 'SE{episode}');
        expect(pattern0(result).seasonSource).toBe('title');
      });

      test('a draft kept across a cancelled review is undone the same way', () => {
        const { result: typed } = renderHook(() => useTitleShowForm(true, null));
        typeInto(typed, 'S{season}E{episode}');
        const kept = typed.current.form;
        const { result } = renderHook(() => useTitleShowForm(true, null, kept));
        typeInto(result, 'SE{episode}');
        expect(pattern0(result)).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 1 }));
      });

      test('the draft it saves has only the pattern fields the server takes', () => {
        const { result } = renderHook(() => useTitleShowForm(true, null));
        typeInto(result, 'S{season}E{episode}');
        expect(result.current.draft.patterns).toEqual([
          { text: 'S{season}E{episode}', kind: 'simple', seasonSource: 'title', seasonFixed: null, episodeSource: 'title' },
        ]);
        expect(Object.keys(result.current.draft.patterns[0]).sort()).toEqual(['episodeSource', 'kind', 'seasonFixed', 'seasonSource', 'text']);
      });
    });

    test('a draft restored after a cancelled review is as typed', () => {
      const kept: TitleShowForm = {
        name: 'Beyblade', folderName: '', excludeText: '', seasonRows: [], poster: { source: 'first', youtubeId: null },
        patterns: [{ text: 'S{season}E{episode}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title' }],
      };
      const { result } = renderHook(() => useTitleShowForm(true, null, kept));
      expect(result.current.form).toEqual(kept);
    });
  });

  describe('a pattern\'s own problem', () => {
    test('names no pattern while the show has no name', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      expect(result.current.patternProblems).toEqual([null]);
    });

    test('asks for the text of each empty pattern once the show has a name', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      act(() => result.current.update({ name: 'Beyblade', patterns: [{ ...EMPTY_PATTERN, text: 'Ep {episode}' }, { ...EMPTY_PATTERN }] }));
      expect(result.current.patternProblems).toEqual([null, 'Write a pattern.']);
    });

    test('names no pattern of a complete show', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW));
      expect(result.current.patternProblems).toEqual([null]);
    });
  });

  test('starts a new show again on reset, without the editor closing', () => {
    const { result } = renderHook(() => useTitleShowForm(true, null));
    act(() => result.current.update({ name: 'Beyblade', excludeText: 'Clip' }));
    act(() => result.current.reset());
    expect(result.current.form).toEqual({
      name: '', folderName: '', patterns: [EMPTY_PATTERN], excludeText: '', seasonRows: [], poster: { source: 'first', youtubeId: null },
    });
  });

  describe('the poster', () => {
    const CHOSEN: TitleShow = { ...SHOW, poster: { source: 'episode', youtubeId: 'abc123DEF45' } };

    test('starts a new show at the first episode\'s thumbnail', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      expect(result.current.form.poster).toEqual({ source: 'first', youtubeId: null });
    });

    test('starts a stored show without a poster in the answer at the first episode\'s thumbnail', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW));
      expect(result.current.draft.poster).toEqual({ source: 'first', youtubeId: null });
    });

    test('starts from the stored choice', () => {
      const { result } = renderHook(() => useTitleShowForm(true, CHOSEN));
      expect(result.current.form.poster).toEqual({ source: 'episode', youtubeId: 'abc123DEF45' });
      expect(result.current.draft.poster).toEqual({ source: 'episode', youtubeId: 'abc123DEF45' });
    });

    test('sends the episode only with An episode\'s thumbnail', () => {
      const { result } = renderHook(() => useTitleShowForm(true, CHOSEN));
      act(() => result.current.update({ poster: { source: 'channel', youtubeId: 'abc123DEF45' } }));
      expect(result.current.draft.poster).toEqual({ source: 'channel', youtubeId: null });
      act(() => result.current.update({ poster: { source: 'first', youtubeId: 'abc123DEF45' } }));
      expect(result.current.draft.poster).toEqual({ source: 'first', youtubeId: null });
    });

    test('cannot save An episode\'s thumbnail without an episode, and says so', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW));
      act(() => result.current.update({ poster: { source: 'episode', youtubeId: null } }));
      expect([result.current.valid, result.current.problem]).toEqual([false, 'Choose an episode for the poster.']);
    });

    test('can still be classified while only the poster\'s episode is missing', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW));
      act(() => result.current.update({ poster: { source: 'episode', youtubeId: null } }));
      expect(result.current.classifiable).toBe(true);
    });

    test('cannot be classified while a season name is wrong', () => {
      const { result } = renderHook(() => useTitleShowForm(true, SHOW));
      act(() => result.current.update({ seasonRows: [{ season: '250', name: 'Too far' }] }));
      expect(result.current.classifiable).toBe(false);
    });

    test('leaves the poster out of the draft the preview classifies', () => {
      const { result } = renderHook(() => useTitleShowForm(true, CHOSEN));
      expect('poster' in result.current.previewDraft).toBe(false);
      expect(result.current.previewDraft).toEqual(expect.objectContaining({ id: 3, name: 'Beyblade' }));
    });

    test('goes back to the first episode\'s thumbnail on reset', () => {
      const { result } = renderHook(() => useTitleShowForm(true, null));
      act(() => result.current.update({ poster: { source: 'episode', youtubeId: 'abc123DEF45' } }));
      act(() => result.current.reset());
      expect(result.current.form.poster).toEqual({ source: 'first', youtubeId: null });
    });
  });

  test('starts again from the show each time the editor opens', () => {
    const { result, rerender } = renderHook(({ open }: { open: boolean }) => useTitleShowForm(open, SHOW), {
      initialProps: { open: true },
    });
    act(() => result.current.update({ name: 'Changed' }));
    rerender({ open: false });
    rerender({ open: true });
    expect(result.current.form.name).toBe('Beyblade');
  });
});
