import { renderHook, act } from '@testing-library/react';
import { useTitleShowForm } from '../useTitleShowForm';
import { suggestionTitlesOf, useSeriesPick, useSeriesSuggestions } from '../useSeriesSuggestions';

const TITLES = [
  'Final Life: Episode 7 - THE SIEGE!',
  'Final Life: Episode 8 - Night',
  'Hermitcraft 10: Episode 43 - The Big Build',
  'Hermitcraft 10: Episode 44 - Moving Day',
  'Hermitcraft 9: Episode 1 - Start',
];

function renderSuggestions(titles: string[] | null = TITLES, { cut = false, takenNames = [] as string[] } = {}) {
  return renderHook(({ list }: { list: string[] | null }) => {
    const form = useTitleShowForm(true, null);
    const source = list ? { titles: list, cut } : null;
    const seriesPick = useSeriesPick(form.form, form.update, form.setPattern);
    return { form, seriesPick, series: useSeriesSuggestions(source, takenNames, seriesPick) };
  }, { initialProps: { list: titles } });
}

describe('suggestionTitlesOf', () => {
  const listed = [{ youtubeId: 'a', title: 'Listed A', downloaded: false }, { youtubeId: 'b', title: 'Listed B', downloaded: false }];

  test('reads every unmatched title when the answer has them', () => {
    const titles = Array.from({ length: 600 }, (_, index) => `Title ${index}`);
    expect(suggestionTitlesOf({ count: 600, videos: listed, titles })).toEqual({ titles, cut: false });
  });

  test('reads the listed videos from a server that sends no titles', () => {
    expect(suggestionTitlesOf({ count: 3, videos: listed })).toEqual({ titles: ['Listed A', 'Listed B'], cut: true });
  });

  test('marks the titles cut when the server sent fewer than it counts', () => {
    expect(suggestionTitlesOf({ count: 900, videos: listed, titles: ['x', 'y'] }).cut).toBe(true);
  });
});

describe('useSeriesSuggestions', () => {
  test('reads the name as the draft does: spaces around a picked name keep the chips, so no request changes by them alone', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    act(() => result.current.form.update({ name: 'Final Life ' }));
    expect(result.current.seriesPick.untouched).toBe(true);
    act(() => result.current.form.update({ name: 'Final Life X' }));
    expect(result.current.seriesPick.untouched).toBe(false);
  });

  test('says the chips can show before any title is read, and not after a hand edit', () => {
    const { result } = renderSuggestions(null);
    expect(result.current.seriesPick.untouched).toBe(true);
    act(() => result.current.form.update({ name: 'Mine' }));
    expect(result.current.seriesPick.untouched).toBe(false);
  });

  test('finds the series in the titles', () => {
    const { result } = renderSuggestions();
    expect(result.current.series.suggestions.map((series) => series.name)).toEqual(['Hermitcraft', 'Final Life']);
    expect(result.current.series.visible).toBe(true);
  });

  test('offers nothing before the titles are read', () => {
    const { result } = renderSuggestions(null);
    expect([result.current.series.suggestions, result.current.series.visible]).toEqual([[], false]);
  });

  test('a series without a season fills the name and pattern 1 with Fixed season 1', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    expect(result.current.form.form.name).toBe('Final Life');
    expect(result.current.form.form.patterns[0]).toEqual(expect.objectContaining({
      text: '^Final Life: Episode {episode} - {title}', kind: 'simple', seasonSource: 'fixed', seasonFixed: 1, episodeSource: 'title',
    }));
  });

  test('a series with a season takes the season from the title', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[0]));
    expect(result.current.form.form.patterns[0]).toEqual(expect.objectContaining({
      text: '^Hermitcraft {season}: Episode {episode} - {title}', seasonSource: 'title',
    }));
  });

  test('picking another series after one with a season goes back to Fixed season 1', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[0]));
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    expect(result.current.form.form.patterns[0]).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 1 }));
  });

  test('a series with a season takes it from the title even after Season was set by hand', () => {
    const { result } = renderSuggestions();
    act(() => result.current.form.setPattern(0, { ...result.current.form.form.patterns[0], seasonSource: 'year' }));
    act(() => result.current.series.pick(result.current.series.suggestions[0]));
    expect(result.current.form.form.patterns[0].seasonSource).toBe('title');
  });

  test('a picked season is undone like a typed one when {season} is deleted', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[0]));
    act(() => result.current.form.setPattern(0, { ...result.current.form.form.patterns[0], text: '^Hermitcraft 10: Episode {episode}' }));
    expect(result.current.form.form.patterns[0]).toEqual(expect.objectContaining({ seasonSource: 'fixed', seasonFixed: 1 }));
  });

  test('a series without a season resets an episode source set by hand', () => {
    const { result } = renderSuggestions();
    act(() => result.current.form.setPattern(0, { ...result.current.form.form.patterns[0], episodeSource: 'order' }));
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    expect(result.current.form.form.patterns[0].episodeSource).toBe('title');
  });

  test('stays offered while the form holds what a pick filled in', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    expect(result.current.series.visible).toBe(true);
  });

  test('goes away once the name is edited by hand', () => {
    const { result } = renderSuggestions();
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    act(() => result.current.form.update({ name: 'Final Life S1' }));
    expect(result.current.series.visible).toBe(false);
  });

  test('goes away once the pattern is edited by hand', () => {
    const { result } = renderSuggestions();
    act(() => result.current.form.setPattern(0, { ...result.current.form.form.patterns[0], text: 'Final' }));
    expect(result.current.series.visible).toBe(false);
  });

  test('comes back when the name and the pattern are emptied again', () => {
    const { result } = renderSuggestions();
    act(() => result.current.form.update({ name: 'Mine' }));
    act(() => result.current.form.update({ name: '' }));
    expect(result.current.series.visible).toBe(true);
  });

  test('leaves out a series named like one of the channel\'s shows, ignoring case and spacing', () => {
    const { result } = renderSuggestions(TITLES, { takenNames: ['final  LIFE'] });
    expect(result.current.series.suggestions.map((series) => series.name)).toEqual(['Hermitcraft']);
  });

  test('says when the titles were cut, so the counts are lower bounds', () => {
    const { result } = renderSuggestions(TITLES, { cut: true });
    expect(result.current.series.cut).toBe(true);
  });

  test('says when the titles are all there', () => {
    const { result } = renderSuggestions();
    expect(result.current.series.cut).toBe(false);
  });

  test('a pick over a regular expression in pattern 1 ends as a simple pattern', () => {
    const { result } = renderSuggestions();
    act(() => result.current.form.setPattern(0, { ...result.current.form.form.patterns[0], kind: 'regex' }));
    act(() => result.current.series.pick(result.current.series.suggestions[1]));
    expect(result.current.form.form.patterns[0]).toEqual(expect.objectContaining({
      kind: 'simple', text: '^Final Life: Episode {episode} - {title}',
    }));
  });

  test('is not offered when nothing is found', () => {
    const { result } = renderSuggestions(['Q&A with the hermits']);
    expect(result.current.series.visible).toBe(false);
  });
});
