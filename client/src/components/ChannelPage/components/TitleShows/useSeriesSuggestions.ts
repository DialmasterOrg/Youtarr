import { useMemo, useState } from 'react';
import { detectSeries, SeriesSuggestion, seriesNameKey } from './seriesSuggestions';
import { EditablePattern, EMPTY_PATTERN, TitleShowForm } from './useTitleShowForm';

interface Picked {
  name: string;
  pattern: string;
}

/** The titles no show takes; cut: the server listed only part of them, so counts are lower bounds. */
export interface SuggestionTitles {
  titles: string[];
  cut: boolean;
}

/**
 * Series found in the titles no show takes, for a new show: offered while the show name and the first
 * pattern are both empty or still exactly what a pick filled in; a hand edit of either hides them.
 * A series named like one of the channel's shows is left out: its folder is taken.
 * source: null while the titles are not read yet (and for an existing show).
 */
export function useSeriesSuggestions(
  source: SuggestionTitles | null,
  takenNames: string[],
  form: TitleShowForm,
  update: (patch: Partial<TitleShowForm>) => void,
  setPattern: (position: number, pattern: EditablePattern) => void,
) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const titles = source?.titles ?? null;
  const takenKey = takenNames.map(seriesNameKey).join('\n');
  const suggestions = useMemo(() => {
    if (!titles) return [];
    const taken = new Set(takenKey.split('\n'));
    return detectSeries(titles).filter((suggestion) => !taken.has(seriesNameKey(suggestion.name)));
  }, [titles, takenKey]);

  const first = form.patterns[0];
  const untouched = Boolean(first) && (
    (form.name === '' && first.text === '')
    || (picked !== null && form.name === picked.name && first.text === picked.pattern)
  );

  const pick = (suggestion: SeriesSuggestion) => {
    setPicked({ name: suggestion.name, pattern: suggestion.pattern });
    update({ name: suggestion.name });
    // From an empty pattern at the default Fixed season 1, the form's own rule takes the season from the
    // title exactly when the text has {season}, and undoes that if {season} is deleted later, as for typing.
    const start: EditablePattern = { ...(first ?? EMPTY_PATTERN), ...EMPTY_PATTERN, simpleText: undefined, regexText: undefined, seasonSwitched: undefined };
    setPattern(0, start);
    setPattern(0, { ...start, text: suggestion.pattern });
  };

  return { suggestions, cut: source?.cut ?? false, visible: untouched && suggestions.length > 0, pick };
}

export default useSeriesSuggestions;
