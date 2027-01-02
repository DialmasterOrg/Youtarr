import { useMemo, useState } from 'react';
import type { TitleShowPreview } from '../../../../types/titleShows';
import { detectSeries, SeriesSuggestion, seriesNameKey } from './seriesSuggestions';
import { EditablePattern, EMPTY_PATTERN, TitleShowForm } from './useTitleShowForm';

interface Picked {
  name: string;
  pattern: string;
}

/** The titles no show takes; cut: the server sent only part of them, so counts are lower bounds. */
export interface SuggestionTitles {
  titles: string[];
  cut: boolean;
}

/**
 * The titles a preview answer offers for series suggestions: every unmatched title when it carries them
 * (asked with suggestionTitles), else the listed unmatched videos' titles (an older server).
 */
export function suggestionTitlesOf(unmatched: TitleShowPreview['unmatched']): SuggestionTitles {
  const titles = unmatched.titles ?? unmatched.videos.map((video) => video.title);
  return { titles, cut: unmatched.count > titles.length };
}

/** Whether the suggestion chips can show, and picking one. */
export interface SeriesPick {
  /** The show name and the first pattern are both empty, or still exactly what a pick filled in */
  untouched: boolean;
  pick: (suggestion: SeriesSuggestion) => void;
}

/**
 * The pick side of the series suggestions, apart from the titles, so the editor knows whether the chips can
 * show before it asks a preview for the titles: a hand edit of the name or the first pattern hides them.
 */
export function useSeriesPick(
  form: TitleShowForm,
  update: (patch: Partial<TitleShowForm>) => void,
  setPattern: (position: number, pattern: EditablePattern) => void,
): SeriesPick {
  const [picked, setPicked] = useState<Picked | null>(null);
  const first = form.patterns[0];
  // The name as the draft sends it (trimmed; a pattern's text is sent as typed), so this flips only with a
  // real draft change, and the preview's ask for the titles never changes a request by itself.
  const name = form.name.trim();
  const untouched = Boolean(first) && (
    (name === '' && first.text === '')
    || (picked !== null && name === picked.name && first.text === picked.pattern)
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

  return { untouched, pick };
}

/**
 * Series found in the titles no show takes, for a new show, offered while the pick side says the chips can show.
 * A series named like one of the channel's shows is left out: the channel has that show already. Whether
 * another folder is taken only the server knows (its folder rule); the new show's preview and save say so.
 * source: null while the titles are not read yet (and for an existing show).
 */
export function useSeriesSuggestions(source: SuggestionTitles | null, takenNames: string[], { untouched, pick }: SeriesPick) {
  const titles = source?.titles ?? null;
  const takenKey = takenNames.map(seriesNameKey).join('\n');
  const suggestions = useMemo(() => {
    if (!titles) return [];
    const taken = new Set(takenKey.split('\n'));
    return detectSeries(titles).filter((suggestion) => !taken.has(seriesNameKey(suggestion.name)));
  }, [titles, takenKey]);

  return { suggestions, cut: source?.cut ?? false, visible: untouched && suggestions.length > 0, pick };
}

export default useSeriesSuggestions;
